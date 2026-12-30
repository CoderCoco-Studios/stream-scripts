// Who is active in a month, and so can win its giveaway.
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

const local = (year: number, month: number, day: number) =>
  new Date(year, month - 1, day, 12).toISOString();
const NOW = local(2026, 12, 10);
const NOV = local(2026, 11, 15);
const NOBODY =
  "No one is eligible for the December 2026 giveaway: winners need points and a chat message or channel point redemption that month";

const REDEMPTIONS = [
  "channel-reward-redemption",
  "channel-reward-redemption-single-message-bypass-sub-mode",
  "channel-reward-redemption-send-highlighted-message",
  "channel-reward-redemption-random-sub-emote-unlock",
  "channel-reward-redemption-chosen-sub-emote-unlock",
  "channel-reward-redemption-chosen-modified-sub-emote-unlock",
];

let SQL: SqlJsStatic;
let root: string;
let dataDir: string;
let live: boolean;
// Holds back Twitch's answer about the stream until it settles.
let statusDelay: Promise<void> | undefined;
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

const activity = () =>
  select("SELECT month, user_id FROM viewer_activity ORDER BY rowid");
const records = () => select("SELECT user, type FROM points ORDER BY rowid");

// A history in which `viewer` has lurk points this month, and whatever else is asked for.
function seed(extra: { type: string; at?: string }[] = [], chatterAt?: string) {
  const db = new SQL.Database();
  db.exec(`
    CREATE TABLE points (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, user TEXT NOT NULL, at TEXT NOT NULL,
      points INTEGER NOT NULL, type TEXT NOT NULL, data TEXT NOT NULL);
    PRAGMA user_version = 1;
  `);
  [{ type: "lurk", at: NOW }, ...extra].forEach(({ type, at = NOW }, index) => {
    const data = type === "placement" ? { type, place: 1 } : { type };
    db.run(
      "INSERT INTO points VALUES (?, 'id-viewer', 'viewer', ?, 50, ?, ?)",
      [`seed-${index}`, at, type, JSON.stringify(data)],
    );
  });
  if (chatterAt) {
    db.exec(`CREATE TABLE stream_chatters (session_id TEXT NOT NULL, user_id TEXT NOT NULL, user TEXT NOT NULL,
      position INTEGER NOT NULL, messages INTEGER NOT NULL, last_counted_at TEXT NOT NULL,
      PRIMARY KEY (session_id, user_id))`);
    db.run(
      "INSERT INTO stream_chatters VALUES ('s', 'id-viewer', 'viewer', 4, 1, ?)",
      [chatterAt],
    );
  }
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(databaseFile(), db.export());
  db.close();
}

function run(
  trigger: RunRequest["trigger"],
  parameters: Partial<RunRequest["parameters"]> = {},
): Promise<ScriptResult> {
  return leaderboard.run({
    parameters: { place: 0, sourceName: "Leaderboard", ...parameters },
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
      twitchApi: {
        streams: {
          getStreamersCurrentStream: async () => {
            await statusDelay;
            return live ? { startDate: new Date(Date.now() - 60_000) } : null;
          },
        },
        users: {
          getUsersByNames: async () => [{ id: "id-examplefishingbot" }],
        },
      },
    },
  });
}

interface Sent {
  userId?: string;
  type?: "event" | "manual";
  text?: string;
  parameters?: Partial<RunRequest["parameters"]>;
}

function send(
  event: string,
  username = "viewer",
  {
    userId = `id-${username}`,
    type = "event",
    text = "hi",
    parameters,
  }: Sent = {},
) {
  return run(
    {
      type,
      metadata: {
        username,
        userId,
        event: { id: event },
        eventSource: { id: "twitch" },
        eventData: {
          username,
          userId,
          userDisplayName: username,
          messageText: text,
        },
      },
    },
    parameters,
  );
}

const chat = (username?: string, options?: Sent) =>
  send("chat-message", username, options);
const draw = async () =>
  (
    await run(
      { type: "hotkey", metadata: { username: "thestreamer" } },
      { giveaway: "current" },
    )
  ).effects[0].message as string;
const WON = "🎉 December 2026 giveaway winners! 1st viewer (50 pts)";

beforeAll(async () => {
  SQL = await initSqlJs();
});

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(NOW), toFake: ["Date"] });
  delete (globalThis as any)[Symbol.for("stream-scripts.leaderboard")];
  live = false;
  statusDelay = undefined;
  info = vi.fn();
  root = fs.mkdtempSync(path.join(os.tmpdir(), "leaderboard-activity-"));
  dataDir = path.join(root, "script-data", "Leaderboard");
});

afterEach(() => {
  vi.useRealTimers();
  fs.rmSync(root, { recursive: true, force: true });
});

