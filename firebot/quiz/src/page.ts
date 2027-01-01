// The quiz's routes on Firebot's web server: the data and the changes the Stream Scripts page uses to manage
// questions and settings. The page itself is served by the leaderboard service.
import { randomUUID } from "node:crypto";
import type { Question } from "./choose";
import type { Quiz } from "./engine";
import { isLocalAddress, isLocalModel, type LocalAi } from "./localai";
import {
  DEFAULT_SETTINGS,
  MAX_GUESS_SECONDS,
  type QuizData,
  type RewardSetting,
} from "./model";
import { normalise } from "./text";

export const ROUTE_PREFIX = "quiz";
export const PAGE_ROOT = `/integrations/${ROUTE_PREFIX}/`;
// Where the quiz's own page address sends the streamer.
export const APP_QUIZ = "/integrations/stream-scripts/quiz";
const LOOPBACK_ADDRESSES = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export interface PageRequest {
  socket?: { remoteAddress?: string };
  headers?: Record<string, string | string[] | undefined>;
  query?: Record<string, unknown>;
  body?: unknown;
  on?(event: string, listener: (chunk?: unknown) => void): unknown;
}

export interface PageResponse {
  status(code: number): PageResponse;
  set(headers: Record<string, string>): PageResponse;
  send(body: string): unknown;
}

export interface PageModules {
  httpServer?: {
    registerCustomRoute?: (
      prefix: string,
      route: string,
      method: string,
      callback: (request: PageRequest, response: PageResponse) => unknown,
    ) => boolean;
  };
}

export interface PageActions {
  quiz: Quiz;
  persist(): void;
  // False when the quiz's file could not be read, so nothing can be saved over it.
  canSave(): boolean;
  syncRewards(): Promise<void>;
  // False when Twitch did not delete the reward.
  removeReward(reward: { id?: string }): Promise<boolean>;
  log(message: string): void;
}

// @spec WUI-010
const HEADERS = {
  "Content-Security-Policy":
    "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; font-src 'self'",
  "Cache-Control": "no-store",
};

const hostName = (host: string) =>
  (host.startsWith("[")
    ? host.slice(0, host.indexOf("]") + 1)
    : host.split(":")[0]
  ).toLowerCase();
const header = (request: PageRequest, name: string): string | undefined => {
  const value = request.headers?.[name];
  return typeof value === "string" ? value : undefined;
};

// Only the streaming machine may use the page: its source address and the host it names must both be this machine.
// @spec QZ-052
export function isLocal(request: PageRequest): boolean {
  const address = request.socket?.remoteAddress;
  const host = header(request, "host");
  return (
    !!address &&
    LOOPBACK_ADDRESSES.has(address) &&
    !!host &&
    LOCAL_HOSTS.has(hostName(host))
  );
}

// A change is accepted only from a page this one served: the browser says which page it came from.
// @spec QZ-053
export function fromOwnPage(request: PageRequest): boolean {
  const host = header(request, "host");
  const from = header(request, "origin") ?? header(request, "referer");
  if (!host || !from) {
    return false;
  }
  try {
    return new URL(from).host.toLowerCase() === host.toLowerCase();
  } catch {
    return false;
  }
}

