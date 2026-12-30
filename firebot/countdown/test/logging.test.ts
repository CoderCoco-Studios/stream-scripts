import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as start from "../src/countdown-start";
import * as tick from "../src/countdown-tick";
import { COUNTDOWN_STATE } from "../src/types";

let root: string;
let dataDir: string;
const lines = () => {
  const folder = join(root, "script-data", "stream-scripts-logs");
  return readdirSync(folder)
    .flatMap((name) =>
      readFileSync(join(folder, name), "utf8").split("\n").filter(Boolean),
    )
    .map((l) => l.replace(/^\[[^\]]+\] /, ""));
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "countdown-log-"));
  dataDir = join(root, "script-data", "Countdown Start");
  delete (globalThis as Record<symbol, unknown>)[COUNTDOWN_STATE];
  vi.useFakeTimers({ now: Date.parse("2026-12-29T20:00:00Z") });
});
afterEach(() => {
  vi.useRealTimers();
  rmSync(root, { recursive: true, force: true });
});

describe("countdown logging", () => {
  // @spec LOG-005, LOG-009
  it("LOG-009: logs a start with its version and settings, and a finish once", () => {
    start.run({
      parameters: { minutes: 5, sourceName: "Countdown" },
      scriptDataDir: dataDir,
    });
    const endTime = Date.now() + 5 * 60_000;
    vi.advanceTimersByTime(5 * 60_000 + 1000);
    tick.run({
      parameters: { endTime, sourceName: "Countdown" },
      scriptDataDir: dataDir,
    });
    tick.run({
      parameters: { endTime, sourceName: "Countdown" },
      scriptDataDir: dataDir,
    });
    expect(lines()).toEqual([
      expect.stringMatching(
        /^\[INFO\] \[countdown\] version \S+ started a countdown of 5 minutes for the text source "Countdown"$/,
      ),
      "[INFO] [countdown] finished",
    ]);
  });

  // @spec LOG-009
  it("LOG-009: logs that a countdown still running was replaced", () => {
    start.run({
      parameters: { minutes: 5, sourceName: "Countdown" },
      scriptDataDir: dataDir,
    });
    start.run({
      parameters: { minutes: 3, sourceName: "Countdown" },
      scriptDataDir: dataDir,
    });
    expect(lines().filter((line) => line.includes("replaced"))).toHaveLength(1);
  });

  // @spec LOG-003
  it("LOG-003: runs normally with no data folder or logger", () => {
    const result = start.run({
      parameters: { minutes: 5, sourceName: "Countdown" },
    });
    expect(result.success).toBe(true);
  });
});
