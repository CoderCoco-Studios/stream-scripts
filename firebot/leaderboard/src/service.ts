import { VERSION } from "./version";
import { logFor } from "../../../shared/log";
// The leaderboard service: a Firebot startup script that owns the points history while Firebot
// runs. It holds the database in memory, the leaderboard script reads and writes through it, and
// it serves a read-only page of the standings on Firebot's web server.
import * as fs from "node:fs";
import * as path from "node:path";
import type { Database, SqlJsStatic } from "sql.js";
import { standingsData } from "./standings";
import { knownBotAnswers } from "./knownbots";
import type { FirebotModules } from "./firebot";
import { nowDate, nowMs } from "./clock";
import { PAGE_ASSETS } from "./assets";
import { PracticeStage } from "./practice";
import {
  folderName,
  LEADERBOARD_SCRIPT_NAME,
  SERVICE_SCRIPT_NAME,
} from "./names";
import {
  checkSettings,
  readSettings,
  startPlacementRewards,
  writeSettings,
  type PlacementRewards,
  type RewardModules,
} from "./rewards";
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
  body?: unknown;
  on?: (event: string, listener: (chunk?: unknown) => void) => unknown;
  socket?: { remoteAddress?: string };
}

interface PageResponse {
  status(code: number): PageResponse;
  set(headers: Record<string, string>): PageResponse;
  send(body: string): unknown;
}

export interface ServiceModules
  extends
    Pick<RewardModules, "eventManager" | "twitchApi">,
    Pick<FirebotModules, "restrictionManager"> {
  logger?: Logger;
  httpServer?: {
    registerCustomRoute?: (
      prefix: string,
      route: string,
      method: string,
      callback: (request: PageRequest, response: PageResponse) => unknown,
    ) => boolean;
  };
  // Firebot's way for a script to add a page of its own to the sidebar, where Firebot has it.
  uiExtensionManager?: {
    registerUIExtension?: (extension: unknown) => unknown;
  };
}

export interface ServiceRunRequest {
  scriptDataDir: string;
  modules?: ServiceModules;
}

const ROUTE_PREFIX = "leaderboard";
const PAGE_ROOT = `/integrations/${ROUTE_PREFIX}/`;
// The application is named for the plugin, not for the script that happens to serve it.
const APP_PREFIX = "stream-scripts";
// Express 5's wildcard, which a route string passes through unchanged.
const WILDCARD = "{*page}";
const APP_ROOT = `/integrations/${APP_PREFIX}/`;
const APP_URL = `http://localhost:7472${APP_ROOT}`;
const RETRY_MS = 5 * 1000;
const LOOPBACK_ADDRESSES = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

// @spec LBS-001
export function getScriptManifest() {
  return {
    name: SERVICE_SCRIPT_NAME,
    description:
      "Keeps the leaderboard's points history while Firebot runs, for the Leaderboard script to read and write, and serves the Stream Scripts page at http://localhost:7472/integrations/stream-scripts/.",
    author: "me",
    version: VERSION,
    startupOnly: true,
  };
}

