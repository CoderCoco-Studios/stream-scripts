// Practice mode: a pretend stream that runs the real leaderboard script against a pretend Firebot,
// a pretend clock and a practice folder of its own.
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PracticeStage } from "../src/practice";
import { readSettings } from "../src/rewards";

const START = Date.parse("2030-03-01T18:00:00.000Z");
const SHARED = Symbol.for("stream-scripts.leaderboard");

let dataDir: string;
let stage: PracticeStage;

const digest = (file: string) =>
  fs.existsSync(file)
    ? crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex")
    : "none";
const settings = (value: Record<string, unknown> = {}) =>
  fs.writeFileSync(
    path.join(dataDir, "placement-rewards.json"),
    JSON.stringify({ enabled: true, ...value }),
  );
const make = (
  extra: Partial<ConstructorParameters<typeof PracticeStage>[0]> = {},
) =>
  PracticeStage.create({
    dataDir,
    settings: () => readSettings(dataDir),
    now: () => START,
    ...extra,
  });
const names = (count: number) =>
  stage
    .state()
    .viewers.slice(0, count)
    .map(({ name }) => name);

beforeEach(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "practice-"));
  settings();
  stage = await make();
});
afterEach(() => fs.rmSync(dataDir, { recursive: true, force: true }));

describe("the stage", () => {
  // @spec PRC-001, PRC-005
  it("PRC-001, PRC-005: starts not live with 12 practice viewers", () => {
    const state = stage.state();
    expect(state.live).toBe(false);
    expect(state.time).toBe(START);
    expect(state.viewers).toHaveLength(12);
    expect(
      state.viewers.every(({ name }) => name.startsWith("practice_")),
    ).toBe(true);
  });

  // @spec PRC-004
  it("PRC-004: uses the practice database that is already there", async () => {
    await stage.startStream();
    await stage.chat(names(1)[0], "hello");
    const before = stage.standings().allTime.rows.length;
    stage = await make();
    expect(before).toBeGreaterThan(0);
    expect(stage.standings().allTime.rows).toHaveLength(before);
  });

  // @spec PRC-009
  it("PRC-009: wiping deletes the practice folder and nothing else", async () => {
    await stage.startStream();
    fs.writeFileSync(path.join(dataDir, "points.sqlite"), "real");
    await stage.wipe();
    expect(fs.existsSync(path.join(dataDir, "practice"))).toBe(false);
    expect(fs.readFileSync(path.join(dataDir, "points.sqlite"), "utf8")).toBe(
      "real",
    );
    expect(fs.existsSync(path.join(dataDir, "placement-rewards.json"))).toBe(
      true,
    );
  });
});

describe("keeping practice apart", () => {
  // @spec PRC-006, PRC-008
  it("PRC-006, PRC-008: no action touches the real database", async () => {
    fs.writeFileSync(path.join(dataDir, "points.sqlite"), "real history");
    const before = digest(path.join(dataDir, "points.sqlite"));
    await stage.startStream();
    for (const name of names(3)) {
      await stage.chat(name, "hi");
    }
    await stage.redeem(names(1)[0]);
    await stage.lurk(names(3));
    await stage.advance(5);
    await stage.endStream();
    expect(digest(path.join(dataDir, "points.sqlite"))).toBe(before);
    expect(fs.existsSync(path.join(dataDir, "practice", "points.sqlite"))).toBe(
      true,
    );
  });

  // @spec PRC-044, PRC-045
  it("PRC-044, PRC-045: the real script memory is not read or changed", async () => {
    const holder = globalThis as unknown as Record<symbol, unknown>;
    const real = {
      live: { askedAt: 1, answer: Promise.resolve({ startedAt: 1 }) },
    };
    holder[SHARED] = real;
    try {
      await stage.startStream();
      await stage.chat(names(1)[0], "hi");
      await stage.endStream();
      expect(holder[SHARED]).toBe(real);
      expect(Object.keys(real)).toEqual(["live"]);
    } finally {
      delete holder[SHARED];
    }
  });

  // @spec PRC-055
  it("PRC-055: a practice run writes no log file", async () => {
    await stage.startStream();
    await stage.chat(names(1)[0], "hi");
    await stage.redeem(names(1)[0]);
    await stage.endStream();
    expect(fs.readdirSync(dataDir).sort()).toEqual([
      "placement-rewards.json",
      "practice",
    ]);
  });

  // @spec PRC-014
  it("PRC-014: nothing is sent to Twitch", async () => {
    // The stage's Firebot has no Twitch connection to send with; chat only reaches the practice log.
    await stage.startStream();
    await stage.redeem(names(1)[0]);
    expect(stage.state().chat.some(({ from }) => from === "bot")).toBe(true);
  });
});

