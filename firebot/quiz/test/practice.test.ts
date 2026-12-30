// The quiz in practice mode: a second engine run on the stage's pretend clock and timers.
import { describe, expect, it } from "vitest";
import type { Question } from "../src/choose";
import { Quiz } from "../src/engine";
import { DEFAULT_SETTINGS, type Deps, type QuizData } from "../src/model";
import { practiceFactory } from "../src/practice";

const MINUTE = 60 * 1000;

const question = (id: string, answer: string): Question => ({
  id,
  question: `Question ${id}?`,
  answer,
  extra: [],
  hints: ["a hint"],
  category: "Music",
  stars: 2,
  quote: false,
  source: "own",
});

// A pretend clock with timers that fire when it reaches them, as the stage gives the quiz.
function pretend() {
  let time = Date.parse("2030-03-01T18:00:00Z");
  let next = 1;
  const items = new Map<
    number,
    { at: number; fn: () => void; every?: number }
  >();
  const timers = {
    setTimeout: (fn: () => void, ms: number) => (
      items.set(next, { at: time + ms, fn }),
      next++
    ),
    setInterval: (fn: () => void, ms: number) => (
      items.set(next, { at: time + ms, fn, every: ms }),
      next++
    ),
    clearTimeout: (id: unknown) => void items.delete(id as number),
    clearInterval: (id: unknown) => void items.delete(id as number),
  };
  const advance = async (ms: number) => {
    const until = time + ms;
    for (;;) {
      const due = [...items.entries()]
        .filter(([, item]) => item.at <= until)
        .sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) {
        break;
      }
      time = Math.max(time, due[1].at);
      if (due[1].every) {
        due[1].at += due[1].every;
      } else {
        items.delete(due[0]);
      }
      due[1].fn();
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
    time = until;
  };
  return {
    timers,
    advance,
    now: () => time,
    count: () => items.size,
  };
}

const data = (): QuizData => ({
  settings: {
    ...DEFAULT_SETTINGS,
    serviceOn: false,
    rewards: [
      {
        key: "k",
        id: "r1",
        name: "Quiz",
        cost: 500,
        stars: 2,
      },
    ],
  },
  questions: [question("q1", "Mozart")],
  winners: [],
});

describe("engine timers", () => {
  // @spec PRC-046
  it("PRC-046: sets its tick and its round's timers on the timers it is given", async () => {
    const clock = pretend();
    const said: string[] = [];
    const deps: Deps = {
      now: clock.now,
      random: () => 0.1,
      say: (message) => said.push(message),
      log: () => undefined,
      ready: () => true,
      award: () => true,
      setRewardsPaused: () => undefined,
      serviceQuestion: async () => undefined,
      serviceCategories: () => [],
      isLive: async () => true,
      isBarred: async () => false,
      save: () => undefined,
      timers: clock.timers,
    };
    const quiz = new Quiz(data(), deps);
    await quiz.start();
    expect(clock.count()).toBe(1);
    await clock.advance(39 * MINUTE);
    quiz.onChat({
      userId: "1",
      username: "amy",
      display: "amy",
      text: "hi",
    });
    await clock.advance(2 * MINUTE);
    expect(said.join("\n")).toContain("Question q1?");
    await clock.advance(10 * MINUTE);
    expect(said.join("\n")).toContain("Time's up");
    quiz.stop();
    expect(clock.count()).toBe(0);
  });
});

describe("the practice quiz", () => {
  const host = (
    clock: ReturnType<typeof pretend>,
    extra: Partial<
      Parameters<ReturnType<typeof practiceFactory>["create"]>[0]
    > = {},
  ) => {
    const said: string[] = [];
    const awards: { user: string; points: number }[] = [];
    return {
      said,
      awards,
      host: {
        now: clock.now,
        say: (message: string) => said.push(message),
        award: (winner: { user: string }, points: number) => (
          awards.push({ user: winner.user, points }),
          true
        ),
        isLive: () => true,
        isBarred: () => false,
        timers: clock.timers,
        ...extra,
      },
    };
  };

  // @spec PRC-028, PRC-042
  it("PRC-042: a round plays out across pretend minutes and awards the winner through the stage", async () => {
    const clock = pretend();
    const rig = host(clock);
    const source = data();
    const quiz = practiceFactory({
      data: () => source,
      trivia: undefined,
    }).create(rig.host);
    quiz.onStream(true);
    await quiz.start();
    await clock.advance(39 * MINUTE);
    quiz.onChat({
      userId: "1",
      username: "amy",
      display: "amy",
      text: "hi",
    });
    await clock.advance(2 * MINUTE);
    expect(quiz.info().open?.question).toBe("Question q1?");
    quiz.onChat({
      userId: "1",
      username: "amy",
      display: "amy",
      text: "mozart",
    });
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(rig.awards).toHaveLength(1);
    expect(rig.awards[0].user).toBe("amy");
    expect(rig.awards[0].points).toBeGreaterThan(0);
    quiz.stop();
  });

  // @spec PRC-030
  it("PRC-030: leaves the real quiz's questions and winners alone", async () => {
    const clock = pretend();
    const rig = host(clock);
    const source = data();
    const before = structuredClone(source);
    const quiz = practiceFactory({
      data: () => source,
      trivia: undefined,
    }).create(rig.host);
    quiz.onStream(true);
    await quiz.start();
    await clock.advance(39 * MINUTE);
    quiz.onChat({
      userId: "1",
      username: "amy",
      display: "amy",
      text: "hi",
    });
    await clock.advance(2 * MINUTE);
    quiz.onChat({
      userId: "1",
      username: "amy",
      display: "amy",
      text: "mozart",
    });
    await new Promise<void>((resolve) => setImmediate(resolve));
    quiz.stop();
    expect(source).toEqual(before);
  });

  // @spec PRC-023
  it("PRC-023: lists the quiz rewards and takes a redemption", async () => {
    const clock = pretend();
    const rig = host(clock);
    const quiz = practiceFactory({
      data: () => data(),
      trivia: undefined,
    }).create(rig.host);
    quiz.onStream(true);
    await quiz.start();
    expect(quiz.info().rewards).toEqual([{ id: "r1", name: "Quiz", stars: 2 }]);
    await quiz.onRedemption({
      userId: "2",
      username: "bea",
      display: "bea",
      text: "Music",
      rewardId: "r1",
    });
    expect(rig.said.join("\n")).toContain("Question q1?");
    quiz.stop();
  });
});
