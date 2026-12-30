// The scripts' own log files: one file a day in a folder shared by all scripts, with warnings and
// errors also passed to Firebot's logger. Logging never throws.
// @spec LOG-001, LOG-002, LOG-003, LOG-004, LOG-011
import { appendFileSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";

export type LogLevel = "info" | "warn" | "error";

// Firebot's logger, a winston logger; any level may be missing.
export interface FirebotLogger {
  info?: (message: string) => void;
  warn?: (message: string) => void;
  error?: (message: string) => void;
}

export interface Log {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}

export interface LogOptions {
  script: string; // the tag on every line: countdown, leaderboard, service, quiz or placement
  prefix?: string; // put before the message in Firebot's log
  dataDir?: string; // the script's own data folder; the shared folder is beside it
  logger?: FirebotLogger;
  now?: () => Date;
}

export const SHARED_FOLDER = "stream-scripts-logs";
export const KEEP_DAYS = 7;
const FILE = /^stream-scripts-(\d{4}-\d{2}-\d{2})\.log$/;

const pad = (n: number, width = 2) => String(n).padStart(width, "0");
const day = (d: Date) =>
  `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const stamp = (d: Date) =>
  `${day(d)} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}.${pad(d.getUTCMilliseconds(), 3)}`;

function prune(folder: string, today: Date): void {
  const cutoff = Date.parse(day(today)) - KEEP_DAYS * 86_400_000;
  try {
    for (const name of readdirSync(folder)) {
      const match = FILE.exec(name);
      if (match && Date.parse(match[1]) < cutoff) {
        rmSync(join(folder, name), { force: true });
      }
    }
  } catch {
    // The folder is not there yet, or cannot be read.
  }
}

export function createLog(options: LogOptions): Log {
  const { script, prefix, dataDir, logger } = options;
  const now = options.now ?? (() => new Date());
  const folders = dataDir
    ? [join(dirname(dataDir), SHARED_FOLDER), join(dataDir, "logs")]
    : [];
  let usable: string | undefined;
  let pruned: string | undefined;

  function write(level: LogLevel, message: string): void {
    try {
      const at = now();
      const today = day(at);
      if (pruned !== today) {
        pruned = today;
        for (const folder of folders) {
          prune(folder, at);
        }
      }
      const line = `[${stamp(at)}] [${level.toUpperCase()}] [${script}] ${message}\n`;
      // The folder that last worked goes first; if it fails, the others are tried for this same line.
      for (const folder of usable
        ? [usable, ...folders.filter((f) => f !== usable)]
        : folders) {
        try {
          mkdirSync(folder, { recursive: true });
          appendFileSync(join(folder, `stream-scripts-${today}.log`), line);
          usable = folder;
          return;
        } catch {
          usable = undefined;
        }
      }
    } catch {
      // Logging must never break a script.
    }
  }

  function say(level: LogLevel, message: string): void {
    write(level, message);
    if (level === "info") {
      return;
    }
    try {
      logger?.[level]?.(prefix ? `${prefix}: ${message}` : message);
    } catch {
      // Logging must never break a script.
    }
  }

  // Old files are cleared when the log is made, not only on the first line.
  pruned = day(now());
  for (const folder of folders) {
    prune(folder, now());
  }
  return {
    info: (m) => say("info", m),
    warn: (m) => say("warn", m),
    error: (m) => say("error", m),
  };
}

const made = new WeakMap<object, Map<string, Log>>();
const NO_LOGGER = {};

// The same log for the same script, data folder and Firebot logger, so pruning is not repeated
// on every run.
export function logFor(
  script: string,
  prefix: string | undefined,
  dataDir: string | undefined,
  logger: FirebotLogger | undefined,
): Log {
  const key =
    typeof logger === "object" && logger !== null ? logger : NO_LOGGER;
  let byFolder = made.get(key);
  if (!byFolder) {
    made.set(key, (byFolder = new Map()));
  }
  const id = `${script}\0${dataDir ?? ""}`;
  let log = byFolder.get(id);
  if (!log) {
    byFolder.set(
      id,
      (log = createLog({
        script,
        prefix,
        dataDir,
        logger,
      })),
    );
  }
  return log;
}
