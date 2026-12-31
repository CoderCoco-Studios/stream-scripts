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

const SCHEMA = {
  type: "object",
  properties: { needs_options: { type: "boolean" } },
  required: ["needs_options"],
};

const INSTRUCTIONS = [
  "You check trivia questions for a stream chat.",
  "The question will be posted in chat without its answer options.",
  'Reply with JSON {"needs_options": true} if the question cannot be understood or answered without seeing the options,',
  'for example "Which of these is a metal?", "Which is NOT a noble gas?" or "Which one was released first?".',
  'Reply {"needs_options": false} if the question makes sense on its own, for example "Who wrote Hamlet?" or "What is the capital of France?".',
].join(" ");

// True when the model says the question needs its options, false when it
// does not, undefined when there is no usable answer.
// @spec QZ-070, QZ-071, QZ-072
export async function needsChoicesFromModel(
  question: string,
  choices: string[],
  config: LocalAi,
  post: Poster = (url, init) => fetch(url, init) as ReturnType<Poster>,
): Promise<boolean | undefined> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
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
              content: `Question: ${question}\nOptions: ${choices.join(" | ")}`,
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
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), WARM_TIMEOUT_MS);
  try {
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
