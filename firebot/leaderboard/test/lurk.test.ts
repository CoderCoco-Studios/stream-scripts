// Lurk points: a timer awards everyone in chat while the stream is live.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import initSqlJs, { type SqlJsStatic } from "sql.js";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as leaderboard from "../src/leaderboard";
import type { RunRequest } from "../src/leaderboard";

const START = Date.parse("2026-12-09T20:00:00.000Z");
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const OBS = "firebot:obs-set-source-text";
const SHARED = Symbol.for("stream-scripts.leaderboard");

let SQL: SqlJsStatic;
let root: string;
let dataDir: string;
let getStream: ReturnType<typeof vi.fn>;
let getChatters: ReturnType<typeof vi.fn>;

const databaseFile = () => path.join(dataDir, "points.sqlite");

function awards(): any[] {
  if (!fs.existsSync(databaseFile())) return [];
  const db = new SQL.Database(fs.readFileSync(databaseFile()));
  try {
    const rows = db.exec("SELECT user_id, user, at, points, data FROM points ORDER BY rowid")[0]?.values ?? [];
    return rows.map(([userId, user, at, points, data]) => ({ userId, user, at, points, data: JSON.parse(data as string) }));
  } finally {
    db.close();
  }
}

const names = () => awards().map((award) => award.user);

// A chatter as Twitch lists one.
const viewer = (userName: string, userDisplayName = userName, userId = `id-${userName}`) => ({
  userId,
  userName,
  userDisplayName,
});

type Parameters = Partial<RunRequest["parameters"]>;

function lurk(parameters: Parameters = {}, type: RunRequest["trigger"]["type"] = "timer") {
  return leaderboard.run({
    parameters: { place: 0, sourceName: "Leaderboard", lurk: true, ...parameters },
    scriptDataDir: dataDir,
    // Firebot gives a timer run the streamer's name and ID.
    trigger: { type, metadata: { username: "thestreamer", userId: "900" } },
    firebot: {
      accounts: {
        streamer: { username: "thestreamer", userId: "900", loggedIn: true },
        bot: { username: "thebot", userId: "901", loggedIn: true },
      },
    },
    modules: {
      twitchApi: {
        streams: { getStreamersCurrentStream: getStream },
        chat: { getAllChatters: getChatters },
      },
    },
  });
}

const after = (ms: number) => vi.advanceTimersByTime(ms);
const restartFirebot = () => delete (globalThis as Record<symbol, unknown>)[SHARED];

beforeAll(async () => {
  SQL = await initSqlJs();
});

beforeEach(() => {
  vi.useFakeTimers({ now: START });
  root = fs.mkdtempSync(path.join(os.tmpdir(), "leaderboard-lurk-test-"));
  dataDir = path.join(root, "script-data", "leaderboard");
  restartFirebot();
  getStream = vi.fn(async () => ({ startDate: new Date(START - MINUTE) }));
  getChatters = vi.fn(async () => [viewer("amy", "Amy"), viewer("bob")]);
});

afterEach(() => {
  vi.useRealTimers();
  fs.rmSync(root, { recursive: true, force: true });
});

