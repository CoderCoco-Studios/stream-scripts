// The quiz's own file: its settings, the streamer's questions and the last winners.
import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import type { Question } from "./choose";
import {
  DEFAULT_LOCAL_AI,
  isLocalAddress,
  isLocalModel,
  type LocalAi,
} from "./localai";
import { normalise } from "./text";
import {
  DEFAULT_SETTINGS,
  EARLIER_GUESS_SECONDS,
  MAX_GUESS_SECONDS,
  type QuizData,
  type RewardSetting,
  type Settings,
  type Winner,
} from "./model";

const FILE = "quiz.json";

export interface Loaded {
  data: QuizData;
  // The file was there but unreadable: it is left as it is, and nothing is saved over it.
  faulty: boolean;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown, fallback: string) =>
  typeof value === "string" ? value : fallback;
const count = (value: unknown, fallback: number, least = 0) =>
  typeof value === "number" && Number.isFinite(value) && value >= least
    ? value
    : fallback;
const strings = (value: unknown) =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];

// @spec QZ-039
// @spec QZ-073
function localAiFrom(value: unknown): LocalAi {
  const found = isObject(value) ? value : {};
  const model = typeof found.model === "string" ? found.model.trim() : "";
  const address = typeof found.address === "string" ? found.address : "";
  return {
    on: found.on === true,
    model: model && isLocalModel(model) ? model : DEFAULT_LOCAL_AI.model,
    address: isLocalAddress(address) ? address : DEFAULT_LOCAL_AI.address,
  };
}

function settingsFrom(value: unknown): Settings {
  const found = isObject(value) ? value : {};
  const worth: Record<string, number> = {};
  if (isObject(found.worth)) {
    for (const [stars, points] of Object.entries(found.worth)) {
      if (typeof points === "number" && points > 0) {
        worth[stars] = points;
      }
    }
  }
  const rewards: RewardSetting[] = (
    Array.isArray(found.rewards) ? found.rewards : []
  )
    .filter(isObject)
    .filter(
      (reward) =>
        typeof reward.name === "string" &&
        typeof reward.cost === "number" &&
        typeof reward.stars === "number" &&
        Number.isInteger(reward.stars) &&
        reward.stars >= 1,
    )
    .map((reward) => ({
      key:
        typeof reward.key === "string" && reward.key
          ? reward.key
          : randomUUID(),
      ...(typeof reward.id === "string" ? { id: reward.id } : {}),
      name: reward.name as string,
      cost: reward.cost as number,
      stars: reward.stars as number,
    }));
  return {
    enabled:
      typeof found.enabled === "boolean"
        ? found.enabled
        : DEFAULT_SETTINGS.enabled,
    serviceOn:
      typeof found.serviceOn === "boolean"
        ? found.serviceOn
        : DEFAULT_SETTINGS.serviceOn,
    localAi: localAiFrom(found.localAi),
    intervalMinutes: count(
      found.intervalMinutes,
      DEFAULT_SETTINGS.intervalMinutes,
      1,
    ),
    roundMinutes: count(found.roundMinutes, DEFAULT_SETTINGS.roundMinutes, 1),
    hintMinutes: count(found.hintMinutes, DEFAULT_SETTINGS.hintMinutes, 0.1),
    guessSeconds: guessSeconds(found),
    ...(found.guessChosen === true ? { guessChosen: true } : {}),
    ownWeight: count(found.ownWeight, DEFAULT_SETTINGS.ownWeight),
    worth,
    excluded: strings(found.excluded).map((name) => name.toLowerCase()),
    rewards,
  };
}

// The guess window: a saved 30 that the streamer did not choose is the earlier default.
// @spec QZ-082
function guessSeconds(found: Record<string, unknown>): number {
  const saved = count(found.guessSeconds, DEFAULT_SETTINGS.guessSeconds, 5);
  if (saved === EARLIER_GUESS_SECONDS && found.guessChosen !== true) {
    return DEFAULT_SETTINGS.guessSeconds;
  }
  return Math.min(MAX_GUESS_SECONDS, saved);
}

// @spec QZ-047
function questionFrom(value: unknown): Question | undefined {
  if (!isObject(value)) {
    return undefined;
  }
  const { id, question, answer, category, stars } = value;
  if (
    typeof id !== "string" ||
    typeof question !== "string" ||
    typeof answer !== "string" ||
    !normalise(answer, false)
  ) {
    return undefined;
  }
  if (
    typeof category !== "string" ||
    typeof stars !== "number" ||
    !Number.isInteger(stars) ||
    stars < 1
  ) {
    return undefined;
  }
  return {
    id,
    question,
    answer,
    extra: strings(value.extra),
    hints: strings(value.hints),
    category,
    stars,
    quote: value.quote === true,
    source: "own",
    ...(typeof value.lastAsked === "string"
      ? { lastAsked: value.lastAsked }
      : {}),
  };
}

const winnerFrom = (value: unknown): Winner[] =>
  isObject(value) &&
  typeof value.user === "string" &&
  typeof value.points === "number"
    ? [
        {
          user: value.user,
          points: value.points,
          stars: count(value.stars, 1),
          at: text(value.at, ""),
        },
      ]
    : [];

// @spec QZ-004
export function loadData(dir: string): Loaded {
  const defaults = { settings: DEFAULT_SETTINGS, questions: [], winners: [] };
  let raw: string;
  try {
    raw = fs.readFileSync(path.join(dir, FILE), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { data: structuredClone(defaults), faulty: false };
    }
    return { data: structuredClone(defaults), faulty: true };
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isObject(parsed)) {
      throw new Error("not an object");
    }
    return {
      faulty: false,
      data: {
        settings: settingsFrom(parsed.settings),
        questions: (Array.isArray(parsed.questions)
          ? parsed.questions
          : []
        ).flatMap((item) => questionFrom(item) ?? []),
        winners: (Array.isArray(parsed.winners) ? parsed.winners : []).flatMap(
          winnerFrom,
        ),
      },
    };
  } catch {
    return { data: structuredClone(defaults), faulty: true };
  }
}

// False when nothing was written, because the file it would replace could not be read.
// @spec QZ-003, QZ-004
export function saveData(dir: string, { data, faulty }: Loaded): boolean {
  if (faulty) {
    return false;
  }
  try {
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, FILE);
    const temporary = `${file}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(data, null, 2));
    fs.renameSync(temporary, file);
    return true;
  } catch {
    return false;
  }
}