export function escape(value: string | number): string {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

type Form = Record<string, string>;

function parseBody(request: PageRequest): Promise<Form> {
  const asForm = (source: Record<string, unknown>): Form =>
    Object.fromEntries(
      Object.entries(source).map(([key, value]) => [
        key,
        Array.isArray(value) ? String(value[0]) : String(value ?? ""),
      ]),
    );
  if (request.body && typeof request.body === "object") {
    return Promise.resolve(asForm(request.body as Record<string, unknown>));
  }
  return new Promise((resolve) => {
    let raw = "";
    request.on?.("data", (chunk) => (raw += String(chunk)));
    request.on?.("end", () =>
      resolve(asForm(Object.fromEntries(new URLSearchParams(raw)))),
    );
    if (!request.on) {
      resolve({});
    }
  });
}

const lines = (value: string | undefined) =>
  (value ?? "")
    .split(/\r?\n|;/)
    .map((line) => line.trim())
    .filter(Boolean);

// What a change on the page asks, or why it cannot be done.
// @spec QZ-054, QZ-055, QZ-057
export async function applyChange(
  route: string,
  form: Form,
  actions: PageActions,
): Promise<string | undefined> {
  const { data } = actions.quiz;
  if (!actions.canSave()) {
    return "quiz.json could not be read, so changes cannot be saved. Fix or remove the file, then restart Firebot.";
  }
  switch (route) {
    case "question": {
      const stars = Number(form.stars);
      if (!form.question?.trim()) {
        return "A question needs its text.";
      }
      if (!form.answer?.trim()) {
        return "A question needs an answer.";
      }
      if (!normalise(form.answer, true)) {
        return "The answer needs at least one letter or digit, as punctuation is ignored when answers are checked.";
      }
      if (!form.category?.trim()) {
        return "A question needs a category.";
      }
      if (!Number.isInteger(stars) || stars < 1) {
        return "Stars must be a whole number from 1.";
      }
      const existing = data.questions.find(({ id }) => id === form.id);
      const question: Question = {
        id: existing?.id ?? randomUUID(),
        question: form.question.trim(),
        answer: form.answer.trim(),
        extra: lines(form.extra),
        hints: lines(form.hints),
        category: form.category.trim(),
        stars,
        quote: form.quote === "on",
        source: "own",
        ...(existing?.lastAsked ? { lastAsked: existing.lastAsked } : {}),
      };
      // A new object, so a round already open keeps the question as it was asked.
      if (existing) {
        data.questions[data.questions.indexOf(existing)] = question;
      } else {
        data.questions.push(question);
      }
      break;
    }
    case "question-delete":
      data.questions = data.questions.filter(({ id }) => id !== form.id);
      break;
    case "settings": {
      const numbers: [keyof QuizData["settings"], string, number][] = [
        ["intervalMinutes", "Time between questions", 1],
        ["roundMinutes", "Round length", 1],
        ["hintMinutes", "Hint interval", 0.1],
        ["ownWeight", "Weight of your own questions", 0],
      ];
      for (const [key, label, least] of numbers) {
        const value = Number(form[key]);
        if (!Number.isFinite(value) || value < least) {
          return `${label} must be a number, at least ${least}.`;
        }
      }
      // A page that was open before this setting existed leaves it out.
      let guessSeconds: number | undefined;
      if (form.guessSeconds !== undefined) {
        guessSeconds = Number(form.guessSeconds);
        if (
          !Number.isFinite(guessSeconds) ||
          guessSeconds < 5 ||
          guessSeconds > MAX_GUESS_SECONDS
        ) {
          return `Guess window must be a number of seconds, from 5 to ${MAX_GUESS_SECONDS}.`;
        }
      }
      const worth: Record<string, number> = {};
      for (const entry of lines(form.worth)) {
        const [stars, points] = entry
          .split("=")
          .map((part) => Number(part.trim()));
        if (!Number.isInteger(stars) || stars < 1 || !(points > 0)) {
          return `"${entry}" is not stars=points, such as 3=2500.`;
        }
        if (!(Math.round(points) >= 1) || !Number.isFinite(points)) {
          return `"${entry}" is not stars=points, such as 3=2500.`;
        }
        worth[stars] = Math.round(points);
      }
      let localAi: LocalAi | undefined;
      if (form.localAiOn !== undefined) {
        const on = form.localAiOn === "on";
        const model = (form.localAiModel ?? "").trim();
        const address = (form.localAiAddress ?? "").trim();
        if (on) {
          if (!model) {
            return "The local AI check needs a model name, such as qwen3:1.7b.";
          }
          if (!isLocalModel(model)) {
            return "Cloud models run away from this computer, so they cannot be used for the local AI check.";
          }
          if (!isLocalAddress(address)) {
            return "The local AI address must be on this computer, such as http://127.0.0.1:11434.";
          }
          localAi = { on, model, address };
        } else {
          // Turning it off keeps the saved model and address, whatever the
          // hidden fields hold.
          localAi = { ...data.settings.localAi, on };
        }
      }
      const { settings } = data;
      for (const [key] of numbers) {
        (settings[key] as number) = Number(form[key]);
      }
      settings.enabled = form.enabled === "on";
      settings.serviceOn = form.serviceOn === "on";
      if (guessSeconds !== undefined) {
        settings.guessSeconds = guessSeconds;
        if (guessSeconds === DEFAULT_SETTINGS.guessSeconds) {
          delete settings.guessChosen;
        } else {
          settings.guessChosen = true;
        }
      }
      // A page that was open before this setting existed leaves it out.
      if (localAi) {
        settings.localAi = localAi;
      }
      settings.worth = worth;
      settings.excluded = (form.excluded ?? "")
        .split(/[,\n]/)
        .map((name) => name.trim().toLowerCase())
        .filter(Boolean);
      break;
    }
    case "reward": {
      const cost = Number(form.cost);
      const stars = Number(form.stars);
      if (!form.name?.trim()) {
        return "A quiz reward needs a name.";
      }
      if (!Number.isInteger(cost) || cost < 1) {
        return "A reward's cost must be a whole number of channel points.";
      }
      if (!Number.isInteger(stars) || stars < 1) {
        return "Stars must be a whole number from 1.";
      }
      data.settings.rewards.push({
        key: randomUUID(),
        name: form.name.trim(),
        cost,
        stars,
      });
      actions.persist();
      await actions.syncRewards();
      break;
    }
    case "reward-delete": {
      const reward = data.settings.rewards.find(({ key }) => key === form.key);
      if (!reward) {
        return "That reward is not there any more.";
      }
      // The setting stays until Twitch confirms the reward is gone, so the removal can be tried again.
      if (!(await actions.removeReward(reward))) {
        return "Twitch did not delete the reward, so it was kept. Try again.";
      }
      // Another removal may have finished while Twitch was asked, so the place is found again.
      const index = data.settings.rewards.findIndex(
        ({ key }) => key === form.key,
      );
      if (index !== -1) {
        data.settings.rewards.splice(index, 1);
      }
      break;
    }
    default:
      return "That is not something the page can do.";
  }
  actions.persist();
  return undefined;
}

// What the page shows: the open round, the last winners, the streamer's questions and the settings.
// It carries no viewer user IDs.
// @spec QZ-056, QZ-058, WUI-008
export function pageData(quiz: Quiz) {
  const { data } = quiz;
  const { settings } = data;
  const open = quiz.open;
  return {
    open: open
      ? {
          question: open.question.question,
          answer: open.question.answer,
          category: open.question.category,
          stars: open.question.stars,
        }
      : null,
    winners: data.winners.map(({ user, points, stars }) => ({
      user,
      points,
      stars,
    })),
    questions: data.questions.map(
      ({ id, question, answer, extra, hints, category, stars, quote }) => ({
        id,
        question,
        answer,
        extra,
        hints,
        category,
        stars,
        quote,
      }),
    ),
    settings: {
      enabled: settings.enabled,
      serviceOn: settings.serviceOn,
      localAi: settings.localAi,
      intervalMinutes: settings.intervalMinutes,
      roundMinutes: settings.roundMinutes,
      hintMinutes: settings.hintMinutes,
      guessSeconds: settings.guessSeconds,
      ownWeight: settings.ownWeight,
      worth: settings.worth,
      excluded: settings.excluded,
      rewards: settings.rewards.map(
        ({ key, name, cost, stars }: RewardSetting) => ({
          key,
          name,
          cost,
          stars,
        }),
      ),
    },
  };
}

const reply = (
  response: PageResponse,
  status: number,
  headers: Record<string, string>,
  body = "",
) =>
  response
    .status(status)
    .set({ ...HEADERS, ...headers })
    .send(body);

// @spec QZ-051, QZ-052, QZ-053, WUI-026
export function registerPage(
  modules: PageModules | undefined,
  actions: PageActions,
): void {
  const register = (
    route: string,
    method: "GET" | "POST",
    handler: (request: PageRequest, response: PageResponse) => unknown,
  ) => {
    let registered = false;
    try {
      registered = !!modules?.httpServer?.registerCustomRoute?.(
        ROUTE_PREFIX,
        route,
        method,
        (request, response) => {
          if (
            !isLocal(request) ||
            (method === "POST" && !fromOwnPage(request))
          ) {
            reply(
              response,
              403,
              { "Content-Type": "text/plain; charset=utf-8" },
              "Forbidden",
            );
            return;
          }
          return handler(request, response);
        },
      );
    } catch {
      registered = false;
    }
    if (!registered) {
      actions.log(
        `Firebot did not register the page route ${PAGE_ROOT}${route}.`,
      );
    }
  };
  const json = (response: PageResponse, status: number, body: unknown) =>
    reply(
      response,
      status,
      { "Content-Type": "application/json; charset=utf-8" },
      JSON.stringify(body),
    );
  // The page address opens the quiz section of the application.
  // @spec WUI-026
  register("", "GET", (_request, response) =>
    reply(response, 302, {
      "Content-Type": "text/plain; charset=utf-8",
      Location: APP_QUIZ,
    }),
  );
  register("data", "GET", (_request, response) =>
    json(response, 200, pageData(actions.quiz)),
  );
  // A change answers with the new page data, or with why it was refused.
  // @spec QZ-057, WUI-017
  for (const route of [
    "question",
    "question-delete",
    "settings",
    "reward",
    "reward-delete",
  ]) {
    register(route, "POST", async (request, response) => {
      const problem = await applyChange(
        route,
        await parseBody(request),
        actions,
      ).catch(() => "That change could not be saved.");
      if (problem) {
        json(response, 400, { error: problem });
      } else {
        json(response, 200, pageData(actions.quiz));
      }
    });
  }
}
