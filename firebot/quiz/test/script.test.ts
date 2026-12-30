// The script as Firebot runs it: events in, chat and points out.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getDefaultParameters,
  getScriptManifest,
  run,
  stop,
  type QuizModules,
} from "../src/quiz";

vi.mock("../src/assets", () => ({
  PAGE_ASSETS: { js: "ui-script", css: "ui-style" },
}));

const SERVICE = Symbol.for("stream-scripts.leaderboard.service");
const MINUTE = 60 * 1000;
let dir: string;
let handler: (event: unknown) => void;
const said: string[] = [];
const inserted: unknown[][] = [];
const updates: Record<string, unknown>[] = [];
let pageRoutes: string[];

function modules(): QuizModules {
  return {
    logger: { error: vi.fn() },
    eventManager: {
      on: (_name, listener) => void (handler = listener as never),
      off: vi.fn(),
    },
    twitchApi: {
      chat: {
        sendChatMessage: async (message: string) => void said.push(message),
      },
      streams: { getStreamersCurrentStream: async () => ({}) },
      channelRewards: {
        createCustomChannelReward: async (reward) => ({
          ...reward,
          id: "made",
        }),
        updateCustomChannelReward: async (reward) => (
          updates.push({ ...reward }),
          true
        ),
        deleteCustomChannelReward: async () => true,
      },
    },
    restrictionManager: {
      runRestrictionPredicates: async (_t, _r) => ({ success: false }),
    },
    httpServer: {
      registerCustomRoute: (prefix, route, method) => (
        pageRoutes.push(`${method} ${prefix}/${route}`),
        true
      ),
    },
  };
}

