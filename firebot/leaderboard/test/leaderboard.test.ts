import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as leaderboard from "../src/leaderboard";
import type { RunRequest, ScriptResult } from "../src/leaderboard";

const NOW = "2026-12-09T22:17:00.000Z";
const OBS = "firebot:obs-set-source-text";
const CHAT = "firebot:chat";
const POINTS: Record<number, number> = { 1: 500, 2: 300, 3: 100 };

let root: string;
let dataDir: string;
let seeded = 0;

const pointsFile = () => path.join(dataDir, "points.json");
const readFile = () => JSON.parse(fs.readFileSync(pointsFile(), "utf8"));
// A missing file holds no records.
const records = () => (fs.existsSync(pointsFile()) ? readFile().records : []);

function writeRaw(content: string) {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(pointsFile(), content);
}

const seed = (list: object[]) => writeRaw(JSON.stringify({ version: 1, records: list }));

function record(user: string, points: number, data: object, at = "2026-11-01T20:00:00.000Z", userId = `id-${user}`) {
  seeded += 1;
  return { id: `seed-${seeded}`, userId, user, at, points, data };
}

const placed = (user: string, place: 1 | 2 | 3, at?: string, userId?: string) =>
  record(user, POINTS[place], { type: "placement", place, redemptionId: `seed-redemption-${seeded + 1}` }, at, userId);

const bonus = (user: string, points: number, at?: string) => record(user, points, { type: "bonus" }, at);

interface Options {
  place?: number | string;
  sourceName?: string;
  type?: RunRequest["trigger"]["type"];
  metadata?: Partial<RunRequest["trigger"]["metadata"]>;
}

