// The quiz's page on Firebot's web server, for the streamer to manage questions and settings.
import { randomUUID } from "node:crypto";
import type { Question } from "./choose";
import type { Quiz } from "./engine";
import type { QuizData, RewardSetting } from "./model";
import { normalise } from "./text";

export const ROUTE_PREFIX = "quiz";
export const PAGE_ROOT = `/integrations/${ROUTE_PREFIX}/`;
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
  removeReward(id: string | undefined): Promise<boolean>;
  log(message: string): void;
}

const HEADERS = { "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'", "Cache-Control": "no-store" };

const hostName = (host: string) => (host.startsWith("[") ? host.slice(0, host.indexOf("]") + 1) : host.split(":")[0]).toLowerCase();
const header = (request: PageRequest, name: string): string | undefined => {
  const value = request.headers?.[name];
  return typeof value === "string" ? value : undefined;
};

// Only the streaming machine may use the page: its source address and the host it names must both be this machine.
// @spec QZ-052
export function isLocal(request: PageRequest): boolean {
  const address = request.socket?.remoteAddress;
  const host = header(request, "host");
  return !!address && LOOPBACK_ADDRESSES.has(address) && !!host && LOCAL_HOSTS.has(hostName(host));
}

// A change is accepted only from a page this one served: the browser says which page it came from.
// @spec QZ-053
export function fromOwnPage(request: PageRequest): boolean {
  const host = header(request, "host");
  const from = header(request, "origin") ?? header(request, "referer");
  if (!host || !from) return false;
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
    Object.fromEntries(Object.entries(source).map(([key, value]) => [key, Array.isArray(value) ? String(value[0]) : String(value ?? "")]));
  if (request.body && typeof request.body === "object") return Promise.resolve(asForm(request.body as Record<string, unknown>));
  return new Promise((resolve) => {
    let raw = "";
    request.on?.("data", (chunk) => (raw += String(chunk)));
    request.on?.("end", () => resolve(asForm(Object.fromEntries(new URLSearchParams(raw)))));
    if (!request.on) resolve({});
  });
}

const lines = (value: string | undefined) =>
  (value ?? "")
    .split(/\r?\n|;/)
    .map((line) => line.trim())
    .filter(Boolean);

// What a change on the page asks, or why it cannot be done.
// @spec QZ-054, QZ-055, QZ-057
export async function applyChange(route: string, form: Form, actions: PageActions): Promise<string | undefined> {
  const { data } = actions.quiz;
  if (!actions.canSave()) return "quiz.json could not be read, so changes cannot be saved. Fix or remove the file, then restart Firebot.";
  switch (route) {
    case "question": {
      const stars = Number(form.stars);
      if (!form.question?.trim()) return "A question needs its text.";
      if (!form.answer?.trim()) return "A question needs an answer.";
      if (!normalise(form.answer, true)) return "The answer needs at least one letter or digit, as punctuation is ignored when answers are checked.";
      if (!form.category?.trim()) return "A question needs a category.";
      if (!Number.isInteger(stars) || stars < 1) return "Stars must be a whole number from 1.";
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
      if (existing) data.questions[data.questions.indexOf(existing)] = question;
      else data.questions.push(question);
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
        if (!Number.isFinite(value) || value < least) return `${label} must be a number, at least ${least}.`;
      }
      const worth: Record<string, number> = {};
      for (const entry of lines(form.worth)) {
        const [stars, points] = entry.split("=").map((part) => Number(part.trim()));
        if (!Number.isInteger(stars) || stars < 1 || !(points > 0)) return `"${entry}" is not stars=points, such as 3=2500.`;
        if (!(Math.round(points) >= 1) || !Number.isFinite(points)) return `"${entry}" is not stars=points, such as 3=2500.`;
        worth[stars] = Math.round(points);
      }
      const { settings } = data;
      for (const [key] of numbers) (settings[key] as number) = Number(form[key]);
      settings.enabled = form.enabled === "on";
      settings.serviceOn = form.serviceOn === "on";
      settings.worth = worth;
      settings.excluded = (form.excluded ?? "").split(/[,\n]/).map((name) => name.trim().toLowerCase()).filter(Boolean);
      break;
    }
    case "reward": {
      const cost = Number(form.cost);
      const stars = Number(form.stars);
      if (!form.name?.trim()) return "A quiz reward needs a name.";
      if (!Number.isInteger(cost) || cost < 1) return "A reward's cost must be a whole number of channel points.";
      if (!Number.isInteger(stars) || stars < 1) return "Stars must be a whole number from 1.";
      data.settings.rewards.push({ key: randomUUID(), name: form.name.trim(), cost, stars });
      actions.persist();
      await actions.syncRewards();
      break;
    }
    case "reward-delete": {
      const reward = data.settings.rewards.find(({ key }) => key === form.key);
      if (!reward) return "That reward is not there any more.";
      // The setting stays until Twitch confirms the reward is gone, so the removal can be tried again.
      if (!(await actions.removeReward(reward.id))) return "Twitch did not delete the reward, so it was kept. Try again.";
      // Another removal may have finished while Twitch was asked, so the place is found again.
      const index = data.settings.rewards.findIndex(({ key }) => key === form.key);
      if (index !== -1) data.settings.rewards.splice(index, 1);
      break;
    }
    default:
      return "That is not something the page can do.";
  }
  actions.persist();
  return undefined;
}

