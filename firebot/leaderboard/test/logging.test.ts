// What the leaderboard scripts write in the scripts' own log files.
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
import { chattersNow, shared } from "../src/firebot";
import { createLog } from "../../../shared/log";
import { readSettings } from "../src/rewards";
import { appendRecords, describeAward, onRecordInserted } from "../src/store";
import { logLines } from "./logfile";

let sqlite: SqlJsStatic;
let root: string;
let dataDir: string;

beforeAll(async () => {
  sqlite = await initSqlJs();
});
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "lb-logging-"));
  dataDir = path.join(root, "script-data", "leaderboard");
});
afterEach(() => {
  onRecordInserted(undefined);
  delete shared().log;
  delete shared().fallbackAt;
  fs.rmSync(root, { recursive: true, force: true });
  vi.useRealTimers();
});

const record = (data: Record<string, unknown>, points: number) => ({
  id: crypto.randomUUID(),
  userId: "id-secretviewer",
  user: "SecretViewer",
  at: "2026-12-29T20:00:00.000Z",
  points,
  data: { type: "x", ...data },
});

describe("leaderboard logging", () => {
  // @spec LOG-005
  it("LOG-005: logs its version once for each start, then nothing for a run that writes nothing", async () => {
    const request = {
      parameters: { place: 9, sourceName: "" },
      scriptDataDir: dataDir,
      trigger: { type: "command", metadata: {} },
    } as never;
    await leaderboard.run(request);
    await leaderboard.run(request);
    expect(
      logLines(dataDir).filter((line) => /^version \S+ started/.test(line)),
    ).toHaveLength(1);
  });

  // @spec LOG-007, LB-139, LOG-010
  it("LOG-007: logs the kind, the points and the deciding detail of every record, and no viewer name or id", () => {
    const log = createLog({ script: "leaderboard", dataDir });
    onRecordInserted((r) => log.info(`points recorded: ${describeAward(r)}`));
    appendRecords(sqlite, dataDir, [
      record(
        { type: "placement", place: 2, redemptionId: "secret-redemption" },
        300,
      ),
      record({ type: "lurk" }, 10),
      record(
        { type: "top-chatter", messages: 40, sessionId: "secret-session" },
        100,
      ),
    ]);
    expect(logLines(dataDir)).toEqual([
      "points recorded: kind=placement points=300 place=2",
      "points recorded: kind=lurk points=10",
      "points recorded: kind=top-chatter points=100 messages=40",
    ]);
    expect(logLines(dataDir).join()).not.toMatch(/secret|Secret/i);
  });

  // @spec LOG-007
  it("LOG-007: logs no award that was not saved", () => {
    const log = createLog({ script: "leaderboard", dataDir });
    onRecordInserted((r) => log.info(`points recorded: ${describeAward(r)}`));
    fs.mkdirSync(dataDir, { recursive: true });
    fs.mkdirSync(path.join(dataDir, "points.sqlite.tmp"));
    expect(() =>
      appendRecords(sqlite, dataDir, [record({ type: "lurk" }, 10)]),
    ).toThrow();
    expect(logLines(dataDir)).toEqual([]);
  });

  // @spec LOG-006
  it("LOG-006: warns, once in a while, when the chatters list fails or is too slow", async () => {
    vi.useFakeTimers();
    shared().log = createLog({
      script: "leaderboard",
      dataDir,
      now: () => new Date(),
    });
    const failing = {
      twitchApi: {
        chat: {
          getAllChatters: async () =>
            Promise.reject(new Error("no access to the secret folder")),
        },
      },
    };
    expect(await chattersNow(failing as never)).toEqual([]);
    expect(await chattersNow(failing as never)).toEqual([]);
    const slow = {
      twitchApi: {
        chat: { getAllChatters: () => new Promise<never>(() => {}) },
      },
    };
    const pending = chattersNow(slow as never);
    await vi.advanceTimersByTimeAsync(60_000);
    await pending;
    expect(logLines(dataDir)).toEqual([
      expect.stringContaining("could not list the chatters"),
    ]);
    await vi.advanceTimersByTimeAsync(11 * 60_000);
    await chattersNow(failing as never);
    expect(logLines(dataDir)).toHaveLength(2);
    expect(logLines(dataDir).join()).not.toContain("secret folder");
  });

  // @spec LOG-006
  it("LOG-006: says when placement-rewards.json cannot be read, but not when it is simply absent", () => {
    fs.mkdirSync(dataDir, { recursive: true });
    const problem = vi.fn();
    readSettings(dataDir, problem);
    expect(problem).not.toHaveBeenCalled();
    fs.writeFileSync(path.join(dataDir, "placement-rewards.json"), "{ nope");
    expect(readSettings(dataDir, problem).enabled).toBe(false);
    expect(problem).toHaveBeenCalledWith(
      expect.stringContaining("placement-rewards.json could not be read"),
    );
  });
});
