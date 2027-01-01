// A round, from start to finish, with Firebot replaced by a stand-in.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Question } from "../src/choose";
import { Quiz } from "../src/engine";
import { DEFAULT_LOCAL_AI } from "../src/localai";
import { DEFAULT_SETTINGS, type Deps, type QuizData } from "../src/model";

const own = (
  id: string,
  answer: string,
  extra: Partial<Question> = {},
): Question => ({
  id,
  question: `Question ${id}?`,
  answer,
  extra: [],
  hints: [],
  category: "Music",
  stars: 2,
  quote: false,
  source: "own",
  ...extra,
});

interface Rig {
  quiz: Quiz;
  said: string[];
  awards: { user: string; points: number; data: Record<string, unknown> }[];
  paused: boolean[];
  saved: QuizData[];
  deps: Deps;
  barred: Set<string>;
  notes: string[];
  loaded: { count: number };
  live: { on: boolean };
  ready: { on: boolean };
  service: Question[];
}

function rig(
  questions: Question[],
  settings: Partial<QuizData["settings"]> = {},
  awardOk = true,
): Rig {
  const said: string[] = [];
  const awards: Rig["awards"] = [];
  const paused: boolean[] = [];
  const saved: QuizData[] = [];
  const barred = new Set<string>();
  const notes: string[] = [];
  const loaded = { count: 0 };
  const live = { on: true };
  const ready = { on: true };
  const service: Question[] = [];
  const deps: Deps = {
    now: () => Date.now(),
    random: () => 0.1,
    say: (message) => said.push(message),
    log: () => undefined,
    note: (message) => notes.push(message),
    loadCategories: async () => {
      loaded.count += 1;
    },
    ready: () => ready.on,
    award: (winner, points, data) => {
      awards.push({ user: winner.user, points, data });
      return awardOk;
    },
    setRewardsPaused: (value) => paused.push(value),
    serviceQuestion: async (_wanted, asked) =>
      service.find((question) => !asked.has(question.id)),
    serviceCategories: () => ["Science"],
    isLive: async () => live.on,
    isBarred: async ({ username }) => barred.has(username),
    save: (data) => saved.push(structuredClone(data)),
  };
  const data: QuizData = {
    settings: {
      ...DEFAULT_SETTINGS,
      serviceOn: false,
      ...settings,
      rewards: settings.rewards ?? [
        {
          key: "k1",
          id: "r1",
          name: "Quiz",
          cost: 500,
          stars: 2,
        },
      ],
    },
    questions,
    winners: [],
  };
  const quiz = new Quiz(data, deps);
  return {
    quiz,
    said,
    awards,
    paused,
    saved,
    deps,
    barred,
    notes,
    loaded,
    live,
    ready,
    service,
  };
}

const chat = (username: string, text: string) => ({
  userId: `id-${username}`,
  username,
  display: username,
  text,
});
const MINUTE = 60 * 1000;

