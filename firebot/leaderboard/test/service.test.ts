// The leaderboard service: one owner of the points history while Firebot runs, and a read-only
// page of the standings on Firebot's web server.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import initSqlJs, { type Database, type SqlJsStatic } from "sql.js";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as leaderboard from "../src/leaderboard";
import * as service from "../src/service";

// A file another program holds open: renaming over it fails, as it does on Windows.
const lock = vi.hoisted(() => ({ on: false, statFailures: 0, statSkips: 0 }));
vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  const renameSync = vi.fn((from: fs.PathLike, to: fs.PathLike) => {
    if (lock.on && path.basename(String(to)) === "points.sqlite") {
      throw Object.assign(new Error("EBUSY: resource busy or locked"), { code: "EBUSY" });
    }
    return actual.renameSync(from, to);
  });
  // The next few looks at the history fail, as on a disk that is briefly unavailable.
  const statSync = vi.fn((file: fs.PathLike, ...rest: unknown[]) => {
    if (lock.statFailures > 0 && path.basename(String(file)) === "points.sqlite") {
      if (lock.statSkips > 0) {
        lock.statSkips -= 1;
        return (actual.statSync as (...args: unknown[]) => fs.Stats)(file, ...rest);
      }
      lock.statFailures -= 1;
      throw Object.assign(new Error("EIO: i/o error"), { code: "EIO" });
    }
    return (actual.statSync as (...args: unknown[]) => fs.Stats)(file, ...rest);
  });
  return { ...actual, renameSync, statSync, default: { ...actual, renameSync, statSync } };
});

const HANDLE = Symbol.for("stream-scripts.leaderboard.service");
const SHARED = Symbol.for("stream-scripts.leaderboard");
// Mid-July in the machine's local time, so the month is July wherever the tests run.
const NOW = new Date(2026, 6, 15, 12, 0, 0);
const JUNE = new Date(2026, 5, 10, 12, 0, 0);

interface Handle {
  contract: number;
  dataDir: string;
  read<T>(dataDir: string, fn: (db: Database) => T): T;
  update<T>(dataDir: string, fn: (db: Database) => T | undefined): T | undefined;
}

interface Seeded {
  userId: string;
  user: string;
  at: Date;
  points: number;
  data: { type: string; [field: string]: unknown };
}

let SQL: SqlJsStatic;
let root: string; // Firebot's script-data folder
let serviceDir: string;
let dataDir: string;
let logger: { info: ReturnType<typeof vi.fn>; warn: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn>; debug: ReturnType<typeof vi.fn> };
let routes: Map<string, (request: unknown, response: unknown) => unknown>;
let registerCustomRoute: ReturnType<typeof vi.fn>;

const databaseFile = () => path.join(dataDir, "points.sqlite");
const handle = () => (globalThis as unknown as Record<symbol, Handle | undefined>)[HANDLE] as Handle;
const logged = () =>
  [logger.info, logger.warn, logger.error, logger.debug].flatMap((fn) => fn.mock.calls.map((call) => call.map(String).join(" ")));
const errorsLogged = () => logger.error.mock.calls.map((call) => call.map(String).join(" "));

