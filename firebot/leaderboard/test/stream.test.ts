// Chat points and stream sessions.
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
import type { RunRequest, ScriptResult } from "../src/leaderboard";
import { logLines } from "./logfile";

const START = Date.parse("2026-12-09T20:00:00.000Z");
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const OBS = "firebot:obs-set-source-text";
const CHAT = "firebot:chat";
// Where the script keeps what must outlive a reload of the script file.
const SHARED = Symbol.for("stream-scripts.leaderboard");

let SQL: SqlJsStatic;
let root: string;
let dataDir: string;
// When the stream now live started; null while offline.
let liveSince: number | null;
let getStream: ReturnType<typeof vi.fn>;
let ask: ReturnType<typeof vi.fn>;
let answers: ((value: unknown) => void)[];
let processEffects: ReturnType<typeof vi.fn>;
let send: ReturnType<typeof vi.fn>;
let info: ReturnType<typeof vi.fn>;

const databaseFile = () => path.join(dataDir, "points.sqlite");

function select(sql: string): any[] {
  if (!fs.existsSync(databaseFile())) {
    return [];
  }
  const db = new SQL.Database(fs.readFileSync(databaseFile()));
  try {
    return db.exec(sql)[0]?.values ?? [];
  } finally {
    db.close();
  }
}

const awards = () =>
  select("SELECT user, points, data FROM points ORDER BY rowid").map(
    ([user, points, data]) => ({
      user,
      points,
      data: JSON.parse(data),
    }),
  );
const topAwards = () =>
  awards().filter((award) => award.data.type === "top-chatter");
const sessions = () =>
  select("SELECT id, ended_at, outcome FROM stream_sessions ORDER BY rowid");
const openSessions = () => sessions().filter(([, ended]) => ended === null);
const chatters = () =>
  select("SELECT user, position, messages FROM stream_chatters ORDER BY rowid");
// The sender is still noted as active that month, so the database may exist.
const expectNothingCounted = () =>
  expect([sessions(), chatters(), awards()]).toEqual([[], [], []]);

type Parameters = Partial<RunRequest["parameters"]>;

function request(
  trigger: RunRequest["trigger"],
  parameters: Parameters = {},
): RunRequest {
  return {
    parameters: {
      place: 0,
      sourceName: "Leaderboard",
      excludedUsers: "",
      endStream: false,
      ...parameters,
    },
    scriptDataDir: dataDir,
    trigger,
    firebot: {
      accounts: {
        streamer: { username: "thestreamer", userId: "900", loggedIn: true },
        bot: { username: "thebot", userId: "901", loggedIn: true },
      },
    },
    modules: {
      logger: { info },
      twitchApi: { streams: { getStreamersCurrentStream: getStream } },
      frontendCommunicator: { fireEventAsync: ask, send },
      effectRunner: { processEffects },
    },
  };
}

interface ChatOptions extends Parameters {
  userId?: string;
  displayName?: string;
  type?: "event" | "manual";
}

function chat(
  username: string,
  {
    userId = `id-${username}`,
    displayName,
    type = "event",
    ...parameters
  }: ChatOptions = {},
) {
  return leaderboard.run(
    request(
      {
        type,
        metadata: {
          username,
          userId,
          event: { id: "chat-message" },
          eventSource: { id: "twitch" },
          eventData: {
            username,
            userId,
            userDisplayName: displayName ?? username,
            messageText: "hi",
          },
        },
      },
      parameters,
    ),
  );
}

const offline = (type: "event" | "manual" = "event", parameters?: Parameters) =>
  leaderboard.run(
    request(
      {
        type,
        metadata: {
          username: "thestreamer",
          userId: "900",
          event: { id: "stream-offline" },
          eventSource: { id: "twitch" },
          eventData: { username: "thestreamer", userId: "900" },
        },
      },
      parameters,
    ),
  );

const online = (type: "event" | "manual" = "event") =>
  leaderboard.run(
    request({
      type,
      metadata: {
        username: "thestreamer",
        userId: "900",
        event: { id: "stream-online" },
        eventSource: { id: "twitch" },
        eventData: { username: "thestreamer", userId: "900" },
      },
    }),
  );

const raidOut = (type: "event" | "manual" = "event", parameters?: Parameters) =>
  leaderboard.run(
    request(
      {
        type,
        metadata: {
          username: "thestreamer",
          userId: "900",
          event: { id: "raid-sent-off" },
          eventSource: { id: "twitch" },
          eventData: {
            username: "thestreamer",
            userId: "900",
            userDisplayName: "TheStreamer",
            raidTargetUsername: "friend",
            raidTargetUserId: "902",
            raidTargetUserDisplayName: "Friend",
            viewerCount: 25,
          },
        },
      },
      parameters,
    ),
  );

const endStream = (
  type: RunRequest["trigger"]["type"] = "hotkey",
  username = "thestreamer",
  userId: string | undefined = undefined,
) =>
  leaderboard.run(
    request(
      { type, metadata: { username, userId } },
      { endStream: true, place: "" },
    ),
  );

const after = (ms: number) => vi.advanceTimersByTime(ms);