// Chat is lively until the round is due.
async function toNextRound(r: Rig) {
  await vi.advanceTimersByTimeAsync(39 * MINUTE);
  r.quiz.onChat(chat("alice", "hi"));
  await vi.advanceTimersByTimeAsync(MINUTE + 10_000);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-07-15T12:00:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("timed rounds", () => {
  // @spec QZ-005, QZ-008
  it("starts a round every 40 minutes while live, and posts the question", async () => {
    const r = rig([own("a", "Beatles")]);
    await r.quiz.start();
    r.quiz.onChat(chat("alice", "hello"));
    await vi.advanceTimersByTimeAsync(39 * MINUTE);
    expect(r.said).toHaveLength(0);
    r.quiz.onChat(chat("alice", "still here"));
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    expect(r.said[0]).toContain("Question a?");
    expect(r.said[0]).toContain("Music");
    expect(r.said[0]).toContain("★★");
    r.quiz.stop();
  });

  // @spec QZ-074
  it("asks the model to load about two minutes before a round, once", async () => {
    const r = rig([own("a", "Beatles")], {
      localAi: { ...DEFAULT_LOCAL_AI, on: true },
    });
    let warmed = 0;
    r.deps.warmModel = async () => {
      warmed += 1;
    };
    await r.quiz.start();
    r.quiz.onChat(chat("alice", "hello"));
    await vi.advanceTimersByTimeAsync(37 * MINUTE);
    expect(warmed).toBe(0);
    r.quiz.onChat(chat("alice", "still here"));
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    expect(warmed).toBe(1);
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(warmed).toBe(1);
    r.quiz.stop();
  });

  // @spec QZ-074
  it("does not warm the model when the check is off, or when warming fails", async () => {
    const off = rig([own("a", "Beatles")]);
    let warmed = 0;
    off.deps.warmModel = async () => {
      warmed += 1;
    };
    await off.quiz.start();
    off.quiz.onChat(chat("alice", "hi"));
    await vi.advanceTimersByTimeAsync(41 * MINUTE);
    off.quiz.stop();
    expect(warmed).toBe(0);
    const failing = rig([own("a", "Beatles")], {
      localAi: { ...DEFAULT_LOCAL_AI, on: true },
    });
    failing.deps.warmModel = async () => {
      throw new Error("boom");
    };
    await failing.quiz.start();
    failing.quiz.onChat(chat("alice", "hi"));
    await vi.advanceTimersByTimeAsync(39 * MINUTE);
    failing.quiz.onChat(chat("alice", "hi"));
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    expect(failing.said[0]).toContain("Question a?");
    failing.quiz.stop();
  });

  // @spec QZ-006
  it("waits when nobody chatted in the last 5 minutes", async () => {
    const r = rig([own("a", "Beatles")]);
    await r.quiz.start();
    await vi.advanceTimersByTimeAsync(41 * MINUTE);
    expect(r.said).toHaveLength(0);
    r.quiz.onChat(chat("alice", "hi"));
    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    expect(r.said[0]).toContain("Question a?");
    r.quiz.stop();
  });

  // @spec QZ-009
  it("starts no timed round when the stream is not live", async () => {
    const r = rig([own("a", "Beatles")]);
    r.live.on = false;
    await r.quiz.start();
    r.quiz.onChat(chat("alice", "hi"));
    await vi.advanceTimersByTimeAsync(45 * MINUTE);
    expect(r.said).toHaveLength(0);
    r.quiz.stop();
  });

  // @spec QZ-005
  it("starts nothing when the quiz is off", async () => {
    const r = rig([own("a", "Beatles")], { enabled: false });
    await r.quiz.start();
    r.quiz.onChat(chat("alice", "hi"));
    await vi.advanceTimersByTimeAsync(45 * MINUTE);
    expect(r.said).toHaveLength(0);
    r.quiz.stop();
  });
});

describe("a round", () => {
  async function open(r: Rig) {
    await r.quiz.start();
    await toNextRound(r);
  }

  // @spec QZ-010, QZ-011, QZ-012, QZ-014
  it("gives phrase hints, then letters, and reveals the answer at 5 minutes", async () => {
    const r = rig([
      own("a", "Beatles", { hints: ["Four lads", "From Liverpool"] }),
    ]);
    await open(r);
    r.said.length = 0;
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(r.said.at(-1)).toContain("Four lads");
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(r.said.at(-1)).toContain("From Liverpool");
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(r.said.at(-1)).toMatch(/_/);
    expect(r.said.at(-1)).not.toContain("Beatles");
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    expect(r.said.at(-1)).toContain("Beatles");
    expect(r.said.at(-1)).toMatch(/time/i);
    r.quiz.stop();
  });

  // @spec QZ-008, QZ-060
  it("holds options back until the last hint, which has no letters", async () => {
    const q = own("a", "Beatles", {
      source: "service",
      choices: ["Beatles", "Stones", "Kinks", "Who"],
    });
    const r = rig([q]);
    await open(r);
    expect(r.said.join("\n")).not.toContain("Stones");
    r.said.length = 0;
    await vi.advanceTimersByTimeAsync(3 * MINUTE);
    expect(r.said).toHaveLength(3);
    expect(r.said.join("\n")).not.toContain("Stones");
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(r.said.at(-1)).toContain("Beatles / Stones / Kinks / Who");
    expect(r.said.at(-1)).not.toMatch(/_/);
    r.quiz.stop();
  });

  // @spec QZ-060
  it("posts the options after the question when the round has no hint", async () => {
    const q = own("a", "Beatles", {
      source: "service",
      choices: ["Beatles", "Stones"],
    });
    const r = rig([q], { hintMinutes: 5, roundMinutes: 5 });
    await open(r);
    expect(r.said).toHaveLength(2);
    expect(r.said[0]).toContain("Question a?");
    expect(r.said[0]).not.toContain("Stones");
    expect(r.said[1]).toContain("Beatles / Stones");
    r.quiz.stop();
  });

  // @spec QZ-061
  it("posts the options with a question that needs them, and not again in a hint", async () => {
    const q = own("a", "Beatles", {
      source: "service",
      question: "Which band is NOT from England?",
      choices: ["Beatles", "Stones", "Kinks", "Who"],
    });
    const r = rig([q]);
    await open(r);
    expect(r.said).toHaveLength(2);
    expect(r.said[1]).toContain("Beatles / Stones / Kinks / Who");
    r.said.length = 0;
    await vi.advanceTimersByTimeAsync(4 * MINUTE);
    expect(r.said.join("\n")).not.toContain("Stones");
    r.quiz.stop();
  });

  describe("one-guess rounds", () => {
    const pick = (extra: Partial<Question> = {}) =>
      own("a", "Beatles", {
        source: "service",
        question: "Which band is NOT from the US?",
        stars: 2,
        choices: ["Beatles", "Stones", "Kinks", "Who"],
        ...extra,
      });
    const tf = () =>
      own("t", "False", {
        source: "service",
        question: "The sky is green.",
        stars: 1,
        choices: ["True", "False"],
      });
    const SECOND = 1000;
    const WINDOW = DEFAULT_SETTINGS.guessSeconds * SECOND;
    // The round starts at the very moment of the test's clock, so seconds count from zero.
    async function begin(r: Rig) {
      await r.quiz.start();
      await vi.advanceTimersByTimeAsync(39 * MINUTE);
      r.quiz.onChat(chat("alice", "hi"));
      await vi.advanceTimersByTimeAsync(MINUTE);
    }

    // @spec QZ-075, QZ-076
    it("runs a true or false question with its options and no hints", async () => {
      const r = rig([tf()]);
      await begin(r);
      expect(r.said).toHaveLength(2);
      expect(r.said[1]).toContain("True / False");
      r.said.length = 0;
      await vi.advanceTimersByTimeAsync(WINDOW - 10 * SECOND);
      expect(r.said).toEqual([]);
      r.quiz.stop();
    });

    // @spec QZ-076
    it("says how long answers are accepted", async () => {
      const a = rig([tf()]);
      await begin(a);
      expect(a.said[1]).toBe(
        "Options: True / False. One guess each, answers open for 90 seconds.",
      );
      a.quiz.stop();
      const b = rig([tf()], { guessSeconds: 45 });
      await begin(b);
      expect(b.said[1]).toContain("answers open for 45 seconds");
      b.quiz.stop();
    });

    // @spec QZ-075
    it("runs a multiple-choice question whose options came with it, and leaves a hinted one an open race", async () => {
      const a = rig([pick()]);
      await begin(a);
      a.quiz.onChat(chat("amy", "Beatles"));
      await vi.advanceTimersByTimeAsync(5 * SECOND);
      expect(a.awards).toEqual([]);
      a.quiz.stop();
      const b = rig([pick({ question: "Which band is from Liverpool?" })]);
      await begin(b);
      b.quiz.onChat(chat("amy", "Beatles"));
      await vi.advanceTimersByTimeAsync(0);
      expect(b.awards).toHaveLength(1);
      b.quiz.stop();
    });

    // @spec QZ-076, QZ-077
    it("counts only a viewer's first message that is an option, and waits out the whole window", async () => {
      const r = rig([pick()]);
      await begin(r);
      r.quiz.onChat(chat("amy", "lol what"));
      await vi.advanceTimersByTimeAsync(2 * SECOND);
      r.quiz.onChat(chat("amy", "the stones!"));
      r.quiz.onChat(chat("amy", "Beatles"));
      r.quiz.onChat(chat("bob", "Beatles"));
      await vi.advanceTimersByTimeAsync(10 * SECOND);
      expect(r.awards).toEqual([]);
      expect(r.said).toHaveLength(2);
      await vi.advanceTimersByTimeAsync(WINDOW - 10 * SECOND);
      expect(r.awards.map(({ user }) => user)).toEqual(["bob"]);
      r.quiz.stop();
    });

    // @spec QZ-077
    it("ignores a guess that arrives after the window", async () => {
      const r = rig([pick()]);
      await begin(r);
      await vi.advanceTimersByTimeAsync(WINDOW + 1);
      r.quiz.onChat(chat("amy", "Beatles"));
      await vi.advanceTimersByTimeAsync(0);
      expect(r.awards).toEqual([]);
      r.quiz.stop();
    });

    // @spec QZ-077
    it("uses the window the streamer set", async () => {
      const r = rig([pick()], { guessSeconds: 10 });
      await begin(r);
      r.quiz.onChat(chat("amy", "Beatles"));
      await vi.advanceTimersByTimeAsync(9 * SECOND);
      expect(r.awards).toEqual([]);
      await vi.advanceTimersByTimeAsync(2 * SECOND);
      expect(r.awards).toHaveLength(1);
      r.quiz.stop();
    });

    // @spec QZ-078
    it("pays a correct guess that arrives in the last instant while another check is pending", async () => {
      const r = rig([pick()]);
      await begin(r);
      let release: () => void = () => undefined;
      const slow = new Promise<void>((resolve) => (release = resolve));
      r.deps.isBarred = async ({ username }) => {
        if (username === "amy") {
          await slow;
        }
        return false;
      };
      r.quiz.onChat(chat("amy", "Beatles"));
      await vi.advanceTimersByTimeAsync(WINDOW);
      r.quiz.onChat(chat("bob", "Beatles"));
      release();
      await vi.advanceTimersByTimeAsync(0);
      expect(r.awards.map(({ user }) => user).sort()).toEqual(["amy", "bob"]);
      r.quiz.stop();
    });

    // @spec QZ-077
    it("keeps an oversized saved window within the limit", async () => {
      const r = rig([pick()], { guessSeconds: 99_999_999 });
      await begin(r);
      r.quiz.onChat(chat("amy", "Beatles"));
      await vi.advanceTimersByTimeAsync(601 * SECOND);
      expect(r.awards).toHaveLength(1);
      r.quiz.stop();
    });

    // @spec QZ-078
    it("pays everyone right, scaled by when they guessed, and records each", async () => {
      const r = rig([pick()]);
      await begin(r);
      r.quiz.onChat(chat("amy", "beatles"));
      await vi.advanceTimersByTimeAsync(WINDOW / 2);
      r.quiz.onChat(chat("bob", "The Beatles"));
      r.quiz.onChat(chat("cy", "Stones"));
      await vi.advanceTimersByTimeAsync(WINDOW - 10 * SECOND);
      expect(r.awards.map(({ user, points }) => [user, points])).toEqual([
        ["amy", 2000],
        ["bob", 1500],
      ]);
      expect(r.awards[1].data).toMatchObject({
        type: "quiz",
        stars: 2,
        source: "service",
        seconds: 45,
      });
      expect(r.said.at(-1)).toContain("Beatles");
      expect(r.said.at(-1)).toContain("amy");
      expect(r.said.at(-1)).toContain("bob");
      expect(r.said.at(-1)).not.toContain("cy");
      expect(r.paused.at(-1)).toBe(false);
      expect(r.quiz.data.winners.map(({ user }) => user)).toEqual([
        "amy",
        "bob",
      ]);
      r.quiz.stop();
    });

    // @spec QZ-078, QZ-018
    it("pays no barred account", async () => {
      const r = rig([pick()]);
      r.barred.add("botty");
      await begin(r);
      r.quiz.onChat(chat("botty", "Beatles"));
      r.quiz.onChat(chat("amy", "Beatles"));
      await vi.advanceTimersByTimeAsync(WINDOW + SECOND);
      expect(r.awards.map(({ user }) => user)).toEqual(["amy"]);
      r.quiz.stop();
    });

    // @spec QZ-078
    it("fits a long list of winners in one chat message", async () => {
      const r = rig([pick()]);
      await begin(r);
      for (let i = 0; i < 60; i += 1) {
        r.quiz.onChat(chat(`viewer_with_a_long_name_${i}`, "Beatles"));
      }
      await vi.advanceTimersByTimeAsync(WINDOW + SECOND);
      expect(r.awards).toHaveLength(60);
      expect(r.said.at(-1)!.length).toBeLessThanOrEqual(500);
      expect(r.said.at(-1)).toContain("and more");
      r.quiz.stop();
    });

    // @spec QZ-078
    it("still announces the result when the points cannot be recorded", async () => {
      const r = rig([pick()], {}, false);
      await begin(r);
      r.quiz.onChat(chat("amy", "Beatles"));
      await vi.advanceTimersByTimeAsync(WINDOW + SECOND);
      expect(r.said.at(-1)).toContain("amy");
      r.quiz.stop();
    });

    // @spec QZ-079
    it("posts the answer when nobody got it", async () => {
      const r = rig([pick()]);
      await begin(r);
      r.quiz.onChat(chat("amy", "Stones"));
      await vi.advanceTimersByTimeAsync(WINDOW + SECOND);
      expect(r.awards).toEqual([]);
      expect(r.said.at(-1)).toMatch(/nobody/i);
      expect(r.said.at(-1)).toContain("Beatles");
      expect(r.paused.at(-1)).toBe(false);
      r.quiz.stop();
    });

    // @spec QZ-077
    it("starts the next waiting redemption when the window closes", async () => {
      const r = rig([pick(), own("b", "Paris")]);
      await begin(r);
      await r.quiz.onRedemption({
        userId: "id-x",
        username: "x",
        display: "x",
        text: "Music",
        rewardId: "r1",
      });
      expect(r.said.join("\n")).toMatch(/waiting/);
      await vi.advanceTimersByTimeAsync(WINDOW + SECOND);
      expect(r.said.join("\n")).toContain("Question b?");
      r.quiz.stop();
    });
  });

  // @spec QZ-070
  it("posts the options with a question the model says needs them", async () => {
    const q = own("a", "Gold", {
      source: "service",
      question: "Which one is a metal?",
      choices: ["Gold", "Water", "Air", "Wood"],
    });
    const r = rig([q], { localAi: { ...DEFAULT_LOCAL_AI, on: true } });
    const asked: string[] = [];
    r.deps.needsChoices = async (question) => {
      asked.push(question.question);
      return true;
    };
    await open(r);
    expect(asked).toEqual(["Which one is a metal?"]);
    expect(r.said).toHaveLength(2);
    expect(r.said[1]).toContain("Gold / Water / Air / Wood");
    r.said.length = 0;
    await vi.advanceTimersByTimeAsync(4 * MINUTE);
    expect(r.said.join("\n")).not.toContain("Water");
    r.quiz.stop();
  });

  // @spec QZ-070
  it("holds the options back when the model says the question stands alone", async () => {
    const q = own("a", "Gold", {
      source: "service",
      choices: ["Gold", "Water"],
    });
    const r = rig([q], { localAi: { ...DEFAULT_LOCAL_AI, on: true } });
    r.deps.needsChoices = async () => false;
    await open(r);
    expect(r.said).toHaveLength(1);
    expect(r.said.join("\n")).not.toContain("Water");
    r.quiz.stop();
  });

  // @spec QZ-071
  it("opens the round as usual when the model gives no verdict", async () => {
    const q = own("a", "Gold", {
      source: "service",
      choices: ["Gold", "Water"],
    });
    const r = rig([q], { localAi: { ...DEFAULT_LOCAL_AI, on: true } });
    r.deps.needsChoices = async () => undefined;
    await open(r);
    expect(r.said).toHaveLength(1);
    r.quiz.stop();
  });

  // @spec QZ-071
  it("writes no log line for a missing verdict, leaving that to the model's own once-only report", async () => {
    const q = own("a", "Gold", {
      source: "service",
      choices: ["Gold", "Water"],
    });
    const r = rig([q], { localAi: { ...DEFAULT_LOCAL_AI, on: true } });
    r.deps.needsChoices = async () => undefined;
    await open(r);
    expect(r.notes.filter((note) => note.includes("local AI"))).toEqual([]);
    r.quiz.stop();
  });

  // @spec QZ-071
  it("opens the round as usual when asking the model throws", async () => {
    const q = own("a", "Gold", {
      source: "service",
      choices: ["Gold", "Water"],
    });
    const r = rig([q], { localAi: { ...DEFAULT_LOCAL_AI, on: true } });
    r.deps.needsChoices = async () => {
      throw new Error("boom");
    };
    await open(r);
    expect(r.said).toHaveLength(1);
    expect(r.said[0]).toContain("Question a?");
    r.quiz.stop();
  });

  // @spec QZ-070, QZ-073
  it("does not ask the model when the check is off, there are no options, or the wording already needs them", async () => {
    const asked: string[] = [];
    const record = async (question: Question) => {
      asked.push(question.id);
      return true;
    };
    const choices = ["Gold", "Water"];
    const off = rig([own("a", "Gold", { source: "service", choices })]);
    off.deps.needsChoices = record;
    await open(off);
    off.quiz.stop();
    const none = rig([own("b", "Gold", { source: "service" })], {
      localAi: { ...DEFAULT_LOCAL_AI, on: true },
    });
    none.deps.needsChoices = record;
    await open(none);
    none.quiz.stop();
    const worded = rig(
      [
        own("c", "Gold", {
          source: "service",
          question: "Which of these is a metal?",
          choices,
        }),
      ],
      { localAi: { ...DEFAULT_LOCAL_AI, on: true } },
    );
    worded.deps.needsChoices = record;
    await open(worded);
    worded.quiz.stop();
    expect(asked).toEqual([]);
    expect(worded.said[1]).toContain("Gold / Water");
  });

  // @spec QZ-020, QZ-023, QZ-024
  it("closes on the first correct answer and records the points", async () => {
    const r = rig([own("a", "Beatles", { stars: 3 })]);
    await open(r);
    await vi.advanceTimersByTimeAsync(30_000);
    r.quiz.onChat(chat("bob", "the beatles"));
    await vi.advanceTimersByTimeAsync(1000);
    r.quiz.onChat(chat("carol", "Beatles"));
    await vi.advanceTimersByTimeAsync(5000);
    expect(r.awards).toHaveLength(1);
    expect(r.awards[0]).toMatchObject({ user: "bob", points: 3000 });
    expect(r.awards[0].data).toMatchObject({
      type: "quiz",
      stars: 3,
      category: "Music",
      source: "own",
    });
    expect(r.said.at(-1)).toContain("bob");
    expect(r.said.at(-1)).toContain("3000");
    expect(r.paused.at(-1)).toBe(false);
    r.quiz.stop();
  });

  // @spec QZ-023
  it("pays less for a late answer", async () => {
    const r = rig([own("a", "Beatles", { stars: 2 })]);
    await open(r);
    await vi.advanceTimersByTimeAsync(3 * MINUTE);
    r.quiz.onChat(chat("bob", "beatles"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(r.awards[0].points).toBeGreaterThan(1400);
    expect(r.awards[0].points).toBeLessThan(1500);
    r.quiz.stop();
  });

  // @spec QZ-025
  it("announces the win even when the points could not be saved", async () => {
    const r = rig([own("a", "Beatles")], {}, false);
    await open(r);
    r.quiz.onChat(chat("bob", "beatles"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(r.said.at(-1)).toContain("bob");
    r.quiz.stop();
  });

  // @spec QZ-018
  it("ignores barred accounts and keeps the round open", async () => {
    const r = rig([own("a", "Beatles")]);
    r.barred.add("botty");
    await open(r);
    r.quiz.onChat(chat("botty", "beatles"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(r.awards).toHaveLength(0);
    r.quiz.onChat(chat("bob", "beatles"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(r.awards[0].user).toBe("bob");
    r.quiz.stop();
  });

  // @spec QZ-044
  it("pauses the quiz rewards while a round is open and frees them after", async () => {
    const r = rig([own("a", "Beatles")]);
    await open(r);
    expect(r.paused.at(-1)).toBe(true);
    await vi.advanceTimersByTimeAsync(6 * MINUTE);
    expect(r.paused.at(-1)).toBe(false);
    r.quiz.stop();
  });

  // @spec QZ-015, QZ-021
  it("checks every message and gives the win to the answer that arrived first", async () => {
    const r = rig([own("a", "Beatles")]);
    await open(r);
    r.quiz.onChat(chat("early", "wrong guess"));
    r.quiz.onChat(chat("first", "beatles"));
    r.quiz.onChat(chat("second", "beatles"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(r.awards.map(({ user }) => user)).toEqual(["first"]);
    r.quiz.stop();
  });

  // @spec QZ-026
  it("drops a round that is open when Firebot closes, awarding nothing", async () => {
    const r = rig([own("a", "Beatles")]);
    await open(r);
    r.quiz.stop();
    r.quiz.onChat(chat("late", "beatles"));
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    expect(r.awards).toHaveLength(0);
  });

  // @spec QZ-007
  it("starts no second round while one is open", async () => {
    const r = rig([own("a", "Beatles"), own("b", "Stones")]);
    await open(r);
    const before = r.said.filter((line) => line.includes("Question")).length;
    r.quiz.onChat(chat("alice", "more"));
    await vi.advanceTimersByTimeAsync(4 * MINUTE);
    expect(r.said.filter((line) => line.includes("Question")).length).toBe(
      before,
    );
    r.quiz.stop();
  });
});

describe("without the leaderboard service", () => {
  // @spec QZ-002
  it("starts no round", async () => {
    const r = rig([own("a", "Beatles")]);
    r.ready.on = false;
    await r.quiz.start();
    await toNextRound(r);
    expect(r.said).toHaveLength(0);
    r.quiz.stop();
  });
});

describe("choosing", () => {
  // @spec QZ-029, QZ-031
  it("never asks a question twice in a stream, and says so when none are left", async () => {
    const r = rig([own("a", "Beatles")]);
    await r.quiz.start();
    await toNextRound(r);
    r.quiz.onChat(chat("alice", "beatles"));
    await vi.advanceTimersByTimeAsync(1000);
    r.said.length = 0;
    await toNextRound(r);
    expect(r.said.filter((line) => line.includes("Question a?"))).toHaveLength(
      0,
    );
    expect(r.said.join("\n")).toMatch(/every question|no more/i);
    r.quiz.stop();
  });

  // @spec QZ-029
  it("lets a question come back in the next stream", async () => {
    const r = rig([own("a", "Beatles")]);
    await r.quiz.start();
    await toNextRound(r);
    r.quiz.onChat(chat("alice", "beatles"));
    await vi.advanceTimersByTimeAsync(1000);
    r.quiz.onStream(false);
    r.quiz.onStream(true);
    r.said.length = 0;
    await toNextRound(r);
    expect(r.said.some((line) => line.includes("Question a?"))).toBe(true);
    r.quiz.stop();
  });

  // @spec QZ-028
  it("records when an own question was asked", async () => {
    const r = rig([own("a", "Beatles")]);
    await r.quiz.start();
    await toNextRound(r);
    expect(r.saved.at(-1)?.questions[0].lastAsked).toBeTruthy();
    r.quiz.stop();
  });

  // @spec QZ-027
  it("uses the trivia service when there is no own question", async () => {
    const r = rig([], { serviceOn: true });
    r.service.push({
      ...own("svc:x", "Paris"),
      source: "service",
      category: "Geography",
      stars: 1,
    });
    await r.quiz.start();
    await toNextRound(r);
    expect(r.said[0]).toContain("Question svc:x?");
    r.quiz.stop();
  });
});

const redeem = (r: Rig, text: string, username = "dana", rewardId = "r1") =>
  r.quiz.onRedemption({
    userId: `id-${username}`,
    username,
    display: username,
    text,
    rewardId,
  });
describe("redemptions", () => {
  // @spec QZ-033
  it("starts a round at the reward's stars from the typed category", async () => {
    const r = rig([
      own("a", "Beatles", { stars: 1 }),
      own("b", "Stones", { stars: 2 }),
    ]);
    await r.quiz.start();
    await redeem(r, "music");
    await vi.advanceTimersByTimeAsync(1000);
    expect(r.said[0]).toContain("Question b?");
    r.quiz.stop();
  });

  // @spec QZ-034
  it("lists the categories when the typed one is not known", async () => {
    const r = rig([own("a", "Beatles")], { serviceOn: true });
    await r.quiz.start();
    await redeem(r, "cooking");
    expect(r.said.join("\n")).toContain("Music");
    expect(r.said.join("\n")).toContain("Science");
    expect(r.paused).not.toContain(true);
    r.quiz.stop();
  });

  // @spec QZ-064
  it("logs what it did with each redemption, without who or what they typed", async () => {
    const r = rig([own("a", "Beatles")]);
    await r.quiz.start();
    await redeem(r, "cooking", "dana");
    await redeem(r, "music", "dana");
    const log = r.notes.join("\n");
    expect(log).toMatch(/redemption.*category not known/i);
    expect(log).toMatch(/redemption.*round requested/i);
    expect(log).not.toMatch(/dana|cooking|id-/i);
    r.quiz.stop();
  });

  // @spec QZ-064
  it("logs a redemption while the quiz is turned off", async () => {
    const r = rig([own("a", "Beatles")], { enabled: false });
    await r.quiz.start();
    await redeem(r, "music");
    expect(r.notes.join("\n")).toMatch(/redemption.*turned off/i);
    expect(r.said).toEqual([]);
    r.quiz.stop();
  });

  // @spec QZ-065
  it("tells the viewer when their redemption waits in the line", async () => {
    const r = rig([own("a", "Beatles"), own("b", "Stones")]);
    await r.quiz.start();
    await redeem(r, "music", "dana");
    await redeem(r, "music", "bea");
    expect(r.said.join("\n")).toMatch(/bea.*(waiting|line).*1/i);
    expect(r.notes.join("\n")).toMatch(/redemption.*held in line/i);
    r.quiz.stop();
  });

  // @spec QZ-068
  it("tells a barred account that its redeem started no round", async () => {
    const r = rig([own("a", "Beatles")]);
    r.barred.add("dana");
    await r.quiz.start();
    await redeem(r, "music", "dana");
    expect(r.said.join("\n")).toMatch(/dana.*can't start a trivia round/);
    expect(r.said.join("\n")).not.toContain("Question a?");
    expect(r.notes.join("\n")).toMatch(/barred/);
    r.quiz.stop();
  });

  // @spec QZ-068
  it("lets the streamer start a round with a redeem, without winning it", async () => {
    const r = rig([own("a", "Beatles")]);
    r.barred.add("coco");
    r.deps.isStreamer = ({ userId }) => userId === "id-coco";
    await r.quiz.start();
    await redeem(r, "music", "coco");
    await vi.advanceTimersByTimeAsync(1000);
    expect(r.said.join("\n")).toContain("Question a?");
    r.quiz.onChat(chat("coco", "Beatles"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(r.awards).toEqual([]);
    r.quiz.stop();
  });

  // @spec QZ-066
  it("loads the service's categories before judging the category", async () => {
    const r = rig([], { serviceOn: true });
    let known: string[] = [];
    r.deps.serviceCategories = () => known;
    r.deps.loadCategories = async () => {
      r.loaded.count += 1;
      known = ["Science"];
    };
    r.service.push({
      ...own("svc:s", "Atom"),
      source: "service",
      category: "Science",
      stars: 2,
    });
    await r.quiz.start();
    await redeem(r, "science");
    await vi.advanceTimersByTimeAsync(1000);
    expect(r.loaded.count).toBe(1);
    expect(r.said.join("\n")).not.toMatch(/don't know that category/i);
    expect(r.said.join("\n")).toContain("Question svc:s?");
    r.quiz.stop();
  });

  // @spec QZ-064
  it("logs when no question is found for a redemption", async () => {
    const r = rig([], { serviceOn: true });
    await r.quiz.start();
    await redeem(r, "science");
    expect(r.notes.join("\n")).toMatch(/redemption: no question found/);
    r.quiz.stop();
  });

  // @spec QZ-064
  it("logs a redemption that arrives as the quiz stops", async () => {
    const r = rig([own("a", "Beatles")]);
    await r.quiz.start();
    const pending = redeem(r, "music");
    r.quiz.stop();
    await pending;
    expect(r.notes.join("\n")).toMatch(/quiz stopped/);
    expect(r.notes.join("\n")).not.toMatch(/barred/);
  });

  // @spec QZ-067
  it("passes over a category name too long for a chat message", async () => {
    const r = rig([], { serviceOn: true });
    r.deps.serviceCategories = () => ["x".repeat(600), "Music"];
    await r.quiz.start();
    await redeem(r, "cooking");
    expect(r.said[0]).toContain("Music");
    expect(r.said[0].length).toBeLessThanOrEqual(500);
    r.quiz.stop();
  });

  // @spec QZ-067
  it("keeps the category list inside one chat message", async () => {
    const r = rig([], { serviceOn: true });
    r.deps.serviceCategories = () =>
      Array.from({ length: 60 }, (_, i) => `Category number ${i}`);
    await r.quiz.start();
    await redeem(r, "cooking");
    expect(r.said).toHaveLength(1);
    expect(r.said[0].length).toBeLessThanOrEqual(500);
    expect(r.said[0]).toMatch(/and more/);
    r.quiz.stop();
  });

  // @spec QZ-067
  it("says so when it knows no categories", async () => {
    const r = rig([]);
    r.deps.serviceCategories = () => [];
    await r.quiz.start();
    await redeem(r, "cooking");
    expect(r.said.join("\n")).toMatch(/no categories/i);
    r.quiz.stop();
  });

  // @spec QZ-035
  it("uses the nearest star level and says so", async () => {
    const r = rig([own("a", "Beatles", { stars: 4 })]);
    await r.quiz.start();
    await redeem(r, "music");
    expect(r.said.join("\n")).toMatch(/4/);
    expect(r.said.join("\n")).toContain("Question a?");
    r.quiz.stop();
  });

  // @spec QZ-036
  it("says so when no question can be found", async () => {
    const r = rig([], { serviceOn: true });
    await r.quiz.start();
    await redeem(r, "science");
    expect(r.said.join("\n")).toMatch(/no question/i);
    r.quiz.stop();
  });

  // @spec QZ-032
  it("holds a redemption while a round is open and refuses a sixth", async () => {
    const qs = ["a", "b", "c", "d", "e", "f", "g", "h"].map((id) =>
      own(id, `ans${id}`),
    );
    const r = rig(qs);
    await r.quiz.start();
    await redeem(r, "music", "u0");
    for (let i = 1; i <= 6; i += 1) {
      await redeem(r, "music", `u${i}`);
    }
    expect(r.said.join("\n")).toMatch(/line is full|too many/i);
    expect(r.said.filter((line) => line.includes("Question")).length).toBe(1);
    const first = r.said.find((line) => line.includes("Question"))!;
    const id = /Question (\w):?/.exec(first)![1] ?? "a";
    r.quiz.onChat(chat("zed", `ans${id}`));
    await vi.advanceTimersByTimeAsync(2000);
    expect(r.said.filter((line) => line.includes("Question")).length).toBe(2);
    r.quiz.stop();
  });

  // @spec QZ-032
  it("moves on to the next waiting redemption when one cannot be served", async () => {
    const r = rig([
      own("a", "Beatles", { category: "Music" }),
      own("b", "Stones", { category: "Film" }),
    ]);
    await r.quiz.start();
    await redeem(r, "music", "u0");
    await redeem(r, "music", "u1");
    await redeem(r, "film", "u2");
    r.quiz.onChat(chat("zed", "beatles"));
    await vi.advanceTimersByTimeAsync(2000);
    expect(r.said.some((line) => line.includes("no question for that"))).toBe(
      true,
    );
    expect(r.said.some((line) => line.includes("Question b?"))).toBe(true);
    r.quiz.stop();
  });

  // @spec QZ-035
  it("does not offer trivia stars for a category only the streamer has", async () => {
    const r = rig([own("a", "Beatles", { category: "Stream", stars: 4 })], {
      serviceOn: true,
    });
    await r.quiz.start();
    await redeem(r, "stream");
    expect(r.said.join("\n")).toContain("Question a?");
    r.quiz.stop();
  });

  // @spec QZ-035
  it("falls back to the streamer's nearest star level when the trivia service has nothing", async () => {
    const r = rig([own("a", "Beatles", { category: "Science", stars: 4 })], {
      serviceOn: true,
    });
    await r.quiz.start();
    await redeem(r, "science");
    expect(r.said.join("\n")).toContain("Question a?");
    r.quiz.stop();
  });

  // @spec QZ-035
  it("falls back to the own star level nearest the requested stars, not the provisional ones", async () => {
    const r = rig(
      [
        own("low", "Beatles", { category: "Science", stars: 1 }),
        own("high", "Stones", { category: "Science", stars: 5 }),
      ],
      {
        serviceOn: true,
        rewards: [
          {
            key: "k4",
            id: "r4",
            name: "Quiz 4",
            cost: 2000,
            stars: 4,
          },
        ],
      },
    );
    await r.quiz.start();
    await redeem(r, "science", "dana", "r4");
    expect(r.said.join("\n")).toContain("Question high?");
    expect(r.said.join("\n")).toContain("4★");
    r.quiz.stop();
  });

  // @spec QZ-026
  it("starts nothing from a redemption whose check finishes after the quiz stopped", async () => {
    const r = rig([own("a", "Beatles")]);
    let release!: (barred: boolean) => void;
    r.deps.isBarred = () => new Promise((resolve) => (release = resolve));
    await r.quiz.start();
    const pending = redeem(r, "music");
    r.quiz.stop();
    release(false);
    await pending;
    await vi.advanceTimersByTimeAsync(1000);
    expect(r.said).toHaveLength(0);
  });

  // @spec QZ-026
  it("does nothing more once stopped, even if a lookup was still waiting", async () => {
    const r = rig([], { serviceOn: true });
    let release!: (question: Question) => void;
    r.deps.serviceQuestion = () =>
      new Promise((resolve) => (release = resolve));
    await r.quiz.start();
    await toNextRound(r);
    r.quiz.stop();
    release({ ...own("svc:x", "Paris"), source: "service" });
    await vi.advanceTimersByTimeAsync(1000);
    expect(r.said).toHaveLength(0);
    expect(r.paused.at(-1)).toBe(false);
  });

  // @spec QZ-037
  it("starts no round for a barred account", async () => {
    const r = rig([own("a", "Beatles")]);
    r.barred.add("botty");
    await r.quiz.start();
    await redeem(r, "music", "botty");
    expect(r.said.join("\n")).not.toContain("Question");
    r.quiz.stop();
  });

  it("ignores a redemption of a reward that is not a quiz reward", async () => {
    const r = rig([own("a", "Beatles")]);
    await r.quiz.start();
    await redeem(r, "music", "dana", "other");
    expect(r.said).toHaveLength(0);
    r.quiz.stop();
  });
});
