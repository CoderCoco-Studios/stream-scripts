import { describe, expect, it, vi } from "vitest";

import { Quiz } from "../src/engine";
import { DEFAULT_SETTINGS, type Deps, type QuizData } from "../src/model";
import {
  applyChange,
  fromOwnPage,
  isLocal,
  pageData,
  registerPage,
  type PageActions,
  type PageRequest,
  type PageResponse,
} from "../src/page";

const deps = {} as Deps;
function actions(
  data?: Partial<QuizData>,
  options: { canSave?: boolean; deletes?: boolean } = {},
) {
  const quiz = new Quiz(
    {
      settings: structuredClone(DEFAULT_SETTINGS),
      questions: [],
      winners: [],
      ...data,
    },
    deps,
  );
  const calls = { persist: 0, sync: 0, removed: [] as (string | undefined)[] };
  const a: PageActions = {
    quiz,
    persist: () => void (calls.persist += 1),
    canSave: () => options.canSave ?? true,
    syncRewards: async () => void (calls.sync += 1),
    removeReward: async ({ id }) => (
      calls.removed.push(id),
      options.deletes ?? true
    ),
    log: vi.fn(),
  };
  return { a, quiz, calls };
}

const local = (extra: Partial<PageRequest> = {}): PageRequest => ({
  socket: { remoteAddress: "127.0.0.1" },
  headers: { host: "localhost:7472", origin: "http://localhost:7472" },
  ...extra,
});

describe("who may use the page", () => {
  // @spec QZ-052
  it("answers only the streaming machine", () => {
    expect(isLocal(local())).toBe(true);
    expect(isLocal(local({ socket: { remoteAddress: "192.168.1.9" } }))).toBe(
      false,
    );
    expect(isLocal(local({ headers: { host: "example.com" } }))).toBe(false);
    expect(isLocal({ headers: { host: "localhost" } })).toBe(false);
  });

  // @spec QZ-053
  it("accepts a change only from a page it served", () => {
    expect(fromOwnPage(local())).toBe(true);
    expect(
      fromOwnPage(
        local({
          headers: { host: "localhost:7472", origin: "https://evil.example" },
        }),
      ),
    ).toBe(false);
    expect(fromOwnPage(local({ headers: { host: "localhost:7472" } }))).toBe(
      false,
    );
    expect(
      fromOwnPage(
        local({
          headers: {
            host: "localhost:7472",
            referer: "http://localhost:7472/integrations/quiz/",
          },
        }),
      ),
    ).toBe(true);
  });
});