// Answers the oldest waiting dialog and lets the script act on it.
async function answer(value: unknown) {
  answers.shift()!(value);
  for (let i = 0; i < 20; i += 1) {
    await Promise.resolve();
  }
}

const types = (result: ScriptResult) =>
  result.effects.map((effect) => effect.type);
const announcement = (name: string) =>
  `🏆 ${name} chatted the most this stream and earns 1000 points!`;
const ranEffects = () =>
  processEffects.mock.calls.flatMap(([context]) => context.effects.list);

beforeAll(async () => {
  SQL = await initSqlJs();
});

beforeEach(() => {
  vi.useFakeTimers({ now: START });
  root = fs.mkdtempSync(path.join(os.tmpdir(), "leaderboard-stream-test-"));
  dataDir = path.join(root, "script-data", "leaderboard");
  delete (globalThis as Record<symbol, unknown>)[SHARED];
  liveSince = START;
  getStream = vi.fn(async () =>
    liveSince === null ? null : { startDate: new Date(liveSince) },
  );
  answers = [];
  ask = vi.fn(() => new Promise((resolve) => answers.push(resolve)));
  processEffects = vi.fn(async () => {});
  send = vi.fn();
  info = vi.fn();
});

afterEach(() => {
  vi.useRealTimers();
  fs.rmSync(root, { recursive: true, force: true });
});

