import { describe, expect, it, vi } from "vitest";
import { Trivia } from "../src/trivia";

const batch = (
  items: {
    q: string;
    a: string;
    wrong?: string[];
    difficulty?: string;
    category?: string;
    type?: string;
  }[],
) => ({
  response_code: 0,
  results: items.map(({ q, a, wrong, difficulty, category, type }) => ({
    type: type ?? "multiple",
    difficulty: difficulty ?? "easy",
    category: encodeURIComponent(category ?? "Geography"),
    question: encodeURIComponent(q),
    correct_answer: encodeURIComponent(a),
    incorrect_answers: (wrong ?? ["X", "Y", "Z"]).map(encodeURIComponent),
  })),
});

const categories = {
  trivia_categories: [
    { id: 22, name: "Geography" },
    { id: 12, name: "Entertainment: Music" },
  ],
};

function fetcher(responses: Record<string, unknown>) {
  const urls: string[] = [];
  const fn = vi.fn(async (url: string) => {
    urls.push(url);
    const key = Object.keys(responses).find((part) => url.includes(part));
    if (!key) {
      throw new Error("no route");
    }
    return { ok: true, json: async () => responses[key] };
  });
  return { fn, urls };
}

describe("the trivia service", () => {
  // @spec QZ-048
  it("maps difficulty to stars, decodes what it gets and offers the choices", async () => {
    const { fn, urls } = fetcher({
      "api_category.php": categories,
      "api.php": batch([
        { q: "Capital of France?", a: "Paris & more", difficulty: "hard" },
      ]),
    });
    const trivia = new Trivia(fn as never, () => 0);
    await trivia.loadCategories();
    const question = await trivia.question(
      { stars: 3, category: "Geography" },
      new Set(),
    );
    expect(question).toMatchObject({
      question: "Capital of France?",
      answer: "Paris & more",
      stars: 3,
      category: "Geography",
      source: "service",
    });
    expect(question!.choices).toHaveLength(4);
    expect(urls.at(-1)).toContain("difficulty=hard");
    expect(urls.at(-1)).toContain("category=22");
    expect(trivia.categories()).toEqual(["Geography", "Entertainment: Music"]);
  });

  // @spec QZ-080
  it("asks for both kinds of question and gives a true or false one True and False", async () => {
    const { fn, urls } = fetcher({
      "api_category.php": categories,
      "api.php": batch([
        {
          q: "The sky is green.",
          a: "False",
          wrong: ["True"],
          type: "boolean",
        },
      ]),
    });
    const trivia = new Trivia(fn as never, () => 0.99);
    const question = await trivia.question({}, new Set());
    expect(question?.choices).toEqual(["True", "False"]);
    expect(question?.answer).toBe("False");
    expect(urls.at(-1)).not.toContain("type=multiple");
  });

  // @spec QZ-030
  it("skips a question already asked and asks for a fresh batch when the batch runs dry", async () => {
    const { fn, urls } = fetcher({
      "api_category.php": categories,
      "api.php": batch([{ q: "One?", a: "1" }]),
    });
    const trivia = new Trivia(fn as never, () => 0);
    const first = await trivia.question({}, new Set());
    expect(first?.question).toBe("One?");
    const again = await trivia.question({}, new Set([first!.id]));
    expect(again).toBeUndefined();
    expect(
      urls.filter((url) => url.includes("api.php")).length,
    ).toBeGreaterThan(1);
  });

  // @spec QZ-048
  it("asks for one question when fewer match than were asked for", async () => {
    const urls: string[] = [];
    const fn = vi.fn(async (url: string) => {
      urls.push(url);
      if (url.includes("api_category")) {
        return { ok: true, json: async () => categories };
      }
      const amount = new URL(url).searchParams.get("amount");
      return {
        ok: true,
        json: async () =>
          amount === "10"
            ? { response_code: 1, results: [] }
            : batch([{ q: "Only?", a: "1" }]),
      };
    });
    const waits: number[] = [];
    const trivia = new Trivia(
      fn as never,
      () => 0,
      undefined,
      async (ms) => void waits.push(ms),
    );
    expect((await trivia.question({}, new Set()))?.question).toBe("Only?");
    expect(waits).toEqual([5000]);
    expect(urls.filter((url) => url.includes("api.php"))).toHaveLength(2);
  });

  // @spec QZ-049
  it("says nothing and returns nothing when the service cannot be reached", async () => {
    const logs: string[] = [];
    const trivia = new Trivia(
      (async () => {
        throw new Error("offline");
      }) as never,
      () => 0,
      (m) => logs.push(m),
    );
    expect(await trivia.question({}, new Set())).toBeUndefined();
    expect(await trivia.question({}, new Set())).toBeUndefined();
    expect(logs).toHaveLength(1);
  });

  // @spec QZ-050
  it("sends the service nothing but the question filters", async () => {
    const { fn, urls } = fetcher({
      "api_category.php": categories,
      "api.php": batch([{ q: "One?", a: "1" }]),
    });
    const trivia = new Trivia(fn as never, () => 0);
    await trivia.question({ category: "Music" }, new Set());
    for (const url of urls) {
      expect(url).toMatch(
        /^https:\/\/opentdb\.com\/api(_category)?\.php(\?[a-z0-9=&_]*)?$/,
      );
    }
  });
});