// The folder name Firebot gives a script's data, from its manifest name.
const normalise = (name: string) => name.replace(/[#%&{}\\<>*?/$!'":@`|=\s-]+/g, "-").toLowerCase();

let nextId = 0;
const record = (user: string, points: number, data: Seeded["data"], at = NOW, userId = `id-${user.toLowerCase()}`): Seeded => ({
  userId,
  user,
  at,
  points,
  data,
});
const placement = (user: string, place: number, points = 1, at = NOW) => record(user, points, { type: "placement", place }, at);
const lurk = (user: string, points: number, at = NOW) => record(user, points, { type: "lurk" }, at);

function database(records: Seeded[]): Uint8Array {
  const db = new SQL.Database();
  try {
    db.exec(`
      CREATE TABLE points (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, user TEXT NOT NULL, at TEXT NOT NULL,
        points INTEGER NOT NULL, type TEXT NOT NULL, data TEXT NOT NULL);
      PRAGMA user_version = 1;
    `);
    for (const r of records) {
      nextId += 1;
      db.run("INSERT INTO points VALUES (?, ?, ?, ?, ?, ?, ?)", [
        `seed-${nextId}`,
        r.userId,
        r.user,
        r.at.toISOString(),
        r.points,
        r.data.type,
        JSON.stringify(r.data),
      ]);
    }
    return db.export();
  } finally {
    db.close();
  }
}

// Writes the history as another program would, with a modification time of its own.
function seed(records: Seeded[], modified = new Date(2026, 0, 1)) {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(databaseFile(), database(records));
  fs.utimesSync(databaseFile(), modified, modified);
}

function seedMalformed() {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(databaseFile(), "not a database");
}

// The history as saved on disk.
function savedPoints(): number[] {
  const db = new SQL.Database(fs.readFileSync(databaseFile()));
  try {
    return (db.exec("SELECT points FROM points ORDER BY rowid")[0]?.values ?? []).map(([points]) => points as number);
  } finally {
    db.close();
  }
}

const countIn = (db: Database) => db.exec("SELECT count(*) FROM points")[0].values[0][0] as number;
const pointsIn = (db: Database) =>
  (db.exec("SELECT points FROM points ORDER BY rowid")[0]?.values ?? []).map(([points]) => points as number);
const insert = (points: number) => (db: Database) => {
  nextId += 1;
  db.run("INSERT INTO points VALUES (?, 'id-amy', 'Amy', ?, ?, 'lurk', '{\"type\":\"lurk\"}')", [
    `added-${nextId}`,
    NOW.toISOString(),
    points,
  ]);
  return { added: points };
};

async function launch(): Promise<Handle> {
  await service.run({ scriptDataDir: serviceDir, modules: { logger, httpServer: { registerCustomRoute } } } as never);
  return handle();
}

interface FakeResponse {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

// Enough of an Express response for a page that sets its status, headers and body.
function fakeResponse(): FakeResponse & Record<string, unknown> {
  const res = { statusCode: 200, headers: {} as Record<string, string>, body: "" } as FakeResponse & Record<string, any>;
  const setHeader = (name: string | Record<string, unknown>, value?: unknown) => {
    if (typeof name === "object") {
      for (const [key, item] of Object.entries(name)) res.headers[key.toLowerCase()] = String(item);
    } else {
      res.headers[name.toLowerCase()] = String(value);
    }
    return res;
  };
  res.status = (code: number) => ((res.statusCode = code), res);
  res.set = setHeader;
  res.header = setHeader;
  res.setHeader = setHeader;
  res.type = (type: string) =>
    setHeader("content-type", type.includes("/") ? type : type === "html" ? "text/html" : type === "text" ? "text/plain" : type);
  res.send = (body: unknown) => ((res.body = String(body ?? "")), res);
  res.end = (body?: unknown) => ((res.body = body === undefined ? res.body : String(body)), res);
  res.writeHead = (code: number, headers?: Record<string, unknown>) => (res.statusCode = code, headers && setHeader(headers), res);
  return res;
}

// An address or host given as undefined is left out of the request, not defaulted.
async function get(
  route: "" | "details",
  options: { address?: string; host?: string; query?: Record<string, string> } = {},
): Promise<FakeResponse> {
  const address = "address" in options ? options.address : "127.0.0.1";
  const host = "host" in options ? options.host : "localhost:7472";
  const query = options.query ?? {};
  const handler = routes.get(route);
  if (!handler) throw new Error(`No route "${route}" was registered.`);
  const res = fakeResponse();
  const url = `/integrations/leaderboard/${route}${Object.keys(query).length ? `?${new URLSearchParams(query)}` : ""}`;
  await handler(
    { method: "GET", url, originalUrl: url, path: `/integrations/leaderboard/${route}`, headers: { host }, query, socket: { remoteAddress: address }, connection: { remoteAddress: address } },
    res,
  );
  return res;
}

// The page's text as a reader sees it.
const text = (html: string) =>
  html
    .replace(/<(style|head)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

// A row as rank, name and points next to each other.
const row = (rank: number, name: string, points: number) => new RegExp(`(^|\\D)${rank}\\D{0,3}\\s${name}\\s\\D{0,3}${points}(\\D|$)`);

const cells = (tr: string) => [...tr.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(([, cell]) => text(cell));
const rows = (html: string) => [...html.matchAll(/<tr[\s\S]*?<\/tr>/gi)].map(([tr]) => tr);
const rowOf = (html: string, name: string) => rows(html).find((tr) => cells(tr).includes(name)) ?? "";
const header = (html: string) => cells(rows(html)[0] ?? "");
// The value in a viewer's row under the named column.
const column = (html: string, name: string, title: string) => cells(rowOf(html, name))[header(html).indexOf(title)];
const links = (html: string) => [...html.matchAll(/href="([^"]*)"/gi)].map(([, href]) => href.replace(/&amp;/g, "&"));
const isTopFiveLink = (href: string) => ["./", ".", "/integrations/leaderboard/", "/integrations/leaderboard"].includes(href);

beforeAll(async () => {
  SQL = await initSqlJs();
});

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  root = fs.mkdtempSync(path.join(os.tmpdir(), "leaderboard-service-"));
  serviceDir = path.join(root, "leaderboard-service");
  dataDir = path.join(root, "leaderboard");
  logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
  routes = new Map();
  registerCustomRoute = vi.fn((prefix: string, route: string, method: string, callback: (request: unknown, response: unknown) => unknown) => {
    if (prefix === "leaderboard" && method.toUpperCase() === "GET") routes.set(route, callback);
    return true;
  });
  lock.on = false;
  lock.statFailures = 0;
  lock.statSkips = 0;
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  lock.on = false;
  vi.mocked(fs.renameSync).mockClear();
  const holder = globalThis as unknown as Record<symbol, unknown>;
  delete holder[HANDLE];
  delete holder[SHARED];
  fs.rmSync(root, { recursive: true, force: true });
});

describe("script and handle", () => {
  // @spec LBS-001
  it("LBS-001: is a startup script named Leaderboard Service with no parameters", () => {
    expect(service.getScriptManifest()).toMatchObject({ name: "Leaderboard Service", startupOnly: true });
    expect(service.getDefaultParameters()).toEqual({});
  });

  // @spec LBS-002
  it("LBS-002: puts the handle on globalThis when Firebot launches it", async () => {
    const launched = await launch();
    expect(launched).toMatchObject({ contract: 1, dataDir: expect.any(String) });
    expect(typeof launched.read).toBe("function");
    expect(typeof launched.update).toBe("function");
  });

  // @spec LBS-003
  it("LBS-003: owns the leaderboard script's data folder, beside its own", async () => {
    const launched = await launch();
    expect(launched.dataDir).toBe(path.join(root, normalise(leaderboard.getScriptManifest().name)));
  });

  // @spec LBS-004
  it("LBS-004: the leaderboard script's manifest name is the shared constant", async () => {
    // Imported by a computed path so that a missing module fails this test alone.
    const names = "../src/names";
    const { LEADERBOARD_SCRIPT_NAME } = await import(/* @vite-ignore */ names);
    expect(leaderboard.getScriptManifest().name).toBe(LEADERBOARD_SCRIPT_NAME);
  });
});

describe("calls", () => {
  // @spec LBS-005
  it("LBS-005: read runs fn on the database, returns its result and writes nothing", async () => {
    seed([lurk("Amy", 10), lurk("Bob", 20)]);
    const before = fs.readFileSync(databaseFile());
    const { mtimeMs } = fs.statSync(databaseFile());
    const { read } = await launch();
    expect(read(dataDir, countIn)).toBe(2);
    vi.advanceTimersByTime(60_000);
    expect(fs.readFileSync(databaseFile()).equals(before)).toBe(true);
    expect(fs.statSync(databaseFile()).mtimeMs).toBe(mtimeMs);
    expect(fs.readdirSync(dataDir)).toEqual(["points.sqlite"]);
  });

  // @spec LBS-006
  it("LBS-006: update saves nothing when fn returns undefined", async () => {
    seed([lurk("Amy", 10)]);
    const before = fs.readFileSync(databaseFile());
    const { update } = await launch();
    expect(update(dataDir, () => undefined)).toBeUndefined();
    vi.advanceTimersByTime(60_000);
    expect(fs.readFileSync(databaseFile()).equals(before)).toBe(true);
  });

  // @spec LBS-006
  it("LBS-006: update undoes what fn changed when it returns undefined", async () => {
    const { read, update } = await launch();
    update(dataDir, (db) => {
      insert(1)(db);
      return undefined;
    });
    expect(read(dataDir, pointsIn)).toEqual([]);
    update(dataDir, insert(2));
    expect(savedPoints()).toEqual([2]);
  });

  // @spec LBS-041
  it("LBS-041: update undoes what fn changed and rethrows when fn throws", async () => {
    const { read, update } = await launch();
    const failure = new Error("fn failed");
    expect(() =>
      update(dataDir, (db) => {
        insert(1)(db);
        throw failure;
      }),
    ).toThrow(failure);
    expect(read(dataDir, pointsIn)).toEqual([]);
    expect(fs.existsSync(dataDir)).toBe(false);
    update(dataDir, insert(2));
    expect(savedPoints()).toEqual([2]);
  });

  // @spec LBS-007
  it("LBS-007: update saves and returns fn's result when it returns something", async () => {
    seed([lurk("Amy", 10)]);
    const { update } = await launch();
    expect(update(dataDir, insert(25))).toEqual({ added: 25 });
    expect(savedPoints()).toEqual([10, 25]);
  });

  // @spec LBS-008
  it("LBS-008: each call sees the changes of earlier calls", async () => {
    const { read, update } = await launch();
    update(dataDir, insert(1));
    update(dataDir, insert(2));
    expect(read(dataDir, pointsIn)).toEqual([1, 2]);
  });

  // @spec LBS-008
  it("LBS-008: each call sees earlier changes that are not saved yet", async () => {
    const { read, update } = await launch();
    lock.on = true;
    update(dataDir, insert(1));
    expect(read(dataDir, pointsIn)).toEqual([1]);
  });

  // @spec LBS-008
  it("LBS-008: runs one call's fn to completion before another's starts", async () => {
    const { read, update } = await launch();
    const order: string[] = [];
    update(dataDir, (db) => {
      order.push("first start");
      insert(1)(db);
      order.push("first end");
      return true;
    });
    read(dataDir, () => order.push("second"));
    expect(order).toEqual(["first start", "first end", "second"]);
  });

  // @spec LBS-009
  it.each(["read", "update"] as const)("LBS-009: %s with another folder throws and changes nothing", async (call) => {
    const { [call]: fn } = await launch();
    const other = path.join(root, "someone-else");
    expect(() => fn(other, insert(1))).toThrow();
    expect(fs.existsSync(other)).toBe(false);
    expect(fs.existsSync(dataDir)).toBe(false);
  });
});

describe("loading", () => {
  // @spec LBS-010
  it("LBS-010: does not load the history when Firebot launches it", async () => {
    seedMalformed();
    await expect(launch()).resolves.toBeDefined();
    expect(errorsLogged()).toEqual([]);
  });

  // @spec LBS-010
  it("LBS-010: loads the history on the first call", async () => {
    seed([lurk("Amy", 10)]);
    const { read } = await launch();
    expect(read(dataDir, pointsIn)).toEqual([10]);
  });

  // @spec LBS-011
  it("LBS-011: throws from the call when the file is not a points database, and leaves it alone", async () => {
    seedMalformed();
    const { read, update } = await launch();
    expect(() => read(dataDir, countIn)).toThrow();
    expect(() => update(dataDir, insert(1))).toThrow();
    expect(fs.readFileSync(databaseFile(), "utf8")).toBe("not a database");
  });

  // @spec LBS-011
  it("LBS-011: throws when a record is malformed", async () => {
    seed([record("Amy", 10, { type: "placement", place: 7 })]);
    const { read } = await launch();
    expect(() => read(dataDir, countIn)).toThrow(/malformed/);
  });

  // @spec LBS-011
  it("LBS-011: holds nothing after a failed load, so the next call loads again", async () => {
    seedMalformed();
    const { read } = await launch();
    expect(() => read(dataDir, countIn)).toThrow();
    seed([lurk("Amy", 10)]);
    expect(read(dataDir, pointsIn)).toEqual([10]);
  });

  // @spec LBS-012
  it("LBS-012: imports points.json when there is no points.sqlite", async () => {
    fs.mkdirSync(dataDir, { recursive: true });
    const old = { id: "json-1", userId: "id-amy", user: "Amy", at: NOW.toISOString(), points: 40, data: { type: "placement", place: 2 } };
    fs.writeFileSync(path.join(dataDir, "points.json"), JSON.stringify({ version: 1, records: [old] }));
    const { read } = await launch();
    expect(read(dataDir, pointsIn)).toEqual([40]);
    expect(savedPoints()).toEqual([40]);
    expect(fs.existsSync(path.join(dataDir, "points.json"))).toBe(false);
    expect(fs.existsSync(path.join(dataDir, "points.json.imported"))).toBe(true);
  });

  // @spec LBS-012
  it("LBS-012: refuses a points.json that cannot be read in full, as the script does", async () => {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(path.join(dataDir, "points.json"), "{ not json");
    const { read } = await launch();
    expect(() => read(dataDir, countIn)).toThrow();
    expect(fs.existsSync(databaseFile())).toBe(false);
    expect(fs.readFileSync(path.join(dataDir, "points.json"), "utf8")).toBe("{ not json");
  });

  // @spec LBS-013
  it("LBS-013: treats a missing history as empty and creates nothing until a save", async () => {
    const { read, update } = await launch();
    expect(read(dataDir, countIn)).toBe(0);
    expect(update(dataDir, () => undefined)).toBeUndefined();
    expect(fs.existsSync(dataDir)).toBe(false);
    update(dataDir, insert(5));
    expect(savedPoints()).toEqual([5]);
  });
});

describe("saving", () => {
  // @spec LBS-014
  it("LBS-014: creates the folder, writes a temporary file and renames it over points.sqlite", async () => {
    const { update } = await launch();
    update(dataDir, insert(5));
    expect(fs.readdirSync(dataDir)).toEqual(["points.sqlite"]);
    const [from, to] = vi.mocked(fs.renameSync).mock.calls.at(-1)!.map(String);
    expect(to).toBe(databaseFile());
    expect(path.dirname(from)).toBe(dataDir);
    expect(from).not.toBe(databaseFile());
  });

  // @spec LBS-015
  it("LBS-015: a failed save still returns the result, keeps the change and logs without the viewer", async () => {
    seed([lurk("Amy", 10)]);
    const before = fs.readFileSync(databaseFile());
    const { read, update } = await launch();
    const logsBefore = logged().length;
    lock.on = true;
    expect(update(dataDir, insert(25))).toEqual({ added: 25 });
    expect(read(dataDir, pointsIn)).toEqual([10, 25]);
    expect(fs.readFileSync(databaseFile()).equals(before)).toBe(true);
    expect(logged().length).toBeGreaterThan(logsBefore);
    expect(logged().join("\n")).not.toMatch(/Amy|id-amy/);
  });

  // @spec LBS-016
  it("LBS-016: tries the save again every 5 seconds until it works", async () => {
    seed([lurk("Amy", 10)]);
    const { update } = await launch();
    lock.on = true;
    update(dataDir, insert(25));
    const attempts = () => vi.mocked(fs.renameSync).mock.calls.length;
    const first = attempts();

    vi.advanceTimersByTime(4_999);
    expect(attempts()).toBe(first);
    vi.advanceTimersByTime(1);
    expect(attempts()).toBe(first + 1);
    vi.advanceTimersByTime(5_000);
    expect(attempts()).toBe(first + 2);

    lock.on = false;
    vi.advanceTimersByTime(5_000);
    expect(savedPoints()).toEqual([10, 25]);
    const saved = attempts();
    vi.advanceTimersByTime(30_000);
    expect(attempts()).toBe(saved);
  });

  // @spec LBS-015, LBS-016
  it("LBS-015: a save that cannot look at the file still returns the result and tries again", async () => {
    const { read, update } = await launch();
    const result = update(dataDir, (db) => {
      lock.statFailures = 1;
      return insert(7)(db);
    });
    expect(result).toEqual({ added: 7 });
    expect(read(dataDir, pointsIn)).toEqual([7]);
    vi.advanceTimersByTime(5_000);
    expect(savedPoints()).toEqual([7]);
  });

  // @spec LBS-014, LBS-019
  it("LBS-014: a save that cannot look at the file after the rename is still a save", async () => {
    const { read, update } = await launch();
    // The two looks before the rename succeed; the one after it fails.
    update(dataDir, (db) => {
      lock.statSkips = 2;
      lock.statFailures = 1;
      return insert(1)(db);
    });
    expect(savedPoints()).toEqual([1]);
    update(dataDir, insert(2));
    expect(savedPoints()).toEqual([1, 2]);
    expect(read(dataDir, pointsIn)).toEqual([1, 2]);
    expect(errorsLogged()).toEqual([]);
  });

  // @spec LBS-016
  it("LBS-016: a retried save holds every change made while it waited", async () => {
    const { update } = await launch();
    lock.on = true;
    update(dataDir, insert(1));
    update(dataDir, insert(2));
    lock.on = false;
    vi.advanceTimersByTime(5_000);
    expect(savedPoints()).toEqual([1, 2]);
  });
});

describe("changes to the file by someone else", () => {
  // @spec LBS-017, LBS-018
  it("LBS-018: loads the file again when it changed and nothing waits to be saved", async () => {
    seed([lurk("Amy", 10)]);
    const { read } = await launch();
    expect(read(dataDir, pointsIn)).toEqual([10]);
    seed([lurk("Amy", 10), lurk("Bob", 30)], new Date(2026, 1, 1));
    expect(read(dataDir, pointsIn)).toEqual([10, 30]);
  });

  // @spec LBS-017, LBS-018
  it("LBS-018: sees a correction of the same size with a new modification time", async () => {
    seed([lurk("Amy", 10)]);
    const { read } = await launch();
    read(dataDir, countIn);
    seed([lurk("Amy", 99)], new Date(2026, 2, 1)); // same size, new time
    expect(read(dataDir, pointsIn)).toEqual([99]);
  });

  // @spec LBS-018
  it("LBS-018: checks the changed file as it checks a first load", async () => {
    seed([lurk("Amy", 10)]);
    const { read } = await launch();
    read(dataDir, countIn);
    seedMalformed();
    expect(() => read(dataDir, countIn)).toThrow();
  });

  // @spec LBS-017
  it("LBS-017: takes a file with the recorded size and modification time as the one it loaded", async () => {
    const modified = new Date(2026, 0, 1);
    seed([lurk("Amy", 10)], modified);
    const { read } = await launch();
    expect(read(dataDir, pointsIn)).toEqual([10]);
    seed([lurk("Amy", 99)], modified); // same size, same time
    expect(read(dataDir, pointsIn)).toEqual([10]);
  });

  // @spec LBS-019
  it("LBS-019: does not save over a file changed while a change waits, and logs an error", async () => {
    seed([lurk("Amy", 10)]);
    const { read, update } = await launch();
    lock.on = true;
    update(dataDir, insert(25));
    const errorsBefore = errorsLogged().length;
    seed([lurk("Bob", 70)], new Date(2026, 3, 1));
    const corrected = fs.readFileSync(databaseFile());
    lock.on = false;

    expect(read(dataDir, pointsIn)).toEqual([10, 25]);
    vi.advanceTimersByTime(60_000);
    expect(fs.readFileSync(databaseFile()).equals(corrected)).toBe(true);
    expect(errorsLogged().length).toBeGreaterThan(errorsBefore);
    expect(logged().join("\n")).not.toMatch(/Amy|Bob|id-amy|id-bob/);
  });
});

describe("page routes and access", () => {
  // @spec LBS-020
  it("LBS-020: registers the top 5 and detailed views as GET routes under leaderboard", async () => {
    await launch();
    expect(registerCustomRoute).toHaveBeenCalledWith("leaderboard", "", "GET", expect.any(Function));
    expect(registerCustomRoute).toHaveBeenCalledWith("leaderboard", "details", "GET", expect.any(Function));
  });

  // @spec LBS-021
  it("LBS-021: logs an error naming a route Firebot refuses", async () => {
    registerCustomRoute.mockImplementation((_prefix: string, route: string) => route !== "details");
    await launch();
    expect(errorsLogged().join("\n")).toMatch(/details/);
  });

  // @spec LBS-022
  it.each(["127.0.0.1", "::1", "::ffff:127.0.0.1"])("LBS-022: answers a request from %s", async (address) => {
    seed([lurk("Amy", 10)]);
    await launch();
    expect((await get("", { address })).statusCode).toBe(200);
    expect((await get("details", { address })).statusCode).toBe(200);
  });

  // @spec LBS-022
  it.each(["192.168.1.20", "10.0.0.5", "::ffff:192.168.1.20", "fe80::1", undefined])(
    "LBS-022: refuses a request from %s with a plain 403",
    async (address) => {
      seed([lurk("Amy", 10)]);
      await launch();
      for (const route of ["", "details"] as const) {
        const res = await get(route, { address: address as string });
        expect(res.statusCode).toBe(403);
        expect(res.headers["content-type"]).toMatch(/^text\/plain/);
        expect(res.body).not.toMatch(/Amy|10/);
      }
    },
  );

  // @spec LBS-023
  it.each(["localhost", "localhost:7472", "127.0.0.1", "127.0.0.1:7472", "[::1]", "[::1]:7472"])(
    "LBS-023: answers a request with Host %s",
    async (host) => {
      seed([lurk("Amy", 10)]);
      await launch();
      expect((await get("", { host })).statusCode).toBe(200);
    },
  );

  // @spec LBS-023
  it.each(["evil.example", "evil.example:7472", "localhost.evil.example", "192.168.1.20:7472", "", undefined])(
    "LBS-023: refuses a request with Host %s with a plain 403",
    async (host) => {
      seed([lurk("Amy", 10)]);
      await launch();
      for (const route of ["", "details"] as const) {
        const res = await get(route, { host: host as string });
        expect(res.statusCode).toBe(403);
        expect(res.headers["content-type"]).toMatch(/^text\/plain/);
        expect(res.body).not.toMatch(/Amy|10/);
      }
    },
  );

  // @spec LBS-024
  it("LBS-024: a page request writes nothing", async () => {
    seed([lurk("Amy", 10)]);
    const before = fs.readFileSync(databaseFile());
    const { mtimeMs } = fs.statSync(databaseFile());
    const launched = await launch();
    const update = vi.spyOn(launched, "update");
    await get("");
    await get("details");
    await get("details", { query: { period: "month" } });
    vi.advanceTimersByTime(60_000);
    expect(update).not.toHaveBeenCalled();
    expect(fs.readFileSync(databaseFile()).equals(before)).toBe(true);
    expect(fs.statSync(databaseFile()).mtimeMs).toBe(mtimeMs);
  });

  // @spec LBS-024, LBS-012
  it("LBS-024: a page request that is the first load imports points.json", async () => {
    fs.mkdirSync(dataDir, { recursive: true });
    const old = { id: "json-1", userId: "id-amy", user: "Amy", at: NOW.toISOString(), points: 40, data: { type: "lurk" } };
    fs.writeFileSync(path.join(dataDir, "points.json"), JSON.stringify({ version: 1, records: [old] }));
    await launch();
    expect(text((await get("")).body)).toMatch(row(1, "Amy", 40));
    expect(savedPoints()).toEqual([40]);
    expect(fs.existsSync(path.join(dataDir, "points.json.imported"))).toBe(true);
  });

  // @spec LBS-025
  it("LBS-025: answers 503 with a reloading page when the history cannot be read", async () => {
    seedMalformed();
    await launch();
    const logsBefore = logged().length;
    for (const route of ["", "details"] as const) {
      const res = await get(route);
      expect(res.statusCode).toBe(503);
      expect(text(res.body)).toMatch(/could not be read/i);
      expect(res.body).toMatch(/http-equiv="refresh"/i);
    }
    expect(logged().length).toBeGreaterThan(logsBefore);
  });

  // @spec LBS-025
  it("LBS-025: shows nothing from an earlier read when a later one fails", async () => {
    seed([lurk("Amy", 10)]);
    await launch();
    expect((await get("")).body).toMatch(/Amy/);
    seedMalformed();
    const res = await get("");
    expect(res.statusCode).toBe(503);
    expect(res.body).not.toMatch(/Amy/);
    expect(logged().join("\n")).not.toMatch(/Amy|id-amy/);
  });
});

describe("page ranking", () => {
  // @spec LBS-026
  it("LBS-026: ranks as the leaderboard does, under each viewer's latest name", async () => {
    seed([
      placement("Bob", 2, 500, new Date(2026, 6, 10)),
      placement("Amy", 1, 500, new Date(2026, 6, 10)),
      lurk("Cat", 200, JUNE),
      lurk("Cat", 100),
      record("Amelia", 0, { type: "lurk" }, new Date(2026, 6, 14), "id-amy"),
    ]);
    await launch();
    const top = text((await get("")).body);
    expect(top).toMatch(row(1, "Amelia", 500));
    expect(top).toMatch(row(2, "Bob", 500));
    expect(top).toMatch(row(3, "Cat", 300));
    expect(top).not.toMatch(/\bAmy\b/);
    const details = (await get("details")).body;
    expect(rows(details).findIndex((tr) => /Amelia/.test(tr))).toBeLessThan(rows(details).findIndex((tr) => /Bob/.test(tr)));
  });

  // @spec LBS-027
  it("LBS-027: this month counts every type of record from the current local month only", async () => {
    seed([
      lurk("Amy", 300, JUNE),
      lurk("Amy", 5, new Date(2026, 6, 1, 0, 0, 1)),
      record("Amy", 7, { type: "fishing" }, new Date(2026, 6, 31, 23, 59)),
      record("Bob", 9, { type: "raid" }, new Date(2026, 7, 1, 0, 0, 1)),
    ]);
    await launch();
    const month = (await get("details", { query: { period: "month" } })).body;
    expect(text(rowOf(month, "Amy"))).toMatch(row(1, "Amy", 12));
    expect(rowOf(month, "Bob")).toBe("");
  });
});

describe("top 5 view", () => {
  // @spec LBS-028
  it("LBS-028: shows all-time and this month, each at most 5 viewers with rank, name and points", async () => {
    seed([
      lurk("Ann", 900, JUNE),
      lurk("Ben", 800, JUNE),
      lurk("Cal", 700, JUNE),
      lurk("Dee", 600, JUNE),
      lurk("Eve", 500, JUNE),
      lurk("Fay", 400, JUNE),
      lurk("Gus", 90),
      lurk("Hal", 80),
    ]);
    await launch();
    const top = text((await get("")).body);
    expect(top).toMatch(row(1, "Ann", 900));
    expect(top).toMatch(row(5, "Eve", 500));
    expect(top).not.toMatch(/Fay/);
    expect(top).toMatch(row(1, "Gus", 90));
    expect(top).toMatch(row(2, "Hal", 80));
  });

  // @spec LBS-029
  it("LBS-029: heads the month list with the current month's name", async () => {
    seed([lurk("Amy", 10)]);
    await launch();
    expect(text((await get("")).body)).toMatch(/July/);
  });

  // @spec LBS-030
  it("LBS-030: says so when there are no points at all", async () => {
    await launch();
    const top = text((await get("")).body);
    expect(top).toMatch(/No points yet(?! in)/);
    expect(top).toMatch(/No points yet in July/);
    expect(text((await get("details")).body)).toMatch(/No points yet(?! in)/);
    expect(text((await get("details", { query: { period: "month" } })).body)).toMatch(/No points yet in July/);
  });

  // @spec LBS-030
  it("LBS-030: says so when no points fall in this month", async () => {
    seed([lurk("Amy", 10, JUNE)]);
    await launch();
    const top = text((await get("")).body);
    expect(top).toMatch(row(1, "Amy", 10));
    expect(top).toMatch(/No points yet in July/);
    expect(top).not.toMatch(/No points yet(?! in)/);
    expect(text((await get("details", { query: { period: "month" } })).body)).toMatch(/No points yet in July/);
  });

  // @spec LBS-031
  it("LBS-031: links to the detailed view", async () => {
    await launch();
    expect(links((await get("")).body).some((href) => /(^|\/)details(\?|$)/.test(href))).toBe(true);
  });
});

describe("detailed view", () => {
  beforeEach(() => {
    seed([lurk("Old", 900, JUNE), lurk("Amy", 50), lurk("Bob", 40)]);
  });

  // @spec LBS-032
  it.each([{ period: "month" }])("LBS-032: shows this month for %j", async (query) => {
    await launch();
    const page = (await get("details", { query })).body;
    expect(rowOf(page, "Old")).toBe("");
    expect(text(rowOf(page, "Amy"))).toMatch(row(1, "Amy", 50));
  });

  // @spec LBS-032
  it.each([{}, { period: "all-time" }, { period: "week" }, { period: "MONTH" }])("LBS-032: shows all-time for %j", async (query) => {
    await launch();
    const page = (await get("details", { query })).body;
    expect(text(rowOf(page, "Old"))).toMatch(row(1, "Old", 900));
  });

  // @spec LBS-033
  it("LBS-033: one table of every viewer in the period, best first", async () => {
    const many = Array.from({ length: 12 }, (_, i) => lurk(`Viewer${String(i).padStart(2, "0")}`, 100 - i));
    seed(many);
    await launch();
    const page = (await get("details")).body;
    expect(page.match(/<table/gi)).toHaveLength(1);
    const order = many.map(({ user }) => rows(page).findIndex((tr) => cells(tr).includes(user)));
    expect(order.every((index) => index > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(text(rowOf(page, "Viewer11"))).toMatch(row(12, "Viewer11", 89));
  });

  // @spec LBS-033
  it("LBS-033: links to the other period and to the top 5 view", async () => {
    await launch();
    const allTime = links((await get("details")).body);
    expect(allTime.some((href) => /details\?(.*&)?period=month/.test(href))).toBe(true);
    expect(allTime.some(isTopFiveLink)).toBe(true);
    const month = links((await get("details", { query: { period: "month" } })).body);
    expect(month.some((href) => /details/.test(href) && !/period=month/.test(href))).toBe(true);
    expect(month.some(isTopFiveLink)).toBe(true);
  });

  // @spec LBS-034, LBS-036
  it("LBS-034: shows points in seven columns by type of record", async () => {
    seed([
      record("Amy", 300, { type: "placement", place: 2 }),
      record("Amy", 50, { type: "first-chat" }),
      record("Amy", 100, { type: "top-chatter" }),
      record("Amy", 10, { type: "lurk" }),
      record("Amy", 20, { type: "fishing" }),
      record("Amy", 3000, { type: "quiz" }),
      record("Amy", 30, { type: "watch-streak" }),
      record("Amy", 40, { type: "sub-streak" }),
      record("Amy", 100, { type: "sub" }),
      record("Amy", 200, { type: "gift" }),
      record("Amy", 5, { type: "bits" }),
      record("Amy", 60, { type: "raid" }),
    ]);
    await launch();
    const page = (await get("details")).body;
    const columns = ["Placements", "Chat", "Lurk", "Fishing", "Quiz", "Streaks", "Support"];
    expect(columns.map((title) => header(page).indexOf(title))).toEqual(
      [...columns.map((title) => header(page).indexOf(title))].sort((a, b) => a - b),
    );
    expect(columns.map((title) => column(page, "Amy", title))).toEqual(["300", "150", "10", "20", "3000", "70", "365"]);
    expect(text(rowOf(page, "Amy"))).toMatch(row(1, "Amy", 3915));
    expect(header(page)).not.toContain("Other");
  });

  // @spec LBS-035, LBS-036
  it("LBS-035: adds an Other column only when someone in the period has another type", async () => {
    seed([lurk("Amy", 10), record("Amy", 40, { type: "trivia" }), record("Bob", 30, { type: "trivia" }, JUNE), lurk("Bob", 5)]);
    await launch();
    const allTime = (await get("details")).body;
    expect(column(allTime, "Amy", "Other")).toBe("40");
    expect(column(allTime, "Amy", "Lurk")).toBe("10");
    expect(text(rowOf(allTime, "Amy"))).toMatch(row(1, "Amy", 50));
    expect(column(allTime, "Bob", "Other")).toBe("30");
    const month = (await get("details", { query: { period: "month" } })).body;
    expect(column(month, "Bob", "Lurk")).toBe("5");
    expect(header(month)).toContain("Other"); // Amy's trivia is this month
    seed([lurk("Amy", 10), record("Bob", 30, { type: "trivia" }, JUNE)], new Date(2026, 4, 1));
    expect(header((await get("details", { query: { period: "month" } })).body)).not.toContain("Other");
  });

  // @spec LBS-037
  it("LBS-037: shows each viewer's first, second and third place redemptions", async () => {
    seed([
      placement("Amy", 1),
      placement("Amy", 1),
      placement("Amy", 1),
      placement("Amy", 2),
      placement("Amy", 2),
      placement("Amy", 3),
    ]);
    await launch();
    const amy = text(rowOf((await get("details")).body, "Amy"));
    expect(amy).toMatch(/Amy\s.*\b3\D+2\D+1\b/);
  });
});

describe("page behaviour", () => {
  beforeEach(() => {
    seed([lurk("Amy", 10)]);
  });

  // @spec LBS-038
  it.each([
    ["", {}],
    ["details", {}],
    ["details", { period: "month" }],
  ] as const)("LBS-038: %s %j is a whole HTML page with no script that reloads every 10 seconds", async (route, query) => {
    await launch();
    const res = await get(route, { query: { ...query } });
    expect(res.headers["content-type"]).toMatch(/^text\/html/);
    expect(res.body).toMatch(/^\s*<!doctype html>/i);
    expect(res.body).toMatch(/<\/html>\s*$/i);
    expect(res.body).not.toMatch(/<script|javascript:|\son[a-z]+=/i);
    const meta = /<meta[^>]+http-equiv="refresh"[^>]+content="10"/i.test(res.body);
    expect(meta || res.headers.refresh === "10").toBe(true);
  });

  // @spec LBS-039
  it("LBS-039: escapes text from the history", async () => {
    const name = `<img src=x>"Bad'&`;
    seed([record(name, 10, { type: "lurk" }), record("Zed", 5, { type: "<i>odd</i>" })]);
    await launch();
    for (const page of [(await get("")).body, (await get("details")).body]) {
      expect(page).not.toContain("<img");
      expect(page).not.toContain("<i>");
      expect(page).toMatch(/&lt;img src=x&gt;(&quot;|&#34;|")Bad(&#39;|&#x27;|&apos;|')&amp;/);
    }
  });

  // @spec LBS-040
  it.each(["", "details"] as const)("LBS-040: %s allows only its own inline style and forbids caching", async (route) => {
    await launch();
    const res = await get(route);
    const policy = Object.fromEntries(
      (res.headers["content-security-policy"] ?? "")
        .split(";")
        .map((part) => part.trim().split(/\s+/))
        .filter(([directive]) => directive)
        .map(([directive, ...sources]) => [directive, sources]),
    );
    expect(policy["default-src"]).toEqual(["'none'"]);
    expect(policy["style-src"]).toEqual(["'unsafe-inline'"]);
    expect(Object.keys(policy).filter((directive) => directive.endsWith("-src")).sort()).toEqual(["default-src", "style-src"]);
    expect(res.headers["cache-control"]).toMatch(/no-store/);
  });

describe("placement rewards", () => {
  // @spec LBR-020
  it("starts managing the rewards without stopping the service when that fails", async () => {
    const on = vi.fn(() => {
      throw new Error("no events");
    });
    await service.run({
      scriptDataDir: serviceDir,
      modules: {
        logger,
        httpServer: { registerCustomRoute },
        eventManager: { on },
        twitchApi: { channelRewards: { getCustomChannelRewards: vi.fn(), updateCustomChannelReward: vi.fn() } },
      },
    } as never);
    expect(on).toHaveBeenCalledWith("event-triggered", expect.any(Function));
    expect(handle().contract).toBe(1);
    expect(errorsLogged().join(" ")).toContain("placement rewards");
  });
});

});
