import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import initSqlJs, { type SqlJsStatic, type SqlValue } from "sql.js";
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

const NOW = "2026-12-09T22:17:00.000Z";
const OBS = "firebot:obs-set-source-text";
const CHAT = "firebot:chat";
const POINTS: Record<number, number> = { 1: 500, 2: 300, 3: 100 };

let root: string;
let dataDir: string;
let seeded = 0;

const SCHEMA = `
  CREATE TABLE points (
    id      TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    user    TEXT NOT NULL,
    at      TEXT NOT NULL,
    points  INTEGER NOT NULL,
    type    TEXT NOT NULL,
    data    TEXT NOT NULL
  );
`;
// No types or constraints, so that a test can store a malformed value.
const LOOSE_SCHEMA =
  "CREATE TABLE points (id, user_id, user, at, points, type, data);";
const COLUMNS = "id, user_id, user, at, points, type, data";

let SQL: SqlJsStatic;

const databaseFile = () => path.join(dataDir, "points.sqlite");
const jsonFile = () => path.join(dataDir, "points.json");
const importedFile = () => path.join(dataDir, "points.json.imported");

function query<T>(read: (db: InstanceType<SqlJsStatic["Database"]>) => T): T {
  const db = new SQL.Database(fs.readFileSync(databaseFile()));
  try {
    return read(db);
  } finally {
    db.close();
  }
}

const select = (sql: string) => query((db) => db.exec(sql)[0]?.values ?? []);

// A missing database holds no records.
function records(): any[] {
  if (!fs.existsSync(databaseFile())) {
    return [];
  }
  return select(`SELECT ${COLUMNS} FROM points ORDER BY rowid`).map(
    ([id, userId, user, at, points, , data]) => ({
      id,
      userId,
      user,
      at,
      points,
      data: JSON.parse(data as string),
    }),
  );
}

function writeFile(file: string, content: string | Uint8Array) {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(file, content);
}

