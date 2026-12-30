// How much of a long history a run reads. Chat arrives in bursts and Firebot gives each run 10
// seconds, so only a file the script has not seen may be checked record by record.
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

const NOW = "2026-12-09T22:17:00.000Z";
const SHARED = Symbol.for("stream-scripts.leaderboard");
const SEEDED = '{"type":"lurk","seeded":true}';
const HISTORY = 200;

let SQL: SqlJsStatic;
let root: string;
let dataDir: string;

const databaseFile = () => path.join(dataDir, "points.sqlite");

function change(sql: string, values: (string | number)[] = []) {
  const db = new SQL.Database(fs.readFileSync(databaseFile()));
  try {
    db.run(sql, values);
    fs.writeFileSync(databaseFile(), db.export());
  } finally {
    db.close();
  }
}

function seed() {
  const db = new SQL.Database();
  db.exec(`
    CREATE TABLE points (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, user TEXT NOT NULL, at TEXT NOT NULL,
      points INTEGER NOT NULL, type TEXT NOT NULL, data TEXT NOT NULL);
    PRAGMA user_version = 1;
  `);
  for (let i = 0; i < HISTORY; i += 1) {
    db.run(
      "INSERT INTO points VALUES (?, 'id-old', 'Old', '2026-12-01T12:00:00.000Z', 50, 'lurk', ?)",
      [`seed-${i}`, SEEDED],
    );
  }
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(databaseFile(), db.export());
  db.close();
}

function run(
  trigger: RunRequest["trigger"],
  parameters: Partial<RunRequest["parameters"]> = {},
) {
  return leaderboard.run({
    parameters: { place: 0, sourceName: "Leaderboard", ...parameters },
    scriptDataDir: dataDir,
    trigger,
    firebot: {
      accounts: {
        streamer: { username: "thestreamer", userId: "900", loggedIn: true },
      },
    },
    modules: {
      twitchApi: {
        users: {
          getUsersByNames: async () => [
            { id: "id-amy", name: "amy", displayName: "Amy" },
          ],
        },
        streams: {
          getStreamersCurrentStream: async () => ({ startDate: new Date(NOW) }),
        },
        chat: {
          getAllChatters: async () => [
            { userId: "id-amy", userName: "amy", userDisplayName: "Amy" },
          ],
        },
      },
    },
  });
}

const event = (
  id: string,
  username: string,
  eventData: Record<string, unknown> = {},
): RunRequest["trigger"] => ({
  type: "event",
  metadata: {
    username,
    userId: `id-${username}`,
    event: { id },
    eventSource: { id: "twitch" },
    eventData,
  },
});
const chat = (username: string) => run(event("chat-message", username));
const redeem = (redemptionId: string) =>
  run(
    {
      type: "channel_reward",
      metadata: { username: "amy", userId: "id-amy", redemptionId },
    },
    { place: 1 },
  );
const show = (parameters: Partial<RunRequest["parameters"]> = {}) =>
  run({ type: "command", metadata: { username: "amy" } }, parameters);

// How many of the seeded records were read from their stored form.
let parse: ReturnType<typeof vi.spyOn>;
const recordsRead = () =>
  parse.mock.calls.filter(([text]) => text === SEEDED).length;

beforeAll(async () => {
  SQL = await initSqlJs();
});

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(NOW) });
  root = fs.mkdtempSync(path.join(os.tmpdir(), "leaderboard-history-test-"));
  dataDir = path.join(root, "script-data", "leaderboard");
  delete (globalThis as Record<symbol, unknown>)[SHARED];
  seed();
  parse = vi.spyOn(JSON, "parse");
});

afterEach(() => {
  parse.mockRestore();
  vi.useRealTimers();
  fs.rmSync(root, { recursive: true, force: true });
});

describe("a long history", () => {
  // @spec LB-111
  it("LB-111: checks every record once for a file it has not seen", async () => {
    await show();
    await show();
    expect(recordsRead()).toBe(HISTORY);
  });

  // @spec LB-111
  it.each<[string, () => Promise<unknown>]>([
    ["a chat message that earns points", () => chat("amy")],
    [
      "chat messages from several viewers",
      async () => {
        for (const name of ["amy", "bob", "cat", "dan", "eve"]) {
          await chat(name);
        }
      },
    ],
    ["a support event", () => run(event("cheer", "amy", { bits: 100 }))],
    [
      "a redemption, and the same one again",
      async () => {
        await redeem("r1");
        await redeem("r1");
      },
    ],
    [
      "a lurk award",
      () =>
        run(
          { type: "timer", metadata: { username: "thestreamer" } },
          { lurk: true },
        ),
    ],
    [
      "a fishing catch",
      () =>
        run(
          event("chat-message", "fishbot", {
            messageText:
              "@Amy you caught a common Salmon weighing 1kg worth 2 gold!",
          }),
          { fishingBot: "fishbot" },
        ),
    ],
    ["showing this month", () => show({ period: "month" })],
    [
      "ending a stream",
      async () => {
        await chat("amy");
        await run(
          { type: "hotkey", metadata: { username: "thestreamer" } },
          { endStream: true },
        );
      },
    ],
  ])("LB-111: reads no record again for %s", async (_, work) => {
    await show();
    parse.mockClear();
    await work();
    await show();
    expect(recordsRead()).toBe(0);
  });

  // @spec LB-111, LB-004
  it("LB-111: still records a redemption once", async () => {
    await redeem("r1");
    const result = await redeem("r1");
    expect(result.effects[0].text).toBe(
      "🏆 Leaderboard\n1. Old - 10000 pts\n2. amy - 500 pts",
    );
  });

  // @spec LB-111, LB-007
  it("LB-111: checks the file again after someone else changes it", async () => {
    await chat("amy");
    change("UPDATE points SET data = 'nope' WHERE id = 'seed-0'");
    expect(await show()).toMatchObject({ success: false, effects: [] });
  });
});