const chat = (
  username: string,
  text: string,
  extra: Record<string, unknown> = {},
) => ({
  source: { id: "twitch" },
  event: { id: "chat-message" },
  meta: {
    userId: `id-${username}`,
    username,
    userDisplayName: username,
    messageText: text,
    chatMessage: {},
    ...extra,
  },
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-07-15T12:00:00Z"));
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "quiz-script-"));
  said.length = 0;
  inserted.length = 0;
  updates.length = 0;
  pageRoutes = [];
  (globalThis as Record<symbol, unknown>)[SERVICE] = {
    contract: 1,
    dataDir: "/service",
    update: (
      _dir: string,
      fn: (db: { run: (...args: unknown[]) => void }) => unknown,
    ) => fn({ run: (...args) => void inserted.push(args) }),
  };
  fs.writeFileSync(
    path.join(dir, "quiz.json"),
    JSON.stringify({
      settings: {
        serviceOn: false,
        rewards: [
          {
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
          question: "Who sang Hey Jude?",
          answer: "The Beatles",
          category: "Music",
          stars: 3,
        },
      ],
    }),
  );
});
afterEach(() => {
  stop();
  vi.useRealTimers();
  delete (globalThis as Record<symbol, unknown>)[SERVICE];
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("the script", () => {
  // @spec QZ-001
  it("is a startup script named Quiz with no parameters", () => {
    expect(getScriptManifest()).toMatchObject({
      name: "Quiz",
      startupOnly: true,
    });
    expect(getDefaultParameters()).toEqual({});
  });

  // @spec QZ-051
  it("serves its page", async () => {
    await run({ scriptDataDir: dir, modules: modules() });
    expect(pageRoutes).toContain("GET quiz/");
  });

  // @spec QZ-045
  it("frees the quiz rewards when it starts", async () => {
    await run({ scriptDataDir: dir, modules: modules() });
    expect(updates[0]).toMatchObject({ id: "r1", isPaused: false });
  });

  // @spec QZ-008, QZ-020, QZ-024
  it("asks a question on the timer, and records the winner as quiz points through the service", async () => {
    await run({ scriptDataDir: dir, modules: modules() });
    await vi.advanceTimersByTimeAsync(39 * MINUTE);
    handler(chat("alice", "hello"));
    await vi.advanceTimersByTimeAsync(MINUTE + 10_000);
    expect(said[0]).toContain("Who sang Hey Jude?");
    handler(chat("bob", "the beatles"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(inserted).toHaveLength(1);
    const [, params] = inserted[0] as [string, unknown[]];
    expect(params.slice(1, 3)).toEqual(["id-bob", "bob"]);
    expect(params[5]).toBe("quiz");
    expect(params[4]).toBeGreaterThan(2900);
    expect(JSON.parse(String(params[6]))).toMatchObject({
      type: "quiz",
      stars: 3,
    });
  });

  // @spec LOG-005, LOG-008, QZ-059, LOG-010
  it("LOG-008: logs the start, the round and the award, and no viewer name", async () => {
    // Its own folder, so another test's pruning cannot touch the file.
    const own = fs.mkdtempSync(path.join(os.tmpdir(), "quiz-log-"));
    const scriptDir = path.join(own, "script-data", "quiz");
    fs.mkdirSync(scriptDir, { recursive: true });
    fs.copyFileSync(
      path.join(dir, "quiz.json"),
      path.join(scriptDir, "quiz.json"),
    );
    await run({ scriptDataDir: scriptDir, modules: modules() });
    await vi.advanceTimersByTimeAsync(39 * MINUTE);
    handler(chat("alice", "hello"));
    await vi.advanceTimersByTimeAsync(MINUTE + 10_000);
    handler(chat("bobthewinner", "the beatles"));
    await vi.advanceTimersByTimeAsync(1000);
    const folder = path.join(own, "script-data", "stream-scripts-logs");
    const lines = fs
      .readdirSync(folder)
      .flatMap((name) =>
        fs.readFileSync(path.join(folder, name), "utf8").split("\n"),
      )
      .filter((l) => l.includes("[quiz]"));
    const text = lines.join("\n");
    expect(text).toMatch(/\[INFO\] \[quiz\] version \S+ started/);
    expect(text).toMatch(/round started: stars=3 category=Music source=own/);
    expect(text).toMatch(
      /points recorded: kind=quiz points=\d+ stars=3 category=Music seconds=\d+/,
    );
    expect(text).toMatch(/round ended: answered in \d+s/);
    expect(text).not.toMatch(/bobthewinner|alice|id-bob/);
    fs.rmSync(own, { recursive: true, force: true });
  });

  // @spec QZ-018
  it("does not check the streamer's or the bot's messages as answers", async () => {
    await run({
      scriptDataDir: dir,
      modules: modules(),
      firebot: { accounts: { streamer: { userId: "id-streamer" } } },
    });
    await vi.advanceTimersByTimeAsync(39 * MINUTE);
    handler(chat("alice", "hello"));
    await vi.advanceTimersByTimeAsync(MINUTE + 10_000);
    handler(chat("streamer", "the beatles"));
    handler(chat("helper", "the beatles", { chatMessage: { isBot: true } }));
    await vi.advanceTimersByTimeAsync(1000);
    expect(inserted).toHaveLength(0);
  });

  // @spec QZ-018
  it("does not let a Known Bot win", async () => {
    const mods = modules();
    mods.restrictionManager!.runRestrictionPredicates = async () => ({
      success: true,
    });
    await run({ scriptDataDir: dir, modules: mods });
    await vi.advanceTimersByTimeAsync(39 * MINUTE);
    handler(chat("alice", "hello"));
    await vi.advanceTimersByTimeAsync(MINUTE + 10_000);
    handler(chat("nightbot", "the beatles"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(inserted).toHaveLength(0);
  });

  // @spec QZ-018
  it("treats a Known Bot check that fails or gives no result as barred", async () => {
    for (const check of [
      async () => Promise.reject(new Error("down")),
      async () => undefined,
    ]) {
      inserted.length = 0;
      const mods = modules();
      mods.restrictionManager!.runRestrictionPredicates = check as never;
      await run({ scriptDataDir: dir, modules: mods });
      await vi.advanceTimersByTimeAsync(39 * MINUTE);
      handler(chat("alice", "hello"));
      await vi.advanceTimersByTimeAsync(MINUTE + 10_000);
      handler(chat("nightbot", "the beatles"));
      await vi.advanceTimersByTimeAsync(1000);
      expect(inserted).toHaveLength(0);
      stop();
    }
  });

  // @spec QZ-001
  it("does not let a stopped run save over the data after its reward request finishes", async () => {
    fs.writeFileSync(
      path.join(dir, "quiz.json"),
      JSON.stringify({
        settings: {
          serviceOn: false,
          rewards: [
            {
              key: "k1",
              name: "Quiz",
              cost: 500,
              stars: 2,
            },
          ],
        },
        questions: [],
      }),
    );
    const before = fs.readFileSync(path.join(dir, "quiz.json"), "utf8");
    const mods = modules();
    mods.twitchApi!.channelRewards!.createCustomChannelReward = async (
      reward,
    ) => {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      return { ...reward, id: "made" };
    };
    await run({ scriptDataDir: dir, modules: mods });
    stop();
    await vi.advanceTimersByTimeAsync(2000);
    expect(fs.readFileSync(path.join(dir, "quiz.json"), "utf8")).toBe(before);
  });

  // @spec QZ-033
  it("starts a round from a quiz reward redemption", async () => {
    await run({ scriptDataDir: dir, modules: modules() });
    handler({
      source: { id: "twitch" },
      event: { id: "channel-reward-redemption" },
      meta: {
        userId: "id-dana",
        username: "dana",
        userDisplayName: "Dana",
        messageText: "music",
        rewardId: "r1",
      },
    });
    await vi.advanceTimersByTimeAsync(1000);
    expect(said.join("\n")).toContain("Who sang Hey Jude?");
    expect(said.join("\n")).toContain("3");
  });

  // @spec QZ-004
  it("runs on the defaults and leaves the file alone when it cannot read it", async () => {
    fs.writeFileSync(path.join(dir, "quiz.json"), "{ broken");
    const mods = modules();
    await run({ scriptDataDir: dir, modules: mods });
    expect(mods.logger!.error).toHaveBeenCalled();
    expect(fs.readFileSync(path.join(dir, "quiz.json"), "utf8")).toBe(
      "{ broken",
    );
  });
});