describe("stream sessions", () => {
  // @spec LB-028
  it("LB-028: opens one session on the first message while live", async () => {
    expect(await chat("amy")).toMatchObject({ success: true });
    after(1000);
    await chat("bob");
    expect(openSessions()).toHaveLength(1);
    expect(chatters()).toEqual([
      ["amy", 1, 1],
      ["bob", 2, 1],
    ]);
  });

  // @spec LB-029
  it.each([
    ["the streamer", "thestreamer", { userId: "900" }],
    ["the streamer by name", "TheStreamer", { userId: "5" }],
    ["the bot", "thebot", { userId: "901" }],
    ["an excluded name", "nightbot", { excludedUsers: "nightbot" }],
    ["no user ID", "amy", { userId: "" }],
    ["a simulated event", "amy", { type: "manual" as const }],
  ])("LB-029: records nothing for %s", async (_, username, options) => {
    const result = await chat(username, options);
    expect(result).toEqual({ success: true, effects: [] });
    expect(fs.existsSync(dataDir)).toBe(false);
  });

  // @spec LB-029
  it("LB-029: does not exclude a viewer for the name of an account that is not logged in", async () => {
    const run = request({
      type: "event",
      metadata: {
        username: "bot",
        userId: "7",
        event: { id: "chat-message" },
        eventSource: { id: "twitch" },
      },
    });
    run.firebot = { accounts: { bot: { username: "Bot", loggedIn: false } } };
    await leaderboard.run(run);
    expect(chatters()).toEqual([["bot", 1, 1]]);
  });

  // @spec LB-030
  it.each([
    ["nightbot", "NightBot", " moobot , @nightbot "],
    ["amy", "Amy Display", "amy display"],
    ["amy", "Amy", "AMY"],
  ])(
    "LB-030: excludes %s shown as %s with %j",
    async (username, displayName, excludedUsers) => {
      await chat(username, { displayName, excludedUsers });
      expect(chatters()).toEqual([]);
    },
  );

  // @spec LB-030
  it("LB-030: excludes whole names only", async () => {
    await chat("amy", { excludedUsers: "am, amyx,," });
    expect(chatters()).toHaveLength(1);
  });

  // @spec LB-031
  it("LB-031: does not start a session while offline", async () => {
    liveSince = null;
    expect(await chat("amy")).toEqual({ success: true, effects: [] });
    expectNothingCounted();
  });

  // @spec LB-031
  it("LB-031: counts the first message after going live", async () => {
    liveSince = null;
    await chat("early");
    liveSince = START + 1000;
    after(1000);
    await chat("amy");
    expect(chatters()).toEqual([["amy", 1, 1]]);
  });

  // @spec LB-031
  it("LB-031: counts nothing offline into an open session", async () => {
    await chat("amy");
    liveSince = null;
    after(2 * MINUTE);
    await chat("amy");
    await chat("bob");
    expect(chatters()).toEqual([["amy", 1, 1]]);
  });

  // @spec LB-031
  it.each([
    ["throws", () => Promise.reject(new Error("api down"))],
    [
      "throws at once",
      () => {
        throw new Error("api down");
      },
    ],
  ])("LB-031: records nothing when the status check %s", async (_, check) => {
    getStream.mockImplementation(check);
    expect(await chat("amy")).toEqual({ success: true, effects: [] });
    expectNothingCounted();
  });

  // @spec LB-031
  it("LB-031: records nothing without the Twitch API", async () => {
    const run = request({
      type: "event",
      metadata: {
        username: "amy",
        userId: "1",
        event: { id: "chat-message" },
        eventSource: { id: "twitch" },
      },
    });
    run.modules = {};
    expect(await leaderboard.run(run)).toEqual({ success: true, effects: [] });
    expectNothingCounted();
  });

  // @spec LB-031
  it("LB-031: gives up on a status check after 5 seconds and ignores a late answer", async () => {
    let late!: (stream: unknown) => void;
    getStream.mockImplementationOnce(
      () => new Promise((resolve) => (late = resolve)),
    );
    let result: ScriptResult | undefined;
    const running = chat("amy").then((value) => (result = value));
    await vi.advanceTimersByTimeAsync(4999);
    expect(result).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    await running;
    expect(result).toEqual({ success: true, effects: [] });
    late({ startDate: new Date(START) });
    await vi.advanceTimersByTimeAsync(0);
    expectNothingCounted();
    await chat("bob"); // asks again
    expect(getStream).toHaveBeenCalledTimes(2);
    expect(chatters()).toEqual([["bob", 1, 1]]);
  });

  // @spec LB-031
  it("LB-031: reuses a live answer for a minute", async () => {
    await chat("amy");
    after(30_000);
    await chat("bob");
    expect(getStream).toHaveBeenCalledTimes(1);
    after(30_000);
    await chat("cat");
    expect(getStream).toHaveBeenCalledTimes(2);
  });

  // @spec LB-032, LB-039
  it("LB-032: carries on after the stream drops and Firebot restarts", async () => {
    await chat("amy");
    liveSince = null;
    after(3 * HOUR);
    delete (globalThis as Record<symbol, unknown>)[SHARED]; // a restart
    liveSince = Date.now();
    await chat("amy");
    await chat("bob");
    expect(openSessions()).toHaveLength(1);
    expect(chatters()).toEqual([
      ["amy", 1, 2],
      ["bob", 2, 1],
    ]);
    expect(awards().map(({ user, points }) => [user, points])).toEqual([
      ["amy", 500],
      ["bob", 300],
    ]);
  });

  // @spec LB-033
  it("LB-033: opens no new session for a broadcast the streamer has ended", async () => {
    await chat("amy");
    after(MINUTE);
    await endStream();
    after(2 * MINUTE);
    expect(await chat("bob")).toEqual({ success: true, effects: [] });
    expect(sessions()).toHaveLength(1);
    expect(awards()).toHaveLength(2);
  });

  // @spec LB-033, LB-028
  it("LB-033: opens a new session for a stream started after the end", async () => {
    await chat("amy");
    after(MINUTE);
    await endStream();
    after(5 * MINUTE);
    liveSince = Date.now();
    await chat("bob");
    expect(sessions()).toHaveLength(2);
    expect(openSessions()).toHaveLength(1);
    expect(awards().at(-1)).toMatchObject({ user: "bob", points: 500 });
  });

  // @spec LB-033
  it.each(["hotkey", "dialog"])(
    "LB-033: counts the new stream after the previous one is ended late by %s",
    async (how) => {
      await chat("amy");
      await offline();
      after(20 * HOUR);
      liveSince = Date.now();
      after(MINUTE);
      if (how === "hotkey") {
        await endStream();
      } else {
        await answer("yes");
      }
      after(MINUTE);
      await chat("bob");
      expect(sessions().map(([, , outcome]) => outcome)).toEqual([
        "ended",
        null,
      ]);
      expect(awards().at(-1)).toMatchObject({ user: "bob", points: 500 });
    },
  );

  // @spec LB-033
  it("LB-033: stays closed when a session carried into this stream is ended", async () => {
    await chat("amy");
    after(HOUR);
    liveSince = Date.now(); // dropped and back
    await chat("amy");
    await endStream();
    after(MINUTE);
    await chat("bob");
    expect(sessions()).toHaveLength(1);
  });

  // @spec LB-034
  it("LB-034: expires a session when the next stream starts over 8 hours later", async () => {
    await chat("amy");
    after(8 * HOUR + 1000);
    liveSince = Date.now();
    await chat("bob");
    expect(sessions().map(([, , outcome]) => outcome)).toEqual([
      "expired",
      null,
    ]);
    expect(topAwards()).toEqual([]);
    expect(awards().at(-1)).toMatchObject({ user: "bob", points: 500 });
  });

  // @spec LB-034
  it("LB-034: keeps a session when the next stream starts within 8 hours", async () => {
    await chat("amy");
    after(8 * HOUR);
    liveSince = Date.now();
    await chat("bob");
    expect(sessions()).toHaveLength(1);
  });

  // @spec LB-034
  it("LB-034: keeps the session of a stream that stays live through a long silence", async () => {
    await chat("amy");
    after(20 * HOUR);
    await chat("bob");
    expect(sessions()).toHaveLength(1);
  });

  // @spec LB-035
  it("LB-035: adds the session tables to an existing database", async () => {
    const db = new SQL.Database();
    db.exec(`
      CREATE TABLE points (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, user TEXT NOT NULL, at TEXT NOT NULL,
        points INTEGER NOT NULL, type TEXT NOT NULL, data TEXT NOT NULL);
      INSERT INTO points VALUES ('a', '1', 'old', '2026-11-01T20:00:00.000Z', 5, 'bonus', '{"type":"bonus"}');
      PRAGMA user_version = 1;
    `);
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(databaseFile(), db.export());
    db.close();
    expect(await chat("amy")).toMatchObject({ success: true });
    expect(select("PRAGMA user_version")).toEqual([[1]]);
    expect(awards().map((award) => award.user)).toEqual(["old", "amy"]);
    expect(chatters()).toHaveLength(1);
  });

  // @spec LB-035
  it("LB-035: still records support points once the session tables exist", async () => {
    await chat("amy");
    await leaderboard.run(
      request({
        type: "event",
        metadata: {
          username: "amy",
          userId: "id-amy",
          event: { id: "cheer" },
          eventSource: { id: "twitch" },
          eventData: { bits: 100 },
        },
      }),
    );
    expect(awards().map((award) => award.points)).toEqual([500, 50]);
    expect(chatters()).toHaveLength(1);
  });

  // @spec LB-036
  it("LB-036: does not write the database for a message that does not count", async () => {
    await chat("amy");
    const before = fs.statSync(databaseFile()).ino;
    after(59_000);
    expect(await chat("amy")).toEqual({ success: true, effects: [] });
    // Every write renames a new file over the old one.
    expect(fs.statSync(databaseFile()).ino).toBe(before);
    expect(getStream).toHaveBeenCalledTimes(1);
  });

  // @spec LB-007
  it.each(["amy", "offline"])(
    "LB-007: reports a bad database to a chat message (%s)",
    async (who) => {
      if (who === "offline") {
        liveSince = null;
      }
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(databaseFile(), "nope");
      expect(await chat(who)).toMatchObject({ success: false, effects: [] });
      expect(fs.readFileSync(databaseFile(), "utf8")).toBe("nope");
    },
  );
});