describe("lurk points", () => {
  // @spec LB-091
  it.each(["timer", "scheduled_task"] as const)("LB-091: awards 50 points to everyone in chat from a %s", async (type) => {
    expect(await lurk({}, type)).toMatchObject({ success: true });
    const at = new Date(START).toISOString();
    expect(awards()).toEqual([
      { userId: "id-amy", user: "Amy", at, points: 50, data: { type: "lurk" } },
      { userId: "id-bob", user: "bob", at, points: 50, data: { type: "lurk" } },
    ]);
  });

  // @spec LB-091
  it("LB-091: awards a viewer listed twice once", async () => {
    getChatters = vi.fn(async () => [viewer("amy"), viewer("amy")]);
    await lurk();
    expect(names()).toEqual(["amy"]);
  });

  // @spec LB-091
  it("LB-091: accepts the parameter saved as text", async () => {
    await lurk({ lurk: "true" });
    expect(awards()).toHaveLength(2);
  });

  // @spec LB-092
  it("LB-092: awards nothing to the streamer, the bot, an excluded name or a chatter without an ID", async () => {
    getChatters = vi.fn(async () => [
      viewer("thestreamer", "TheStreamer", "900"),
      viewer("thebot", "TheBot", "901"),
      viewer("nightbot", "Nightbot"),
      viewer("localized", "Excluded Name"),
      viewer("ghost", "ghost", ""),
      viewer("amy"),
    ]);
    await lurk({ excludedUsers: " @NightBot, excluded name" });
    expect(names()).toEqual(["amy"]);
  });

  // @spec LB-093
  it.each([0, SECOND, 5 * MINUTE, 9 * MINUTE + 29 * SECOND])(
    "LB-093: awards nothing again %i ms after an award",
    async (wait) => {
      await lurk();
      after(wait);
      expect(await lurk()).toEqual({ success: true, effects: [] });
      expect(awards()).toHaveLength(2);
    },
  );

  // @spec LB-093
  it.each([9 * MINUTE + 30 * SECOND, 10 * MINUTE - 5, 10 * MINUTE])(
    "LB-093: awards again %i ms after an award",
    async (wait) => {
      await lurk();
      after(wait);
      await lurk();
      expect(awards()).toHaveLength(4);
    },
  );

  // @spec LB-093
  it("LB-093: awards once per 10 minutes when run every minute", async () => {
    for (let minute = 0; minute < 30; minute += 1) {
      await lurk();
      after(MINUTE);
    }
    expect(awards()).toHaveLength(6);
  });

  // @spec LB-093
  it("LB-093: remembers the last award after Firebot restarts", async () => {
    await lurk();
    restartFirebot();
    after(MINUTE);
    await lurk();
    expect(awards()).toHaveLength(2);
  });

  // @spec LB-093
  it("LB-093: awards once when two runs overlap", async () => {
    await Promise.all([lurk(), lurk()]);
    expect(awards()).toHaveLength(2);
  });

  // @spec LB-094
  it.each([
    ["offline", async () => null],
    [
      "unreadable",
      async () => {
        throw new Error("no");
      },
    ],
  ])("LB-094: awards nothing while the stream is %s", async (_, answer) => {
    getStream = vi.fn(answer);
    expect(await lurk()).toEqual({ success: true, effects: [] });
    expect(fs.existsSync(databaseFile())).toBe(false);
  });

  // @spec LB-094
  it("LB-094: gives up on the stream status after 5 seconds", async () => {
    getStream = vi.fn(() => new Promise(() => {}));
    const result = lurk();
    await vi.advanceTimersByTimeAsync(5 * SECOND);
    expect(await result).toEqual({ success: true, effects: [] });
    expect(fs.existsSync(databaseFile())).toBe(false);
  });

  // @spec LB-095
  it.each([
    ["empty", async () => []],
    [
      "unreadable",
      async () => {
        throw new Error("no");
      },
    ],
    ["only excluded accounts", async () => [viewer("thebot", "TheBot", "901")]],
  ])("LB-095: writes nothing when the chatter list is %s, and a later run awards", async (_, answer) => {
    getChatters = vi.fn(answer);
    expect(await lurk()).toEqual({ success: true, effects: [] });
    expect(fs.existsSync(databaseFile())).toBe(false);
    getChatters = vi.fn(async () => [viewer("amy")]);
    after(MINUTE);
    await lurk();
    expect(names()).toEqual(["amy"]);
  });

  // @spec LB-095
  it("LB-095: gives up on the chatter list after 5 seconds, ignoring a late answer", async () => {
    let answer!: (chatters: unknown[]) => void;
    getChatters = vi.fn(() => new Promise((resolve) => (answer = resolve)));
    const result = lurk();
    await vi.advanceTimersByTimeAsync(5 * SECOND);
    expect(await result).toEqual({ success: true, effects: [] });
    answer([viewer("amy")]);
    await vi.advanceTimersByTimeAsync(SECOND);
    expect(fs.existsSync(databaseFile())).toBe(false);
  });

  // @spec LB-096
  it.each(["command", "hotkey", "manual", "channel_reward"] as const)("LB-096: does nothing from a %s", async (type) => {
    expect(await lurk({ place: 1 }, type)).toEqual({ success: true, effects: [] });
    expect(fs.existsSync(databaseFile())).toBe(false);
    expect(getChatters).not.toHaveBeenCalled();
  });

  // @spec LB-097
  it.each<[string, Parameters]>([
    ["End stream", { endStream: true }],
    ["Giveaway", { giveaway: "current" }],
  ])("LB-097: refuses Lurk points together with %s", async (_, parameters) => {
    const result = await lurk(parameters);
    expect(result).toMatchObject({ success: false, effects: [] });
    expect(result.errorMessage).toBeTruthy();
    expect(fs.existsSync(databaseFile())).toBe(false);
  });

  // @spec LB-098
  it("LB-098: updates OBS and posts no chat message", async () => {
    const result = await lurk();
    expect(result.effects.map((effect) => effect.type)).toEqual([OBS]);
    expect(result.effects[0].text).toBe("🏆 Leaderboard\n1. Amy - 50 pts\n2. bob - 50 pts");
  });

  // @spec LB-098
  it("LB-098: returns no effects without a text source name", async () => {
    expect(await lurk({ sourceName: "" })).toEqual({ success: true, effects: [] });
    expect(awards()).toHaveLength(2);
  });
});
