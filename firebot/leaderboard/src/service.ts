import { VERSION } from "./version";
// The leaderboard service: a Firebot startup script that owns the points history while Firebot
// runs. It holds the database in memory, the leaderboard script reads and writes through it, and
// it serves a read-only page of the standings on Firebot's web server.
import * as fs from "node:fs";
import * as path from "node:path";
import type { Database, SqlJsStatic } from "sql.js";
import { monthName, monthOf, monthSpan } from "./month";
import { LEADERBOARD_SCRIPT_NAME } from "./names";
import { startPlacementRewards, type RewardModules } from "./rewards";
import { rankedViewers, standings, type Standing } from "./ranking";
import {
  DATABASE_NAME,
  loadFileRecords,
  recordsIn,
  openSqlite,
  SCHEMA,
  SERVICE_CONTRACT,
  SERVICE_KEY,
  SESSION_SCHEMA,
  type ServiceHandle,
} from "./store";

interface Logger {
  info?: (message: string) => void;
  warn?: (message: string) => void;
  error?: (message: string) => void;
}

// What an Express request and response offer that the page uses.
interface PageRequest {
  headers?: Record<string, string | string[] | undefined>;
  query?: Record<string, unknown>;
  socket?: { remoteAddress?: string };
}

interface PageResponse {
  status(code: number): PageResponse;
  set(headers: Record<string, string>): PageResponse;
  send(body: string): unknown;
}

export interface ServiceModules extends Pick<RewardModules, "eventManager" | "twitchApi"> {
  logger?: Logger;
  httpServer?: {
    registerCustomRoute?: (
      prefix: string,
      route: string,
      method: string,
      callback: (request: PageRequest, response: PageResponse) => unknown,
    ) => boolean;
  };
}

export interface ServiceRunRequest {
  scriptDataDir: string;
  modules?: ServiceModules;
}

const ROUTE_PREFIX = "leaderboard";
const PAGE_ROOT = `/integrations/${ROUTE_PREFIX}/`;
const RETRY_MS = 5 * 1000;
const LOOPBACK_ADDRESSES = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

// @spec LBS-001
export function getScriptManifest() {
  return {
    name: "Leaderboard Service",
    description:
      "Keeps the leaderboard's points history while Firebot runs, for the Leaderboard script to read and write, and shows the standings at http://localhost:7472/integrations/leaderboard/.",
    author: "me",
    version: VERSION,
    startupOnly: true,
  };
}

// @spec LBS-001
export function getDefaultParameters(): Record<string, never> {
  return {};
}