describe("stream started event", () => {
  beforeEach(() => {
    liveSince = null; // Twitch has not caught up yet
  });

  // @spec LB-052
  it("LB-052: stores the time and returns no effects", async () => {
    expect(await online()).toEqual({ success: true, effects: [] });
    expect(select("SELECT live_since FROM stream_online")).toEqual([
      [new Date(START).toISOString()],
    ]);
    after(HOUR);
    await online();
    expect(select("SELECT live_since FROM stream_online")).toEqual([
      [new Date(START + HOUR).toISOString()],
    ]);
  });

  // @spec LB-052
  it("LB-052: changes nothing for a simulated event", async () => {
    expect(await online("manual")).toEqual({ success: true, effects: [] });
    expect(fs.existsSync(dataDir)).toBe(false);
  });

  // @spec LB-051
  it.each([
    ["offline", async () => null],
    ["unreadable", async () => Promise.reject(new Error("api down"))],
  ])(
    "LB-051: counts early chatters while the status is %s",
    async (_, status) => {
      getStream.mockImplementation(status);
      await online();
      after(5 * MINUTE - 1);
      await chat("amy");
      expect(awards()).toMatchObject([{ user: "amy", points: 500 }]);
    },
  );

  // @spec LB-051, LB-031
  it("LB-051: stops trusting the event after 5 minutes", async () => {
    await online();
    after(5 * MINUTE);
    await chat("amy");
    expect(chatters()).toEqual([]);
  });

  // @spec LB-051
  it("LB-051: stops trusting the event once the stream has ended", async () => {
    await online();
    after(MINUTE);
    await offline();
    await chat("amy");
    expect(chatters()).toEqual([]);
  });

  // @spec LB-051, LB-031
  it("LB-051: does not apply the event to a message that arrived before it", async () => {
    let release!: (stream: unknown) => void;
    getStream.mockImplementationOnce(
      () => new Promise((resolve) => (release = resolve)),
    );
    const amy = chat("amy");
    await vi.advanceTimersByTimeAsync(1000);
    await online();
    release(null);
    await amy;
    expect(chatters()).toEqual([]);
  });

  // @spec LB-051
  it("LB-051: keeps one session when Twitch catches up", async () => {
    await online();
    await chat("amy");
    after(MINUTE);
    liveSince = START - 5000;
    await chat("bob");
    expect(sessions()).toHaveLength(1);
    expect(chatters()).toHaveLength(2);
  });

  // @spec LB-051, LB-034
  it("LB-051: expires yesterday's session for the stream that just started", async () => {
    liveSince = START;
    await chat("amy");
    await offline();
    liveSince = null;
    after(20 * HOUR);
    delete (globalThis as Record<symbol, unknown>)[SHARED];
    await online();
    await chat("bob");
    expect(sessions().map(([, , outcome]) => outcome)).toEqual([
      "expired",
      null,
    ]);
  });
});