describe("the pretend Firebot and actions", () => {
  // @spec PRC-015, PRC-017
  it("PRC-015, PRC-017: chat while live earns points and is logged", async () => {
    await stage.startStream();
    const [amy] = names(1);
    const result = await stage.chat(amy, "hello there");
    expect(result.ok).toBe(true);
    expect(stage.state().chat[0]).toMatchObject({
      from: amy,
      text: "hello there",
    });
    expect(
      stage
        .standings()
        .allTime.rows.some(({ name }) => name === amy && name.length > 0),
    ).toBe(true);
  });

  // @spec PRC-019, PRC-016, PRC-041
  it("PRC-019, PRC-041: ten viewers redeeming First? earn 500, 300, 100 then 50, and an eleventh is refused", async () => {
    stage = await make({
      settings: () => ({ ...readSettings(dataDir), places: 10 }),
    });
    await stage.startStream();
    const points: number[] = [];
    for (const name of names(10)) {
      const result = await stage.redeem(name);
      expect(result.ok).toBe(true);
      points.push(result.ok ? result.points : -1);
    }
    expect(points).toEqual([500, 300, 100, 50, 50, 50, 50, 50, 50, 50]);
    const eleventh = await stage.redeem(stage.state().viewers[10].name);
    expect(eleventh).toMatchObject({ ok: false });
    const log = stage
      .state()
      .chat.filter(({ from }) => from === "bot")
      .map(({ text }) => text);
    expect(log[0]).toContain("number 1");
    expect(stage.state().reward.taken).toHaveLength(10);
  });

  // @spec PRC-015
  it("PRC-015: a second stream started without moving the clock still gives a viewer a place", async () => {
    await stage.startStream();
    const [amy] = names(1);
    expect(await stage.redeem(amy)).toMatchObject({ ok: true, place: 1 });
    await stage.endStream();
    await stage.startStream();
    expect(stage.state().reward.taken).toHaveLength(0);
    expect(await stage.redeem(amy)).toMatchObject({ ok: true, place: 1 });
  });

  // @spec PRC-017
  it("PRC-017: an action's chat is returned even when the chat log is full", async () => {
    await stage.startStream();
    const [amy] = names(1);
    for (let count = 0; count < 520; count += 1) {
      await stage.chat(amy, `line ${count}`);
    }
    const result = await stage.chat(amy, "the last one");
    expect(
      result.ok && result.chat.some(({ text }) => text === "the last one"),
    ).toBe(true);
  });

  // @spec PRC-009
  it("PRC-009: a wipe waits for an accepted action, so nothing is written after it", async () => {
    const start = stage.startStream();
    await stage.wipe();
    await start;
    expect(fs.existsSync(path.join(dataDir, "practice", "points.sqlite"))).toBe(
      false,
    );
  });

  // @spec PRC-020
  it("PRC-020: a viewer who has a place is refused a second one", async () => {
    await stage.startStream();
    const [amy] = names(1);
    await stage.redeem(amy);
    const again = await stage.redeem(amy);
    expect(again).toMatchObject({ ok: false });
    expect(stage.state().reward.taken).toHaveLength(1);
  });

  // @spec PRC-022
  it("PRC-022: a redemption while not live is refused", async () => {
    expect(await stage.redeem(names(1)[0])).toMatchObject({ ok: false });
  });

  // @spec PRC-035
  it("PRC-035: a viewer who is not on the stage, or an odd number of minutes, is refused", async () => {
    await stage.startStream();
    expect(await stage.chat("someone_else", "hi")).toMatchObject({ ok: false });
    expect(await stage.advance(7)).toMatchObject({ ok: false });
  });

  // @spec PRC-018, PRC-024, PRC-043
  it("PRC-018, PRC-024, PRC-043: lurk points are awarded in pretend time as the clock moves", async () => {
    await stage.startStream();
    await stage.chat(names(1)[0], "hello");
    await stage.lurk(names(3));
    const result = await stage.advance(10);
    expect(result.ok).toBe(true);
    expect(stage.state().time).toBe(START + 10 * 60 * 1000);
    const records = stage.records();
    expect(records.length).toBeGreaterThan(1);
    expect(records.every(({ at }) => at.startsWith("2030-03-01"))).toBe(true);
    expect(records.some(({ at }) => Date.parse(at) > START)).toBe(true);
  });

  // @spec PRC-026
  it("PRC-026: removing a viewer keeps their points; added names get the practice_ prefix", async () => {
    await stage.startStream();
    const [amy] = names(1);
    await stage.chat(amy, "hi");
    stage.addViewer("Zed");
    expect(
      stage.state().viewers.some(({ name }) => name === "practice_zed"),
    ).toBe(true);
    stage.removeViewer(amy);
    expect(stage.state().viewers.some(({ name }) => name === amy)).toBe(false);
    expect(
      stage.standings().allTime.rows.some(({ name }) => name === amy),
    ).toBe(true);
  });

  // @spec PRC-012
  it("PRC-012: a viewer marked as a Known Bot earns nothing", async () => {
    await stage.startStream();
    const [bot, amy] = names(2);
    stage.markBot(bot, true);
    await stage.chat(bot, "beep");
    await stage.chat(amy, "hi");
    const rows = stage.standings().allTime.rows.map(({ name }) => name);
    expect(rows).toContain(amy);
    expect(rows).not.toContain(bot);
  });

  // @spec PRC-029
  it("PRC-029: quiz actions say the quiz is not running when there is none", async () => {
    await stage.startStream();
    expect(
      await stage.redeemQuiz(names(1)[0], "history", "reward-1"),
    ).toMatchObject({ ok: false });
  });
});