describe("changes", () => {
  // @spec QZ-054
  it("adds, edits and deletes the streamer's own questions", async () => {
    const { a, quiz } = actions();
    const form = {
      question: "Who?",
      answer: "Me",
      extra: "Myself\nI",
      hints: "First hint\nSecond hint",
      category: "Stream",
      stars: "6",
      quote: "on",
    };
    expect(await applyChange("question", form, a)).toBeUndefined();
    const [q] = quiz.data.questions;
    expect(q).toMatchObject({
      stars: 6,
      quote: true,
      extra: ["Myself", "I"],
      hints: ["First hint", "Second hint"],
    });
    expect(
      await applyChange(
        "question",
        {
          ...form,
          id: q.id,
          answer: "You",
          stars: "7",
        },
        a,
      ),
    ).toBeUndefined();
    expect(quiz.data.questions).toHaveLength(1);
    expect(quiz.data.questions[0]).toMatchObject({ answer: "You", stars: 7 });
    await applyChange("question-delete", { id: q.id }, a);
    expect(quiz.data.questions).toHaveLength(0);
  });

  // @spec QZ-057
  it("rejects what is not valid and says why", async () => {
    const { a, quiz } = actions();
    expect(
      await applyChange(
        "question",
        {
          question: "Q",
          answer: "",
          category: "C",
          stars: "1",
        },
        a,
      ),
    ).toMatch(/answer/);
    expect(
      await applyChange(
        "question",
        {
          question: "Q",
          answer: "A",
          category: "C",
          stars: "0",
        },
        a,
      ),
    ).toMatch(/stars/i);
    expect(
      await applyChange(
        "question",
        {
          question: "Q",
          answer: "A",
          category: "C",
          stars: "1.5",
        },
        a,
      ),
    ).toMatch(/stars/i);
    expect(
      await applyChange(
        "settings",
        {
          intervalMinutes: "0",
          roundMinutes: "5",
          hintMinutes: "1",
          ownWeight: "3",
        },
        a,
      ),
    ).toMatch(/Time between/);
    expect(
      await applyChange("reward", { name: "", cost: "5", stars: "1" }, a),
    ).toMatch(/name/);
    expect(quiz.data.questions).toHaveLength(0);
  });

  // @spec QZ-055
  it("saves settings, star worth and the excluded accounts", async () => {
    const { a, quiz } = actions();
    const form = {
      intervalMinutes: "20",
      roundMinutes: "4",
      hintMinutes: "0.5",
      ownWeight: "5",
      worth: "3=2500\n6=9000",
      excluded: "Mod_One, other",
      enabled: "on",
    };
    expect(await applyChange("settings", form, a)).toBeUndefined();
    expect(quiz.data.settings).toMatchObject({
      intervalMinutes: 20,
      roundMinutes: 4,
      hintMinutes: 0.5,
      ownWeight: 5,
      worth: { 3: 2500, 6: 9000 },
      excluded: ["mod_one", "other"],
      enabled: true,
      serviceOn: false,
    });
    expect(
      await applyChange("settings", { ...form, worth: "three=lots" }, a),
    ).toMatch(/stars=points/);
  });

  // @spec QZ-081
  it("saves the guess window, rejects one under 5 seconds, and keeps it when a stale page leaves it out", async () => {
    const { a, quiz } = actions();
    const form = {
      intervalMinutes: "20",
      roundMinutes: "4",
      hintMinutes: "0.5",
      ownWeight: "5",
      worth: "",
      excluded: "",
    };
    expect(quiz.data.settings.guessSeconds).toBe(90);
    expect(
      await applyChange("settings", { ...form, guessSeconds: "45" }, a),
    ).toBeUndefined();
    expect(quiz.data.settings.guessSeconds).toBe(45);
    expect(
      await applyChange("settings", { ...form, guessSeconds: "3" }, a),
    ).toMatch(/Guess window/);
    expect(
      await applyChange("settings", { ...form, guessSeconds: "601" }, a),
    ).toMatch(/Guess window/);
    expect(await applyChange("settings", form, a)).toBeUndefined();
    expect(quiz.data.settings.guessSeconds).toBe(45);
    expect(
      await applyChange("settings", { ...form, guessSeconds: "30" }, a),
    ).toBeUndefined();
    expect(quiz.data.settings).toMatchObject({
      guessSeconds: 30,
      guessChosen: true,
    });
    expect(
      await applyChange("settings", { ...form, guessSeconds: "90" }, a),
    ).toBeUndefined();
    expect(quiz.data.settings.guessChosen).toBeUndefined();
  });

  // @spec QZ-073
  it("saves the local AI check, and keeps it when a stale page leaves it out", async () => {
    const { a, quiz } = actions();
    const form = {
      intervalMinutes: "20",
      roundMinutes: "4",
      hintMinutes: "0.5",
      ownWeight: "5",
      worth: "",
      excluded: "",
      enabled: "on",
    };
    expect(quiz.data.settings.localAi.on).toBe(false);
    expect(
      await applyChange(
        "settings",
        {
          ...form,
          localAiOn: "on",
          localAiModel: " qwen3:0.6b ",
          localAiAddress: "http://localhost:11434",
        },
        a,
      ),
    ).toBeUndefined();
    expect(quiz.data.settings.localAi).toEqual({
      on: true,
      model: "qwen3:0.6b",
      address: "http://localhost:11434",
    });
    expect(await applyChange("settings", form, a)).toBeUndefined();
    expect(quiz.data.settings.localAi.on).toBe(true);
  });

  // @spec QZ-072, QZ-073
  it("rejects a model address that is not the streaming machine, and an empty model name", async () => {
    const { a, quiz } = actions();
    const form = {
      intervalMinutes: "20",
      roundMinutes: "4",
      hintMinutes: "0.5",
      ownWeight: "5",
      worth: "",
      excluded: "",
      localAiOn: "on",
      localAiModel: "qwen3:1.7b",
      localAiAddress: "http://192.168.1.20:11434",
    };
    expect(await applyChange("settings", form, a)).toMatch(/this computer/);
    expect(
      await applyChange(
        "settings",
        {
          ...form,
          localAiAddress: "http://127.0.0.1:11434",
          localAiModel: " ",
        },
        a,
      ),
    ).toMatch(/model/i);
    expect(quiz.data.settings.localAi.on).toBe(false);
  });

  // @spec QZ-073
  it("lets the check be turned off even when its hidden fields are blank", async () => {
    const { a, quiz } = actions();
    quiz.data.settings.localAi = {
      on: true,
      model: "qwen3:0.6b",
      address: "http://localhost:11434",
    };
    const form = {
      intervalMinutes: "20",
      roundMinutes: "4",
      hintMinutes: "0.5",
      ownWeight: "5",
      worth: "",
      excluded: "",
      localAiOn: "",
      localAiModel: "",
      localAiAddress: "http://192.168.1.20:11434",
    };
    expect(await applyChange("settings", form, a)).toBeUndefined();
    expect(quiz.data.settings.localAi).toEqual({
      on: false,
      model: "qwen3:0.6b",
      address: "http://localhost:11434",
    });
  });

  // @spec QZ-072
  it("rejects a cloud model, which would send questions off this computer", async () => {
    const { a, quiz } = actions();
    const form = {
      intervalMinutes: "20",
      roundMinutes: "4",
      hintMinutes: "0.5",
      ownWeight: "5",
      worth: "",
      excluded: "",
      localAiOn: "on",
      localAiModel: "gpt-oss:120b-cloud",
      localAiAddress: "http://127.0.0.1:11434",
    };
    expect(await applyChange("settings", form, a)).toMatch(/cloud/i);
    expect(quiz.data.settings.localAi.on).toBe(false);
  });

  // @spec QZ-055
  it("creates a reward when one is added and deletes it when it is removed", async () => {
    const { a, quiz, calls } = actions();
    await applyChange("reward", { name: "Quiz", cost: "500", stars: "2" }, a);
    expect(quiz.data.settings.rewards).toEqual([
      {
        key: expect.any(String),
        name: "Quiz",
        cost: 500,
        stars: 2,
      },
    ]);
    expect(calls.sync).toBe(1);
    quiz.data.settings.rewards[0].id = "r1";
    await applyChange(
      "reward-delete",
      { key: quiz.data.settings.rewards[0].key },
      a,
    );
    expect(calls.removed).toEqual(["r1"]);
    expect(quiz.data.settings.rewards).toHaveLength(0);
  });

  // @spec QZ-040, QZ-055
  it("keeps a reward when settings are saved from a page that was open before it", async () => {
    const { a, quiz } = actions();
    await applyChange("reward", { name: "Quiz", cost: "500", stars: "2" }, a);
    quiz.data.settings.rewards[0].id = "r1";
    const stale = {
      enabled: "on",
      serviceOn: "on",
      intervalMinutes: "30",
      roundMinutes: "5",
      hintMinutes: "1",
      ownWeight: "3",
      worth: "",
      excluded: "",
    };
    expect(await applyChange("settings", stale, a)).toBeUndefined();
    expect(quiz.data.settings.rewards).toEqual([
      {
        key: expect.any(String),
        id: "r1",
        name: "Quiz",
        cost: 500,
        stars: 2,
      },
    ]);
    expect(quiz.data.settings.intervalMinutes).toBe(30);
  });

  // @spec QZ-042
  it("removes a reward by its key, never by where it was on a stale page", async () => {
    const rewards = ["A", "B", "C"].map((name) => ({
      key: `k${name}`,
      name,
      cost: 1,
      stars: 1,
    }));
    const { a, quiz } = actions({
      settings: { ...structuredClone(DEFAULT_SETTINGS), rewards },
    });
    await applyChange("reward-delete", { key: "kA" }, a);
    expect(await applyChange("reward-delete", { key: "kA" }, a)).toMatch(
      /not there/,
    );
    expect(await applyChange("reward-delete", {}, a)).toMatch(/not there/);
    await applyChange("reward-delete", { key: "kB" }, a);
    expect(quiz.data.settings.rewards.map(({ name }) => name)).toEqual(["C"]);
  });

  // @spec QZ-042
  it("removes the right rewards when two removals overlap", async () => {
    const rewards = ["A", "B", "C"].map((name) => ({
      key: `k${name}`,
      id: `id${name}`,
      name,
      cost: 1,
      stars: 1,
    }));
    const { a, quiz } = actions({
      settings: { ...structuredClone(DEFAULT_SETTINGS), rewards },
    });
    const releases: (() => void)[] = [];
    a.removeReward = ({ id }) =>
      new Promise((resolve) => releases.push(() => resolve(id !== undefined)));
    const first = applyChange("reward-delete", { key: "kA" }, a);
    const second = applyChange("reward-delete", { key: "kB" }, a);
    releases[0]();
    await first;
    releases[1]();
    await second;
    expect(quiz.data.settings.rewards.map(({ name }) => name)).toEqual(["C"]);
  });

  // @spec QZ-042, QZ-046
  it("keeps a reward when Twitch does not delete it, so the removal can be tried again", async () => {
    const rewards = [
      {
        key: "k1",
        id: "r1",
        name: "A",
        cost: 1,
        stars: 1,
      },
    ];
    const { a, quiz } = actions(
      { settings: { ...structuredClone(DEFAULT_SETTINGS), rewards } },
      { deletes: false },
    );
    expect(await applyChange("reward-delete", { key: "k1" }, a)).toMatch(
      /kept/,
    );
    expect(quiz.data.settings.rewards).toHaveLength(1);
  });

  // @spec QZ-004, QZ-057
  it("refuses every change, with a reason, when the file could not be read", async () => {
    const { a, quiz } = actions(undefined, { canSave: false });
    expect(
      await applyChange(
        "question",
        {
          question: "Q",
          answer: "A",
          category: "C",
          stars: "1",
        },
        a,
      ),
    ).toMatch(/quiz\.json/);
    expect(quiz.data.questions).toHaveLength(0);
  });

  // @spec QZ-057
  it("rejects an answer that is only punctuation, which no one could type, and a worth that rounds to nothing", async () => {
    const { a } = actions();
    expect(
      await applyChange(
        "question",
        {
          question: "Q",
          answer: "!?",
          category: "C",
          stars: "1",
        },
        a,
      ),
    ).toMatch(/letter or digit/);
    const base = {
      intervalMinutes: "20",
      roundMinutes: "4",
      hintMinutes: "1",
      ownWeight: "3",
    };
    expect(
      await applyChange("settings", { ...base, worth: "3=0.1" }, a),
    ).toMatch(/stars=points/);
    expect(
      await applyChange("settings", { ...base, worth: "3=Infinity" }, a),
    ).toMatch(/stars=points/);
  });

  // @spec QZ-054
  it("keeps the question an open round was asked with when it is edited", async () => {
    const original = {
      id: "q1",
      question: "Q",
      answer: "Old",
      extra: [],
      hints: [],
      category: "C",
      stars: 1,
      quote: false,
      source: "own" as const,
    };
    const { a, quiz } = actions({ questions: [original] });
    await applyChange(
      "question",
      {
        id: "q1",
        question: "Q",
        answer: "New",
        category: "C",
        stars: "5",
      },
      a,
    );
    expect(original.answer).toBe("Old");
    expect(quiz.data.questions[0]).toMatchObject({ answer: "New", stars: 5 });
  });
});

