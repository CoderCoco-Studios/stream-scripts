// An optional small model on the streaming machine, asked whether a trivia
// question can be read without its multiple-choice options. It talks to
// Ollama (https://ollama.com), which has to be installed and running.
import type { Question } from "./choose";

export interface LocalAi {
  on: boolean;
  model: string;
  address: string;
}

export const DEFAULT_LOCAL_AI: LocalAi = {
  on: false,
  model: "qwen3:1.7b",
  address: "http://127.0.0.1:11434",
};

// The model may take a few seconds to load each time, because it is told to
// unload right after it answers.
const TIMEOUT_MS = 15 * 1000;

const WARM_TIMEOUT_MS = 3 * 60 * 1000;

export type Poster = (
  url: string,
  init: {
    method: "POST";
    headers: Record<string, string>;
    body: string;
    signal: AbortSignal;
  },
) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

// Only the streaming machine itself: the question and its options never leave it.
// @spec QZ-072
export function isLocalAddress(address: string): boolean {
  try {
    const url = new URL(address);
    return (
      url.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    );
  } catch {
    return false;
  }
}

// Ollama's cloud models, named like "gpt-oss:120b-cloud", are run on a remote
// host that the local Ollama forwards the request to, so the question would
// leave this computer.
// @spec QZ-072
export function isLocalModel(name: string): boolean {
  return !/cloud$/i.test(name.trim());
}

// A model that Ollama reports as run on a remote host sends the question there,
// whatever its name, so the model is asked about first. Anything but a clear
// "runs here" counts as no.
// @spec QZ-072
async function runsLocally(
  config: LocalAi,
  post: Poster,
  signal: AbortSignal,
): Promise<boolean> {
  const response = await post(
    `${config.address.replace(/\/+$/, "")}/api/show`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: config.model }),
      signal,
    },
  );
  if (!response.ok) {
    return false;
  }
  const info = (await response.json()) as unknown;
  // A real description of a model has a `details` object. Anything else, such
  // as an error body, does not show where the model runs.
  if (
    typeof info !== "object" ||
    info === null ||
    typeof (info as { details?: unknown }).details !== "object" ||
    (info as { details?: unknown }).details === null
  ) {
    return false;
  }
  const { remote_host, remote_model } = info as Record<string, unknown>;
  return !remote_host && !remote_model;
}

const SCHEMA = {
  type: "object",
  properties: { needs_options: { type: "boolean" } },
  required: ["needs_options"],
};

// Only the question is sent: with the options beside it, a model this small
// called most standalone questions "needs options".
const INSTRUCTIONS = [
  "You decide whether a trivia question can be posted in chat WITHOUT its answer options.",
  'Reply {"needs_options": true} ONLY if the question text itself points at options you cannot see,',
  'for example by saying "of these", "of the following", "which one of", "which is NOT", "the odd one out", "all of the above",',
  "or by asking to pick, choose or select from a list.",
  'Reply {"needs_options": false} for any question that can be understood and answered by itself,',
  'even when it starts with "Which", "What", "Who" or "How many", and even when it names a person, game, film, number or year.',
].join(" ");

// True when the model says the question needs its options, false when it
// does not, undefined when there is no usable answer.
// @spec QZ-070, QZ-071, QZ-072
export async function needsChoicesFromModel(
  question: string,
  config: LocalAi,
  post: Poster = (url, init) => fetch(url, init) as ReturnType<Poster>,
): Promise<boolean | undefined> {
  if (!isLocalModel(config.model)) {
    return undefined;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    if (!(await runsLocally(config, post, controller.signal))) {
      return undefined;
    }
    const response = await post(
      `${config.address.replace(/\/+$/, "")}/api/chat`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: config.model,
          stream: false,
          think: false,
          keep_alive: 0,
          format: SCHEMA,
          options: { temperature: 0 },
          messages: [
            { role: "system", content: INSTRUCTIONS },
            {
              role: "user",
              content: `Question: ${question}`,
            },
          ],
        }),
        signal: controller.signal,
      },
    );
    if (!response.ok) {
      return undefined;
    }
    const body = (await response.json()) as {
      message?: { content?: unknown };
    };
    const content = body?.message?.content;
    if (typeof content !== "string") {
      return undefined;
    }
    const verdict = (JSON.parse(content) as { needs_options?: unknown })
      .needs_options;
    return typeof verdict === "boolean" ? verdict : undefined;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

// Loads the model ahead of a round, because the first load after a long gap
// can take far longer than the check's limit. It stays for five minutes.
// @spec QZ-074
export async function warmModel(
  config: LocalAi,
  post: Poster = (url, init) => fetch(url, init) as ReturnType<Poster>,
): Promise<void> {
  if (!isLocalModel(config.model)) {
    return;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), WARM_TIMEOUT_MS);
  try {
    if (!(await runsLocally(config, post, controller.signal))) {
      return;
    }
    await post(`${config.address.replace(/\/+$/, "")}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: config.model,
        stream: false,
        keep_alive: "5m",
      }),
      signal: controller.signal,
    });
  } catch {
    // The check itself falls back when the model is not there.
  } finally {
    clearTimeout(timer);
  }
}

export type CheckChoices = (question: Question) => Promise<boolean | undefined>;