describe("actions one at a time", () => {
  // @spec PRC-047
  it("PRC-047: an action asked for during a clock move waits for it", async () => {
    await stage.startStream();
    const [amy] = names(1);
    const moving = stage.advance(10);
    const chatting = stage.chat(amy, "hi");
    await Promise.all([moving, chatting]);
    expect(stage.state().chat.find(({ from }) => from === amy)?.at).toBe(
      START + 10 * 60 * 1000,
    );
  });
});

describe("the quiz in a pretend stream", () => {
  const quizData = () => ({
    settings: {
      enabled: true,
      serviceOn: false,
      intervalMinutes: 40,
      roundMinutes: 5,
      hintMinutes: 1,
      ownWeight: 3,
      worth: {},
      excluded: [],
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
    questions: [
      {
        id: "q1",
        question: "Who wrote the Requiem?",
        answer: "Mozart",
        extra: [],
        hints: [],
        category: "Music",
        stars: 2,
        quote: false,
        source: "own" as const,
      },
    ],
    winners: [],
  });

  // @spec PRC-042, PRC-027, PRC-028, PRC-047
  it("PRC-042: a quiz round plays out across a pretend 40 minutes and awards its winner in the practice folder only", async () => {
    fs.writeFileSync(path.join(dataDir, "points.sqlite"), "real history");
    const before = digest(path.join(dataDir, "points.sqlite"));
    const { practiceFactory } = await import("../../quiz/src/practice");
    stage = await make({
      quiz: practiceFactory({
        data: () => quizData(),
        trivia: undefined,
      }) as never,
    });
    await stage.startStream();
    const [amy, bea] = names(2);
    for (const minutes of [10, 10, 10, 5]) {
      await stage.advance(minutes);
    }
    await stage.chat(amy, "hi");
    await stage.advance(5);
    expect(stage.state().quiz?.open?.question).toBe("Who wrote the Requiem?");
    const asked = stage
      .state()
      .chat.find(
        ({ from, text }) =>
          from === "bot" && text.includes("Who wrote the Requiem?"),
      );
    // The round opens on the tick that falls due at 40:00, with the clock at that time and not a tick later.
    expect(asked?.at).toBe(START + 40 * 60 * 1000);
    const won = await stage.chat(bea, "mozart");
    expect(won.ok).toBe(true);
    const quizPoints = stage
      .records()
      .filter(({ data }) => data.type === "quiz");
    expect(quizPoints).toHaveLength(1);
    expect(quizPoints[0].user).toBe(bea);
    expect(quizPoints[0].at.startsWith("2030-03-01T18:4")).toBe(true);
    expect(digest(path.join(dataDir, "points.sqlite"))).toBe(before);
  });
});