describe("the page", () => {
  // @spec QZ-056, QZ-058
  it("gives the streamer the open round and the last winners, without IDs", () => {
    const { quiz } = actions({
      winners: [
        {
          user: "bob",
          points: 1500,
          stars: 2,
          at: "2026-07-15T12:00:00Z",
        },
      ],
    });
    const data = pageData(quiz);
    expect(data.open).toBeNull();
    expect(data.winners).toEqual([{ user: "bob", points: 1500, stars: 2 }]);
    expect(JSON.stringify(data)).not.toMatch(/user[_ ]?id|"at"/i);
  });

  // @spec QZ-054, QZ-055
  it("gives the streamer's questions and settings", () => {
    const { quiz } = actions({
      questions: [
        {
          id: "1",
          question: "Q",
          answer: "A",
          extra: ["B"],
          hints: [],
          category: "C",
          stars: 2,
          quote: false,
          source: "own",
          lastAsked: "2026-07-01T00:00:00Z",
        },
      ],
    });
    const data = pageData(quiz);
    expect(data.questions).toEqual([
      {
        id: "1",
        question: "Q",
        answer: "A",
        extra: ["B"],
        hints: [],
        category: "C",
        stars: 2,
        quote: false,
      },
    ]);
    expect(data.settings).toMatchObject({
      enabled: true,
      intervalMinutes: 40,
      rewards: [],
    });
  });

  // @spec QZ-051, QZ-052, QZ-053, WUI-008, WUI-010, WUI-011, WUI-017, WUI-026
  it("registers its routes, refusing other machines and other origins", async () => {
    const { a } = actions();
    const routes = new Map<
      string,
      (request: PageRequest, response: PageResponse) => unknown
    >();
    registerPage(
      {
        httpServer: {
          registerCustomRoute: (prefix, route, method, callback) => (
            routes.set(`${method} ${prefix}/${route}`, callback),
            true
          ),
        },
      },
      a,
    );
    for (const route of ["GET quiz/", "GET quiz/data", "POST quiz/settings"]) {
      expect([...routes.keys()]).toContain(route);
    }
    // The application serves the quiz's files; the quiz script serves only data and changes.
    expect([...routes.keys()]).not.toContain("GET quiz/app.js");
    expect([...routes.keys()]).not.toContain("GET quiz/app.css");
    const result = () => {
      const out: {
        status?: number;
        headers?: Record<string, string>;
        body?: string;
      } = {};
      const response: PageResponse = {
        status: (code) => ((out.status = code), response),
        set: (headers) => ((out.headers = headers), response),
        send: (body) => void (out.body = body),
      };
      return { out, response };
    };
    const refused = result();
    await routes.get("GET quiz/data")!(
      { ...local(), socket: { remoteAddress: "10.0.0.5" } },
      refused.response,
    );
    expect(refused.out.status).toBe(403);
    const crossSite = result();
    await routes.get("POST quiz/question-delete")!(
      {
        ...local({
          headers: { host: "localhost:7472", origin: "https://evil.example" },
        }),
        body: { id: "x" },
      },
      crossSite.response,
    );
    expect(crossSite.out.status).toBe(403);
    const fine = result();
    await routes.get("POST quiz/question-delete")!(
      { ...local(), body: { id: "x" } },
      fine.response,
    );
    expect(fine.out.status).toBe(200);
    expect(JSON.parse(fine.out.body!).questions).toEqual([]);
    const invalid = result();
    await routes.get("POST quiz/question")!(
      {
        ...local(),
        body: {
          question: "Q",
          answer: "",
          category: "C",
          stars: "1",
        },
      },
      invalid.response,
    );
    expect(invalid.out.status).toBe(400);
    expect(JSON.parse(invalid.out.body!).error).toMatch(/answer/);
    // @spec WUI-026
    const moved = result();
    await routes.get("GET quiz/")!(local(), moved.response);
    expect(moved.out.status).toBe(302);
    expect(moved.out.headers?.Location).toBe(
      "/integrations/stream-scripts/quiz",
    );
    expect(moved.out.body ?? "").not.toMatch(/<script|<style/i);
    const refusedMove = result();
    await routes.get("GET quiz/")!(
      { ...local(), socket: { remoteAddress: "10.0.0.5" } },
      refusedMove.response,
    );
    expect(refusedMove.out.status).toBe(403);
    expect(refusedMove.out.headers?.Location).toBeUndefined();
    const policy = fine.out.headers?.["Content-Security-Policy"] ?? "";
    expect(policy).toContain("script-src 'self'");
    expect(policy).not.toMatch(/unsafe|https?:/);
  });
});
