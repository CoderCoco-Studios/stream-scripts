// Questions from the Open Trivia Database, a free service that needs no key.
import { randomUUID } from "node:crypto";
import type { Question } from "./choose";

const API = "https://opentdb.com/api.php";
const CATEGORIES = "https://opentdb.com/api_category.php";
const DIFFICULTY: Record<number, string> = {
  1: "easy",
  2: "medium",
  3: "hard",
};
const STARS: Record<string, number> = { easy: 1, medium: 2, hard: 3 };
const TIMEOUT_MS = 8 * 1000;
const RETRY_AFTER_MS = 5 * 1000;

type Fetcher = (
  url: string,
  init?: { signal?: AbortSignal },
) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

interface Raw {
  difficulty: string;
  category: string;
  type?: string;
  question: string;
  correct_answer: string;
  incorrect_answers: string[];
}

const decode = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

export class Trivia {
  private ids = new Map<string, number>();
  private names: string[] = [];
  private batches = new Map<string, Question[]>();
  private reported = false;

  constructor(
    private readonly get: Fetcher = (url, init) =>
      fetch(url, init) as ReturnType<Fetcher>,
    private readonly random: () => number = Math.random,
    private readonly log: (message: string) => void = () => undefined,
    // The service allows one request every 5 seconds.
    private readonly wait: (ms: number) => Promise<void> = (ms) =>
      new Promise((resolve) => setTimeout(resolve, ms)),
  ) {}

  private async json(url: string): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const response = await this.get(url, { signal: controller.signal });
      if (!response.ok) {
        throw new Error("the service did not answer well");
      }
      return await response.json();
    } finally {
      clearTimeout(timer);
    }
  }

  // @spec QZ-049
  private fail(error: unknown): void {
    if (this.reported) {
      return;
    }
    this.reported = true;
    this.log(
      `the trivia service could not be used (${error instanceof Error ? error.message : "unknown fault"}); own questions only.`,
    );
  }

  categories(): string[] {
    return this.names;
  }

  async loadCategories(): Promise<void> {
    if (this.names.length) {
      return;
    }
    try {
      const found = (await this.json(CATEGORIES)) as {
        trivia_categories?: { id: number; name: string }[];
      };
      for (const { id, name } of found.trivia_categories ?? []) {
        this.ids.set(name, id);
      }
      this.names = [...this.ids.keys()];
    } catch (error) {
      this.fail(error);
    }
  }

  // @spec QZ-030, QZ-048, QZ-050
  async question(
    wanted: { stars?: number; category?: string },
    asked: Set<string>,
  ): Promise<Question | undefined> {
    await this.loadCategories();
    const category =
      wanted.category && this.ids.has(wanted.category)
        ? wanted.category
        : undefined;
    const difficulty =
      wanted.stars === undefined ? undefined : DIFFICULTY[wanted.stars];
    const key = `${category ?? ""}|${difficulty ?? ""}`;
    const fresh = () =>
      (this.batches.get(key) ?? []).find((question) => !asked.has(question.id));
    let found = fresh();
    if (!found) {
      try {
        const query = new URLSearchParams({
          amount: "10",
          encode: "url3986",
        });
        if (category) {
          query.set("category", String(this.ids.get(category)));
        }
        if (difficulty) {
          query.set("difficulty", difficulty);
        }
        let body = (await this.json(`${API}?${query}`)) as {
          response_code?: number;
          results?: Raw[];
        };
        // Code 1: fewer questions match than were asked for. Ask for one.
        if (body.response_code === 1 && query.get("amount") !== "1") {
          await this.wait(RETRY_AFTER_MS);
          query.set("amount", "1");
          body = (await this.json(`${API}?${query}`)) as {
            response_code?: number;
            results?: Raw[];
          };
        }
        this.batches.set(
          key,
          (body.results ?? []).map((raw) => this.fromRaw(raw)),
        );
        found = fresh();
      } catch (error) {
        this.fail(error);
      }
    }
    if (found) {
      this.batches.set(
        key,
        (this.batches.get(key) ?? []).filter((question) => question !== found),
      );
    }
    return found;
  }

  private fromRaw(raw: Raw): Question {
    const answer = decode(raw.correct_answer);
    const choices = [answer, ...raw.incorrect_answers.map(decode)];
    if (raw.type === "boolean") {
      // True or false questions always read the same way round.
      choices.sort((a, b) => (a === "True" ? -1 : b === "True" ? 1 : 0));
    } else {
      for (let i = choices.length - 1; i > 0; i -= 1) {
        const j = Math.floor(this.random() * (i + 1));
        [choices[i], choices[j]] = [choices[j], choices[i]];
      }
    }
    const question = decode(raw.question);
    return {
      id: `svc:${question}`,
      question,
      answer,
      extra: [],
      hints: [],
      category: decode(raw.category),
      stars: STARS[raw.difficulty] ?? 1,
      quote: false,
      source: "service",
      choices,
    };
  }
}

export const newId = (): string => randomUUID();
