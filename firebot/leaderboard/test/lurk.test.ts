// Lurk points: a timer pays everyone in chat for the minutes they were there while the stream is live.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import initSqlJs, { type SqlJsStatic } from "sql.js";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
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
  if (!fs.existsSync(databaseFile())) {
    return [];
  }
  const db = new SQL.Database(fs.readFileSync(databaseFile()));
  try {
    const rows =
      db.exec(
        "SELECT user_id, user, at, points, data FROM points ORDER BY rowid",
      )[0]?.values ?? [];
    return rows.map(([userId, user, at, points, data]) => ({
      userId,
      user,
      at,
      points,
      data: JSON.parse(data as string),
    }));
  } finally {
    db.close();
  }
}

const names = () => awards().map((award) => award.user);

// The last-seen times the script keeps, by user ID.
function seen(): Record<string, string> {
  if (!fs.existsSync(databaseFile())) {
    return {};
  }
  const db = new SQL.Database(fs.readFileSync(databaseFile()));
  try {
    const rows =
      db.exec("SELECT user_id, seen_at FROM lurk_seen")[0]?.values ?? [];
    return Object.fromEntries(rows as [string, string][]);
  } catch {
    return {};
  } finally {
    db.close();
  }
}

// A chatter as Twitch lists one.
const viewer = (
  userName: string,
  userDisplayName = userName,
  userId = `id-${userName}`,
) => ({
  userId,
  userName,
  userDisplayName,
});

type Parameters = Partial<RunRequest["parameters"]>;