const STYLE = `
  :root { color-scheme: dark; }
  body { font-family: system-ui, sans-serif; margin: 0; background: #14141c; color: #ececf4; }
  header { padding: 1.5rem 2rem; background: linear-gradient(120deg, #6a3df0, #c23fa1); }
  header h1 { margin: 0; font-size: 1.6rem; }
  main { padding: 1.5rem 2rem; display: grid; gap: 1.25rem; max-width: 60rem; }
  section { background: #1f1f2b; border-radius: 12px; padding: 1rem 1.25rem; }
  h2 { margin: 0 0 0.75rem; font-size: 1.1rem; }
  label { display: block; margin: 0.5rem 0 0.15rem; font-size: 0.85rem; color: #a9a9c0; }
  input[type=text], input[type=number], textarea { width: 100%; box-sizing: border-box; padding: 0.4rem 0.6rem; border-radius: 6px; border: 1px solid #3a3a52; background: #14141c; color: inherit; }
  textarea { min-height: 3.5rem; }
  button { margin-top: 0.75rem; padding: 0.4rem 1rem; border: 0; border-radius: 6px; background: #8a63ff; color: #fff; cursor: pointer; }
  button.quiet { background: #3a3a52; margin: 0 0 0 0.5rem; }
  table { border-collapse: collapse; width: 100%; }
  th, td { padding: 0.35rem 0.5rem; text-align: left; vertical-align: top; border-top: 1px solid #2d2d3f; }
  .stars { color: #ffcf4a; white-space: nowrap; }
  .error { background: #5a1f2b; border-radius: 8px; padding: 0.6rem 1rem; }
  .muted { color: #8b8ba3; }
  .row { display: flex; gap: 1rem; flex-wrap: wrap; } .row > div { flex: 1 1 10rem; }
`;

const stars = (count: number) => `<span class="stars">${count <= 5 ? "★".repeat(count) : `${count}★`}</span>`;

function questionForm(question?: Question): string {
  const v = (value: string | undefined) => escape(value ?? "");
  return `<form method="post" action="${PAGE_ROOT}question">
${question ? `<input type="hidden" name="id" value="${escape(question.id)}">` : ""}
<label>Question</label><input type="text" name="question" value="${v(question?.question)}" required>
<label>Answer</label><input type="text" name="answer" value="${v(question?.answer)}" required>
<label>Other accepted answers (one per line)</label><textarea name="extra">${v(question?.extra.join("\n"))}</textarea>
<label>Hint phrases, in order (one per line; letters are used when there are none)</label><textarea name="hints">${v(question?.hints.join("\n"))}</textarea>
<div class="row"><div><label>Category</label><input type="text" name="category" value="${v(question?.category)}" required></div>
<div><label>Stars</label><input type="number" name="stars" min="1" step="1" value="${question?.stars ?? 1}" required></div></div>
<label><input type="checkbox" name="quote"${question?.quote ? " checked" : ""}> The answer is a quote: spelling must be exact</label>
<button type="submit">${question ? "Save question" : "Add question"}</button>${question ? ` <a href="${PAGE_ROOT}" class="muted">Cancel</a>` : ""}
</form>`;
}

