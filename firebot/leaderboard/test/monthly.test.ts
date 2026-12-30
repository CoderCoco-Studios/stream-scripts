// The monthly leaderboard and the monthly giveaway.
import { randomInt } from "node:crypto";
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

vi.mock("node:crypto", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:crypto")>();
  return { ...actual, randomInt: vi.fn(actual.randomInt) };
});

const OBS = "firebot:obs-set-source-text";
const CHAT = "firebot:chat";

// Local times, so that the tests hold in any time zone.
const local = (
  year: number,
  month: number,
  day: number,
  hour = 12,
  minute = 0,
  second = 0,
) => new Date(year, month - 1, day, hour, minute, second).toISOString();
const NOW = local(2026, 12, 10);
const DEC = local(2026, 12, 5);
const NOV = local(2026, 11, 15);

let SQL: SqlJsStatic;
let root: string;
let dataDir: string;
let seeded = 0;
let getUsersByNames: ReturnType<typeof vi.fn>;

const databaseFile = () => path.join(dataDir, "points.sqlite");

function select(sql: string): any[] {
  const db = new SQL.Database(fs.readFileSync(databaseFile()));
  try {
    return db.exec(sql)[0]?.values ?? [];
  } finally {
    db.close();
  }
}

const hasGiveaways = () =>
  fs.existsSync(databaseFile()) &&
  select("SELECT 1 FROM sqlite_master WHERE name = 'giveaways'").length > 0;
const saved = () =>
  hasGiveaways()
    ? select(
        "SELECT month, support_counted, winners FROM giveaways ORDER BY rowid",
      ).map(([month, support, winners]) => ({
        month,
        support,
        winners: JSON.parse(winners),
      }))
    : [];

interface Seed {
  user: string;
  points: number;
  type?: string;
  at?: string;
  userId?: string;
}

function seed(list: Seed[]) {
  const db = new SQL.Database();
  db.exec(`
    CREATE TABLE points (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, user TEXT NOT NULL, at TEXT NOT NULL,
      points INTEGER NOT NULL, type TEXT NOT NULL, data TEXT NOT NULL);
    PRAGMA user_version = 1;
    CREATE TABLE viewer_activity (month TEXT NOT NULL, user_id TEXT NOT NULL, PRIMARY KEY (month, user_id));
  `);
  for (const {
    user,
    points,
    type = "first-chat",
    at = DEC,
    userId = `id-${user}`,
  } of list) {
    seeded += 1;
    const data = type === "placement" ? { type, place: 1 } : { type };
    db.run("INSERT INTO points VALUES (?, ?, ?, ?, ?, ?, ?)", [
      `seed-${seeded}`,
      userId,
      user,
      at,
      points,
      type,
      JSON.stringify(data),
    ]);
    // Everyone seeded is active, so these tests are about points and exclusions.
    const when = new Date(at);
    const month = `${when.getFullYear()}-${String(when.getMonth() + 1).padStart(2, "0")}`;
    db.run("INSERT OR IGNORE INTO viewer_activity VALUES (?, ?)", [
      month,
      userId,
    ]);
  }
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(databaseFile(), db.export());
  db.close();
}

// Seven players this month, highest first.
const PLAYERS = ["amy", "ben", "cat", "dan", "eve", "fay", "gus"].map(
  (user, index) => ({
    user,
    points: 700 - index * 100,
  }),
);

type Parameters = Partial<RunRequest["parameters"]>;

function run(
  parameters: Parameters = {},
  type: RunRequest["trigger"]["type"] = "hotkey",
  metadata: Partial<RunRequest["trigger"]["metadata"]> = {},
): Promise<ScriptResult> {
  return leaderboard.run({
    parameters: { place: 0, sourceName: "Leaderboard", ...parameters },
    scriptDataDir: dataDir,
    trigger: { type, metadata: { username: "thestreamer", ...metadata } },
    firebot: {
      accounts: {
        streamer: { username: "thestreamer", userId: "900", loggedIn: true },
        bot: { username: "thebot", userId: "901", loggedIn: true },
      },
    },
    modules: { twitchApi: { users: { getUsersByNames } } },
  });
}