describe("cost of a chat message", () => {
  // @spec LB-036
  it("LB-036: loads sql.js once, across script reloads", async () => {
    await chat("amy");
    const shared = (globalThis as any)[SHARED];
    const loaded = shared.sqlite;
    expect(loaded).toBeDefined();
    vi.resetModules();
    const reloaded = await import("../src/leaderboard");
    await reloaded.run(
      request({
        type: "event",
        metadata: {
          username: "bob",
          userId: "2",
          event: { id: "chat-message" },
          eventSource: { id: "twitch" },
        },
      }),
    );
    expect(shared.sqlite).toBe(loaded);
  });

  // @spec LB-036
  it("LB-036: does not check every record again while the database is unchanged", async () => {
    for (const name of ["amy", "bob", "cat"]) {
      await chat(name);
    }
    await chat("amy"); // checks the file as last written
    const parse = vi.spyOn(JSON, "parse");
    await chat("amy");
    await chat("bob");
    expect(parse).not.toHaveBeenCalled();
    parse.mockRestore();
  });

  // @spec LB-007
  it("LB-007: reports a record damaged after the database was last checked", async () => {
    await chat("amy");
    await chat("amy");
    const db = new SQL.Database(fs.readFileSync(databaseFile()));
    db.run("UPDATE points SET data = 'nope'");
    fs.writeFileSync(databaseFile(), db.export());
    db.close();
    const damaged = fs.readFileSync(databaseFile());
    for (let i = 0; i < 2; i += 1) {
      expect(await chat("amy")).toMatchObject({ success: false, effects: [] });
    }
    expect(fs.readFileSync(databaseFile()).equals(damaged)).toBe(true);
  });
});

describe("chat points", () => {
  // @spec LB-037
  it("LB-037: awards the first three chatters", async () => {
    for (const name of ["amy", "bob", "cat", "dan"]) {
      await chat(name);
      after(1000);
    }
    const [session] = sessions();
    expect(awards()).toEqual([
      {
        user: "amy",
        points: 500,
        data: { type: "first-chat", place: 1, sessionId: session[0] },
      },
      {
        user: "bob",
        points: 300,
        data: { type: "first-chat", place: 2, sessionId: session[0] },
      },
      {
        user: "cat",
        points: 100,
        data: { type: "first-chat", place: 3, sessionId: session[0] },
      },
    ]);
  });

  // @spec LB-037
  it("LB-037: awards a viewer once, however often they chat", async () => {
    await chat("amy");
    after(2 * MINUTE);
    await chat("amy");
    expect(awards()).toHaveLength(1);
  });

  // @spec LB-037
  it("LB-037: keeps arrival order for messages that arrive together", async () => {
    await Promise.all([chat("amy"), chat("bob"), chat("amy")]);
    expect(chatters()).toEqual([
      ["amy", 1, 1],
      ["bob", 2, 1],
    ]);
    expect(awards()).toHaveLength(2);
  });

  // @spec LB-037
  it("LB-037: keeps arrival order when a later message's status check answers first", async () => {
    let first!: (stream: unknown) => void;
    getStream.mockImplementationOnce(
      () => new Promise((resolve) => (first = resolve)),
    );
    const amy = chat("amy");
    await vi.advanceTimersByTimeAsync(0);
    await online(); // forgets the pending check, so the next message asks again
    const bob = chat("bob");
    await vi.advanceTimersByTimeAsync(0);
    first({ startDate: new Date(START) });
    await Promise.all([amy, bob]);
    expect(chatters()).toEqual([
      ["amy", 1, 1],
      ["bob", 2, 1],
    ]);
  });

  // @spec LB-039
  it("LB-039: times a message from its arrival, however long it waits to be counted", async () => {
    let first!: (stream: unknown) => void;
    getStream.mockImplementationOnce(
      () => new Promise((resolve) => (first = resolve)),
    );
    const amy = chat("amy");
    await vi.advanceTimersByTimeAsync(0);
    await online(); // forgets the pending check, so the next message asks again
    const bob = chat("bob");
    await vi.advanceTimersByTimeAsync(4000);
    first({ startDate: new Date(START) });
    await Promise.all([amy, bob]);
    after(MINUTE - 4000);
    await chat("bob"); // 60 seconds after bob's first message arrived
    expect(chatters()).toEqual([
      ["amy", 1, 1],
      ["bob", 2, 2],
    ]);
  });

  // @spec LB-029, LB-037
  it("LB-037: skips excluded accounts when handing out places", async () => {
    await chat("thebot", { userId: "901" });
    await chat("amy");
    expect(awards()).toMatchObject([{ user: "amy", points: 500 }]);
  });

  // @spec LB-038
  it("LB-038: updates OBS when a message earns points, with no chat message", async () => {
    const result = await chat("amy");
    expect(types(result)).toEqual([OBS]);
    expect(result.effects[0].text).toBe("🏆 Leaderboard\n1. amy - 500 pts");
  });

  // @spec LB-038, LB-036
  it("LB-038: returns no effects for a counted message that earns nothing", async () => {
    await chat("amy");
    after(MINUTE);
    expect(await chat("amy")).toEqual({ success: true, effects: [] });
  });

  // @spec LB-038
  it("LB-038: returns no OBS effect without a text source name", async () => {
    expect(await chat("amy", { sourceName: "" })).toEqual({
      success: true,
      effects: [],
    });
  });

  // @spec LB-039
  it("LB-039: counts at most one message per viewer per minute", async () => {
    await chat("amy"); // 0s: counts
    after(30_000);
    await chat("amy"); // 30s
    after(29_999);
    await chat("amy"); // 59.999s
    expect(chatters()).toEqual([["amy", 1, 1]]);
    after(1);
    await chat("amy"); // 60s: counts
    after(59_000);
    await chat("amy");
    expect(chatters()).toEqual([["amy", 1, 2]]);
  });

  // @spec LB-040
  it("LB-040: gives 1000 points to the viewer with the most counted messages, not the most messages", async () => {
    for (let i = 0; i < 20; i += 1) {
      await chat("spammer");
    }
    await chat("regular");
    after(MINUTE);
    await chat("regular");
    await endStream();
    expect(topAwards()).toEqual([
      {
        user: "regular",
        points: 1000,
        data: { type: "top-chatter", messages: 2, sessionId: sessions()[0][0] },
      },
    ]);
  });

  // @spec LB-040
  it("LB-040: breaks a tie in favour of who reached the count first", async () => {
    await chat("amy");
    await chat("bob");
    after(MINUTE);
    await chat("bob");
    after(1000);
    await chat("amy");
    await endStream();
    expect(topAwards()).toMatchObject([{ user: "bob" }]);
  });

  // @spec LB-040
  it("LB-040: counts only the session being ended", async () => {
    await chat("amy");
    after(MINUTE);
    await chat("amy");
    await endStream();
    after(MINUTE);
    liveSince = Date.now();
    await chat("bob");
    await endStream();
    expect(topAwards().map((award) => award.user)).toEqual(["amy", "bob"]);
  });
});