describe("who is active", () => {
  // @spec LB-112, LB-063
  it("LB-112: does not pick a viewer who only lurked", async () => {
    seed();
    expect(await draw()).toBe(NOBODY);
  });

  // @spec LB-112
  it.each(["placement", "first-chat"])(
    "LB-112: takes a %s record in the month as activity",
    async (type) => {
      seed([{ type }]);
      expect(await draw()).toContain("1st viewer");
    },
  );

  // @spec LB-112
  it("LB-112: takes a stream session message in the month as activity", async () => {
    seed([], NOW);
    expect(await draw()).toBe(WON);
  });

  // @spec LB-112
  it("LB-112: ignores activity from another month", async () => {
    seed([{ type: "placement", at: NOV }], NOV);
    expect(await draw()).toBe(NOBODY);
  });

  // @spec LB-112
  it("LB-112: keeps a lurking bot out of the random draw", async () => {
    seed();
    for (const name of ["amy", "ben", "cat"]) {
      await chat(name);
    }
    const db = new SQL.Database(fs.readFileSync(databaseFile()));
    for (const name of ["amy", "ben", "cat"]) {
      db.run("INSERT INTO points VALUES (?, ?, ?, ?, 500, 'lurk', ?)", [
        name,
        `id-${name}`,
        name,
        NOW,
        '{"type":"lurk"}',
      ]);
    }
    fs.writeFileSync(databaseFile(), db.export());
    db.close();
    expect(await draw()).not.toContain("viewer");
  });
});

describe("chat messages", () => {
  // @spec LB-113
  it.each([
    ["offline", false, "hi"],
    ["a command", false, "!cast"],
    ["live", true, "hi"],
  ])(
    "LB-113: records activity from a message sent %s",
    async (_, isLive, text) => {
      live = isLive;
      seed();
      await chat("viewer", { text });
      expect(activity()).toEqual([["2026-12", "id-viewer"]]);
      expect(await draw()).toContain("1st viewer");
    },
  );

  // @spec LB-113
  it("LB-113: records each month apart", async () => {
    vi.setSystemTime(new Date(NOV));
    await chat();
    vi.setSystemTime(new Date(NOW));
    await chat();
    expect(activity()).toEqual([
      ["2026-11", "id-viewer"],
      ["2026-12", "id-viewer"],
    ]);
  });

  // @spec LB-113
  it("LB-113: records a message too soon to count", async () => {
    live = true;
    await chat();
    const db = new SQL.Database(fs.readFileSync(databaseFile()));
    db.run("DELETE FROM viewer_activity");
    fs.writeFileSync(databaseFile(), db.export());
    db.close();
    await chat();
    expect(activity()).toEqual([["2026-12", "id-viewer"]]);
  });

  // @spec LB-115, LB-027
  it("LB-115: writes once a month", async () => {
    await chat();
    const written = fs.statSync(databaseFile()).ino;
    const before = logLines(dataDir).length;
    await chat();
    // A write renames a new file over the old one.
    expect(fs.statSync(databaseFile()).ino).toBe(written);
    expect(logLines(dataDir)).toHaveLength(before);
  });
});

describe("a draw while chat is being counted", () => {
  // @spec LB-117
  it("LB-117: waits for a message that has already arrived", async () => {
    seed();
    let answer!: () => void;
    statusDelay = new Promise((resolve) => (answer = resolve));
    const chatting = chat();
    const drawing = draw();
    await new Promise((resolve) => setTimeout(resolve, 100));
    answer();
    expect(await drawing).toBe(WON);
    await chatting;
  });
});

describe("channel point redemptions", () => {
  // @spec LB-114
  it.each(REDEMPTIONS)(
    "LB-114: records activity from %s and does nothing else",
    async (event) => {
      seed();
      const result = await send(event);
      expect(result).toEqual({ success: true, effects: [] });
      expect(activity()).toEqual([["2026-12", "id-viewer"]]);
      expect(records()).toEqual([["viewer", "lurk"]]);
      expect(await draw()).toBe(WON);
    },
  );

  // @spec LB-115, LB-027
  it("LB-115: writes once a month, whichever way the viewer was active", async () => {
    await chat();
    const written = fs.statSync(databaseFile()).ino;
    const before = logLines(dataDir).length;
    await send(REDEMPTIONS[0]);
    expect(fs.statSync(databaseFile()).ino).toBe(written);
    expect(logLines(dataDir)).toHaveLength(before);
  });
});

describe("who gets no activity", () => {
  // @spec LB-116
  it.each([
    ["the streamer", "thestreamer", { userId: "900" }],
    ["the bot", "thebot", { userId: "901" }],
    [
      "the fishing bot",
      "examplefishingbot",
      { parameters: { fishingBot: "examplefishingbot" } },
    ],
    [
      "an excluded name",
      "nightbot",
      { parameters: { excludedUsers: "nightbot" } },
    ],
    ["a viewer without an ID", "viewer", { userId: "" }],
    ["a manual event", "viewer", { type: "manual" as const }],
  ])("LB-116: records nothing for %s", async (_, username, options) => {
    for (const event of ["chat-message", REDEMPTIONS[0]]) {
      await send(event, username, options);
    }
    expect(fs.existsSync(databaseFile())).toBe(false);
  });
});