const draw = (parameters: Parameters = {}) =>
  run({ giveaway: "current", ...parameters });
const command = (
  args: string[],
  parameters: Parameters = {},
  userId = "900",
  username = "thestreamer",
) =>
  run({ giveaway: "current", ...parameters }, "command", {
    username,
    userId,
    userCommand: { args },
  });

const messages = (result: ScriptResult) =>
  result.effects.filter((effect) => effect.type === CHAT).map((e) => e.message);
const message = (result: ScriptResult) => messages(result)[0] as string;
const obsText = (result: ScriptResult) =>
  result.effects.find((effect) => effect.type === OBS)?.text;

const topNames = () =>
  saved()
    .at(-1)!
    .winners.top.map((winner: any) => winner.user);
const randomName = () => saved().at(-1)!.winners.random?.user;

beforeAll(async () => {
  SQL = await initSqlJs();
});

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(NOW) });
  vi.mocked(randomInt).mockClear();
  getUsersByNames = vi.fn(async () => []);
  root = fs.mkdtempSync(path.join(os.tmpdir(), "leaderboard-monthly-"));
  dataDir = path.join(root, "script-data", "Leaderboard");
});

afterEach(() => {
  vi.useRealTimers();
  fs.rmSync(root, { recursive: true, force: true });
});

describe("monthly leaderboard", () => {
  const history = [
    { user: "old", points: 5000, at: NOV },
    { user: "amy", points: 100, at: DEC },
    { user: "amy", points: 900, at: NOV },
    {
      user: "ben",
      points: 300,
      type: "bits",
      at: DEC,
    },
  ];

  // @spec LB-055, LB-057
  it("LB-055: ranks only this month's records, support points included", async () => {
    seed(history);
    const result = await run({ period: "month" }, "command");
    expect(obsText(result)).toBe(
      "🏆 December Leaderboard\n1. ben - 300 pts\n2. amy - 100 pts",
    );
    expect(message(result)).toBe("🏆 December: 1. ben (300) | 2. amy (100)");
    expect(select("SELECT count(*) FROM points")).toEqual([[4]]);
  });

  // @spec LB-055
  it("LB-055: starts and ends the month at local midnight", async () => {
    seed([
      { user: "before", points: 1, at: local(2026, 11, 30, 23, 59, 59) },
      { user: "first", points: 2, at: local(2026, 12, 1, 0, 0, 0) },
      { user: "last", points: 3, at: local(2026, 12, 31, 23, 59, 59) },
      { user: "after", points: 4, at: local(2027, 1, 1, 0, 0, 0) },
      { user: "lastyear", points: 5, at: local(2025, 12, 10) },
    ]);
    expect(message(await run({ period: "month" }, "command"))).toBe(
      "🏆 December: 1. last (3) | 2. first (2)",
    );
  });

  // @spec LB-055
  it("LB-055: shows at most 5", async () => {
    seed(PLAYERS);
    expect(obsText(await run({ period: "month" }, "command"))).toContain(
      "5. eve - 300 pts",
    );
    expect(obsText(await run({ period: "month" }, "command"))).not.toContain(
      "fay",
    );
  });

  // @spec LB-055
  it("LB-055: applies to the update after an award", async () => {
    seed(history);
    const result = await run({ place: 1, period: "month" }, "channel_reward", {
      username: "cat",
      userId: "id-cat",
    });
    expect(obsText(result)).toBe(
      "🏆 December Leaderboard\n1. cat - 500 pts\n2. ben - 300 pts\n3. amy - 100 pts",
    );
  });

  // @spec LB-056
  it.each([undefined, "", "all-time", "yearly"])(
    "LB-056: shows all time for period %j",
    async (period) => {
      seed(history);
      const result = await run({ period }, "command");
      expect(obsText(result)).toMatch(/^🏆 Leaderboard\n1\. old - 5000 pts/);
      expect(message(result)).toMatch(/^🏆 1\. old \(5000\)/);
    },
  );

  // @spec LB-058
  it("LB-058: says so when the month has no points", async () => {
    seed([{ user: "old", points: 5000, at: NOV }]);
    const result = await run({ period: "month" }, "command");
    expect(obsText(result)).toBe("No points yet in December");
    expect(message(result)).toBe("No points yet in December");
  });
});