function lurk(
  parameters: Parameters = {},
  type: RunRequest["trigger"]["type"] = "timer",
) {
  return leaderboard.run({
    parameters: {
      place: 0,
      sourceName: "Leaderboard",
      lurk: true,
      ...parameters,
    },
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
const restartFirebot = () =>
  delete (globalThis as Record<symbol, unknown>)[SHARED];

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
  it.each(["timer", "scheduled_task"] as const)(
    "LB-091: pays 5 points a minute to everyone in chat from a %s",
    async (type) => {
      await lurk({}, type);
      after(MINUTE);
      expect(await lurk({}, type)).toMatchObject({ success: true });
      const at = new Date(START + MINUTE).toISOString();
      expect(awards()).toEqual([
        {
          userId: "id-amy",
          user: "Amy",
          at,
          points: 5,
          data: { type: "lurk" },
        },
        {
          userId: "id-bob",
          user: "bob",
          at,
          points: 5,
          data: { type: "lurk" },
        },
      ]);
    },
  );

  // @spec LB-091
  it.each([
    [30 * SECOND, 3],
    [45 * SECOND, 4],
    [MINUTE, 5],
    [MINUTE + 12 * SECOND, 6],
    [2 * MINUTE, 10],
  ])(
    "LB-091: pays for the %i ms since the viewer was last seen",
    async (wait, points) => {
      await lurk();
      after(wait);
      await lurk();
      expect(awards().map((award) => award.points)).toEqual([points, points]);
    },
  );

  // @spec LB-091
  it("LB-091: pays a viewer listed twice once", async () => {
    getChatters = vi.fn(async () => [viewer("amy"), viewer("amy")]);
    await lurk();
    after(MINUTE);
    await lurk();
    expect(names()).toEqual(["amy"]);
  });

  // @spec LB-091
  it("LB-091: accepts the parameter saved as text", async () => {
    await lurk({ lurk: "true" });
    after(MINUTE);
    await lurk({ lurk: "true" });
    expect(awards()).toHaveLength(2);
  });

  // @spec LB-091
  it("LB-091: pays a viewer for each of their minutes, sets each last-seen time to now", async () => {
    for (let minute = 0; minute < 5; minute += 1) {
      await lurk();
      after(MINUTE);
    }
    expect(
      awards()
        .filter((award) => award.userId === "id-amy")
        .map((award) => award.points),
    ).toEqual([5, 5, 5, 5]);
    expect(seen()["id-amy"]).toBe(new Date(START + 4 * MINUTE).toISOString());
  });

  // @spec LB-091
  it("LB-091: saves the records and the last-seen times together", async () => {
    await lurk();
    after(MINUTE);
    await lurk();
    expect(awards()).toHaveLength(2);
    expect(Object.keys(seen()).sort()).toEqual(["id-amy", "id-bob"]);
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
    after(MINUTE);
    await lurk({ excludedUsers: " @NightBot, excluded name" });
    expect(names()).toEqual(["amy"]);
    expect(Object.keys(seen())).toEqual(["id-amy"]);
  });

  // @spec LB-093
  it.each([0, SECOND, 10 * SECOND, 29 * SECOND + 999])(
    "LB-093: pays nothing and keeps the last-seen time %i ms after a run",
    async (wait) => {
      await lurk();
      after(wait);
      expect(await lurk()).toEqual({ success: true, effects: [] });
      expect(awards()).toHaveLength(0);
      expect(seen()["id-amy"]).toBe(new Date(START).toISOString());
    },
  );

  // @spec LB-093
  it("LB-093: pays the whole time once, when a run skipped for being early is followed by a later one", async () => {
    await lurk();
    after(20 * SECOND);
    await lurk();
    after(40 * SECOND);
    await lurk();
    expect(awards().map((award) => award.points)).toEqual([5, 5]);
  });

  // @spec LB-093
  it("LB-093: remembers the last-seen time after Firebot restarts", async () => {
    await lurk();
    restartFirebot();
    after(10 * SECOND);
    await lurk();
    expect(awards()).toHaveLength(0);
    after(50 * SECOND);
    await lurk();
    expect(awards()).toHaveLength(2);
  });

  // @spec LB-093
  it("LB-093: pays once when two runs overlap", async () => {
    await lurk();
    after(MINUTE);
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
  ])(
    "LB-095: writes nothing when the chatter list is %s, and a later run still pays",
    async (_, answer) => {
      await lurk();
      const before = seen();
      getChatters = vi.fn(answer);
      after(MINUTE);
      expect(await lurk()).toEqual({ success: true, effects: [] });
      expect(seen()).toEqual(before);
      getChatters = vi.fn(async () => [viewer("amy")]);
      after(MINUTE);
      await lurk();
      expect(names()).toEqual(["amy"]);
      expect(awards()[0].points).toBe(10);
    },
  );

  // @spec LB-095
  it("LB-095: writes nothing when the first chatter list is empty", async () => {
    getChatters = vi.fn(async () => []);
    expect(await lurk()).toEqual({ success: true, effects: [] });
    expect(fs.existsSync(databaseFile())).toBe(false);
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
  it.each(["command", "hotkey", "manual", "channel_reward"] as const)(
    "LB-096: does nothing from a %s",
    async (type) => {
      expect(await lurk({ place: 1 }, type)).toEqual({
        success: true,
        effects: [],
      });
      expect(fs.existsSync(databaseFile())).toBe(false);
      expect(getChatters).not.toHaveBeenCalled();
    },
  );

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
    await lurk();
    after(MINUTE);
    const result = await lurk();
    expect(result.effects.map((effect) => effect.type)).toEqual([OBS]);
    expect(result.effects[0].text).toBe(
      "🏆 Leaderboard\n1. Amy - 5 pts\n2. bob - 5 pts",
    );
  });

  // @spec LB-098
  it("LB-098: returns no effects without a text source name", async () => {
    await lurk({ sourceName: "" });
    after(MINUTE);
    expect(await lurk({ sourceName: "" })).toEqual({
      success: true,
      effects: [],
    });
    expect(awards()).toHaveLength(2);
  });

  // @spec LB-126
  it("LB-126: keeps last-seen times in the database's lurk_seen table", async () => {
    await lurk();
    expect(seen()).toEqual({
      "id-amy": new Date(START).toISOString(),
      "id-bob": new Date(START).toISOString(),
    });
  });

  // @spec LB-127
  it("LB-127: pays a first sighting nothing and starts the clock", async () => {
    expect(await lurk()).toEqual({ success: true, effects: [] });
    expect(awards()).toHaveLength(0);
    expect(Object.keys(seen()).sort()).toEqual(["id-amy", "id-bob"]);
  });

  // @spec LB-127
  it.each([2 * MINUTE + SECOND, 5 * MINUTE, 60 * MINUTE])(
    "LB-127: pays nothing after a gap of %i ms and restarts the clock",
    async (gap) => {
      await lurk();
      after(gap);
      await lurk();
      expect(awards()).toHaveLength(0);
      expect(seen()["id-amy"]).toBe(new Date(START + gap).toISOString());
      after(MINUTE);
      await lurk();
      expect(awards().map((award) => award.points)).toEqual([5, 5]);
    },
  );

  // @spec LB-127
  it("LB-127: pays only for the minutes of a stay, not for a gap between two stays", async () => {
    await lurk();
    after(MINUTE);
    await lurk();
    getChatters = vi.fn(async () => [viewer("bob")]);
    after(MINUTE);
    await lurk();
    getChatters = vi.fn(async () => [viewer("amy"), viewer("bob")]);
    after(MINUTE);
    await lurk();
    after(MINUTE);
    await lurk();
    const amy = awards().filter((award) => award.userId === "id-amy");
    expect(amy.map((award) => award.points)).toEqual([5, 5]);
  });

  // @spec LB-128
  it("LB-128: removes the last-seen time of a viewer who is no longer listed", async () => {
    await lurk();
    getChatters = vi.fn(async () => [viewer("amy")]);
    after(MINUTE);
    await lurk();
    expect(Object.keys(seen())).toEqual(["id-amy"]);
  });

  // @spec LB-128
  it("LB-128: removes the last-seen time of a listed viewer who may not be awarded", async () => {
    await lurk();
    after(MINUTE);
    await lurk({ excludedUsers: "bob" });
    expect(Object.keys(seen())).toEqual(["id-amy"]);
  });

  // @spec LB-094, LB-095
  it.each([
    ["offline", async () => null],
    [
      "unreadable",
      async () => {
        throw new Error("no");
      },
    ],
  ])(
    "LB-094: leaves every last-seen time alone when the stream is %s",
    async (_, answer) => {
      await lurk();
      getStream = vi.fn(answer);
      after(MINUTE);
      expect(await lurk()).toEqual({ success: true, effects: [] });
      expect(Object.keys(seen()).sort()).toEqual(["id-amy", "id-bob"]);
    },
  );
});