// Firebot names a script's data folder after its manifest name, this way.
function folderName(manifestName: string): string {
  return manifestName.replace(/[#%&{}\\<>*?/$!'":@`|=\s-]+/g, "-").toLowerCase();
}

// The file's size and modification time, or null when there is no file.
interface Stamp {
  size: number;
  mtimeMs: number;
}

function stampOf(file: string): Stamp | null {
  try {
    const { size, mtimeMs } = fs.statSync(file);
    return { size, mtimeMs };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

const sameStamp = (a: Stamp | null, b: Stamp | null | "unknown") =>
  b === "unknown" ? false : a && b ? a.size === b.size && a.mtimeMs === b.mtimeMs : a === b;

// The reason a file operation failed, without the path, which can hold the user's name.
const reason = (error: unknown) => (error as NodeJS.ErrnoException)?.code ?? "unknown error";

// The one owner of the history. Everything after launch is synchronous, so one call's work
// always finishes before another's starts.
class Owner {
  private db: Database | undefined;
  // The file as last loaded or saved; unknown when it could not be looked at after a save.
  private stamp: Stamp | null | "unknown" = null;
  private pending = false;
  // The file changed while a change was waiting, so nothing may be saved over it.
  private conflicted = false;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private readonly file: string;

  constructor(
    private readonly sqlite: SqlJsStatic,
    readonly dataDir: string,
    private readonly logger: Logger | undefined,
  ) {
    this.file = path.join(dataDir, DATABASE_NAME);
  }

  // @spec LBS-005, LBS-009
  read<T>(dataDir: string, fn: (db: Database) => T): T {
    return fn(this.prepare(dataDir));
  }

  // A change is kept only when fn returns something, as when the script opens the file itself.
  // @spec LBS-006, LBS-007, LBS-009, LBS-041
  update<T>(dataDir: string, fn: (db: Database) => T | undefined): T | undefined {
    const db = this.prepare(dataDir);
    db.exec("SAVEPOINT service_update");
    let result: T | undefined;
    try {
      result = fn(db);
    } catch (error) {
      db.exec("ROLLBACK TO service_update; RELEASE service_update");
      throw error;
    }
    if (result === undefined) db.exec("ROLLBACK TO service_update");
    db.exec("RELEASE service_update");
    if (result !== undefined) {
      this.pending = true;
      this.save();
    }
    return result;
  }

  // The database, loaded again if someone else changed the file.
  // @spec LBS-009, LBS-010, LBS-017, LBS-018, LBS-019
  private prepare(dataDir: string): Database {
    if (path.resolve(dataDir) !== path.resolve(this.dataDir)) {
      throw new Error("The leaderboard service owns another script's history.");
    }
    if (this.db && !this.conflicted && !sameStamp(stampOf(this.file), this.stamp)) {
      if (this.pending) {
        this.conflicted = true;
        this.log("error", "points.sqlite was changed by another program while a change was waiting to be saved. The change is kept until Firebot closes and is not saved over the file.");
      } else {
        this.forget();
      }
    }
    return this.db ?? this.load();
  }

  // Checks every record, as the leaderboard script does, and imports a JSON history when that is
  // all the folder holds. A failure leaves nothing loaded, so the next call tries again.
  // @spec LBS-010, LBS-011, LBS-012, LBS-013
  private load(): Database {
    // Imports a JSON history when there is no database, and checks nothing otherwise.
    if (!stampOf(this.file)) loadFileRecords(this.sqlite, this.dataDir);
    // The bytes checked are the bytes opened: the file is read once.
    const stamp = stampOf(this.file);
    const content = stamp ? fs.readFileSync(this.file) : undefined;
    const db = new this.sqlite.Database(content);
    try {
      if (content) recordsIn(db, this.file);
      else db.exec(SCHEMA);
      db.exec(SESSION_SCHEMA);
    } catch (error) {
      db.close();
      throw error;
    }
    this.db = db;
    this.stamp = stamp;
    return db;
  }

  private forget(): void {
    this.db?.close();
    this.db = undefined;
    this.stamp = null;
  }

  // Writes a temporary file and renames it over the history, so a save that fails midway cannot
  // truncate it. A failure keeps the change in memory and tries again every 5 seconds.
  // @spec LBS-014, LBS-015, LBS-016, LBS-019
  private save(): void {
    if (!this.db || !this.pending || this.conflicted) return;
    try {
      if (this.changedByOthers()) return;
      fs.mkdirSync(this.dataDir, { recursive: true });
      const temporary = `${this.file}.tmp`;
      const { buffer, byteOffset, byteLength } = this.db.export();
      fs.writeFileSync(temporary, Buffer.from(buffer, byteOffset, byteLength));
      // Checked again just before the rename, which cannot itself be made conditional, so that
      // only a change in the instant between the two can be replaced.
      if (this.changedByOthers()) {
        fs.rmSync(temporary, { force: true });
        return;
      }
      fs.renameSync(temporary, this.file);
    } catch (error) {
      this.log("warn", `could not save points.sqlite (${reason(error)}); the change is kept and saving is tried again in 5 seconds.`);
      this.retry ??= setTimeout(() => {
        this.retry = undefined;
        this.save();
      }, RETRY_MS);
      return;
    }
    // Saved. A file that cannot be looked at now is taken as changed, so the next call loads it
    // again rather than treating its own save as someone else's.
    this.pending = false;
    if (this.retry) clearTimeout(this.retry);
    this.retry = undefined;
    try {
      this.stamp = stampOf(this.file);
    } catch {
      this.stamp = "unknown";
    }
  }

  // Marks the waiting change as never to be saved when the file is not the one last loaded or
  // saved. Throws when the file cannot be looked at, which counts as a failed save.
  private changedByOthers(): boolean {
    if (sameStamp(stampOf(this.file), this.stamp)) return false;
    this.conflicted = true;
    this.log("error", "points.sqlite was changed by another program while a change was waiting to be saved. The change is kept until Firebot closes and is not saved over the file.");
    return true;
  }

  // Nothing about a viewer goes in the log.
  log(level: "info" | "warn" | "error", message: string): void {
    try {
      const write = this.logger?.[level] ?? this.logger?.error ?? this.logger?.info;
      write?.call(this.logger, `Leaderboard Service: ${message}`);
    } catch {
      // Logging must never break a call.
    }
  }
}

// @spec LBS-002, LBS-003, LBS-020
export async function run(runRequest: ServiceRunRequest): Promise<void> {
  // The database engine is made ready now, as the calls cannot wait for it; the history itself
  // is loaded only when first asked for.
  const sqlite = await openSqlite();
  const dataDir = path.join(path.dirname(runRequest.scriptDataDir), folderName(LEADERBOARD_SCRIPT_NAME));
  const owner = new Owner(sqlite, dataDir, runRequest.modules?.logger);
  const handle: ServiceHandle = {
    contract: SERVICE_CONTRACT,
    dataDir,
    read: (dir, fn) => owner.read(dir, fn),
    update: (dir, fn) => owner.update(dir, fn),
  };
  (globalThis as unknown as Record<symbol, unknown>)[SERVICE_KEY] = handle;
  registerPages(runRequest.modules, owner, handle);
  // @spec LBR-020
  try {
    startPlacementRewards(runRequest.modules, runRequest.scriptDataDir);
  } catch (error) {
    owner.log("error", `The placement rewards did not start: ${String(error)}`);
  }
}

// @spec LBS-020, LBS-021
function registerPages(modules: ServiceModules | undefined, owner: Owner, handle: ServiceHandle): void {
  const pages: [string, (request: PageRequest) => Page][] = [
    ["", () => topFive(handle)],
    ["details", (request) => details(handle, request.query?.period === "month")],
  ];
  for (const [route, build] of pages) {
    let registered = false;
    try {
      registered = !!modules?.httpServer?.registerCustomRoute?.(ROUTE_PREFIX, route, "GET", (request, response) =>
        answer(owner, request, response, build),
      );
    } catch {
      registered = false;
    }
    if (!registered) owner.log("error", `Firebot did not register the page route ${PAGE_ROOT}${route}.`);
  }
}

interface Page {
  title: string;
  body: string;
}

const PAGE_HEADERS = {
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
  "Cache-Control": "no-store",
};

// Only the streaming machine may see the page: its source address and the host it names must
// both be this machine.
// @spec LBS-022, LBS-023
function isLocal(request: PageRequest): boolean {
  const address = request.socket?.remoteAddress;
  if (!address || !LOOPBACK_ADDRESSES.has(address)) return false;
  const host = request.headers?.host;
  if (typeof host !== "string" || !host) return false;
  const name = host.startsWith("[") ? host.slice(0, host.indexOf("]") + 1) : host.split(":")[0];
  return LOCAL_HOSTS.has(name.toLowerCase());
}

// @spec LBS-022, LBS-023, LBS-024, LBS-025, LBS-038, LBS-040
function answer(owner: Owner, request: PageRequest, response: PageResponse, build: (request: PageRequest) => Page): void {
  if (!isLocal(request)) {
    response
      .status(403)
      .set({ ...PAGE_HEADERS, "Content-Type": "text/plain; charset=utf-8" })
      .send("Forbidden");
    return;
  }
  let page: Page;
  let status = 200;
  try {
    page = build(request);
  } catch (error) {
    owner.log("error", `the page could not read the leaderboard (${error instanceof Error && /malformed|not a version|not valid/.test(error.message) ? "the history did not pass its checks" : reason(error)}).`);
    status = 503;
    page = { title: "Leaderboard", body: "<p>The leaderboard could not be read. This page tries again shortly.</p>" };
  }
  response
    .status(status)
    .set({ ...PAGE_HEADERS, "Content-Type": "text/html; charset=utf-8" })
    .send(html(page));
}

// @spec LBS-039
function escape(text: string | number): string {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const STYLE = `
  :root { color-scheme: dark; }
  body { font-family: system-ui, sans-serif; margin: 0; padding: 2rem; background: #14141c; color: #ececf4; }
  h1 { font-size: 1.6rem; margin: -2rem -2rem 1.25rem; padding: 1.5rem 2rem; background: linear-gradient(120deg, #6a3df0, #c23fa1); }
  h2 { font-size: 1.1rem; margin: 0 0 0.5rem; }
  a { color: #b9a4ff; }
  nav { margin-bottom: 1.5rem; }
  nav a { margin-right: 1rem; }
  .lists { display: flex; flex-wrap: wrap; gap: 2rem; }
  section { background: #1f1f2b; border-radius: 12px; padding: 1rem 1.25rem; min-width: 16rem; }
  table { border-collapse: collapse; background: #1f1f2b; border-radius: 12px; }
  th, td { padding: 0.35rem 0.75rem; text-align: left; }
  td.n, th.n { text-align: right; font-variant-numeric: tabular-nums; }
  tr + tr td { border-top: 1px solid #2d2d3f; }
  p.empty { color: #8b8ba3; }
`;

// A whole page with no script that the browser reloads every 10 seconds.
// @spec LBS-038
function html({ title, body }: Page): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="refresh" content="10">
<title>${escape(title)}</title>
<style>${STYLE}</style>
</head>
<body>
${body}
</body>
</html>`;
}

const LINKS = {
  top: PAGE_ROOT,
  allTime: `${PAGE_ROOT}details`,
  month: `${PAGE_ROOT}details?period=month`,
};

// @spec LBS-030
function emptyText(month: string | undefined): string {
  return month ? `No points yet in ${month}` : "No points yet";
}

function shortList(heading: string, list: Standing[], month: string | undefined): string {
  const rows = list
    .map(
      ({ name, score }, index) =>
        `<tr><td class="n">${index + 1}</td><td>${escape(name)}</td><td class="n">${escape(score)}</td></tr>`,
    )
    .join("\n");
  const content = list.length ? `<table>\n${rows}\n</table>` : `<p class="empty">${escape(emptyText(month))}</p>`;
  return `<section>\n<h2>${escape(heading)}</h2>\n${content}\n</section>`;
}

// @spec LBS-026, LBS-027, LBS-028, LBS-029, LBS-030, LBS-031
function topFive(handle: ServiceHandle): Page {
  const month = monthOf(new Date());
  const name = monthName(month);
  const [allTime, thisMonth] = handle.read(handle.dataDir, (db) => [standings(db), standings(db, monthSpan(month))]);
  return {
    title: "Leaderboard",
    body: `<h1>Leaderboard</h1>
<nav><a href="${LINKS.allTime}">Details</a></nav>
<div class="lists">
${shortList("All time", allTime, undefined)}
${shortList(name, thisMonth, name)}
</div>`,
  };
}

// The detailed view's columns and the types of record each adds up. Any other type is Other.
// @spec LBS-034
const COLUMNS: [string, string[]][] = [
  ["Placements", ["placement"]],
  ["Chat", ["first-chat", "top-chatter"]],
  ["Lurk", ["lurk"]],
  ["Fishing", ["fishing"]],
  ["Quiz", ["quiz"]],
  ["Streaks", ["watch-streak", "sub-streak"]],
  ["Support", ["sub", "gift", "bits", "raid"]],
];
const COLUMN_OF = new Map(COLUMNS.flatMap(([title, types], index) => types.map((type) => [type, index] as const)));
const OTHER = COLUMNS.length;

interface DetailRow {
  name: string;
  score: number;
  places: [number, number, number];
  columns: number[]; // one per COLUMNS entry, then Other
}

// Every viewer in the span, best first, with their points by column.
// @spec LBS-026, LBS-027, LBS-033, LBS-034, LBS-035, LBS-036, LBS-037
function detailRows(db: Database, between?: [number, number]): DetailRow[] {
  const viewers = rankedViewers(db, between);
  db.create_function("instant", (at: string) => Date.parse(at));
  const sums =
    db.exec(
      `SELECT user_id, type, sum(points) FROM points ${between ? "WHERE instant(at) >= ? AND instant(at) < ?" : ""} GROUP BY user_id, type`,
      between,
    )[0]?.values ?? [];
  const columns = new Map<string, number[]>();
  for (const [userId, type, points] of sums) {
    let row = columns.get(userId as string);
    if (!row) columns.set(userId as string, (row = new Array(OTHER + 1).fill(0)));
    row[COLUMN_OF.get(type as string) ?? OTHER] += points as number;
  }
  return viewers.map(({ userId, name, score, places }) => ({
    name,
    score,
    places,
    columns: columns.get(userId) ?? new Array(OTHER + 1).fill(0),
  }));
}

// @spec LBS-030, LBS-032, LBS-033, LBS-034, LBS-035, LBS-037
function details(handle: ServiceHandle, monthly: boolean): Page {
  const month = monthOf(new Date());
  const name = monthName(month);
  const rows = handle.read(handle.dataDir, (db) => detailRows(db, monthly ? monthSpan(month) : undefined));
  const withOther = rows.some((row) => row.columns[OTHER] !== 0);
  const titles = [...COLUMNS.map(([title]) => title), ...(withOther ? ["Other"] : [])];
  const header = `<tr><th class="n">Rank</th><th>Viewer</th><th class="n">Points</th>${titles
    .map((title) => `<th class="n">${title}</th>`)
    .join("")}<th class="n">1st</th><th class="n">2nd</th><th class="n">3rd</th></tr>`;
  const body = rows
    .map(({ name: viewer, score, places, columns }, index) => {
      const values = withOther ? columns : columns.slice(0, OTHER);
      const numbers = [score, ...values, ...places].map((value) => `<td class="n">${escape(value)}</td>`);
      return `<tr><td class="n">${index + 1}</td><td>${escape(viewer)}</td>${numbers.join("")}</tr>`;
    })
    .join("\n");
  const content = rows.length
    ? `<table>\n${header}\n${body}\n</table>`
    : `<p class="empty">${escape(emptyText(monthly ? name : undefined))}</p>`;
  const other = monthly
    ? `<a href="${LINKS.allTime}">All time</a>`
    : `<a href="${LINKS.month}">${escape(name)}</a>`;
  return {
    title: `Leaderboard: ${monthly ? name : "all time"}`,
    body: `<h1>Leaderboard: ${escape(monthly ? name : "all time")}</h1>
<nav><a href="${LINKS.top}">Top 5</a>${other}</nav>
${content}`,
  };
}
