import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLog } from "./log";

let root: string;
let dataDir: string;
const NOW = new Date("2026-12-29T23:30:00Z");
const logs = () => join(root, "script-data", "stream-scripts-logs");

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "log-test-"));
  dataDir = join(root, "script-data", "leaderboard");
  mkdirSync(dataDir, { recursive: true });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("createLog", () => {
  // @spec LOG-001
  it("appends a tagged line to the day's file in the shared folder, dated in UTC", () => {
    const log = createLog({ script: "leaderboard", dataDir, now: () => NOW });
    log.info("hello");
    log.warn("careful");
    const text = readFileSync(
      join(logs(), "stream-scripts-2026-12-29.log"),
      "utf8",
    );
    expect(text.split("\n").filter(Boolean)).toEqual([
      "[2026-12-29 23:30:00.000] [INFO] [leaderboard] hello",
      "[2026-12-29 23:30:00.000] [WARN] [leaderboard] careful",
    ]);
  });

  // @spec LOG-001
  it("starts a new file when the UTC date changes", () => {
    let now = NOW;
    const log = createLog({ script: "quiz", dataDir, now: () => now });
    log.info("one");
    now = new Date("2026-12-30T00:00:01Z");
    log.info("two");
    expect(readdirSync(logs()).sort()).toEqual([
      "stream-scripts-2026-12-29.log",
      "stream-scripts-2026-12-30.log",
    ]);
  });

  // @spec LOG-001
  it("lets several scripts share one file", () => {
    createLog({ script: "quiz", dataDir, now: () => NOW }).info("a");
    createLog({ script: "service", dataDir, now: () => NOW }).info("b");
    const lines = readFileSync(
      join(logs(), "stream-scripts-2026-12-29.log"),
      "utf8",
    )
      .trim()
      .split("\n");
    expect(lines.map((l) => l.split("] ")[2])).toEqual(["[quiz", "[service"]);
  });

  // @spec LOG-002
  it("uses a logs folder in its own data folder when the shared folder cannot be made", () => {
    writeFileSync(logs(), "a file is in the way");
    createLog({ script: "leaderboard", dataDir, now: () => NOW }).info("hello");
    expect(
      readFileSync(
        join(dataDir, "logs", "stream-scripts-2026-12-29.log"),
        "utf8",
      ),
    ).toContain("hello");
  });

  // @spec LOG-002
  it("tries the fallback folder for the very line the shared folder refused", () => {
    const log = createLog({ script: "leaderboard", dataDir, now: () => NOW });
    log.info("first");
    rmSync(logs(), { recursive: true, force: true });
    writeFileSync(logs(), "a file is in the way now");
    log.info("second");
    expect(
      readFileSync(
        join(dataDir, "logs", "stream-scripts-2026-12-29.log"),
        "utf8",
      ),
    ).toContain("second");
  });

  // @spec LOG-003
  it("carries on when nothing can be written", () => {
    writeFileSync(logs(), "in the way");
    writeFileSync(join(dataDir, "logs"), "in the way");
    const log = createLog({ script: "leaderboard", dataDir, now: () => NOW });
    expect(() => log.error("x")).not.toThrow();
    expect(() =>
      createLog({ script: "countdown", now: () => NOW }).info(
        "no folder at all",
      ),
    ).not.toThrow();
  });

  // @spec LOG-004
  it("passes warnings and errors to Firebot's logger, and info only to the file", () => {
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const log = createLog({
      script: "leaderboard",
      prefix: "Leaderboard",
      dataDir,
      logger,
      now: () => NOW,
    });
    log.info("quiet");
    log.warn("w");
    log.error("e");
    expect(logger.info).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith("Leaderboard: w");
    expect(logger.error).toHaveBeenCalledWith("Leaderboard: e");
  });

  // @spec LOG-004
  it("still writes the file when Firebot's logger is missing a level or throws", () => {
    const log = createLog({
      script: "quiz",
      dataDir,
      logger: {
        warn: () => {
          throw new Error("boom");
        },
      },
      now: () => NOW,
    });
    expect(() => {
      log.warn("w");
      log.error("e");
    }).not.toThrow();
    expect(
      readFileSync(join(logs(), "stream-scripts-2026-12-29.log"), "utf8"),
    ).toContain("[ERROR] [quiz] e");
  });

  // @spec LOG-011
  it("deletes its own log files older than 7 days when made and when the date changes, and nothing else", () => {
    mkdirSync(logs(), { recursive: true });
    for (const name of [
      "stream-scripts-2026-12-21.log",
      "stream-scripts-2026-12-22.log",
      "stream-scripts-2026-12-28.log",
      "notes.txt",
      "stream-scripts-old.log",
      "points.sqlite",
    ]) {
      writeFileSync(join(logs(), name), "x");
    }
    let now = NOW;
    const log = createLog({ script: "leaderboard", dataDir, now: () => now });
    expect(readdirSync(logs()).sort()).toEqual([
      "notes.txt",
      "points.sqlite",
      "stream-scripts-2026-12-22.log",
      "stream-scripts-2026-12-28.log",
      "stream-scripts-old.log",
    ]);
    now = new Date("2026-12-30T00:00:01Z");
    log.info("next day");
    expect(readdirSync(logs())).not.toContain("stream-scripts-2026-12-22.log");
    expect(readdirSync(logs())).toContain("notes.txt");
  });
});