// @spec LBS-001
export function getDefaultParameters(): Record<string, never> {
  return {};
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
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

const sameStamp = (a: Stamp | null, b: Stamp | null | "unknown") =>
  b === "unknown"
    ? false
    : a && b
      ? a.size === b.size && a.mtimeMs === b.mtimeMs
      : a === b;

// The reason a file operation failed, without the path, which can hold the user's name.
const reason = (error: unknown) =>
  (error as NodeJS.ErrnoException)?.code ?? "unknown error";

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
  update<T>(
    dataDir: string,
    fn: (db: Database) => T | undefined,
  ): T | undefined {
    const db = this.prepare(dataDir);
    db.exec("SAVEPOINT service_update");
    let result: T | undefined;
    try {
      result = fn(db);
    } catch (error) {
      db.exec("ROLLBACK TO service_update; RELEASE service_update");
      throw error;
    }
    if (result === undefined) {
      db.exec("ROLLBACK TO service_update");
    }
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
    if (
      this.db &&
      !this.conflicted &&
      !sameStamp(stampOf(this.file), this.stamp)
    ) {
      if (this.pending) {
        this.conflicted = true;
        this.log(
          "error",
          "points.sqlite was changed by another program while a change was waiting to be saved. The change is kept until Firebot closes and is not saved over the file.",
        );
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
    if (!stampOf(this.file)) {
      loadFileRecords(this.sqlite, this.dataDir);
    }
    // The bytes checked are the bytes opened: the file is read once.
    const stamp = stampOf(this.file);
    const content = stamp ? fs.readFileSync(this.file) : undefined;
    const db = new this.sqlite.Database(content);
    try {
      if (content) {
        recordsIn(db, this.file);
      } else {
        db.exec(SCHEMA);
      }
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
    if (!this.db || !this.pending || this.conflicted) {
      return;
    }
    try {
      if (this.changedByOthers()) {
        return;
      }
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
      this.log(
        "warn",
        `could not save points.sqlite (${reason(error)}); the change is kept and saving is tried again in 5 seconds.`,
      );
      this.retry ??= setTimeout(() => {
        this.retry = undefined;
        this.save();
      }, RETRY_MS);
      return;
    }
    // Saved. A file that cannot be looked at now is taken as changed, so the next call loads it
    // again rather than treating its own save as someone else's.
    this.pending = false;
    if (this.retry) {
      clearTimeout(this.retry);
    }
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
    if (sameStamp(stampOf(this.file), this.stamp)) {
      return false;
    }
    this.conflicted = true;
    this.log(
      "error",
      "points.sqlite was changed by another program while a change was waiting to be saved. The change is kept until Firebot closes and is not saved over the file.",
    );
    return true;
  }

  // Nothing about a viewer goes in the log.
  // @spec LOG-001, LOG-004
  log(level: "info" | "warn" | "error", message: string): void {
    logFor("service", "Leaderboard Service", this.dataDir, this.logger)[level](
      message,
    );
  }
}

// @spec LBS-002, LBS-003, LBS-020
export async function run(runRequest: ServiceRunRequest): Promise<void> {
  // The database engine is made ready now, as the calls cannot wait for it; the history itself
  // is loaded only when first asked for.
  const sqlite = await openSqlite();
  lastSweep = -Infinity; // a launch starts with no check behind it
  const dataDir = path.join(
    path.dirname(runRequest.scriptDataDir),
    folderName(LEADERBOARD_SCRIPT_NAME),
  );
  const owner = new Owner(sqlite, dataDir, runRequest.modules?.logger);
  // @spec LOG-005
  owner.log(
    "info",
    `version ${VERSION} started; the history is in the leaderboard script's data folder`,
  );
  const handle: ServiceHandle = {
    contract: SERVICE_CONTRACT,
    dataDir,
    read: (dir, fn) => owner.read(dir, fn),
    update: (dir, fn) => owner.update(dir, fn),
  };
  (globalThis as unknown as Record<symbol, unknown>)[SERVICE_KEY] = handle;
  registerPages(runRequest.modules, owner, handle);
  registerSidebarPage(runRequest.modules, owner);
  // @spec LBR-015
  let rewards: PlacementRewards | undefined;
  try {
    rewards = startPlacementRewards(
      runRequest.modules,
      runRequest.scriptDataDir,
    );
  } catch (error) {
    owner.log("error", `The placement rewards did not start: ${String(error)}`);
  }
  registerPlacementRoutes(
    runRequest.modules,
    owner,
    runRequest.scriptDataDir,
    rewards,
  );
  registerPracticeRoutes(
    runRequest.modules,
    owner,
    runRequest.scriptDataDir,
    rewards,
  );
}

// Whether a form was sent from the page this server itself served.
// @spec LBR-021
function fromOwnPage(request: PageRequest): boolean {
  const header = (name: string) => {
    const value = request.headers?.[name];
    return typeof value === "string" ? value : undefined;
  };
  const host = header("host");
  const from = header("origin") ?? header("referer");
  if (!host || !from) {
    return false;
  }
  try {
    return new URL(from).host.toLowerCase() === host.toLowerCase();
  } catch {
    return false;
  }
}

// A form body as Firebot's web server hands it over, or as the raw request carries it.
function parseBody(request: PageRequest): Promise<Record<string, string>> {
  const asForm = (source: Record<string, unknown>) =>
    Object.fromEntries(
      Object.entries(source).map(([key, value]) => [
        key,
        Array.isArray(value) ? String(value[0]) : String(value ?? ""),
      ]),
    );
  if (request.body && typeof request.body === "object") {
    return Promise.resolve(asForm(request.body as Record<string, unknown>));
  }
  return new Promise((resolve) => {
    let raw = "";
    request.on?.("data", (chunk) => (raw += String(chunk)));
    request.on?.("end", () =>
      resolve(asForm(Object.fromEntries(new URLSearchParams(raw)))),
    );
    if (!request.on) {
      resolve({});
    }
  });
}

// The placement reward's settings for the page to show and change.
// @spec LBR-019, LBR-020, LBR-021, LBR-022, LBR-023, LBR-024, LBR-025, LBR-026, LBR-027
function registerPlacementRoutes(
  modules: ServiceModules | undefined,
  owner: Owner,
  dir: string,
  rewards: PlacementRewards | undefined,
): void {
  const headers = {
    "Content-Security-Policy": PAGE_POLICY,
    "Cache-Control": "no-store",
  };
  const current = () => ({ ...readSettings(dir), available: !!rewards });
  const send = (response: PageResponse, status: number, body: unknown) =>
    response
      .status(status)
      .set({
        ...headers,
        "Content-Type":
          typeof body === "string"
            ? "text/plain; charset=utf-8"
            : "application/json; charset=utf-8",
      })
      .send(typeof body === "string" ? body : JSON.stringify(body));
  const routes: [
    string,
    (request: PageRequest, response: PageResponse) => unknown,
  ][] = [
    ["GET", (_request, response) => send(response, 200, current())],
    [
      "POST",
      async (request, response) => {
        if (!fromOwnPage(request)) {
          return send(response, 403, "Forbidden");
        }
        const checked = checkSettings(
          await parseBody(request).catch(() => ({})),
        );
        if ("error" in checked) {
          return send(response, 400, { error: checked.error });
        }
        const before = readSettings(dir);
        if (!writeSettings(dir, checked.settings)) {
          owner.log(
            "error",
            "the placement reward settings could not be saved.",
          );
          return send(response, 400, {
            error: "The settings could not be saved.",
          });
        }
        rewards?.saved(before.title);
        return send(response, 200, current());
      },
    ],
  ];
  for (const [method, handler] of routes) {
    let registered = false;
    try {
      registered = !!modules?.httpServer?.registerCustomRoute?.(
        ROUTE_PREFIX,
        "placement",
        method,
        (request, response) => {
          if (!isLocal(request)) {
            return send(response, 403, "Forbidden");
          }
          return handler(request, response);
        },
      );
    } catch {
      registered = false;
    }
    if (!registered) {
      owner.log(
        "error",
        `Firebot did not register the page route ${PAGE_ROOT}placement.`,
      );
    }
  }
}

// The shell that loads the interface. It names the script and stylesheet by this build's version so
// a browser keeps them until the service is updated.
// @spec WUI-006
function shell(title: string, name: string, base = ""): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<link rel="stylesheet" href="${base}${name}.css?v=${encodeURIComponent(VERSION)}">
</head>
<body>
<div id="root"></div>
<script src="${base}${name}.js?v=${encodeURIComponent(VERSION)}"></script>
</body>
</html>`;
}

// The application's pages are served under the plugin's own prefix, the data and the overlay under the leaderboard's.
// The files come before the wildcard, which answers the shell for every other path below the application.
// @spec LBS-020, LBS-021, WUI-006, WUI-007, WUI-008, WUI-018, WUI-025, WUI-029
function registerPages(
  modules: ServiceModules | undefined,
  owner: Owner,
  handle: ServiceHandle,
): void {
  const appShell = (): Reply => ({
    type: "text/html; charset=utf-8",
    body: shell("Stream Scripts", "app", APP_ROOT),
  });
  const pages: [string, string, (request: PageRequest) => Reply][] = [
    [APP_PREFIX, "", appShell],
    [
      APP_PREFIX,
      "app.js",
      () => ({
        type: "text/javascript; charset=utf-8",
        body: PAGE_ASSETS.app.js,
        cache: true,
      }),
    ],
    [
      APP_PREFIX,
      "app.css",
      () => ({
        type: "text/css; charset=utf-8",
        body: PAGE_ASSETS.app.css,
        cache: true,
      }),
    ],
    [APP_PREFIX, "quiz", appShell],
    [APP_PREFIX, "settings", appShell],
    [APP_PREFIX, WILDCARD, appShell],
    // The standings' former page address now opens the application.
    [
      ROUTE_PREFIX,
      "",
      () => ({
        type: "text/plain; charset=utf-8",
        body: "",
        location: APP_ROOT,
      }),
    ],
    [
      ROUTE_PREFIX,
      "overlay",
      () => ({
        type: "text/html; charset=utf-8",
        body: shell("Leaderboard overlay", "overlay"),
      }),
    ],
    [
      ROUTE_PREFIX,
      "overlay.js",
      () => ({
        type: "text/javascript; charset=utf-8",
        body: PAGE_ASSETS.overlay.js,
        cache: true,
      }),
    ],
    [
      ROUTE_PREFIX,
      "overlay.css",
      () => ({
        type: "text/css; charset=utf-8",
        body: PAGE_ASSETS.overlay.css,
        cache: true,
      }),
    ],
    [
      ROUTE_PREFIX,
      "data",
      () => {
        sweepKnownBots(modules, owner, handle);
        return {
          type: "application/json; charset=utf-8",
          body: JSON.stringify(standingsData(handle)),
        };
      },
    ],
  ];
  for (const [prefix, route, build] of pages) {
    let registered = false;
    try {
      registered = !!modules?.httpServer?.registerCustomRoute?.(
        prefix,
        route,
        "GET",
        (request, response) => answer(owner, request, response, build),
      );
    } catch {
      registered = false;
    }
    if (registered) {
      continue;
    }
    // Older Firebot versions may not take a wildcard; the sections it would serve are also registered one by one.
    if (route === WILDCARD) {
      owner.log(
        "warn",
        `Firebot did not register the wildcard route ${APP_ROOT}${WILDCARD}, so later sections of the page open only from the page itself.`,
      );
    } else {
      owner.log(
        "error",
        `Firebot did not register the page route /integrations/${prefix}/${route}.`,
      );
    }
  }
}

const SWEEP_EVERY_MS = 60 * 1000;
const SWEEP_LIMIT = 50;
const SWEEP_WAIT_MS = 5 * 1000;
let lastSweep = -Infinity;

// Asks Firebot about viewers it has not answered for, in the background, and lists the Known Bots so that
// the next standings leave them out. It never delays or fails a request.
// @spec LBS-044, LBS-045
function sweepKnownBots(
  modules: ServiceModules | undefined,
  owner: Owner,
  handle: ServiceHandle,
): void {
  if (nowMs() - lastSweep < SWEEP_EVERY_MS) {
    return;
  }
  lastSweep = nowMs();
  void (async () => {
    try {
      const viewers = handle.read(handle.dataDir, (db) => {
        db.exec(
          "CREATE TABLE IF NOT EXISTS known_bots (user_id TEXT PRIMARY KEY);",
        );
        return (
          db.exec(
            "SELECT user_id, max(user) FROM points WHERE user_id NOT IN (SELECT user_id FROM known_bots) GROUP BY user_id",
          )[0]?.values ?? []
        ).map(([userId, username]) => ({
          userId: userId as string,
          username: username as string,
        }));
      });
      if (viewers.length === 0) {
        return;
      }
      const answers = await knownBotAnswers(
        modules as FirebotModules | undefined,
        viewers,
        SWEEP_WAIT_MS,
        SWEEP_LIMIT,
      );
      const bots = [...answers]
        .filter(([, bot]) => bot)
        .map(([userId]) => userId);
      if (bots.length === 0) {
        return;
      }
      handle.update(handle.dataDir, (db) => {
        for (const userId of bots) {
          db.run("INSERT OR IGNORE INTO known_bots (user_id) VALUES (?)", [
            userId,
          ]);
        }
        return bots.length;
      });
      owner.log(
        "info",
        `${bots.length} Known Bot account(s) are now left out of the standings.`,
      );
    } catch (error) {
      owner.log(
        "warn",
        `the Known Bot check could not finish (${reason(error)}).`,
      );
    }
  })();
}

// Adds the application to Firebot's sidebar as a page that frames it, where Firebot lets a script do so.
// @spec WUI-030
function registerSidebarPage(
  modules: ServiceModules | undefined,
  owner: Owner,
): void {
  try {
    modules?.uiExtensionManager?.registerUIExtension?.({
      id: APP_PREFIX,
      pages: [
        {
          id: APP_PREFIX,
          name: "Stream Scripts",
          icon: "fa-trophy",
          type: "iframe",
          url: APP_URL,
          fullPage: true,
        },
      ],
    });
  } catch (error) {
    owner.log(
      "warn",
      `Firebot did not add the Stream Scripts page to its sidebar (${reason(error)}).`,
    );
  }
}

interface Reply {
  type: string;
  body: string;
  cache?: boolean;
  // Answer with a redirect to this address instead of the body.
  location?: string;
}

// The interface may run its own script and style, and talk only to this server.
// @spec WUI-010
const PAGE_POLICY =
  "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; font-src 'self'";

// Only the streaming machine may see the page: its source address and the host it names must
// both be this machine.
// @spec LBS-022, LBS-023, WUI-009
function isLocal(request: PageRequest): boolean {
  const address = request.socket?.remoteAddress;
  if (!address || !LOOPBACK_ADDRESSES.has(address)) {
    return false;
  }
  const host = request.headers?.host;
  if (typeof host !== "string" || !host) {
    return false;
  }
  const name = host.startsWith("[")
    ? host.slice(0, host.indexOf("]") + 1)
    : host.split(":")[0];
  return LOCAL_HOSTS.has(name.toLowerCase());
}

// @spec LBS-022, LBS-023, LBS-024, LBS-025, WUI-009, WUI-010
function answer(
  owner: Owner,
  request: PageRequest,
  response: PageResponse,
  build: (request: PageRequest) => Reply,
): void {
  const headers = {
    "Content-Security-Policy": PAGE_POLICY,
    "Cache-Control": "no-store",
  };
  if (!isLocal(request)) {
    response
      .status(403)
      .set({ ...headers, "Content-Type": "text/plain; charset=utf-8" })
      .send("Forbidden");
    return;
  }
  try {
    const reply = build(request);
    if (reply.location) {
      response
        .status(302)
        .set({
          ...headers,
          Location: reply.location,
          "Content-Type": reply.type,
        })
        .send("");
      return;
    }
    response
      .status(200)
      .set({
        ...headers,
        ...(reply.cache && VERSION !== "0.0.0-dev"
          ? { "Cache-Control": "max-age=31536000, immutable" }
          : {}),
        "Content-Type": reply.type,
      })
      .send(reply.body);
  } catch (error) {
    owner.log(
      "error",
      `the page could not read the leaderboard (${error instanceof Error && /malformed|not a version|not valid/.test(error.message) ? "the history did not pass its checks" : reason(error)}).`,
    );
    response
      .status(503)
      .set({ ...headers, "Content-Type": "application/json; charset=utf-8" })
      .send(JSON.stringify({ error: "The leaderboard could not be read." }));
  }
}

// The routes the Settings and Practice screens use that are not about the standings: showing the
// reward while offline, and practice mode.
// @spec PRC-031, PRC-048
function registerPracticeRoutes(
  modules: ServiceModules | undefined,
  owner: Owner,
  dir: string,
  rewards: PlacementRewards | undefined,
): void {
  const headers = {
    "Content-Security-Policy": PAGE_POLICY,
    "Cache-Control": "no-store",
  };
  const send = (response: PageResponse, status: number, body: unknown) =>
    response
      .status(status)
      .set({
        ...headers,
        "Content-Type":
          typeof body === "string"
            ? "text/plain; charset=utf-8"
            : "application/json; charset=utf-8",
      })
      .send(typeof body === "string" ? body : JSON.stringify(body));
  let stage: PracticeStage | undefined;
  let creating: Promise<PracticeStage> | undefined;
  const open = async (): Promise<PracticeStage> => {
    if (stage) {
      return stage;
    }
    const mine = (creating ??= PracticeStage.create({
      dataDir: dir,
      settings: () => readSettings(dir),
    }));
    const made = await mine;
    // Practice ended or wiped while this stage was still being made: the stage is not kept.
    if (creating !== mine) {
      return made;
    }
    return (stage ??= made);
  };
  const snapshot = () =>
    stage ? { active: true, state: stage.state() } : { active: false };
  const bad = (response: PageResponse, error: string) =>
    send(response, 400, { error });

  // @spec PRC-033
  const state = (_request: PageRequest, response: PageResponse) =>
    send(response, 200, snapshot());
  // @spec PRC-034
  const standings = (_request: PageRequest, response: PageResponse) =>
    stage
      ? send(response, 200, stage.standings())
      : send(response, 200, { active: false });

  // @spec PRC-035
  const act = async (request: PageRequest, response: PageResponse) => {
    if (!fromOwnPage(request)) {
      return send(response, 403, "Forbidden");
    }
    const form = await parseBody(request).catch(
      () => ({}) as Record<string, string>,
    );
    const action = form.action ?? "";
    if (action === "begin") {
      await open();
      return send(response, 200, snapshot());
    }
    if (action === "end") {
      stage?.end();
      stage = undefined;
      creating = undefined;
      return send(response, 200, snapshot());
    }
    if (action === "wipe") {
      const was =
        stage ??
        (fs.existsSync(path.join(dir, "practice")) ? await open() : undefined);
      await was?.wipe();
      was?.end();
      stage = undefined;
      creating = undefined;
      return send(response, 200, snapshot());
    }
    if (!stage) {
      return bad(response, "Practice has not been started.");
    }
    const known = (name: string | undefined) =>
      !!name && stage!.state().viewers.some((viewer) => viewer.name === name);
    const run = async (work: () => Promise<unknown>) => {
      try {
        const result = await work();
        return send(response, 200, { result, ...snapshot() });
      } catch (error) {
        owner.log(
          "error",
          `practice mode could not run an action (${reason(error)}).`,
        );
        return bad(response, "The action failed.");
      }
    };
    switch (action) {
      case "start-stream":
        return run(() => stage!.startStream());
      case "end-stream":
        return run(() => stage!.endStream());
      case "chat":
        if (!known(form.viewer)) {
          return bad(response, "That viewer is not in practice.");
        }
        return run(() =>
          stage!.chat(form.viewer, (form.text ?? "").slice(0, 500)),
        );
      case "redeem":
        if (!known(form.viewer)) {
          return bad(response, "That viewer is not in practice.");
        }
        return run(() => stage!.redeem(form.viewer));
      case "redeem-quiz":
        if (!known(form.viewer)) {
          return bad(response, "That viewer is not in practice.");
        }
        return run(() =>
          stage!.redeemQuiz(
            form.viewer,
            (form.text ?? "").slice(0, 200),
            form.reward ?? "",
          ),
        );
      case "lurk": {
        const names = (form.viewers ?? "").split(",").filter(Boolean);
        if (!names.every((name) => known(name))) {
          return bad(response, "That viewer is not in practice.");
        }
        return run(() => stage!.lurk(names));
      }
      case "advance": {
        const minutes = Number(form.minutes);
        if (![1, 5, 10, 40].includes(minutes)) {
          return bad(response, "Choose 1, 5, 10 or 40 minutes.");
        }
        return run(() => stage!.advance(minutes));
      }
      case "add-viewer":
        if (!stage.addViewer(form.name ?? "")) {
          return bad(response, "That name cannot be added.");
        }
        return send(response, 200, snapshot());
      case "remove-viewer":
        if (!known(form.viewer)) {
          return bad(response, "That viewer is not in practice.");
        }
        stage.removeViewer(form.viewer);
        return send(response, 200, snapshot());
      case "mark-bot":
        if (!known(form.viewer)) {
          return bad(response, "That viewer is not in practice.");
        }
        stage.markBot(form.viewer, form.bot === "true");
        return send(response, 200, snapshot());
      default:
        return bad(response, "That action is not known.");
    }
  };

  // @spec PRC-049, PRC-050, PRC-051, PRC-052
  const preview = async (request: PageRequest, response: PageResponse) => {
    if (!fromOwnPage(request)) {
      return send(response, 403, "Forbidden");
    }
    const form = await parseBody(request).catch(
      () => ({}) as Record<string, string>,
    );
    if (form.show !== "true" && form.show !== "false") {
      return bad(response, "Say whether to show or hide the reward.");
    }
    if (!rewards) {
      return bad(
        response,
        "Firebot does not offer channel point rewards to scripts.",
      );
    }
    if (form.show === "true" && !readSettings(dir).enabled) {
      return bad(response, "Switch the reward on in Settings first.");
    }
    rewards.preview(form.show === "true");
    return send(response, 200, { ...readSettings(dir), available: true });
  };

  // Empties the real leaderboard after saving a copy of it. Practice data is not touched.
  // @spec LBS-046, LBS-047, LBS-048
  const clear = async (request: PageRequest, response: PageResponse) => {
    if (!fromOwnPage(request)) {
      return send(response, 403, "Forbidden");
    }
    const form = await parseBody(request).catch(
      () => ({}) as Record<string, string>,
    );
    if (form.confirm !== "clear") {
      return bad(response, "Confirm the clear first.");
    }
    const stamp = nowDate();
    const two = (n: number) => String(n).padStart(2, "0");
    const copy = `points-before-clear-${stamp.getFullYear()}${two(stamp.getMonth() + 1)}${two(stamp.getDate())}-${two(stamp.getHours())}${two(stamp.getMinutes())}${two(stamp.getSeconds())}.sqlite`;
    let saved = copy;
    try {
      const removed = owner.update(owner.dataDir, (db) => {
        const count = Number(
          db.exec("SELECT count(*) FROM points")[0]?.values[0]?.[0] ?? 0,
        );
        fs.mkdirSync(owner.dataDir, { recursive: true });
        // Exclusive creation: a copy already there is never replaced, and the next free name is used.
        const bytes = db.export();
        for (let n = 0; ; n++) {
          const name =
            n === 0 ? copy : copy.replace(/\.sqlite$/, `-${n + 1}.sqlite`);
          try {
            fs.writeFileSync(path.join(owner.dataDir, name), bytes, {
              flag: "wx",
            });
            saved = name;
            break;
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "EEXIST" || n >= 99) {
              throw error;
            }
          }
        }
        db.exec(
          "DELETE FROM points; DELETE FROM stream_sessions; DELETE FROM stream_online; DELETE FROM stream_chatters; DELETE FROM lurk_seen; DELETE FROM viewer_activity;",
        );
        return count + 1; // never undefined, so the change is saved; the count is taken off below
      });
      owner.log(
        "info",
        "the leaderboard was cleared; a copy of the history was saved first.",
      );
      return send(response, 200, { removed: (removed ?? 1) - 1, copy: saved });
    } catch (error) {
      owner.log("error", `the leaderboard was not cleared (${reason(error)}).`);
      return send(response, 500, {
        error: "The copy could not be saved, so nothing was cleared.",
      });
    }
  };

  const table: [
    string,
    string,
    (request: PageRequest, response: PageResponse) => unknown,
  ][] = [
    ["clear", "POST", clear],
    ["practice", "GET", state],
    ["practice-standings", "GET", standings],
    ["practice", "POST", act],
    ["placement-preview", "POST", preview],
  ];
  for (const [route, method, handler] of table) {
    let registered = false;
    try {
      registered = !!modules?.httpServer?.registerCustomRoute?.(
        ROUTE_PREFIX,
        route,
        method,
        (request, response) => {
          if (!isLocal(request)) {
            return send(response, 403, "Forbidden");
          }
          return handler(request, response);
        },
      );
    } catch {
      registered = false;
    }
    if (!registered) {
      owner.log(
        "error",
        `Firebot did not register the page route ${PAGE_ROOT}${route}.`,
      );
    }
  }
}