// @spec QZ-054, QZ-055, QZ-056, QZ-058
export function render(quiz: Quiz, query: Record<string, unknown> | undefined): string {
  const { data } = quiz;
  const { settings } = data;
  const editing = data.questions.find(({ id }) => id === query?.edit);
  const open = quiz.open;
  const error = typeof query?.error === "string" ? `<p class="error">${escape(query.error)}</p>` : "";
  const questions = data.questions.length
    ? `<table><tr><th>Question</th><th>Answer</th><th>Category</th><th>Stars</th><th></th></tr>${data.questions
        .map(
          (q) => `<tr><td>${escape(q.question)}</td><td>${escape(q.answer)}</td><td>${escape(q.category)}</td><td>${stars(q.stars)}</td>
<td><a href="${PAGE_ROOT}?edit=${encodeURIComponent(q.id)}">Edit</a>
<form method="post" action="${PAGE_ROOT}question-delete" style="display:inline"><input type="hidden" name="id" value="${escape(q.id)}"><button class="quiet" type="submit">Delete</button></form></td></tr>`,
        )
        .join("")}</table>`
    : `<p class="muted">No questions of your own yet. Until you add some, questions come from the trivia service.</p>`;
  const rewards = settings.rewards
    .map(
      (r: RewardSetting) => `<tr><td>${escape(r.name)}</td><td>${escape(r.cost)}</td><td>${stars(r.stars)}</td>
<td><form method="post" action="${PAGE_ROOT}reward-delete"><input type="hidden" name="key" value="${escape(r.key)}"><button class="quiet" type="submit">Remove</button></form></td></tr>`,
    )
    .join("");
  const winners = data.winners.length
    ? `<table>${data.winners.map((w) => `<tr><td>${escape(w.user)}</td><td>${escape(w.points)} points</td><td>${stars(w.stars)}</td></tr>`).join("")}</table>`
    : `<p class="muted">No winners yet.</p>`;
  const check = (on: boolean) => (on ? " checked" : "");
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Quiz</title><style>${STYLE}</style></head>
<body><header><h1>🧠 Quiz</h1></header><main>
${error}
<section><h2>Right now</h2>${
    open
      ? `<p>${stars(open.question.stars)} [${escape(open.question.category)}] ${escape(open.question.question)}<br><span class="muted">Answer: ${escape(open.question.answer)}</span></p>`
      : `<p class="muted">No round is open.</p>`
  }<h2>Last winners</h2>${winners}</section>
<section><h2>${editing ? "Edit question" : "Add a question"}</h2>${questionForm(editing)}</section>
<section><h2>Your questions</h2>${questions}</section>
<section><h2>Settings</h2><form method="post" action="${PAGE_ROOT}settings">
<label><input type="checkbox" name="enabled"${check(settings.enabled)}> The quiz is on</label>
<label><input type="checkbox" name="serviceOn"${check(settings.serviceOn)}> Use the trivia service (Open Trivia Database) as well as your own questions</label>
<div class="row"><div><label>Minutes between questions</label><input type="number" name="intervalMinutes" min="1" step="any" value="${settings.intervalMinutes}"></div>
<div><label>Round length in minutes</label><input type="number" name="roundMinutes" min="1" step="any" value="${settings.roundMinutes}"></div>
<div><label>Minutes between hints</label><input type="number" name="hintMinutes" min="0.1" step="any" value="${settings.hintMinutes}"></div>
<div><label>Your questions are this many times as likely</label><input type="number" name="ownWeight" min="0" step="any" value="${settings.ownWeight}"></div></div>
<label>Worth of a star level, where it is not 1,000 for each star (stars=points, one per line)</label><textarea name="worth">${escape(Object.entries(settings.worth).map(([s, p]) => `${s}=${p}`).join("\n"))}</textarea>
<label>Accounts that cannot win or start a quiz (usernames, separated by commas)</label><input type="text" name="excluded" value="${escape(settings.excluded.join(", "))}">
<button type="submit">Save settings</button></form></section>
<section><h2>Quiz rewards</h2><p class="muted">Each one is a channel point reward the quiz makes for you. The viewer types a category.</p>
${rewards ? `<table><tr><th>Name</th><th>Cost</th><th>Stars</th><th></th></tr>${rewards}</table>` : ""}
<form method="post" action="${PAGE_ROOT}reward"><div class="row"><div><label>Name</label><input type="text" name="name" required></div>
<div><label>Cost in channel points</label><input type="number" name="cost" min="1" step="1" required></div>
<div><label>Stars it buys</label><input type="number" name="stars" min="1" step="1" value="1" required></div></div>
<button type="submit">Create reward</button></form></section>
</main></body></html>`;
}

const reply = (response: PageResponse, status: number, headers: Record<string, string>, body = "") =>
  response.status(status).set({ ...HEADERS, ...headers }).send(body);

// @spec QZ-051, QZ-052, QZ-053
export function registerPage(modules: PageModules | undefined, actions: PageActions): void {
  const register = (route: string, method: "GET" | "POST", handler: (request: PageRequest, response: PageResponse) => unknown) => {
    let registered = false;
    try {
      registered = !!modules?.httpServer?.registerCustomRoute?.(ROUTE_PREFIX, route, method, (request, response) => {
        if (!isLocal(request) || (method === "POST" && !fromOwnPage(request))) {
          reply(response, 403, { "Content-Type": "text/plain; charset=utf-8" }, "Forbidden");
          return;
        }
        return handler(request, response);
      });
    } catch {
      registered = false;
    }
    if (!registered) actions.log(`Firebot did not register the page route ${PAGE_ROOT}${route}.`);
  };
  register("", "GET", (request, response) => reply(response, 200, { "Content-Type": "text/html; charset=utf-8" }, render(actions.quiz, request.query)));
  for (const route of ["question", "question-delete", "settings", "reward", "reward-delete"]) {
    register(route, "POST", async (request, response) => {
      const problem = await applyChange(route, await parseBody(request), actions).catch(() => "That change could not be saved.");
      reply(response, 303, { Location: problem ? `${PAGE_ROOT}?error=${encodeURIComponent(problem)}` : PAGE_ROOT });
    });
  }
}