function run({ place = 1, sourceName = "Leaderboard", type = "channel_reward", metadata }: Options = {}): ScriptResult {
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

const effectsOfType = (result: ScriptResult, type: string) => result.effects.filter((effect) => effect.type === type);
const obsText = (result: ScriptResult) => effectsOfType(result, OBS)[0]?.text;
const chatMessage = (result: ScriptResult) => effectsOfType(result, CHAT)[0]?.message;
const show = () => run({ place: 0, type: "command" });

describe("leaderboard", () => {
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
    it("LB-001: appends one record for a channel reward redemption", () => {
      expect(run({ place: 1 })).toMatchObject({ success: true });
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
    it("LB-001: keeps earlier records and gives each new one its own id", () => {
      const earlier = placed("bob", 2);
      seed([earlier]);
      run({ place: 1, metadata: { redemptionId: "redemption-1" } });
      run({ place: 1, metadata: { redemptionId: "redemption-2" } });
      expect(records()).toHaveLength(3);
      expect(records()[0]).toEqual(earlier);
      expect(new Set(records().map((r: { id: string }) => r.id)).size).toBe(3);
    });

    // @spec LB-001
    it("LB-001: records a Place passed as a string as a number", () => {
      run({ place: "2" });
      expect(records()).toEqual([
        expect.objectContaining({ points: 300, data: expect.objectContaining({ place: 2 }) }),
      ]);
    });

    // @spec LB-001
    it.each([undefined, ""])("LB-001: falls back to the username when the display name is %j", (userDisplayName) => {
      run({ metadata: { userDisplayName } });
      expect(records()).toEqual([expect.objectContaining({ user: "alice" })]);
    });

    // @spec LB-001
    it.each([undefined, ""])("LB-001: records a redemption whose redemption ID is %j, without one", (redemptionId) => {
      expect(run({ metadata: { redemptionId } })).toMatchObject({ success: true });
      expect(records()).toHaveLength(1);
      expect(records()[0].data).toStrictEqual({ type: "placement", place: 1 });
    });

    // @spec LB-001
    it.each([0, "0"])("LB-001: records nothing for Place %j", (place) => {
      expect(run({ place })).toMatchObject({ success: true });
      expect(records()).toEqual([]);
    });

    // @spec LB-002
    it.each([
      [1, 500],
      [2, 300],
      [3, 100],
    ])("LB-002: place %i is worth %i points", (place, points) => {
      run({ place });
      expect(records()).toEqual([expect.objectContaining({ points })]);
    });

    // @spec LB-003
    it.each(["command", "manual"] as const)("LB-003: records nothing for a %s trigger", (type) => {
      expect(run({ type })).toMatchObject({ success: true });
      expect(records()).toEqual([]);
    });

    // @spec LB-003
    it.each([undefined, ""])("LB-003: records nothing for a redemption with user ID %j", (userId) => {
      expect(run({ metadata: { userId } })).toMatchObject({ success: true });
      expect(records()).toEqual([]);
    });

    // @spec LB-004
    it("LB-004: records a redemption ID once", () => {
      run();
      const first = records();
      vi.advanceTimersByTime(60_000);
      expect(run()).toMatchObject({ success: true });
      expect(first).toHaveLength(1);
      expect(records()).toEqual(first);
    });

    // @spec LB-004
    it("LB-004: does not treat redemptions without a redemption ID as repeats", () => {
      run({ metadata: { redemptionId: undefined } });
      run({ metadata: { redemptionId: undefined } });
      expect(records()).toHaveLength(2);
    });

    // @spec LB-005
    it.each([4, -1, 1.5, "4", "first", "", "  ", null, undefined])("LB-005: rejects Place %j", (place) => {
      // Passed straight through, so that undefined is not replaced by the helper's default.
      const result = leaderboard.run({
        parameters: { place: place as number, sourceName: "Leaderboard" },
        scriptDataDir: dataDir,
        trigger: { type: "channel_reward", metadata: { username: "alice", userId: "12345678" } },
      });
      expect(result).toMatchObject({ success: false, effects: [] });
      expect(result.errorMessage).toBeTruthy();
      expect(records()).toEqual([]);
    });
  });

  describe("storage", () => {
    // @spec LB-006
    it("LB-006: creates the folder and a version 1 points.json", () => {
      expect(fs.existsSync(dataDir)).toBe(false);
      run();
      expect(readFile()).toEqual({ version: 1, records: [expect.objectContaining({ user: "Alice" })] });
    });

    // @spec LB-006
    it("LB-006: creates the file in a folder that already exists", () => {
      fs.mkdirSync(dataDir, { recursive: true });
      run();
      expect(records()).toHaveLength(1);
    });

    // @spec LB-006
    it.each([
      ["Place 0", { place: 0, type: "command" as const }],
      ["a manual run", { type: "manual" as const }],
    ])("LB-006: creates nothing on %s, which writes no record", (_, options) => {
      expect(run(options)).toMatchObject({ success: true });
      expect(fs.existsSync(dataDir)).toBe(false);
    });

    // @spec LB-006
    it("LB-006: leaves only points.json behind", () => {
      run({ metadata: { redemptionId: "redemption-1" } });
      run({ metadata: { redemptionId: "redemption-2" } });
      expect(fs.readdirSync(dataDir)).toEqual(["points.json"]);
    });

    // @spec LB-006
    it("LB-006: is named Leaderboard, which names the script data folder", () => {
      expect(leaderboard.getScriptManifest().name).toBe("Leaderboard");
    });

    // @spec LB-007
    it.each([
      ["is empty", ""],
      ["is not JSON", "{ nope"],
      ["is JSON null", "null"],
      ["is a bare array", "[]"],
      ["has no version", '{"records":[]}'],
      ["has another version", '{"version":2,"records":[]}'],
      ["has no records", '{"version":1}'],
      ["has records that are not a list", '{"version":1,"records":{}}'],
    ])("LB-007: leaves the file alone when it %s", (_, content) => {
      writeRaw(content);
      for (const place of [1, 0]) {
        const result = run({ place });
        expect(result).toMatchObject({ success: false, effects: [] });
        expect(result.errorMessage).toBeTruthy();
        expect(fs.readFileSync(pointsFile(), "utf8")).toBe(content);
      }
    });

    const good = {
      id: "a",
      userId: "1",
      user: "amy",
      at: "2026-11-01T20:00:00.000Z",
      points: 5,
      data: { type: "placement", place: 1 },
    };

    // @spec LB-007
    it("LB-007: accepts a record without a redemption ID", () => {
      seed([good]);
      expect(chatMessage(show())).toBe("🏆 1. amy (5)");
    });

    // @spec LB-007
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
      ["a placement with place 4", { ...good, data: { type: "placement", place: 4 } }],
      ["a redemption ID that is not text", { ...good, data: { type: "placement", place: 1, redemptionId: 7 } }],
    ])("LB-007: leaves the file alone when one record is %s", (_, bad) => {
      const content = JSON.stringify({ version: 1, records: [good, bad] });
      writeRaw(content);
      for (const place of [1, 0]) {
        const result = run({ place });
        expect(result).toMatchObject({ success: false, effects: [] });
        expect(result.errorMessage).toBeTruthy();
        expect(fs.readFileSync(pointsFile(), "utf8")).toBe(content);
      }
    });

    // @spec LB-007
    it("LB-007: reports an error when points.json cannot be read at all", () => {
      fs.mkdirSync(pointsFile(), { recursive: true });
      const result = run();
      expect(result).toMatchObject({ success: false, effects: [] });
      expect(result.errorMessage).toBeTruthy();
      expect(fs.statSync(pointsFile()).isDirectory()).toBe(true);
    });
  });

  describe("ranking", () => {
    // @spec LB-008
    it("LB-008: sums all of a viewer's points, whatever their type or age", () => {
      seed([
        placed("alice", 1, "2019-01-01T00:00:00.000Z"),
        bonus("alice", 1000),
        placed("alice", 3),
      ]);
      expect(chatMessage(show())).toBe("🏆 1. alice (1600)");
    });

    // @spec LB-008
    it("LB-008: scores by user ID, not by name", () => {
      seed([
        placed("sam", 1, undefined, "id-1"),
        placed("sam", 2, undefined, "id-2"),
        placed("sam", 3, undefined, "id-1"),
      ]);
      expect(chatMessage(show())).toBe("🏆 1. sam (600) | 2. sam (300)");
    });

    // @spec LB-009
    it("LB-009: orders by score first", () => {
      seed([placed("amy", 1), bonus("zed", 600)]);
      expect(chatMessage(show())).toBe("🏆 1. zed (600) | 2. amy (500)");
    });

    // @spec LB-009
    it("LB-009: breaks a score tie by first places", () => {
      seed([placed("amy", 2), placed("amy", 3), placed("amy", 3), placed("zed", 1)]);
      expect(chatMessage(show())).toBe("🏆 1. zed (500) | 2. amy (500)");
    });

    // @spec LB-009
    it("LB-009: then by second places", () => {
      seed([
        placed("amy", 2),
        placed("amy", 3),
        placed("amy", 3),
        placed("amy", 3),
        placed("zed", 2),
        placed("zed", 2),
      ]);
      expect(chatMessage(show())).toBe("🏆 1. zed (600) | 2. amy (600)");
    });

    // @spec LB-009
    it("LB-009: then by third places", () => {
      seed([bonus("amy", 200), placed("zed", 3), placed("zed", 3)]);
      expect(chatMessage(show())).toBe("🏆 1. zed (200) | 2. amy (200)");
    });

    // @spec LB-009
    it("LB-009: then by name", () => {
      seed([placed("zed", 1), placed("amy", 1), placed("max", 1)]);
      expect(chatMessage(show())).toBe("🏆 1. amy (500) | 2. max (500) | 3. zed (500)");
    });

    // @spec LB-009
    it("LB-009: compares names ignoring case", () => {
      seed([placed("Zed", 1), placed("amy", 1), placed("Max", 1), placed("bob", 1)]);
      expect(chatMessage(show())).toBe("🏆 1. amy (500) | 2. bob (500) | 3. Max (500) | 4. Zed (500)");
    });

    // @spec LB-010
    it("LB-010: shows at most 5 viewers", () => {
      seed(["f", "e", "d", "c", "b", "a"].map((user, index) => bonus(user, index + 1)));
      const result = show();
      expect(chatMessage(result)).toBe("🏆 1. a (6) | 2. b (5) | 3. c (4) | 4. d (3) | 5. e (2)");
      expect(obsText(result)).toBe(
        "🏆 Leaderboard\n1. a - 6 pts\n2. b - 5 pts\n3. c - 4 pts\n4. d - 3 pts\n5. e - 2 pts",
      );
    });

    // @spec LB-010
    it("LB-010: uses the display name on the most recent record", () => {
      seed([
        placed("OldName", 1, "2026-10-01T20:00:00.000Z", "id-1"),
        placed("NewName", 2, "2026-11-01T20:00:00.000Z", "id-1"),
      ]);
      expect(chatMessage(show())).toBe("🏆 1. NewName (800)");
    });

    // @spec LB-010
    it("LB-010: goes by the record's time, not its position in the file", () => {
      seed([
        placed("NewName", 2, "2026-11-01T20:00:00.000Z", "id-1"),
        placed("OldName", 1, "2026-10-01T20:00:00.000Z", "id-1"),
      ]);
      expect(chatMessage(show())).toBe("🏆 1. NewName (800)");
    });
  });

  describe("display", () => {
    // @spec LB-011
    it("LB-011: writes the leaderboard to the OBS text source", () => {
      seed([placed("bob", 2), placed("alice", 1)]);
      expect(effectsOfType(run({ place: 0, type: "command", sourceName: "Top viewers" }), OBS)).toEqual([
        {
          type: OBS,
          textSourceName: "Top viewers",
          textSource: "static",
          text: "🏆 Leaderboard\n1. alice - 500 pts\n2. bob - 300 pts",
        },
      ]);
    });

    // @spec LB-011
    it.each([1, 2, 3])("LB-011: includes the new record in the OBS text for Place %i", (place) => {
      expect(obsText(run({ place }))).toBe(`🏆 Leaderboard\n1. Alice - ${POINTS[place]} pts`);
    });

    // @spec LB-011
    it("LB-011: still updates OBS when the run records nothing", () => {
      seed([placed("bob", 2)]);
      expect(obsText(run({ type: "manual" }))).toBe("🏆 Leaderboard\n1. bob - 300 pts");
    });

    // @spec LB-012
    it.each([
      [0, ""],
      [1, ""],
      [0, "   "],
      [1, "   "],
    ])("LB-012: returns no OBS effect for Place %i with source name %j", (place, sourceName) => {
      const result = run({ place, sourceName });
      expect(result.success).toBe(true);
      expect(effectsOfType(result, OBS)).toEqual([]);
    });

    // @spec LB-013
    it.each([0, "0"])("LB-013: posts the leaderboard in chat as the bot for Place %j", (place) => {
      seed([placed("bob", 2), placed("alice", 1)]);
      expect(effectsOfType(run({ place, type: "command" }), CHAT)).toEqual([
        { type: CHAT, message: "🏆 1. alice (500) | 2. bob (300)", chatter: "Bot" },
      ]);
    });

    // @spec LB-014
    it.each([1, 2, 3, "1"])("LB-014: posts no chat message for Place %j", (place) => {
      const result = run({ place });
      expect(result.success).toBe(true);
      expect(effectsOfType(result, CHAT)).toEqual([]);
    });

    // @spec LB-015
    it.each([
      ["no file", () => {}],
      ["an empty record list", () => seed([])],
    ])("LB-015: says there are no points yet with %s", (_, arrange) => {
      arrange();
      const result = show();
      expect(obsText(result)).toBe("No points yet");
      expect(chatMessage(result)).toBe("No points yet");
    });

    // @spec LB-016
    it("LB-016: gives every parameter a title", () => {
      const parameters = leaderboard.getDefaultParameters();
      expect(Object.keys(parameters).sort()).toEqual(["place", "sourceName"]);
      for (const definition of Object.values(parameters)) {
        expect(definition.title).toBeTruthy();
      }
    });
  });
});