describe("giveaway", () => {
  // @spec LB-059, LB-065, LB-066, LB-067
  it("LB-059: draws the top three and one of the rest, saves and announces", async () => {
    seed(PLAYERS);
    vi.mocked(randomInt).mockImplementationOnce((() => 2) as any);
    const result = await draw();
    expect(result).toEqual({
      success: true,
      effects: [
        {
          type: CHAT,
          chatter: "Bot",
          message:
            "🎉 December 2026 giveaway winners! 1st amy (700 pts) | 2nd ben (600 pts) | 3rd cat (500 pts) | Random draw: fay",
        },
      ],
    });
    expect(randomInt).toHaveBeenCalledWith(4);
    expect(saved()).toHaveLength(1);
    expect(saved()[0]).toMatchObject({ month: "2026-12", support: 0 });
    expect(topNames()).toEqual(["amy", "ben", "cat"]);
    expect(randomName()).toBe("fay");
  });

  // @spec LB-066
  it.each([0, 1, 2, 3])(
    "LB-066: can draw any viewer outside the top three (%i)",
    async (index) => {
      seed(PLAYERS);
      vi.mocked(randomInt).mockImplementationOnce((() => index) as any);
      await draw();
      expect(randomName()).toBe(["dan", "eve", "fay", "gus"][index]);
    },
  );

  // @spec LB-065, LB-066, LB-067
  it.each([
    [1, "1st amy (700 pts)"],
    [3, "1st amy (700 pts) | 2nd ben (600 pts) | 3rd cat (500 pts)"],
  ])(
    "LB-067: leaves out places nobody can fill with %i players",
    async (count, places) => {
      seed(PLAYERS.slice(0, count));
      expect(message(await draw())).toBe(
        `🎉 December 2026 giveaway winners! ${places}`,
      );
      expect(randomInt).not.toHaveBeenCalled();
      expect(randomName()).toBeUndefined();
    },
  );

  // @spec LB-065
  it("LB-065: breaks a tie as the leaderboard does", async () => {
    seed([
      { user: "zed", points: 500, type: "placement" },
      { user: "amy", points: 500 },
      { user: "bob", points: 500 },
    ]);
    await draw();
    expect(topNames()).toEqual(["zed", "amy", "bob"]);
  });

  // @spec LB-060
  it("LB-060: covers the previous month", async () => {
    seed([
      { user: "amy", points: 100, at: DEC },
      { user: "ben", points: 100, at: NOV },
    ]);
    expect(message(await draw({ giveaway: "previous" }))).toBe(
      "🎉 November 2026 giveaway winners! 1st ben (100 pts)",
    );
    expect(saved()[0].month).toBe("2026-11");
  });

  // @spec LB-060
  it("LB-060: takes December of last year as January's previous month", async () => {
    vi.setSystemTime(new Date(local(2027, 1, 1, 0, 5)));
    seed([{ user: "amy", points: 100, at: local(2026, 12, 31, 23, 55) }]);
    expect(message(await draw({ giveaway: "previous" }))).toContain(
      "December 2026",
    );
  });

  // @spec LB-060
  it("LB-060: finds the previous month on the 31st", async () => {
    vi.setSystemTime(new Date(local(2026, 12, 31)));
    seed([{ user: "ben", points: 100, at: NOV }]);
    expect(message(await draw({ giveaway: "previous" }))).toContain(
      "November 2026",
    );
  });

  const mixed = [
    { user: "player", points: 100, type: "placement" },
    { user: "chatter", points: 90, type: "first-chat" },
    { user: "talker", points: 80, type: "top-chatter" },
    { user: "player", points: 5000, type: "bits" },
    { user: "subber", points: 500, type: "sub" },
    { user: "gifter", points: 250, type: "gift" },
    { user: "cheerer", points: 50, type: "bits" },
    { user: "raider", points: 2000, type: "raid" },
    { user: "custom", points: 9000, type: "bonus" },
  ];

  // @spec LB-061
  it.each([undefined, false, "false"])(
    "LB-061: counts only play with support set to %j",
    async (giveawaySupport) => {
      seed(mixed);
      expect(message(await draw({ giveawaySupport }))).toBe(
        "🎉 December 2026 giveaway winners! 1st player (100 pts) | 2nd chatter (90 pts) | 3rd talker (80 pts)",
      );
      expect(randomInt).not.toHaveBeenCalled();
    },
  );

  // @spec LB-061
  it("LB-061: counts lurk points, watch streaks and fishing as play, and sub streaks as support", async () => {
    seed([
      { user: "lurker", points: 50, type: "lurk" },
      { user: "watcher", points: 300, type: "watch-streak" },
      { user: "streaker", points: 1000, type: "sub-streak" },
      { user: "angler", points: 110, type: "fishing" },
    ]);
    expect(message(await draw())).toBe(
      "🎉 December 2026 giveaway winners! 1st watcher (300 pts) | 2nd angler (110 pts) | 3rd lurker (50 pts)",
    );
  });

  // @spec LB-061
  it("LB-061: counts quiz points as play", async () => {
    seed([
      { user: "lurker", points: 50, type: "lurk" },
      { user: "quizzer", points: 3000, type: "quiz" },
      { user: "streaker", points: 1000, type: "sub-streak" },
    ]);
    expect(message(await draw())).toBe(
      "🎉 December 2026 giveaway winners! 1st quizzer (3000 pts) | 2nd lurker (50 pts)",
    );
  });

  // @spec LB-062
  it.each([true, "true"])(
    "LB-062: counts every record with support set to %j",
    async (giveawaySupport) => {
      seed(mixed);
      expect(message(await draw({ giveawaySupport }))).toContain(
        "1st custom (9000 pts) | 2nd player (5100 pts) | 3rd raider (2000 pts) | Random draw: ",
      );
      expect(topNames()).toEqual(["custom", "player", "raider"]);
      expect(saved()[0].support).toBe(1);
      expect(randomInt).toHaveBeenCalledWith(5);
    },
  );

  // @spec LB-063
  it("LB-063: never picks the streamer, the bot, an excluded name or a viewer without points", async () => {
    seed([
      { user: "TheStreamer", points: 9000, userId: "900" },
      { user: "TheBot", points: 8000, userId: "901" },
      { user: "Nightbot", points: 7000 },
      {
        user: "Renamed",
        points: 3000,
        userId: "id-mod",
        at: local(2026, 12, 6),
      },
      { user: "OldName", points: 3000, userId: "id-mod" },
      { user: "zero", points: 0 },
      { user: "negative", points: -5 },
      { user: "amy", points: 10 },
    ]);
    getUsersByNames.mockResolvedValue([{ id: "id-Nightbot" }]);
    await draw({ excludedUsers: " @nightbot, oldname " });
    expect(topNames()).toEqual(["amy"]);
    expect(randomName()).toBeUndefined();
  });

  // @spec LB-063
  it("LB-063: excludes by the Twitch ID of a username that differs from the display name", async () => {
    seed([
      { user: "ゆうき", points: 900, userId: "555" },
      { user: "amy", points: 10 },
    ]);
    getUsersByNames.mockResolvedValue([{ id: "555", name: "yuuki" }]);
    await draw({ excludedUsers: "@Yuuki" });
    expect(getUsersByNames).toHaveBeenCalledWith(["yuuki"]);
    expect(topNames()).toEqual(["amy"]);
  });

  const NOT_DRAWN =
    "The giveaway draw did not happen: Twitch could not look up the excluded usernames or the fishing bot account. Check their spelling and try again.";

  // @spec LB-064
  it.each([
    ["throws", () => Promise.reject(new Error("offline"))],
    ["returns nobody", () => Promise.resolve([])],
  ])("LB-064: draws nothing when the lookup %s", async (_, lookup) => {
    seed(PLAYERS);
    const bytes = fs.readFileSync(databaseFile());
    getUsersByNames.mockImplementation(lookup);
    const result = await draw({ excludedUsers: "nightbot" });
    expect(result.success).toBe(true);
    expect(messages(result)).toEqual([NOT_DRAWN]);
    expect(randomInt).not.toHaveBeenCalled();
    expect(fs.readFileSync(databaseFile()).equals(bytes)).toBe(true);
  });

  // @spec LB-064
  it("LB-064: says so on a practice run too", async () => {
    seed(PLAYERS);
    const result = await run(
      { giveaway: "current", excludedUsers: "nightbot" },
      "manual",
    );
    expect(messages(result)).toEqual([
      `🧪 Practice only, nothing saved. ${NOT_DRAWN}`,
    ]);
  });

  // @spec LB-064
  it("LB-064: draws when only some of the usernames are found", async () => {
    seed(PLAYERS);
    getUsersByNames.mockResolvedValue([{ id: "id-amy" }]);
    await draw({ excludedUsers: "amy, mispeled" });
    expect(topNames()).toEqual(["ben", "cat", "dan"]);
  });

  // @spec LB-064
  it("LB-064: needs no lookup for an entry that cannot be a username", async () => {
    seed([
      { user: "ゆうき", points: 900 },
      { user: "amy", points: 10 },
    ]);
    await draw({ excludedUsers: "ゆうき" });
    expect(getUsersByNames).not.toHaveBeenCalled();
    expect(topNames()).toEqual(["amy"]);
  });

  // @spec LB-064, LB-069
  it("LB-064: still announces a saved result when the lookup fails", async () => {
    seed(PLAYERS);
    await draw();
    expect(message(await draw({ excludedUsers: "nightbot" }))).toContain(
      "giveaway winners (drawn ",
    );
  });

  // @spec LB-077
  it("LB-077: gives up on the lookup after 3 seconds", async () => {
    seed(PLAYERS);
    getUsersByNames.mockImplementation(() => new Promise(() => {}));
    let result: ScriptResult | undefined;
    const running = draw({ excludedUsers: "nightbot" }).then(
      (value) => (result = value),
    );
    await vi.waitFor(() => expect(getUsersByNames).toHaveBeenCalled(), {
      interval: 1,
    });
    await vi.advanceTimersByTimeAsync(3000);
    expect(result && messages(result)).toEqual([NOT_DRAWN]);
    await running;
    expect(saved()).toEqual([]);
  });

  // @spec LB-068
  it("LB-068: adds its table to an existing database without changing it", async () => {
    seed(PLAYERS);
    const before = select("SELECT * FROM points ORDER BY rowid");
    await draw();
    expect(select("PRAGMA user_version")).toEqual([[1]]);
    expect(select("SELECT * FROM points ORDER BY rowid")).toEqual(before);
    expect(await run({}, "command")).toMatchObject({ success: true });
  });

  // @spec LB-069
  it("LB-069: announces the saved winners again instead of drawing", async () => {
    seed(PLAYERS);
    const first = message(await draw());
    const bytes = fs.readFileSync(databaseFile());
    vi.mocked(randomInt).mockClear();
    vi.setSystemTime(new Date(local(2026, 12, 20)));

    const again = await draw({ giveawaySupport: true, excludedUsers: "amy" });
    expect(message(again)).toBe(
      first.replace("winners!", "winners (drawn 10 December 2026)!"),
    );
    expect(randomInt).not.toHaveBeenCalled();
    expect(fs.readFileSync(databaseFile()).equals(bytes)).toBe(true);
  });

  // @spec LB-069
  it("LB-069: keeps each month's result apart", async () => {
    seed([...PLAYERS, { user: "old", points: 1, at: NOV }]);
    await draw();
    expect(message(await draw({ giveaway: "previous" }))).toBe(
      "🎉 November 2026 giveaway winners! 1st old (1 pts)",
    );
    expect(saved().map((result) => result.month)).toEqual([
      "2026-12",
      "2026-11",
    ]);
  });

  // @spec LB-070
  it.each(["redraw", "ReDraw"])(
    "LB-070: draws again on %s and keeps the earlier result",
    async (word) => {
      seed(PLAYERS);
      vi.mocked(randomInt).mockImplementationOnce((() => 0) as any);
      await command([]);
      vi.mocked(randomInt).mockImplementationOnce((() => 3) as any);
      expect(message(await command([word]))).toMatch(
        /winners! .*Random draw: gus$/,
      );
      expect(saved().map((result) => result.winners.random.user)).toEqual([
        "dan",
        "gus",
      ]);
      expect(message(await command([]))).toMatch(/\(drawn .*Random draw: gus$/);
    },
  );

  // @spec LB-070
  it.each([[[]], [["again"]], [["please", "redraw"]]])(
    "LB-070: does not redraw for arguments %j",
    async (args) => {
      seed(PLAYERS);
      await command([]);
      expect(message(await command(args))).toContain("(drawn ");
      expect(saved()).toHaveLength(1);
    },
  );

  // @spec LB-071
  it("LB-071: saves nothing when nobody is eligible", async () => {
    seed([{ user: "amy", points: 500, type: "sub" }]);
    const bytes = fs.readFileSync(databaseFile());
    expect(message(await draw())).toBe(
      "No one is eligible for the December 2026 giveaway: winners need points and a chat message or channel point redemption that month",
    );
    expect(fs.readFileSync(databaseFile()).equals(bytes)).toBe(true);
  });

  // @spec LB-071
  it("LB-071: creates no database when there is no history", async () => {
    expect(message(await draw())).toBe(
      "No one is eligible for the December 2026 giveaway: winners need points and a chat message or channel point redemption that month",
    );
    expect(fs.existsSync(databaseFile())).toBe(false);
  });

  // @spec LB-072
  it("LB-072: announces nothing when the result cannot be saved", async () => {
    seed(PLAYERS);
    // A directory where the temporary file goes makes the write fail.
    fs.mkdirSync(`${databaseFile()}.tmp`);
    const result = await draw();
    expect(result).toMatchObject({ success: false, effects: [] });
    expect(saved()).toEqual([]);
  });

  // @spec LB-073
  it("LB-073: practises on a manual trigger without drawing or saving", async () => {
    seed(PLAYERS);
    const bytes = fs.readFileSync(databaseFile());
    const result = await run({ giveaway: "current" }, "manual", {
      userCommand: { args: ["redraw"] },
    });
    expect(messages(result)).toEqual([
      "🧪 Practice only, nothing saved. December 2026 giveaway: 1st amy (700 pts) | 2nd ben (600 pts) | 3rd cat (500 pts) | Random draw: 1 of 4 other viewers",
    ]);
    expect(result.effects).toHaveLength(1);
    expect(randomInt).not.toHaveBeenCalled();
    expect(fs.readFileSync(databaseFile()).equals(bytes)).toBe(true);
  });

  // @spec LB-073
  it("LB-073: practises without a random draw, or with nobody", async () => {
    seed(PLAYERS.slice(0, 1));
    expect(message(await run({ giveaway: "current" }, "manual"))).toBe(
      "🧪 Practice only, nothing saved. December 2026 giveaway: 1st amy (700 pts)",
    );
    expect(message(await run({ giveaway: "previous" }, "manual"))).toBe(
      "🧪 Practice only, nothing saved. No one is eligible for the November 2026 giveaway: winners need points and a chat message or channel point redemption that month",
    );
  });

  // @spec LB-059
  it("LB-059: runs from the streamer's command", async () => {
    seed(PLAYERS);
    expect(message(await command([]))).toContain("giveaway winners!");
    expect(saved()).toHaveLength(1);
  });

  // @spec LB-074
  it.each([
    [
      "a viewer's command",
      "command",
      { username: "amy", userId: "id-amy", userCommand: { args: ["redraw"] } },
    ],
    ["the bot's command", "command", { username: "thebot", userId: "901" }],
    [
      "a channel reward",
      "channel_reward",
      { username: "amy", userId: "id-amy" },
    ],
    ["an event from elsewhere", "event", { eventSource: { id: "firebot" } }],
  ] as const)("LB-074: changes nothing from %s", async (_, type, metadata) => {
    seed(PLAYERS);
    const bytes = fs.readFileSync(databaseFile());
    expect(
      await run({ giveaway: "current", place: 1 }, type, metadata as any),
    ).toEqual({ success: true, effects: [] });
    expect(fs.readFileSync(databaseFile()).equals(bytes)).toBe(true);
  });

  // @spec LB-019
  it.each(["event", "manual"] as const)(
    "LB-019: ignores Giveaway on a Twitch %s",
    async (type) => {
      const result = await run({ giveaway: "current" }, type, {
        username: "amy",
        userId: "id-amy",
        event: { id: "cheer" },
        eventSource: { id: "twitch" },
        eventData: { bits: 100 },
      });
      expect(messages(result)).toEqual([]);
      expect(saved()).toEqual([]);
    },
  );

  // @spec LB-075
  it.each(["hotkey", "manual", "channel_reward"] as const)(
    "LB-075: refuses End stream together with Giveaway (%s)",
    async (type) => {
      seed(PLAYERS);
      const result = await run({ giveaway: "current", endStream: true }, type);
      expect(result).toMatchObject({ success: false, effects: [] });
      expect(result.errorMessage).toBeTruthy();
      expect(saved()).toEqual([]);
    },
  );

  // @spec LB-076
  it("LB-076: refuses an unknown Giveaway value", async () => {
    seed(PLAYERS);
    const result = await run({ giveaway: "yearly" });
    expect(result).toMatchObject({ success: false, effects: [] });
    expect(result.errorMessage).toBeTruthy();
    expect(saved()).toEqual([]);
  });

  // @spec LB-076
  it.each([undefined, "", "off"])(
    "LB-076: treats Giveaway %j as off",
    async (giveaway) => {
      seed(PLAYERS);
      expect(message(await run({ giveaway }, "command"))).toMatch(
        /^🏆 1\. amy/,
      );
    },
  );

  // @spec LB-059
  it("LB-059: ignores Place and period", async () => {
    seed(PLAYERS);
    const result = await draw({ place: "first", period: "month" });
    expect(result.success).toBe(true);
    expect(result.effects).toHaveLength(1);
  });
});

// A history imported or edited by hand may write a time in any ISO 8601 form.
describe("times written in other forms", () => {
  const monthly = async () =>
    obsText(await run({ period: "month" }, "command"));
  const written = (date: Date, zone: string) =>
    date.toISOString().replace(".000Z", zone);

  // @spec LB-055
  it.each(["Z", "+00:00", "+0000"])(
    "LB-055: includes the month's first moment written with %s",
    async (zone) => {
      seed([
        { user: "amy", points: 100, at: written(new Date(2026, 11, 1), zone) },
      ]);
      expect(await monthly()).toBe("🏆 December Leaderboard\n1. amy - 100 pts");
    },
  );

  // @spec LB-055
  it.each(["Z", "+00:00", "+0000"])(
    "LB-055: leaves out the next month's first moment written with %s",
    async (zone) => {
      seed([
        { user: "amy", points: 100, at: written(new Date(2027, 0, 1), zone) },
      ]);
      expect(await monthly()).toBe("No points yet in December");
    },
  );

  // @spec LB-010
  it.each(["all-time", "month"])(
    "LB-010: shows the latest name on the %s leaderboard",
    async (period) => {
      seed([
        {
          user: "Newer",
          points: 100,
          userId: "id-amy",
          at: "2026-12-05T12:00:00.500Z",
        },
        {
          user: "Older",
          points: 100,
          userId: "id-amy",
          at: "2026-12-05T12:00:00Z",
        },
      ]);
      expect(obsText(await run({ period }, "command"))).toContain(
        "1. Newer - 200 pts",
      );
    },
  );
});