function database(
  rows: SqlValue[][],
  { schema = SCHEMA, version = 1 } = {},
): Uint8Array {
  const db = new SQL.Database();
  try {
    db.exec(`${schema} PRAGMA user_version = ${version};`);
    for (const row of rows) {
      db.run(
        `INSERT INTO points (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        row,
      );
    }
    return db.export();
  } finally {
    db.close();
  }
}

const row = ({ id, userId, user, at, points, data }: any): SqlValue[] => [
  id,
  userId,
  user,
  at,
  points,
  data.type,
  JSON.stringify(data),
];

const seed = (list: object[]) =>
  writeFile(databaseFile(), database(list.map(row)));
const writeJson = (content: string) => writeFile(jsonFile(), content);
const seedJson = (list: unknown[]) =>
  writeJson(JSON.stringify({ version: 1, records: list }));

function record(
  user: string,
  points: number,
  data: object,
  at = "2026-11-01T20:00:00.000Z",
  userId = `id-${user}`,
) {
  seeded += 1;
  return {
    id: `seed-${seeded}`,
    userId,
    user,
    at,
    points,
    data,
  };
}

const placed = (user: string, place: 1 | 2 | 3, at?: string, userId?: string) =>
  record(
    user,
    POINTS[place],
    { type: "placement", place, redemptionId: `seed-redemption-${seeded + 1}` },
    at,
    userId,
  );

const bonus = (user: string, points: number, at?: string) =>
  record(user, points, { type: "bonus" }, at);

interface Options {
  place?: number | string;
  sourceName?: string;
  type?: RunRequest["trigger"]["type"];
  metadata?: Partial<RunRequest["trigger"]["metadata"]>;
}

function run({
  place = 1,
  sourceName = "Leaderboard",
  type = "channel_reward",
  metadata,
}: Options = {}): Promise<ScriptResult> {
  return leaderboard.run({
    parameters: { place, sourceName },
    scriptDataDir: dataDir,
    trigger: {
      type,
      metadata: {
        username: "alice",
        userId: "12345678",
        userDisplayName: "Alice",
        redemptionId: "redemption-1",
        ...metadata,
      },
    },
  });
}

// A name-filtered redemption event: Firebot runs it as an event, not as a channel reward.
function redeemEvent(
  parameters: Record<string, unknown> = {},
  metadata: Partial<RunRequest["trigger"]["metadata"]> = {},
) {
  return leaderboard.run({
    parameters: { place: 1, sourceName: "Leaderboard", ...parameters },
    scriptDataDir: dataDir,
    trigger: {
      type: "event",
      metadata: {
        username: "alice",
        userId: "12345678",
        event: { id: "channel-reward-redemption" },
        eventSource: { id: "twitch" },
        eventData: {
          userDisplayName: "Alice",
          redemptionId: "redemption-1",
          rewardName: "First?",
        },
        ...metadata,
      },
    },
  });
}

const effectsOfType = (result: ScriptResult, type: string) =>
  result.effects.filter((effect) => effect.type === type);
const obsText = (result: ScriptResult) => effectsOfType(result, OBS)[0]?.text;
const chatMessage = (result: ScriptResult) =>
  effectsOfType(result, CHAT)[0]?.message;
const show = () => run({ place: 0, type: "command" });

describe("leaderboard", () => {
  beforeAll(async () => {
    SQL = await initSqlJs();
  });

  beforeEach(() => {
    vi.useFakeTimers({ now: new Date(NOW) });
    root = fs.mkdtempSync(path.join(os.tmpdir(), "leaderboard-test-"));
    // Does not exist yet, as on first use.
    dataDir = path.join(root, "script-data", "Leaderboard");
  });

  afterEach(() => {
    vi.useRealTimers();
    fs.rmSync(root, { recursive: true, force: true });
  });

  describe("recording", () => {
    // @spec LB-001
    it("LB-001: appends one record for a channel reward redemption", async () => {
      expect(await run({ place: 1 })).toMatchObject({ success: true });
      expect(records()).toEqual([
        {
          id: expect.any(String),
          userId: "12345678",
          user: "Alice",
          at: NOW,
          points: 500,
          data: { type: "placement", place: 1, redemptionId: "redemption-1" },
        },
      ]);
      expect(records()[0].id).not.toBe("");
    });

    // @spec LB-001
    it("LB-001: keeps earlier records and gives each new one its own id", async () => {
      const earlier = placed("bob", 2);
      seed([earlier]);
      await run({
        place: 1,
        metadata: { userId: "1", redemptionId: "redemption-1" },
      });
      await run({
        place: 1,
        metadata: { userId: "2", redemptionId: "redemption-2" },
      });
      expect(records()).toHaveLength(3);
      expect(records()[0]).toEqual(earlier);
      expect(new Set(records().map((r: { id: string }) => r.id)).size).toBe(3);
    });

    // @spec LB-001
    it("LB-001: records a Place passed as a string as a placement", async () => {
      await run({ place: "2" });
      expect(records()).toEqual([
        expect.objectContaining({
          points: 500,
          data: expect.objectContaining({ place: 1 }),
        }),
      ]);
    });

    // @spec LB-001
    it.each([undefined, ""])(
      "LB-001: falls back to the username when the display name is %j",
      async (userDisplayName) => {
        await run({ metadata: { userDisplayName } });
        expect(records()).toEqual([expect.objectContaining({ user: "alice" })]);
      },
    );

    // @spec LB-001
    it.each([undefined, ""])(
      "LB-001: records a redemption whose redemption ID is %j, without one",
      async (redemptionId) => {
        expect(await run({ metadata: { redemptionId } })).toMatchObject({
          success: true,
        });
        expect(records()).toHaveLength(1);
        expect(records()[0].data).toStrictEqual({
          type: "placement",
          place: 1,
        });
      },
    );

    // @spec LB-001
    it.each([0, "0"])("LB-001: records nothing for Place %j", async (place) => {
      expect(await run({ place })).toMatchObject({ success: true });
      expect(records()).toEqual([]);
    });

    // @spec LB-002, LBR-016
    it("LB-002: the places in order are worth 500, 300, 100, then 50 each", async () => {
      for (let viewer = 1; viewer <= 5; viewer += 1) {
        await run({
          metadata: { userId: `viewer-${viewer}`, redemptionId: `r-${viewer}` },
        });
      }
      expect(
        records().map((r: { points: number; data: { place: number } }) => [
          r.data.place,
          r.points,
        ]),
      ).toEqual([
        [1, 500],
        [2, 300],
        [3, 100],
        [4, 50],
        [5, 50],
      ]);
    });

    // @spec LBR-018
    it("LBR-018: gives a viewer one place in a stream, however they redeem again", async () => {
      await run({ metadata: { redemptionId: "r-1" } });
      const second = await run({ metadata: { redemptionId: "r-2" } });
      expect(records()).toHaveLength(1);
      expect(effectsOfType(second, CHAT)).toEqual([]);
    });

    // @spec LBR-016
    it("LBR-016: counts places from when the stream went live, not from earlier streams", async () => {
      seed([
        placed(
          "bob",
          1,
          new Date(Date.now() - 12 * 3_600_000).toISOString(),
          "id-bob",
        ),
      ]);
      await run({ metadata: { redemptionId: "r-1" } });
      expect(records().at(-1).data.place).toBe(1);
    });

    // @spec LBR-016
    it("LBR-016: lets a viewer place again in the next stream", async () => {
      seed([
        placed(
          "alice",
          1,
          new Date(Date.now() - 12 * 3_600_000).toISOString(),
          "12345678",
        ),
      ]);
      await run({ metadata: { redemptionId: "r-1" } });
      expect(records()).toHaveLength(2);
    });

    // @spec LB-003
    it.each(["command", "manual"] as const)(
      "LB-003: records nothing for a %s trigger",
      async (type) => {
        expect(await run({ type })).toMatchObject({ success: true });
        expect(records()).toEqual([]);
      },
    );

    // @spec LB-003
    it.each([undefined, ""])(
      "LB-003: records nothing for a redemption with user ID %j",
      async (userId) => {
        expect(await run({ metadata: { userId } })).toMatchObject({
          success: true,
        });
        expect(records()).toEqual([]);
      },
    );

    // @spec LB-004
    it("LB-004: records a redemption ID once", async () => {
      await run();
      const first = records();
      vi.advanceTimersByTime(60_000);
      expect(await run()).toMatchObject({ success: true });
      expect(first).toHaveLength(1);
      expect(records()).toEqual(first);
    });

    // @spec LB-004
    it("LB-004: does not treat redemptions without a redemption ID as repeats", async () => {
      await run({ metadata: { userId: "1", redemptionId: undefined } });
      await run({ metadata: { userId: "2", redemptionId: undefined } });
      expect(records()).toHaveLength(2);
    });

    // @spec LB-005
    it.each([4, -1, 1.5, "4", "first", "", "  ", null, undefined])(
      "LB-005: rejects Place %j",
      async (place) => {
        // Passed straight through, so that undefined is not replaced by the helper's default.
        const result = await leaderboard.run({
          parameters: { place: place as number, sourceName: "Leaderboard" },
          scriptDataDir: dataDir,
          trigger: {
            type: "channel_reward",
            metadata: { username: "alice", userId: "12345678" },
          },
        });
        expect(result).toMatchObject({ success: false, effects: [] });
        expect(result.errorMessage).toBeTruthy();
        expect(records()).toEqual([]);
      },
    );
  });

  const good = {
    id: "a",
    userId: "1",
    user: "amy",
    at: "2026-11-01T20:00:00.000Z",
    points: 5,
    data: { type: "placement", place: 1 },
  };

  // Runs both a recording and a showing run, and expects each to fail and change nothing.
  async function expectRefused(file: string) {
    const before = fs.readFileSync(file);
    for (const place of [1, 0]) {
      const result = await run({ place });
      expect(result).toMatchObject({ success: false, effects: [] });
      expect(result.errorMessage).toBeTruthy();
      expect(fs.readFileSync(file).equals(before)).toBe(true);
      expect(fs.readdirSync(dataDir)).toEqual([path.basename(file)]);
    }
  }

  describe("placement redemption events", () => {
    // @spec LB-121
    it("LB-121: records the placement when the redemption event carries Place 1, 2 or 3", async () => {
      const result = await redeemEvent({ place: 2 });
      expect(result).toMatchObject({ success: true });
      expect(records()).toEqual([
        expect.objectContaining({
          user: "Alice",
          points: 500,
          data: { type: "placement", place: 1, redemptionId: "redemption-1" },
        }),
      ]);
      expect(obsText(result)).toContain("Alice");
    });

    // @spec LB-121
    it("LB-121: skips a redemption ID it has already recorded", async () => {
      await redeemEvent();
      await redeemEvent();
      expect(records()).toHaveLength(1);
    });

    // @spec LB-121
    it.each([
      ["an excluded username", { excludedUsers: "Alice, someone" }, {}],
      ["the fishing bot", { fishingBot: "alice" }, {}],
      ["no user ID", {}, { userId: undefined }],
    ])(
      "LB-121: records nothing for %s",
      async (_name, parameters, metadata) => {
        await redeemEvent(parameters, metadata);
        expect(records()).toEqual([]);
      },
    );

    // @spec LB-121
    it("LB-121: records nothing for a manually fired event", async () => {
      await leaderboard.run({
        parameters: { place: 1, sourceName: "Leaderboard" },
        scriptDataDir: dataDir,
        trigger: {
          type: "manual",
          metadata: {
            username: "alice",
            userId: "1",
            event: { id: "channel-reward-redemption" },
            eventSource: { id: "twitch" },
          },
        },
      });
      expect(records()).toEqual([]);
    });

    // @spec LB-140
    it.each(["first?", "  FIRST?  "])(
      "LB-140: places a redemption named %j",
      async (rewardName) => {
        await redeemEvent(
          {},
          {
            eventData: {
              userDisplayName: "Alice",
              redemptionId: "redemption-1",
              rewardName,
            },
          },
        );
        expect(records()).toHaveLength(1);
      },
    );

    // @spec LB-140
    it.each([
      ["another reward", "Hydrate"],
      ["no reward name", undefined],
      ["the old name the setup asked for", "Were your First?"],
    ])("LB-140: places nobody for %s", async (_name, rewardName) => {
      await redeemEvent(
        {},
        {
          eventData: {
            userDisplayName: "Alice",
            redemptionId: "redemption-1",
            rewardName,
          },
        },
      );
      expect(records()).toEqual([]);
    });

    // @spec LB-140
    it("LB-140: follows the title the service saved, with no change in Firebot", async () => {
      const serviceDir = path.join(
        path.dirname(dataDir),
        "leaderboard-service",
      );
      fs.mkdirSync(serviceDir, { recursive: true });
      fs.writeFileSync(
        path.join(serviceDir, "placement-rewards.json"),
        JSON.stringify({ enabled: true, title: "Be Early" }),
      );
      await redeemEvent(
        {},
        {
          eventData: {
            userDisplayName: "Alice",
            redemptionId: "r-1",
            rewardName: "First?",
          },
        },
      );
      expect(records()).toEqual([]);
      await redeemEvent(
        {},
        {
          eventData: {
            userDisplayName: "Alice",
            redemptionId: "r-2",
            rewardName: "Be Early",
          },
        },
      );
      expect(records()).toHaveLength(1);
    });

    // @spec LB-140, LBR-029
    it("LB-140: follows the title the service recorded over the saved title", async () => {
      const serviceDir = path.join(
        path.dirname(dataDir),
        "leaderboard-service",
      );
      fs.mkdirSync(serviceDir, { recursive: true });
      fs.writeFileSync(
        path.join(serviceDir, "placement-rewards.json"),
        JSON.stringify({ enabled: true, title: "Hydrate" }),
      );
      fs.writeFileSync(
        path.join(serviceDir, "placement-reward.json"),
        JSON.stringify({ title: "First?" }),
      );
      await redeemEvent(
        {},
        {
          eventData: {
            userDisplayName: "Alice",
            redemptionId: "r-1",
            rewardName: "Hydrate",
          },
        },
      );
      expect(records()).toEqual([]);
      await redeemEvent(
        {},
        {
          eventData: {
            userDisplayName: "Alice",
            redemptionId: "r-2",
            rewardName: "First?",
          },
        },
      );
      expect(records()).toHaveLength(1);
    });

    // @spec LB-114
    it("LB-114: still awards nothing for a redemption event with no place", async () => {
      await redeemEvent({ place: "" });
      expect(records()).toEqual([]);
    });
  });

  describe("storage", () => {
    // @spec LB-006
    it("LB-006: creates the folder and a version 1 points.sqlite", async () => {
      expect(fs.existsSync(dataDir)).toBe(false);
      await run();
      expect(select("PRAGMA user_version")).toEqual([[1]]);
      expect(
        select(
          "SELECT name, type, \"notnull\", pk FROM pragma_table_info('points')",
        ),
      ).toEqual([
        ["id", "TEXT", 0, 1],
        ["user_id", "TEXT", 1, 0],
        ["user", "TEXT", 1, 0],
        ["at", "TEXT", 1, 0],
        ["points", "INTEGER", 1, 0],
        ["type", "TEXT", 1, 0],
        ["data", "TEXT", 1, 0],
      ]);
      expect(select(`SELECT ${COLUMNS} FROM points`)).toEqual([
        [
          expect.any(String),
          "12345678",
          "Alice",
          NOW,
          500,
          "placement",
          JSON.stringify({
            type: "placement",
            place: 1,
            redemptionId: "redemption-1",
          }),
        ],
      ]);
    });

    // @spec LB-006
    it("LB-006: creates the database in a folder that already exists", async () => {
      fs.mkdirSync(dataDir, { recursive: true });
      await run();
      expect(records()).toHaveLength(1);
    });

    // @spec LB-006
    it.each([
      ["Place 0", { place: 0, type: "command" as const }],
      ["a manual run", { type: "manual" as const }],
    ])(
      "LB-006: creates nothing on %s, which writes no record",
      async (_, options) => {
        expect(await run(options)).toMatchObject({ success: true });
        expect(fs.existsSync(dataDir)).toBe(false);
      },
    );

    // @spec LB-006
    it("LB-006: leaves only points.sqlite behind", async () => {
      await run({ metadata: { redemptionId: "redemption-1" } });
      await run({ metadata: { redemptionId: "redemption-2" } });
      expect(fs.readdirSync(dataDir)).toEqual(["points.sqlite"]);
    });

    // @spec LB-006
    it("LB-006: keeps what else is in the database when appending", async () => {
      seed([good]);
      writeFile(
        databaseFile(),
        query((db) => {
          db.exec(
            "CREATE TABLE notes (text TEXT); INSERT INTO notes VALUES ('kept');",
          );
          return db.export();
        }),
      );
      await run();
      expect(records()).toHaveLength(2);
      expect(select("SELECT text FROM notes")).toEqual([["kept"]]);
    });

    // @spec LB-006
    it("LB-006: records both of two runs started together", async () => {
      const results = await Promise.all([
        run({
          place: 1,
          metadata: { userId: "1", redemptionId: "redemption-1" },
        }),
        run({
          place: 2,
          metadata: { userId: "2", redemptionId: "redemption-2" },
        }),
      ]);
      expect(results.map((result) => result.success)).toEqual([true, true]);
      expect(
        records()
          .map((r) => r.userId)
          .sort(),
      ).toEqual(["1", "2"]);
    });

    // @spec LB-004
    it("LB-004: records a redemption once when two runs for it start together", async () => {
      await Promise.all([run(), run()]);
      expect(records()).toHaveLength(1);
    });

    // @spec LB-006
    it("LB-006: is named Leaderboard, which names the script data folder", () => {
      expect(leaderboard.getScriptManifest().name).toBe("Leaderboard");
    });

    // @spec LB-007
    it.each([
      ["is empty", () => ""],
      ["is not a database", () => "not a database, just text".repeat(100)],
      [
        "has no points table",
        () => database([], { schema: "CREATE TABLE other (id);" }),
      ],
      [
        "is missing a column",
        () =>
          database([], {
            schema:
              "CREATE TABLE points (id, user_id, user, at, points, type);",
          }),
      ],
      ["has no version", () => database([], { version: 0 })],
      ["has another version", () => database([], { version: 2 })],
      ["is cut short", () => database([row(good)]).slice(0, 1500)],
    ])("LB-007: leaves the file alone when it %s", async (_, content) => {
      writeFile(databaseFile(), content());
      await expectRefused(databaseFile());
    });

    // @spec LB-007
    it("LB-007: accepts a record without a redemption ID", async () => {
      seed([good]);
      expect(chatMessage(await show())).toBe("🏆 1. amy (5)");
    });

    const [ID, USER_ID, USER, AT, POINTS_, TYPE, DATA] = [0, 1, 2, 3, 4, 5, 6];
    const placement = (extra: object) =>
      JSON.stringify({ type: "placement", ...extra });

    // @spec LB-007
    it.each<[string, number, SqlValue]>([
      ["a missing id", ID, null],
      ["an empty id", ID, ""],
      ["a missing user ID", USER_ID, null],
      ["an empty user ID", USER_ID, ""],
      ["a missing user", USER, null],
      ["a missing time", AT, null],
      ["a time that is not a time", AT, "yesterday"],
      ["missing points", POINTS_, null],
      ["points that are text", POINTS_, "five"],
      ["a missing type", TYPE, null],
      ["a type that differs from its data", TYPE, "bonus"],
      ["missing data", DATA, null],
      ["data that is not JSON", DATA, "{ nope"],
      ["data that is JSON null", DATA, "null"],
      ["data without a type", DATA, "{}"],
      ["a placement without a place", DATA, placement({})],
      ["a placement with place 0", DATA, placement({ place: 0 })],
      [
        "a redemption ID that is not text",
        DATA,
        placement({ place: 1, redemptionId: 7 }),
      ],
    ])(
      "LB-007: leaves the file alone when one record has %s",
      async (_, column, value) => {
        const bad = row({ ...good, id: "b" });
        bad[column] = value;
        writeFile(
          databaseFile(),
          database([row(good), bad], { schema: LOOSE_SCHEMA }),
        );
        await expectRefused(databaseFile());
      },
    );

    // @spec LB-007
    it("LB-007: reports an error when points.sqlite cannot be read at all", async () => {
      fs.mkdirSync(databaseFile(), { recursive: true });
      const result = await run();
      expect(result).toMatchObject({ success: false, effects: [] });
      expect(result.errorMessage).toBeTruthy();
      expect(fs.statSync(databaseFile()).isDirectory()).toBe(true);
    });

    // @spec LB-007
    it("LB-007: does not fall back to points.json when the database is bad", async () => {
      writeFile(databaseFile(), "nope");
      seedJson([good]);
      expect(await run()).toMatchObject({ success: false, effects: [] });
      expect(fs.readFileSync(databaseFile(), "utf8")).toBe("nope");
      expect(fs.readdirSync(dataDir).sort()).toEqual([
        "points.json",
        "points.sqlite",
      ]);
    });
  });

  describe("JSON import", () => {
    const history = [
      placed("bob", 2),
      bonus("alice", 1000),
      record("carol", 100, { type: "placement", place: 3 }),
      record("dan", 7, { type: "raid", viewers: 12, from: "O'Brien" }),
    ];

    // @spec LB-017
    it.each([
      ["showing", { place: 0, type: "command" as const }],
      ["manual", { type: "manual" as const }],
    ])(
      "LB-017: copies every record on a %s run and renames points.json",
      async (_, options) => {
        seedJson(history);
        const content = fs.readFileSync(jsonFile(), "utf8");
        expect(await run(options)).toMatchObject({ success: true });
        expect(records()).toEqual(history);
        expect(select("PRAGMA user_version")).toEqual([[1]]);
        expect(fs.readdirSync(dataDir).sort()).toEqual([
          "points.json.imported",
          "points.sqlite",
        ]);
        expect(fs.readFileSync(importedFile(), "utf8")).toBe(content);
      },
    );

    // @spec LB-017
    it("LB-017: shows the imported history", async () => {
      seedJson(history);
      expect(chatMessage(await show())).toBe(
        "🏆 1. alice (1000) | 2. bob (300) | 3. carol (100) | 4. dan (7)",
      );
    });

    // @spec LB-017
    it("LB-017: imports before appending a new record", async () => {
      seedJson(history);
      await run();
      expect(records()).toEqual([
        ...history,
        expect.objectContaining({ user: "Alice" }),
      ]);
    });

    // @spec LB-017, LB-004
    it("LB-017: does not record an imported redemption again", async () => {
      seedJson([
        record("Alice", 500, {
          type: "placement",
          place: 1,
          redemptionId: "redemption-1",
        }),
      ]);
      await run();
      expect(records()).toHaveLength(1);
    });

    // @spec LB-017
    it("LB-017: imports an empty record list", async () => {
      seedJson([]);
      expect(await show()).toMatchObject({ success: true });
      expect(records()).toEqual([]);
      expect(fs.readdirSync(dataDir).sort()).toEqual([
        "points.json.imported",
        "points.sqlite",
      ]);
    });

    // @spec LB-017
    it("LB-017: ignores points.json once points.sqlite exists", async () => {
      seed([good]);
      seedJson(history);
      await run();
      expect(records().map((r) => r.user)).toEqual(["amy", "Alice"]);
      expect(fs.readdirSync(dataDir).sort()).toEqual([
        "points.json",
        "points.sqlite",
      ]);
    });

    // @spec LB-018
    it.each([
      ["is empty", ""],
      ["is not JSON", "{ nope"],
      ["is JSON null", "null"],
      ["is a bare array", "[]"],
      ["has no version", '{"records":[]}'],
      ["has another version", '{"version":2,"records":[]}'],
      ["has no records", '{"version":1}'],
      ["has records that are not a list", '{"version":1,"records":{}}'],
      [
        "repeats a record id",
        JSON.stringify({ version: 1, records: [good, good] }),
      ],
    ])("LB-018: leaves points.json alone when it %s", async (_, content) => {
      writeJson(content);
      await expectRefused(jsonFile());
    });

    // @spec LB-018
    it.each([
      ["null", null],
      ["a string", "amy"],
      ["a list", []],
      ["missing id", { ...good, id: undefined }],
      ["missing userId", { ...good, userId: undefined }],
      ["empty userId", { ...good, userId: "" }],
      ["missing user", { ...good, user: undefined }],
      ["missing at", { ...good, at: undefined }],
      ["an at that is not a time", { ...good, at: "yesterday" }],
      ["missing points", { ...good, points: undefined }],
      ["points that are text", { ...good, points: "5" }],
      ["missing data", { ...good, data: undefined }],
      ["data without a type", { ...good, data: {} }],
      ["a placement without a place", { ...good, data: { type: "placement" } }],
      [
        "a placement with place 0",
        { ...good, data: { type: "placement", place: 0 } },
      ],
      [
        "a redemption ID that is not text",
        { ...good, data: { type: "placement", place: 1, redemptionId: 7 } },
      ],
    ])(
      "LB-018: leaves points.json alone when one record is %s",
      async (_, bad) => {
        seedJson([{ ...good, id: "first" }, bad]);
        await expectRefused(jsonFile());
      },
    );

    // @spec LB-018
    it("LB-018: reports an error when points.json cannot be read at all", async () => {
      fs.mkdirSync(jsonFile(), { recursive: true });
      const result = await run();
      expect(result).toMatchObject({ success: false, effects: [] });
      expect(result.errorMessage).toBeTruthy();
      expect(fs.readdirSync(dataDir)).toEqual(["points.json"]);
    });
  });

  describe("ranking", () => {
    // @spec LB-008
    it("LB-008: sums all of a viewer's points, whatever their type or age", async () => {
      seed([
        placed("alice", 1, "2019-01-01T00:00:00.000Z"),
        bonus("alice", 1000),
        placed("alice", 3),
      ]);
      expect(chatMessage(await show())).toBe("🏆 1. alice (1600)");
    });

    // @spec LB-008
    it("LB-008: scores by user ID, not by name", async () => {
      seed([
        placed("sam", 1, undefined, "id-1"),
        placed("sam", 2, undefined, "id-2"),
        placed("sam", 3, undefined, "id-1"),
      ]);
      expect(chatMessage(await show())).toBe("🏆 1. sam (600) | 2. sam (300)");
    });

    // @spec LB-009
    it("LB-009: orders by score first", async () => {
      seed([placed("amy", 1), bonus("zed", 600)]);
      expect(chatMessage(await show())).toBe("🏆 1. zed (600) | 2. amy (500)");
    });

    // @spec LB-009
    it("LB-009: breaks a score tie by first places", async () => {
      seed([
        placed("amy", 2),
        placed("amy", 3),
        placed("amy", 3),
        placed("zed", 1),
      ]);
      expect(chatMessage(await show())).toBe("🏆 1. zed (500) | 2. amy (500)");
    });

    // @spec LB-009
    it("LB-009: then by second places", async () => {
      seed([
        placed("amy", 2),
        placed("amy", 3),
        placed("amy", 3),
        placed("amy", 3),
        placed("zed", 2),
        placed("zed", 2),
      ]);
      expect(chatMessage(await show())).toBe("🏆 1. zed (600) | 2. amy (600)");
    });

    // @spec LB-009
    it("LB-009: then by third places", async () => {
      seed([bonus("amy", 200), placed("zed", 3), placed("zed", 3)]);
      expect(chatMessage(await show())).toBe("🏆 1. zed (200) | 2. amy (200)");
    });

    // @spec LB-009
    it("LB-009: then by name", async () => {
      seed([placed("zed", 1), placed("amy", 1), placed("max", 1)]);
      expect(chatMessage(await show())).toBe(
        "🏆 1. amy (500) | 2. max (500) | 3. zed (500)",
      );
    });

    // @spec LB-009
    it("LB-009: compares names ignoring case", async () => {
      seed([
        placed("Zed", 1),
        placed("amy", 1),
        placed("Max", 1),
        placed("bob", 1),
      ]);
      expect(chatMessage(await show())).toBe(
        "🏆 1. amy (500) | 2. bob (500) | 3. Max (500) | 4. Zed (500)",
      );
    });

    // @spec LB-010
    it("LB-010: shows at most 5 viewers", async () => {
      seed(
        ["f", "e", "d", "c", "b", "a"].map((user, index) =>
          bonus(user, index + 1),
        ),
      );
      const result = await show();
      expect(chatMessage(result)).toBe(
        "🏆 1. a (6) | 2. b (5) | 3. c (4) | 4. d (3) | 5. e (2)",
      );
      expect(obsText(result)).toBe(
        "🏆 Leaderboard\n1. a - 6 pts\n2. b - 5 pts\n3. c - 4 pts\n4. d - 3 pts\n5. e - 2 pts",
      );
    });

    // @spec LB-010
    it("LB-010: uses the display name on the most recent record", async () => {
      seed([
        placed("OldName", 1, "2026-10-01T20:00:00.000Z", "id-1"),
        placed("NewName", 2, "2026-11-01T20:00:00.000Z", "id-1"),
      ]);
      expect(chatMessage(await show())).toBe("🏆 1. NewName (800)");
    });

    // @spec LB-010
    it("LB-010: goes by the record's time, not its position in the database", async () => {
      seed([
        placed("NewName", 2, "2026-11-01T20:00:00.000Z", "id-1"),
        placed("OldName", 1, "2026-10-01T20:00:00.000Z", "id-1"),
      ]);
      expect(chatMessage(await show())).toBe("🏆 1. NewName (800)");
    });
  });

  describe("display", () => {
    // @spec LB-011
    it("LB-011: writes the leaderboard to the OBS text source", async () => {
      seed([placed("bob", 2), placed("alice", 1)]);
      expect(
        effectsOfType(
          await run({ place: 0, type: "command", sourceName: "Top viewers" }),
          OBS,
        ),
      ).toEqual([
        {
          type: OBS,
          textSourceName: "Top viewers",
          textSource: "static",
          text: "🏆 Leaderboard\n1. alice - 500 pts\n2. bob - 300 pts",
        },
      ]);
    });

    // @spec LB-011
    it("LB-011: includes the new record in the OBS text for a placement", async () => {
      expect(obsText(await run({ place: 1 }))).toBe(
        "🏆 Leaderboard\n1. Alice - 500 pts",
      );
    });

    // @spec LB-011
    it("LB-011: still updates OBS when the run records nothing", async () => {
      seed([placed("bob", 2)]);
      expect(obsText(await run({ type: "manual" }))).toBe(
        "🏆 Leaderboard\n1. bob - 300 pts",
      );
    });

    // @spec LB-012
    it.each([
      [0, ""],
      [1, ""],
      [0, "   "],
      [1, "   "],
    ])(
      "LB-012: returns no OBS effect for Place %i with source name %j",
      async (place, sourceName) => {
        const result = await run({ place, sourceName });
        expect(result.success).toBe(true);
        expect(effectsOfType(result, OBS)).toEqual([]);
      },
    );

    // @spec LB-013
    it.each([0, "0"])(
      "LB-013: posts the leaderboard in chat as the bot for Place %j",
      async (place) => {
        seed([placed("bob", 2), placed("alice", 1)]);
        expect(
          effectsOfType(await run({ place, type: "command" }), CHAT),
        ).toEqual([
          {
            type: CHAT,
            message: "🏆 1. alice (500) | 2. bob (300)",
            chatter: "Bot",
          },
        ]);
      },
    );

    // @spec LB-014, LBR-017
    it.each([1, 2, 3, "1"])(
      "LB-014: tells the viewer their place for Place %j",
      async (place) => {
        const result = await run({ place });
        expect(result.success).toBe(true);
        expect(chatMessage(result)).toBe(
          "🏁 @Alice you came number 1! +500 points",
        );
      },
    );

    // @spec LBR-017
    it("LBR-017: posts nothing when the redemption recorded nothing", async () => {
      await run();
      const again = await run({ metadata: { redemptionId: "redemption-1" } });
      expect(effectsOfType(again, CHAT)).toEqual([]);
    });

    // @spec LB-015
    it.each([
      ["no database", () => {}],
      ["an empty record list", () => seed([])],
    ])("LB-015: says there are no points yet with %s", async (_, arrange) => {
      arrange();
      const result = await show();
      expect(obsText(result)).toBe("No points yet");
      expect(chatMessage(result)).toBe("No points yet");
    });

    // @spec LB-016
    it("LB-016: gives every parameter a title", async () => {
      const parameters = leaderboard.getDefaultParameters();
      expect(Object.keys(parameters).sort()).toEqual([
        "endStream",
        "excludedUsers",
        "fishingBot",
        "giveaway",
        "giveawaySupport",
        "lurk",
        "period",
        "place",
        "sourceName",
      ]);
      for (const definition of Object.values(parameters)) {
        expect(definition.title).toBeTruthy();
      }
    });
  });

  interface EventOptions {
    place?: number | string;
    sourceName?: string;
    type?: "event" | "manual";
    source?: string;
    userId?: string;
    username?: string;
  }

  // The trigger Firebot 5.67.0 builds for an event: user ID and username are copied from the event data.
  function eventRequest(
    id: string,
    data: Record<string, unknown> = {},
    {
      place = 0,
      sourceName = "Leaderboard",
      type = "event",
      source = "twitch",
      ...user
    }: EventOptions = {},
  ): RunRequest {
    const userId = "userId" in user ? user.userId : "12345678";
    const username = user.username ?? "alice";
    return {
      parameters: { place, sourceName },
      scriptDataDir: dataDir,
      trigger: {
        type,
        metadata: {
          username,
          userId,
          event: { id },
          eventSource: { id: source },
          eventData: {
            username,
            userId,
            userDisplayName: "Alice",
            ...data,
          },
        },
      },
    };
  }

  const fire = (
    id: string,
    data?: Record<string, unknown>,
    options?: EventOptions,
  ) => leaderboard.run(eventRequest(id, data, options));

  const awarded = (points: number, data: object) => ({
    id: expect.any(String),
    userId: "12345678",
    user: "Alice",
    at: NOW,
    points,
    data,
  });

  const BITS_EVENTS = [
    "cheer",
    "bits-powerup-message-effect",
    "bits-powerup-celebration",
    "bits-powerup-gigantified-emote",
  ];

  // One event of each kind that earns points.
  const EARNING: [string, Record<string, unknown>][] = [
    ["sub", { subPlan: "1000", isResub: false }],
    ["subs-gifted", { isAnonymous: false }],
    ["community-subs-gifted", { subCount: 5, isAnonymous: false }],
    ...BITS_EVENTS.map((id): [string, Record<string, unknown>] => [
      id,
      { bits: 100, isAnonymous: false },
    ]),
    ["raid", { viewerCount: 10 }],
    ["watch-streak", { streakCount: 3 }],
  ];

  describe("support points", () => {
    // @spec LB-019, LB-005
    it.each([0, 1, 3, 4, "", "first", undefined])(
      "LB-019: ignores Place %j for a Twitch event",
      async (place) => {
        const request = eventRequest("cheer", { bits: 100 });
        request.parameters.place = place as number;
        const result = await leaderboard.run(request);
        expect(result.success).toBe(true);
        expect(records()).toEqual([awarded(50, { type: "bits", bits: 100 })]);
        expect(effectsOfType(result, CHAT)).toEqual([]);
      },
    );

    // @spec LB-019
    it.each(EARNING)(
      "LB-019: updates OBS and posts no chat message for %s",
      async (id, data) => {
        const result = await fire(id, data);
        expect(result.success).toBe(true);
        expect(records()).toHaveLength(1);
        expect(result.effects.map((effect) => effect.type)).toEqual([OBS]);
        expect(obsText(result)).toBe(
          `🏆 Leaderboard\n1. Alice - ${records()[0].points} pts`,
        );
      },
    );

    // @spec LB-019
    it("LB-019: returns no effects without a text source name", async () => {
      expect(await fire("cheer", { bits: 100 }, { sourceName: "" })).toEqual({
        success: true,
        effects: [],
      });
      expect(records()).toHaveLength(1);
    });

    // @spec LB-019
    it("LB-019: reports a bad database for an event run", async () => {
      writeFile(databaseFile(), "nope");
      expect(await fire("cheer", { bits: 100 })).toMatchObject({
        success: false,
        effects: [],
      });
      expect(fs.readFileSync(databaseFile(), "utf8")).toBe("nope");
    });

    // @spec LB-019, LB-008
    it("LB-019: adds support points to a viewer's placement points", async () => {
      seed([placed("Alice", 1, undefined, "12345678")]);
      await fire("raid", { viewerCount: 5 });
      expect(chatMessage(await show())).toBe("🏆 1. Alice (600)");
    });

    // @spec LB-019
    it("LB-019: falls back to the username without a display name", async () => {
      await fire("cheer", { bits: 100, userDisplayName: undefined });
      expect(records()).toEqual([expect.objectContaining({ user: "alice" })]);
    });

    // @spec LB-020
    it.each([
      ["1000", false],
      ["Prime", true],
      ["3000", true],
    ])(
      "LB-020: awards 500 points for a %s sub, resub %j",
      async (subPlan, isResub) => {
        await fire("sub", { subPlan, isResub });
        expect(records()).toEqual([
          awarded(500, { type: "sub", plan: subPlan, resub: isResub }),
        ]);
      },
    );

    // @spec LB-021
    it("LB-021: awards the gifter 250 points for a gift sub", async () => {
      await fire("subs-gifted", { isAnonymous: false, gifteeUsername: "Bob" });
      expect(records()).toEqual([awarded(250, { type: "gift", count: 1 })]);
    });

    // @spec LB-022
    it.each([
      [1, 250],
      [5, 1250],
      [100, 25000],
    ])(
      "LB-022: awards %i community gift subs %i points",
      async (subCount, points) => {
        await fire("community-subs-gifted", { subCount, isAnonymous: false });
        expect(records()).toEqual([
          awarded(points, { type: "gift", count: subCount }),
        ]);
      },
    );

    // @spec LB-023
    it.each(BITS_EVENTS)(
      "LB-023: awards points for bits from %s",
      async (id) => {
        await fire(id, { bits: 250, isAnonymous: false });
        expect(records()).toEqual([awarded(100, { type: "bits", bits: 250 })]);
      },
    );

    // @spec LB-023
    it.each([
      [100, 50],
      [199, 50],
      [200, 100],
      [10000, 5000],
    ])("LB-023: %i bits are worth %i points", async (bits, points) => {
      await fire("cheer", { bits });
      expect(records()).toEqual([awarded(points, { type: "bits", bits })]);
    });

    // @spec LB-024
    it.each([
      [1, 20],
      [99, 1980],
      [100, 2000],
      [101, 2000],
      [5000, 2000],
    ])(
      "LB-024: a raid of %i viewers is worth %i points",
      async (viewerCount, points) => {
        await fire("raid", { viewerCount });
        expect(records()).toEqual([
          awarded(points, { type: "raid", viewers: viewerCount }),
        ]);
      },
    );

    // @spec LB-099
    it.each([
      [1, 100],
      [3, 300],
      [10, 1000],
      [11, 1000],
      [250, 1000],
    ])(
      "LB-099: a watch streak of %i is worth %i points",
      async (streakCount, points) => {
        await fire("watch-streak", { streakCount });
        expect(records()).toEqual([
          awarded(points, { type: "watch-streak", streak: streakCount }),
        ]);
      },
    );

    // @spec LB-100
    it.each([
      [1, 100],
      [4, 400],
      [10, 1000],
      [36, 1000],
    ])(
      "LB-100: a resub with a %i month streak earns %i more",
      async (streak, points) => {
        await fire("sub", { subPlan: "1000", isResub: true, streak });
        expect(records()).toEqual([
          awarded(500, { type: "sub", plan: "1000", resub: true }),
          awarded(points, { type: "sub-streak", months: streak }),
        ]);
      },
    );

    // @spec LB-100
    it.each<[string, Record<string, unknown>]>([
      // Firebot reports a streak of 1 for a first sub.
      ["a first sub", { isResub: false, streak: 1 }],
      // Twitch leaves the streak empty when the viewer does not share it.
      ["a resub with no shared streak", { isResub: true, streak: null }],
      ["a resub without the field", { isResub: true }],
      ["a resub with a streak of 0", { isResub: true, streak: 0 }],
    ])("LB-100: gives no streak bonus for %s", async (_, data) => {
      await fire("sub", { subPlan: "1000", ...data });
      expect(records()).toEqual([
        awarded(500, { type: "sub", plan: "1000", resub: data.isResub }),
      ]);
    });

    // @spec LB-100, LB-026
    it("LB-100: records neither for a simulated resub", async () => {
      await fire(
        "sub",
        { subPlan: "1000", isResub: true, streak: 5 },
        { type: "manual" },
      );
      expect(records()).toEqual([]);
    });

    // Runs the event and expects success, an OBS update and no record.
    async function expectNothingRecorded(result: ScriptResult) {
      expect(result.success).toBe(true);
      expect(result.effects.map((effect) => effect.type)).toEqual([OBS]);
      expect(records()).toEqual([]);
    }

    // @spec LB-025
    it.each(["subs-gifted", "community-subs-gifted"])(
      "LB-025: records nothing for an anonymous %s",
      async (id) => {
        // Firebot fills in the streamer's name when the event has none.
        await expectNothingRecorded(
          await fire(
            id,
            { subCount: 5, isAnonymous: true },
            { username: "streamer" },
          ),
        );
      },
    );

    // @spec LB-025
    it.each([undefined, ""])(
      "LB-025: records nothing for user ID %j",
      async (userId) => {
        for (const [id, data] of EARNING) {
          await expectNothingRecorded(await fire(id, data, { userId }));
        }
      },
    );

    // @spec LB-025
    it.each<[string, Record<string, unknown>]>([
      ["cheer", { bits: 99 }],
      ["cheer", { bits: 0 }],
      ["cheer", {}],
      ["cheer", { bits: "lots" }],
      ["bits-powerup-celebration", { bits: 50 }],
      ["community-subs-gifted", { subCount: 0 }],
      ["community-subs-gifted", {}],
      ["raid", { viewerCount: 0 }],
      ["raid", { viewerCount: -3 }],
      ["raid", {}],
      ["watch-streak", { streakCount: 0 }],
      ["watch-streak", {}],
    ])(
      "LB-025: records nothing for %s earning no points (%j)",
      async (id, data) => {
        await expectNothingRecorded(await fire(id, data));
      },
    );

    // @spec LB-025
    it.each([
      "follow",
      "gift-sub-upgraded",
      "prime-sub-upgraded",
      "outgoing-raid-started",
      "outgoing-raid-canceled",
    ])("LB-025: records nothing for the %s event", async (id) => {
      await expectNothingRecorded(
        await fire(
          id,
          { bits: 500, viewerCount: 5, subCount: 5 },
          { place: 1 },
        ),
      );
    });

    // @spec LB-026
    it.each(EARNING)(
      "LB-026: records nothing for a simulated or manual %s",
      async (id, data) => {
        await expectNothingRecorded(
          await fire(id, data, { type: "manual", place: 1 }),
        );
      },
    );

    // @spec LB-005
    it("LB-005: still checks Place for an event that is not from Twitch", async () => {
      const result = await fire(
        "cheer",
        { bits: 100 },
        { source: "firebot", place: "first" },
      );
      expect(result).toMatchObject({ success: false, effects: [] });
      expect(records()).toEqual([]);
    });

    // @spec LB-019, LB-003
    it("LB-019: awards nothing for an event that is not from Twitch", async () => {
      const result = await fire(
        "cheer",
        { bits: 100 },
        { source: "firebot", place: 1 },
      );
      expect(result.success).toBe(true);
      expect(records()).toEqual([]);
    });
  });

  describe("timing log", () => {
    const LINE =
      /^trigger=(\w+) success=(true|false) total=(\d+)ms database=(\d+)ms records=(\d+|unknown)$/;

    async function logged(request: RunRequest) {
      const result = await leaderboard.run(request);
      const found = logLines(dataDir).filter((line) =>
        line.includes("trigger="),
      );
      expect(found).toHaveLength(1);
      const line = found[0];
      expect(line).toMatch(LINE);
      const [, trigger, success, total, database, count] = line.match(LINE)!;
      return {
        result,
        line,
        trigger,
        success,
        total: Number(total),
        database: Number(database),
        count,
      };
    }

    // @spec LB-027
    it("LB-027: logs one line for a successful run", async () => {
      seed([placed("bob", 2)]);
      const entry = await logged(eventRequest("cheer", { bits: 100 }));
      expect(entry).toMatchObject({
        trigger: "event",
        success: "true",
        count: "2",
      });
      expect(entry.database).toBeLessThanOrEqual(entry.total);
    });

    // @spec LB-027
    it("LB-027: carries no viewer names or IDs", async () => {
      seed([placed("bob", 2)]);
      const { line } = await logged(eventRequest("cheer", { bits: 100 }));
      for (const secret of [
        "alice",
        "Alice",
        "bob",
        "12345678",
        "id-bob",
        dataDir,
      ]) {
        expect(line).not.toContain(secret);
      }
    });

    // @spec LB-027
    it("LB-027: logs a run that fails on a bad database", async () => {
      writeFile(databaseFile(), "nope");
      const entry = await logged(eventRequest("cheer", { bits: 100 }));
      expect(entry.result.success).toBe(false);
      expect(entry).toMatchObject({ success: "false", count: "unknown" });
    });

    // @spec LB-027
    it("LB-027: logs a run that fails on a bad Place", async () => {
      const entry = await logged({
        parameters: { place: 9, sourceName: "" },
        scriptDataDir: dataDir,
        trigger: { type: "command", metadata: { username: "alice" } },
      });
      expect(entry).toMatchObject({
        trigger: "command",
        success: "false",
        database: 0,
        count: "unknown",
      });
    });

    // @spec LB-027
    it.each([
      ["no modules", undefined],
      ["no logger", {}],
      ["a logger without info", { logger: {} }],
      [
        "a logger that throws",
        {
          logger: {
            info: () => {
              throw new Error("log is broken");
            },
          },
        },
      ],
    ])("LB-027: runs normally with %s", async (_, modules) => {
      const result = await leaderboard.run({
        ...eventRequest("cheer", { bits: 100 }),
        modules: modules as never,
      });
      expect(result.success).toBe(true);
      expect(records()).toHaveLength(1);
    });
  });
});