describe("ending a stream", () => {
  // @spec LB-041
  it("LB-041: asks with two buttons and nothing to type, and returns before the answer", async () => {
    await chat("amy");
    expect(await offline()).toEqual({ success: true, effects: [] });
    expect(ask).toHaveBeenCalledTimes(1);
    const [name, options] = ask.mock.calls[0];
    expect(name).toBe("openGetInputModal");
    expect(options).toMatchObject({
      config: {
        inputType: "hidden",
        model: "yes",
        label: expect.any(String),
        saveText: "Yes, end stream",
      },
      validation: { required: true },
    });
    expect(options.config.descriptionText).toContain(
      "whoever has chatted the most when you press Yes",
    );
    expect(options.config.descriptionText).not.toMatch(
      /save|type|leave "yes"/i,
    );
    expect(options.config.descriptionText).toContain("right now <b>amy</b>");
    expect(openSessions()).toHaveLength(1);
    expect(topAwards()).toEqual([]);
  });

  // @spec LB-041
  it("LB-041: escapes the name shown in the dialog, which renders HTML", async () => {
    await chat("amy", { displayName: "<b>amy&</b>" });
    await offline();
    expect(ask.mock.calls[0][1].config.descriptionText).toContain(
      "&lt;b&gt;amy&amp;&lt;/b&gt;",
    );
  });

  // @spec LB-042, LB-050
  it.each(["yes", " YES "])(
    "LB-042: ends the stream when answered %j",
    async (value) => {
      await chat("amy");
      await offline();
      await answer(value);
      expect(openSessions()).toEqual([]);
      expect(topAwards()).toMatchObject([{ user: "amy", points: 1000 }]);
      expect(ranEffects()).toEqual([
        expect.objectContaining({
          id: expect.any(String),
          type: OBS,
          text: "🏆 Leaderboard\n1. amy - 1500 pts",
        }),
        expect.objectContaining({
          id: expect.any(String),
          type: CHAT,
          message: announcement("amy"),
          chatter: "Bot",
        }),
      ]);
      expect(processEffects.mock.calls[0][0].trigger).toMatchObject({
        type: "event",
      });
    },
  );

  // @spec LB-042
  it("LB-042: runs no OBS update without a text source name", async () => {
    await chat("amy");
    await offline("event", { sourceName: "" });
    await answer("yes");
    expect(ranEffects().map((effect) => effect.type)).toEqual([CHAT]);
  });

  // @spec LB-042
  it("LB-042: does nothing when the session it asked about has already ended", async () => {
    await chat("amy");
    await offline();
    await endStream();
    after(MINUTE);
    liveSince = Date.now();
    await chat("bob");
    await answer("yes");
    expect(openSessions()).toHaveLength(1);
    expect(topAwards()).toHaveLength(1);
    expect(processEffects).not.toHaveBeenCalled();
  });

  // @spec LB-042
  it("LB-042: keeps the award when the effects cannot be run", async () => {
    processEffects.mockRejectedValue(new Error("no effects"));
    await chat("amy");
    await offline();
    await answer("yes");
    expect(topAwards()).toHaveLength(1);
  });

  // Carol leads on a tie, and bob's second message is still waiting behind amy's status check.
  async function queueChat() {
    await chat("carol");
    after(1000);
    await chat("bob");
    after(MINUTE);
    let release!: (stream: unknown) => void;
    getStream.mockImplementationOnce(
      () => new Promise((resolve) => (release = resolve)),
    );
    await online(); // forgets the live answer, so amy's message asks again
    const amy = chat("amy");
    await vi.advanceTimersByTimeAsync(0);
    await online();
    const bob = chat("bob");
    await vi.advanceTimersByTimeAsync(0);
    return {
      counted: Promise.all([amy, bob]),
      release: () => release({ startDate: new Date(START) }),
    };
  }

  // @spec LB-040, LB-047
  it("LB-040: counts chat already waiting before ending, and none that arrives after", async () => {
    const queued = await queueChat();
    const ending = endStream();
    await vi.advanceTimersByTimeAsync(0);
    const late = chat("dan");
    await vi.advanceTimersByTimeAsync(0);
    queued.release();
    await Promise.all([queued.counted, late]);
    expect((await ending).effects.at(-1)).toMatchObject({
      message: announcement("bob"),
    });
    expect(topAwards()).toMatchObject([{ user: "bob", data: { messages: 2 } }]);
    expect(openSessions()).toEqual([]);
    expect(chatters().map(([user]) => user)).toEqual(["carol", "bob", "amy"]);
  });

  // @spec LB-040, LB-042
  it("LB-040: counts chat already waiting before the dialog ends the stream", async () => {
    await offline(); // no session yet, so no dialog
    const queued = await queueChat();
    await offline();
    await answer("yes");
    queued.release();
    await queued.counted;
    await vi.advanceTimersByTimeAsync(0);
    expect(topAwards()).toMatchObject([{ user: "bob", data: { messages: 2 } }]);
    expect(ranEffects().at(-1)).toMatchObject({ message: announcement("bob") });
  });

  // @spec LB-043
  it.each([null, undefined, "no", "", "yes please", 5])(
    "LB-043: leaves the session open when answered %j",
    async (value) => {
      await chat("amy");
      await offline();
      await answer(value);
      expect(openSessions()).toHaveLength(1);
      expect(topAwards()).toEqual([]);
      expect(processEffects).not.toHaveBeenCalled();
    },
  );

  // @spec LB-053
  it("LB-053: raises an error popup when the end cannot be saved", async () => {
    await chat("amy");
    await offline();
    fs.writeFileSync(databaseFile(), "nope");
    await answer("yes");
    expect(send).toHaveBeenCalledTimes(1);
    const [name, message] = send.mock.calls[0];
    expect(name).toBe("error");
    expect(message).toMatch(/not ended/);
    expect(message).toMatch(/End stream/);
    expect(processEffects).not.toHaveBeenCalled();
  });

  // @spec LB-053
  it("LB-053: raises it when the write itself fails", async () => {
    await chat("amy");
    await offline();
    fs.mkdirSync(`${databaseFile()}.tmp`); // the new database cannot be written
    await answer("yes");
    expect(send).toHaveBeenCalledWith(
      "error",
      expect.stringMatching(/not ended/),
    );
    expect(openSessions()).toHaveLength(1);
  });

  // @spec LB-053
  it("LB-053: raises none when only the effects fail, as the stream was ended", async () => {
    processEffects.mockRejectedValue(new Error("no effects"));
    await chat("amy");
    await offline();
    await answer("yes");
    expect(send).not.toHaveBeenCalled();
  });

  // @spec LB-054
  it.each([null, "no", 5])(
    "LB-054: logs that the stream was not ended when answered %j",
    async (value) => {
      await chat("amy");
      await offline();
      const before = logLines(dataDir).length;
      await answer(value);
      expect(logLines(dataDir).slice(before)).toEqual([
        expect.stringMatching(/^stream not ended/),
      ]);
    },
  );

  // @spec LB-043, LB-044
  it("LB-043: asks again the next time the stream ends", async () => {
    await chat("amy");
    await offline();
    await answer(null);
    await offline();
    expect(ask).toHaveBeenCalledTimes(2);
  });

  // @spec LB-044
  it("LB-044: opens one dialog at a time, even across script reloads", async () => {
    await chat("amy");
    await Promise.all([offline(), offline()]);
    vi.resetModules();
    const reloaded = await import("../src/leaderboard");
    await reloaded.run(
      request({
        type: "event",
        metadata: {
          username: "thestreamer",
          event: { id: "stream-offline" },
          eventSource: { id: "twitch" },
        },
      }),
    );
    expect(ask).toHaveBeenCalledTimes(1);
  });

  // @spec LB-045
  it("LB-045: reports a dialog that cannot be opened, and can ask again", async () => {
    await chat("amy");
    ask.mockImplementationOnce(() => {
      throw new Error("no window");
    });
    const result = await offline();
    expect(result).toMatchObject({ success: false, effects: [] });
    expect(result.errorMessage).toBeTruthy();
    expect(openSessions()).toHaveLength(1);
    await offline();
    expect(ask).toHaveBeenCalledTimes(2);
  });

  // @spec LB-045
  it("LB-045: logs a dialog that fails later, and can ask again", async () => {
    await chat("amy");
    ask.mockImplementationOnce(() => Promise.reject(new Error("window gone")));
    await offline();
    for (let i = 0; i < 20; i += 1) {
      await Promise.resolve();
    }
    expect(openSessions()).toHaveLength(1);
    expect(logLines(dataDir).some((line) => line.includes("dialog"))).toBe(
      true,
    );
    await offline();
    expect(ask).toHaveBeenCalledTimes(2);
  });

  // @spec LB-046
  it("LB-046: asks nothing for a simulated event", async () => {
    await chat("amy");
    expect(await offline("manual")).toEqual({ success: true, effects: [] });
    expect(ask).not.toHaveBeenCalled();
  });

  // @spec LB-046
  it("LB-046: asks nothing when no session is open", async () => {
    expect(await offline()).toEqual({ success: true, effects: [] });
    expect(fs.existsSync(dataDir)).toBe(false);
    await chat("amy");
    await endStream();
    await offline();
    expect(ask).not.toHaveBeenCalled();
  });

  // @spec LB-122, LB-050
  it("LB-122: a completed outgoing raid ends the stream without asking", async () => {
    await chat("amy");
    const result = await raidOut();
    expect(result.success).toBe(true);
    expect(types(result)).toEqual([OBS, CHAT]);
    expect(result.effects[1]).toEqual({
      type: CHAT,
      message: announcement("amy"),
      chatter: "Bot",
    });
    expect(openSessions()).toEqual([]);
    expect(topAwards()).toMatchObject([{ user: "amy", points: 1000 }]);
    expect(ask).not.toHaveBeenCalled();
  });

  // @spec LB-122
  it("LB-122: a raid updates no OBS source when none is named", async () => {
    await chat("amy");
    expect(types(await raidOut("event", { sourceName: "" }))).toEqual([CHAT]);
  });

  // @spec LB-122, LB-019
  it("LB-122: a raid ignores the End stream, Place and Lurk points parameters and awards the streamer nothing", async () => {
    await chat("amy");
    await raidOut("event", { endStream: true, place: 1, lurk: true });
    expect(awards().map((award) => award.data.type)).toEqual([
      "first-chat",
      "top-chatter",
    ]);
  });

  // @spec LB-122, LB-046
  it("LB-122: the stream ended event after a raid asks nothing, and chat on that broadcast earns nothing", async () => {
    await chat("amy");
    await raidOut();
    after(MINUTE);
    await chat("bob");
    await offline();
    expect(ask).not.toHaveBeenCalled();
    expect(sessions()).toHaveLength(1);
    expect(topAwards()).toHaveLength(1);
  });

  // @spec LB-122, LB-042
  it("LB-122: a dialog still waiting when the raid completes does nothing when answered", async () => {
    await chat("amy");
    await offline();
    await raidOut();
    await answer("yes");
    expect(topAwards()).toHaveLength(1);
    expect(ranEffects()).toEqual([]);
  });

  // @spec LB-123
  it("LB-123: a simulated raid changes nothing", async () => {
    await chat("amy");
    expect(await raidOut("manual")).toEqual({ success: true, effects: [] });
    expect(openSessions()).toHaveLength(1);
    expect(topAwards()).toEqual([]);
  });

  // @spec LB-123
  it("LB-123: a raid with no stream session open changes nothing and says nothing", async () => {
    expect(await raidOut()).toEqual({ success: true, effects: [] });
    expect(fs.existsSync(dataDir)).toBe(false);
  });

  // @spec LB-047, LB-050
  it.each([
    ["a hotkey", "hotkey" as const, "thestreamer", undefined],
    ["the streamer's command", "command" as const, "thestreamer", "900"],
    [
      "the streamer's command without a user ID",
      "command" as const,
      "TheStreamer",
      undefined,
    ],
  ])(
    "LB-047: ends the stream without asking from %s",
    async (_, type, username, userId) => {
      await chat("amy");
      const result = await endStream(type, username, userId);
      expect(result.success).toBe(true);
      expect(types(result)).toEqual([OBS, CHAT]);
      expect(result.effects[1]).toEqual({
        type: CHAT,
        message: announcement("amy"),
        chatter: "Bot",
      });
      expect(openSessions()).toEqual([]);
      expect(topAwards()).toHaveLength(1);
      expect(ask).not.toHaveBeenCalled();
    },
  );

  // @spec LB-047
  it("LB-047: awards once when run twice", async () => {
    await chat("amy");
    await Promise.all([endStream(), endStream()]);
    expect(topAwards()).toHaveLength(1);
  });

  // @spec LB-048
  it.each([
    ["a viewer's command", "command" as const, "amy", "id-amy"],
    ["a manual run", "manual" as const, "thestreamer", "900"],
    ["a redemption", "channel_reward" as const, "thestreamer", "900"],
  ])("LB-048: changes nothing from %s", async (_, type, username, userId) => {
    await chat("amy");
    expect(await endStream(type, username, userId)).toEqual({
      success: true,
      effects: [],
    });
    expect(openSessions()).toHaveLength(1);
    expect(awards()).toHaveLength(1);
  });

  // @spec LB-049
  it("LB-049: says there is no stream to end", async () => {
    expect(await endStream()).toEqual({
      success: true,
      effects: [{ type: CHAT, message: "No stream to end", chatter: "Bot" }],
    });
    expect(fs.existsSync(dataDir)).toBe(false);
  });
});

describe("timing log for chat", () => {
  const lines = () =>
    logLines(dataDir).filter((line) => line.includes("trigger="));

  // @spec LB-027
  it("LB-027: logs a chat message only when it writes", async () => {
    await chat("amy");
    await chat("amy");
    await chat("thebot", { userId: "901" });
    expect(lines()).toEqual([
      expect.stringMatching(/trigger=event success=true .* records=1$/),
    ]);
  });

  // @spec LB-027
  it("LB-027: logs a chat message that fails", async () => {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(databaseFile(), "nope");
    await chat("amy");
    expect(lines()).toEqual([expect.stringContaining("success=false")]);
  });
});
