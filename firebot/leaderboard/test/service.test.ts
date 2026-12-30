// The leaderboard service: one owner of the points history while Firebot runs, and a read-only
// page of the standings on Firebot's web server.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import initSqlJs, { type Database, type SqlJsStatic } from "sql.js";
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
import * as service from "../src/service";

// A file another program holds open: renaming over it fails, as it does on Windows.
const lock = vi.hoisted(() => ({ on: false, statFailures: 0, statSkips: 0 }));
vi.mock("../src/assets", () => ({
  PAGE_ASSETS: {
    app: { js: "ui-script", css: "ui-style" },
    overlay: { js: "overlay-script", css: "overlay-style" },
  },
}));

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  const renameSync = vi.fn((from: fs.PathLike, to: fs.PathLike) => {
    if (lock.on && path.basename(String(to)) === "points.sqlite") {
      throw Object.assign(new Error("EBUSY: resource busy or locked"), {
        code: "EBUSY",
      });
    }
    return actual.renameSync(from, to);
  });
  // The next few looks at the history fail, as on a disk that is briefly unavailable.
  const statSync = vi.fn((file: fs.PathLike, ...rest: unknown[]) => {
    if (
      lock.statFailures > 0 &&
      path.basename(String(file)) === "points.sqlite"
    ) {
      if (lock.statSkips > 0) {
        lock.statSkips -= 1;
        return (actual.statSync as (...args: unknown[]) => fs.Stats)(
          file,
          ...rest,
        );
      }
      lock.statFailures -= 1;
      throw Object.assign(new Error("EIO: i/o error"), { code: "EIO" });
    }
    return (actual.statSync as (...args: unknown[]) => fs.Stats)(file, ...rest);
  });
  return {
    ...actual,
    renameSync,
    statSync,
    default: { ...actual, renameSync, statSync },
  };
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
  update<T>(
    dataDir: string,
    fn: (db: Database) => T | undefined,
  ): T | undefined;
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
let logger: {
  info: ReturnType<typeof vi.fn>;
  warn: ReturnType<typeof vi.fn>;
  error: ReturnType<typeof vi.fn>;
  debug: ReturnType<typeof vi.fn>;
};
let routes: Map<string, (request: unknown, response: unknown) => unknown>;
// The routes under the application's own prefix, in the order they were registered.
let appRoutes: Map<string, (request: unknown, response: unknown) => unknown>;
let posts: Map<string, (request: unknown, response: unknown) => unknown>;
let registerCustomRoute: ReturnType<typeof vi.fn>;

const databaseFile = () => path.join(dataDir, "points.sqlite");
const handle = () =>
  (globalThis as unknown as Record<symbol, Handle | undefined>)[
    HANDLE
  ] as Handle;
const logged = () =>
  [logger.info, logger.warn, logger.error, logger.debug].flatMap((fn) =>
    fn.mock.calls.map((call) => call.map(String).join(" ")),
  );
const errorsLogged = () =>
  logger.error.mock.calls.map((call) => call.map(String).join(" "));

// The folder name Firebot gives a script's data, from its manifest name.
const normalise = (name: string) =>
  name.replace(/[#%&{}\\<>*?/$!'":@`|=\s-]+/g, "-").toLowerCase();

let nextId = 0;
const record = (
  user: string,
  points: number,
  data: Seeded["data"],
  at = NOW,
  userId = `id-${user.toLowerCase()}`,
): Seeded => ({
  userId,
  user,
  at,
  points,
  data,
});
const placement = (user: string, place: number, points = 1, at = NOW) =>
  record(user, points, { type: "placement", place }, at);
const lurk = (user: string, points: number, at = NOW) =>
  record(user, points, { type: "lurk" }, at);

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
    return (
      db.exec("SELECT points FROM points ORDER BY rowid")[0]?.values ?? []
    ).map(([points]) => points as number);
  } finally {
    db.close();
  }
}

const countIn = (db: Database) =>
  db.exec("SELECT count(*) FROM points")[0].values[0][0] as number;
const pointsIn = (db: Database) =>
  (db.exec("SELECT points FROM points ORDER BY rowid")[0]?.values ?? []).map(
    ([points]) => points as number,
  );
const insert = (points: number) => (db: Database) => {
  nextId += 1;
  db.run(
    "INSERT INTO points VALUES (?, 'id-amy', 'Amy', ?, ?, 'lurk', '{\"type\":\"lurk\"}')",
    [`added-${nextId}`, NOW.toISOString(), points],
  );
  return { added: points };
};

async function launch(): Promise<Handle> {
  await service.run({
    scriptDataDir: serviceDir,
    modules: { logger, httpServer: { registerCustomRoute } },
  } as never);
  return handle();
}

interface FakeResponse {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

// Enough of an Express response for a page that sets its status, headers and body.
function fakeResponse(): FakeResponse & Record<string, unknown> {
  const res = {
    statusCode: 200,
    headers: {} as Record<string, string>,
    body: "",
  } as FakeResponse & Record<string, any>;
  const setHeader = (
    name: string | Record<string, unknown>,
    value?: unknown,
  ) => {
    if (typeof name === "object") {
      for (const [key, item] of Object.entries(name)) {
        res.headers[key.toLowerCase()] = String(item);
      }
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
    setHeader(
      "content-type",
      type.includes("/")
        ? type
        : type === "html"
          ? "text/html"
          : type === "text"
            ? "text/plain"
            : type,
    );
  res.send = (body: unknown) => ((res.body = String(body ?? "")), res);
  res.end = (body?: unknown) => (
    (res.body = body === undefined ? res.body : String(body)),
    res
  );
  res.writeHead = (code: number, headers?: Record<string, unknown>) => (
    (res.statusCode = code),
    headers && setHeader(headers),
    res
  );
  return res;
}

// An address or host given as undefined is left out of the request, not defaulted.
async function get(
  route: string,
  options: {
    address?: string;
    host?: string;
    query?: Record<string, string>;
  } = {},
): Promise<FakeResponse> {
  const address = "address" in options ? options.address : "127.0.0.1";
  const host = "host" in options ? options.host : "localhost:7472";
  const query = options.query ?? {};
  // "app:<path>" asks the application's own prefix; a path no route names falls to its wildcard route.
  const inApp = route.startsWith("app:");
  const name = inApp ? route.slice(4) : route;
  const handler = inApp
    ? (appRoutes.get(name) ?? appRoutes.get("{*page}"))
    : routes.get(name);
  if (!handler) {
    throw new Error(`No route "${route}" was registered.`);
  }
  const res = fakeResponse();
  const root = inApp
    ? "/integrations/stream-scripts/"
    : "/integrations/leaderboard/";
  const url = `${root}${name}${Object.keys(query).length ? `?${new URLSearchParams(query)}` : ""}`;
  await handler(
    {
      method: "GET",
      url,
      originalUrl: url,
      path: `${root}${name}`,
      headers: { host },
      query,
      socket: { remoteAddress: address },
      connection: { remoteAddress: address },
    },
    res,
  );
  return res;
}

// Every page route that answers 200 to the streaming machine: the application's (under its own prefix),
// the overlay's and the data. The standings' former page address, which redirects, is tested apart.
const APP_PATHS = [
  "app:",
  "app:app.js",
  "app:app.css",
  "app:quiz",
  "app:settings",
  "app:a/later/section",
];
const ROUTES = [...APP_PATHS, "overlay", "overlay.js", "overlay.css", "data"];

interface Viewer {
  name: string;
  score: number;
  places: number[];
  columns: number[];
}

// The standings the page would draw, as the data route answers them.
async function data(): Promise<any> {
  const res = await get("data");
  expect(res.statusCode).toBe(200);
  return JSON.parse(res.body);
}

const rowIn = (
  standings: { allTime: { rows: Viewer[] }; month: { rows: Viewer[] } },
  period: "allTime" | "month",
  name: string,
) => standings[period].rows.find((row) => row.name === name);

beforeAll(async () => {
  SQL = await initSqlJs();
});

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  root = fs.mkdtempSync(path.join(os.tmpdir(), "leaderboard-service-"));
  serviceDir = path.join(root, "leaderboard-service");
  dataDir = path.join(root, "leaderboard");
  logger = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  };
  routes = new Map();
  appRoutes = new Map();
  posts = new Map();
  registerCustomRoute = vi.fn(
    (
      prefix: string,
      route: string,
      method: string,
      callback: (request: unknown, response: unknown) => unknown,
    ) => {
      if (prefix === "leaderboard" && method.toUpperCase() === "GET") {
        routes.set(route, callback);
      }
      if (prefix === "stream-scripts" && method.toUpperCase() === "GET") {
        appRoutes.set(route, callback);
      }
      if (prefix === "leaderboard" && method.toUpperCase() === "POST") {
        posts.set(route, callback);
      }
      return true;
    },
  );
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
    expect(service.getScriptManifest()).toMatchObject({
      name: "Leaderboard Service",
      startupOnly: true,
    });
    expect(service.getDefaultParameters()).toEqual({});
  });

  // @spec LBS-002
  it("LBS-002: puts the handle on globalThis when Firebot launches it", async () => {
    const launched = await launch();
    expect(launched).toMatchObject({
      contract: 1,
      dataDir: expect.any(String),
    });
    expect(typeof launched.read).toBe("function");
    expect(typeof launched.update).toBe("function");
  });

  // @spec LBS-003
  it("LBS-003: owns the leaderboard script's data folder, beside its own", async () => {
    const launched = await launch();
    expect(launched.dataDir).toBe(
      path.join(root, normalise(leaderboard.getScriptManifest().name)),
    );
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
  it.each(["read", "update"] as const)(
    "LBS-009: %s with another folder throws and changes nothing",
    async (call) => {
      const { [call]: fn } = await launch();
      const other = path.join(root, "someone-else");
      expect(() => fn(other, insert(1))).toThrow();
      expect(fs.existsSync(other)).toBe(false);
      expect(fs.existsSync(dataDir)).toBe(false);
    },
  );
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
    seed([record("Amy", 10, { type: "placement", place: 0 })]);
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
    const old = {
      id: "json-1",
      userId: "id-amy",
      user: "Amy",
      at: NOW.toISOString(),
      points: 40,
      data: { type: "placement", place: 2 },
    };
    fs.writeFileSync(
      path.join(dataDir, "points.json"),
      JSON.stringify({ version: 1, records: [old] }),
    );
    const { read } = await launch();
    expect(read(dataDir, pointsIn)).toEqual([40]);
    expect(savedPoints()).toEqual([40]);
    expect(fs.existsSync(path.join(dataDir, "points.json"))).toBe(false);
    expect(fs.existsSync(path.join(dataDir, "points.json.imported"))).toBe(
      true,
    );
  });

  // @spec LBS-012
  it("LBS-012: refuses a points.json that cannot be read in full, as the script does", async () => {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(path.join(dataDir, "points.json"), "{ not json");
    const { read } = await launch();
    expect(() => read(dataDir, countIn)).toThrow();
    expect(fs.existsSync(databaseFile())).toBe(false);
    expect(fs.readFileSync(path.join(dataDir, "points.json"), "utf8")).toBe(
      "{ not json",
    );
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
  // @spec LBS-020, WUI-006, WUI-007, WUI-008
  it("LBS-020: registers the overlay, its script and stylesheet and the data as GET routes under leaderboard", async () => {
    await launch();
    for (const route of ["", "overlay", "overlay.js", "overlay.css", "data"]) {
      expect(registerCustomRoute).toHaveBeenCalledWith(
        "leaderboard",
        route,
        "GET",
        expect.any(Function),
      );
    }
  });

  // @spec LBS-021
  it("LBS-021: logs an error naming a route Firebot refuses", async () => {
    registerCustomRoute.mockImplementation(
      (_prefix: string, route: string) => route !== "data",
    );
    await launch();
    expect(errorsLogged().join("\n")).toMatch(/data/);
  });

  // @spec LBS-022, WUI-009
  it.each(["127.0.0.1", "::1", "::ffff:127.0.0.1"])(
    "LBS-022: answers a request from %s",
    async (address) => {
      seed([lurk("Amy", 10)]);
      await launch();
      for (const route of ROUTES) {
        expect((await get(route, { address })).statusCode).toBe(200);
      }
    },
  );

  // @spec LBS-022, WUI-009
  it.each([
    "192.168.1.20",
    "10.0.0.5",
    "::ffff:192.168.1.20",
    "fe80::1",
    undefined,
  ])("LBS-022: refuses a request from %s with a plain 403", async (address) => {
    seed([lurk("Amy", 10)]);
    await launch();
    for (const route of ROUTES) {
      const res = await get(route, { address: address as string });
      expect(res.statusCode).toBe(403);
      expect(res.headers["content-type"]).toMatch(/^text\/plain/);
      expect(res.body).not.toMatch(/Amy|10|ui-script|ui-style/);
    }
  });

  // @spec LBS-023, WUI-009
  it.each([
    "localhost",
    "localhost:7472",
    "127.0.0.1",
    "127.0.0.1:7472",
    "[::1]",
    "[::1]:7472",
  ])("LBS-023: answers a request with Host %s", async (host) => {
    seed([lurk("Amy", 10)]);
    await launch();
    expect((await get("data", { host })).statusCode).toBe(200);
  });

  // @spec LBS-023, WUI-009
  it.each([
    "evil.example",
    "evil.example:7472",
    "localhost.evil.example",
    "192.168.1.20:7472",
    "",
    undefined,
  ])(
    "LBS-023: refuses a request with Host %s with a plain 403",
    async (host) => {
      seed([lurk("Amy", 10)]);
      await launch();
      for (const route of ROUTES) {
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
    for (const route of ROUTES) {
      await get(route);
    }
    vi.advanceTimersByTime(60_000);
    expect(update).not.toHaveBeenCalled();
    expect(fs.readFileSync(databaseFile()).equals(before)).toBe(true);
    expect(fs.statSync(databaseFile()).mtimeMs).toBe(mtimeMs);
  });

  // @spec LBS-024, LBS-012
  it("LBS-024: a data request that is the first load imports points.json", async () => {
    fs.mkdirSync(dataDir, { recursive: true });
    const old = {
      id: "json-1",
      userId: "id-amy",
      user: "Amy",
      at: NOW.toISOString(),
      points: 40,
      data: { type: "lurk" },
    };
    fs.writeFileSync(
      path.join(dataDir, "points.json"),
      JSON.stringify({ version: 1, records: [old] }),
    );
    await launch();
    expect(rowIn(await data(), "allTime", "Amy")?.score).toBe(40);
    expect(savedPoints()).toEqual([40]);
    expect(fs.existsSync(path.join(dataDir, "points.json.imported"))).toBe(
      true,
    );
  });

  // @spec LBS-025
  it("LBS-025: answers a data request 503 when the history cannot be read, and the page itself still loads", async () => {
    seedMalformed();
    await launch();
    const logsBefore = logged().length;
    const res = await get("data");
    expect(res.statusCode).toBe(503);
    expect(res.headers["content-type"]).toMatch(/^application\/json/);
    expect(JSON.parse(res.body).error).toMatch(/could not be read/i);
    expect((await get("app:")).statusCode).toBe(200);
    expect(logged().length).toBeGreaterThan(logsBefore);
  });

  // @spec LBS-025
  it("LBS-025: shows nothing from an earlier read when a later one fails", async () => {
    seed([lurk("Amy", 10)]);
    await launch();
    expect((await get("data")).body).toMatch(/Amy/);
    seedMalformed();
    const res = await get("data");
    expect(res.statusCode).toBe(503);
    expect(res.body).not.toMatch(/Amy/);
    expect(logged().join("\n")).not.toMatch(/Amy|id-amy/);
  });
});

describe("ranking", () => {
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
    const names = (await data()).allTime.rows.map((r: Viewer) => [
      r.name,
      r.score,
    ]);
    expect(names).toEqual([
      ["Amelia", 500],
      ["Bob", 500],
      ["Cat", 300],
    ]);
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
    const month = await data();
    expect(rowIn(month, "month", "Amy")?.score).toBe(12);
    expect(rowIn(month, "month", "Bob")).toBeUndefined();
    expect(rowIn(month, "allTime", "Amy")?.score).toBe(312);
  });

  // @spec LBS-029
  it("LBS-029: names the current month", async () => {
    seed([lurk("Amy", 10)]);
    await launch();
    expect((await data()).monthName).toBe("July");
  });

  // @spec LBS-030
  it("LBS-030: has no rows when there are no points, in the period or at all", async () => {
    await launch();
    const none = await data();
    expect(none.allTime.rows).toEqual([]);
    expect(none.month.rows).toEqual([]);
    seed([lurk("Amy", 10, JUNE)]);
    const later = await data();
    expect(later.allTime.rows).toHaveLength(1);
    expect(later.month.rows).toEqual([]);
  });
});

describe("columns", () => {
  beforeEach(() => {
    seed([lurk("Old", 900, JUNE), lurk("Amy", 50), lurk("Bob", 40)]);
  });

  // @spec LBS-032
  it("LBS-032: holds this month and all time apart", async () => {
    await launch();
    const both = await data();
    expect(rowIn(both, "month", "Old")).toBeUndefined();
    expect(rowIn(both, "month", "Amy")?.score).toBe(50);
    expect(rowIn(both, "allTime", "Old")?.score).toBe(900);
  });

  // @spec LBS-033
  it("LBS-033: lists every viewer in the period, best first", async () => {
    const many = Array.from({ length: 12 }, (_, i) =>
      lurk(`Viewer${String(i).padStart(2, "0")}`, 100 - i),
    );
    seed(many);
    await launch();
    const rows = (await data()).allTime.rows as Viewer[];
    expect(rows.map((r) => r.name)).toEqual(many.map(({ user }) => user));
    expect(rows[11].score).toBe(89);
  });

  // @spec LBS-034, LBS-036
  it("LBS-034: sums points in seven columns by type of record", async () => {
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
    const all = (await data()).allTime;
    expect(all.titles).toEqual([
      "Placements",
      "Chat",
      "Lurk",
      "Fishing",
      "Quiz",
      "Streaks",
      "Support",
    ]);
    expect(rowIn(await data(), "allTime", "Amy")?.columns).toEqual([
      300, 150, 10, 20, 3000, 70, 365,
    ]);
    expect(rowIn(await data(), "allTime", "Amy")?.score).toBe(3915);
  });

  // @spec LBS-035, LBS-036
  it("LBS-035: adds an Other column only when someone in the period has another type", async () => {
    seed([
      lurk("Amy", 10),
      record("Amy", 40, { type: "trivia" }),
      record("Bob", 30, { type: "trivia" }, JUNE),
      lurk("Bob", 5),
    ]);
    await launch();
    const both = await data();
    expect(both.allTime.titles).toContain("Other");
    expect(rowIn(both, "allTime", "Amy")?.columns.at(-1)).toBe(40);
    expect(rowIn(both, "allTime", "Bob")?.columns.at(-1)).toBe(30);
    expect(both.month.titles).toContain("Other"); // Amy's trivia is this month
    seed(
      [lurk("Amy", 10), record("Bob", 30, { type: "trivia" }, JUNE)],
      new Date(2026, 4, 1),
    );
    expect((await data()).month.titles).not.toContain("Other");
  });

  // @spec LBS-037
  it("LBS-037: counts each viewer's first, second and third place redemptions", async () => {
    seed([
      placement("Amy", 1),
      placement("Amy", 1),
      placement("Amy", 1),
      placement("Amy", 2),
      placement("Amy", 2),
      placement("Amy", 3),
    ]);
    await launch();
    expect(rowIn(await data(), "allTime", "Amy")?.places).toEqual([3, 2, 1]);
  });
});

describe("serving the interface", () => {
  beforeEach(() => {
    seed([lurk("Amy", 10)]);
  });

  // @spec WUI-006
  it("WUI-006: the page address answers an HTML shell that names the script and stylesheet", async () => {
    await launch();
    const res = await get("app:");
    expect(res.headers["content-type"]).toMatch(/^text\/html/);
    expect(res.body).toMatch(/^\s*<!doctype html>/i);
    expect(res.body).toMatch(
      /<link[^>]+href="\/integrations\/stream-scripts\/app\.css\?v=[^"]+"/,
    );
    expect(res.body).toMatch(
      /<script src="\/integrations\/stream-scripts\/app\.js\?v=[^"]+"><\/script>/,
    );
    expect(res.body).not.toMatch(/<script>|\son[a-z]+=|<style/i);
    expect(res.body).not.toMatch(/Amy/);
  });

  // @spec WUI-007
  it("WUI-007: answers the embedded script and stylesheet", async () => {
    await launch();
    const js = await get("app:app.js");
    expect(js.headers["content-type"]).toMatch(/^text\/javascript/);
    expect(js.body).toBe("ui-script");
    expect(js.headers["cache-control"]).toMatch(/no-store/); // an unreleased build must not be kept by the browser
    const css = await get("app:app.css");
    expect(css.headers["content-type"]).toMatch(/^text\/css/);
    expect(css.body).toBe("ui-style");
  });

  // @spec WUI-018
  it("WUI-018: serves an overlay shell with its own script and stylesheet", async () => {
    await launch();
    const shellPage = await get("overlay");
    expect(shellPage.headers["content-type"]).toMatch(/^text\/html/);
    expect(shellPage.body).toMatch(/href="overlay\.css\?v=/);
    expect(shellPage.body).toMatch(/<script src="overlay\.js\?v=/);
    expect((await get("overlay.js")).body).toBe("overlay-script");
    expect((await get("overlay.css")).body).toBe("overlay-style");
  });

  // @spec WUI-008
  it("WUI-008: answers data as JSON, never cached", async () => {
    await launch();
    const res = await get("data");
    expect(res.headers["content-type"]).toMatch(/^application\/json/);
    expect(res.headers["cache-control"]).toMatch(/no-store/);
    expect(JSON.parse(res.body).allTime.rows[0]).toMatchObject({
      name: "Amy",
      score: 10,
    });
  });

  // @spec WUI-010
  it.each(ROUTES)(
    "WUI-010: %s allows only this server's own script, style, data and fonts",
    async (route) => {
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
      expect(policy["script-src"]).toEqual(["'self'"]);
      expect(policy["style-src"]).toEqual(["'self'"]);
      expect(policy["connect-src"]).toEqual(["'self'"]);
      expect(Object.values(policy).flat().join(" ")).not.toMatch(
        /unsafe|https?:|\*/,
      );
    },
  );
});

describe("one application", () => {
  beforeEach(() => {
    seed([lurk("Amy", 10)]);
  });

  // @spec WUI-025
  it("WUI-025: registers the application's shell, files and sections under stream-scripts", async () => {
    await launch();
    for (const route of [
      "",
      "app.js",
      "app.css",
      "quiz",
      "settings",
      "{*page}",
    ]) {
      expect(registerCustomRoute).toHaveBeenCalledWith(
        "stream-scripts",
        route,
        "GET",
        expect.any(Function),
      );
    }
  });

  // @spec WUI-025
  it("WUI-025: registers the wildcard after the files, so it never takes one", async () => {
    await launch();
    const order = registerCustomRoute.mock.calls
      .filter(([prefix]) => prefix === "stream-scripts")
      .map(([, route]) => route);
    expect(order.at(-1)).toBe("{*page}");
    expect(order.indexOf("app.js")).toBeLessThan(order.indexOf("{*page}"));
  });

  // @spec WUI-025
  it("WUI-025: answers the former page address with a redirect to the application", async () => {
    await launch();
    const res = await get("");
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe("/integrations/stream-scripts/");
    expect(res.body).not.toMatch(/Amy/);
  });

  // @spec WUI-025, WUI-009
  it.each([{ address: "192.168.1.20" }, { host: "evil.example" }])(
    "WUI-025: refuses the former page address to %o with a plain 403",
    async (options) => {
      await launch();
      const res = await get("", options);
      expect(res.statusCode).toBe(403);
      expect(res.headers.location).toBeUndefined();
    },
  );

  // @spec WUI-029
  it("WUI-029: answers the same shell for every section and any path below the application", async () => {
    await launch();
    const root = await get("app:");
    for (const route of ["app:quiz", "app:settings", "app:a/later/section"]) {
      const res = await get(route);
      expect(res.statusCode).toBe(200);
      expect(res.headers["content-type"]).toMatch(/^text\/html/);
      expect(res.body).toBe(root.body);
    }
  });

  // @spec WUI-029
  it("WUI-029: still opens the known sections when Firebot refuses the wildcard", async () => {
    const real = registerCustomRoute.getMockImplementation()!;
    registerCustomRoute.mockImplementation(
      (prefix: string, route: string, method: string, callback: never) =>
        route === "{*page}" ? false : real(prefix, route, method, callback),
    );
    await launch();
    expect((await get("app:quiz")).statusCode).toBe(200);
    expect((await get("app:settings")).statusCode).toBe(200);
    expect(errorsLogged()).toEqual([]);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringMatching(/wildcard|later sections/i),
    );
  });

  // @spec WUI-024
  it("WUI-024: the standings and the placement settings are read from the leaderboard prefix the application calls", async () => {
    await launch();
    expect((await get("data")).statusCode).toBe(200);
    expect(routes.has("placement")).toBe(true);
    expect(appRoutes.has("data")).toBe(false);
  });

  // @spec WUI-030
  it("WUI-030: registers one Stream Scripts sidebar page that shows the application", async () => {
    const registerUIExtension = vi.fn();
    await service.run({
      scriptDataDir: serviceDir,
      modules: {
        logger,
        httpServer: { registerCustomRoute },
        uiExtensionManager: { registerUIExtension },
      },
    } as never);
    expect(registerUIExtension).toHaveBeenCalledTimes(1);
    const [extension] = registerUIExtension.mock.calls[0];
    expect(extension.pages).toHaveLength(1);
    expect(extension.pages[0]).toMatchObject({
      name: "Stream Scripts",
      type: "iframe",
      url: "http://localhost:7472/integrations/stream-scripts/",
    });
    expect(extension.pages[0].icon).toMatch(/^fa-/);
  });

  // @spec WUI-030
  it("WUI-030: carries on without the sidebar page when Firebot offers none or refuses it", async () => {
    await launch();
    expect(handle().contract).toBe(1);
    expect(errorsLogged()).toEqual([]);
    await service.run({
      scriptDataDir: serviceDir,
      modules: {
        logger,
        httpServer: { registerCustomRoute },
        uiExtensionManager: {
          registerUIExtension: () => {
            throw new Error("no pages");
          },
        },
      },
    } as never);
    expect(handle().contract).toBe(1);
    expect((await get("data")).statusCode).toBe(200);
  });

  // @spec WUI-028
  it("WUI-028: keeps the overlay at its own address, outside the application", async () => {
    await launch();
    const res = await get("overlay");
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatch(/href="overlay\.css\?v=/);
  });
});

describe("placement rewards", () => {
  // @spec LBR-015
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
        twitchApi: {
          channelRewards: {
            getCustomChannelRewards: vi.fn(),
            updateCustomChannelReward: vi.fn(),
          },
        },
      },
    } as never);
    expect(on).toHaveBeenCalledWith("event-triggered", expect.any(Function));
    expect(handle().contract).toBe(1);
    expect(errorsLogged().join(" ")).toContain("placement rewards");
  });
});

describe("placement reward settings routes", () => {
  const settingsFile = () => path.join(serviceDir, "placement-rewards.json");
  const SAME = "http://localhost:7472";

  async function post(
    form: Record<string, string>,
    options: { address?: string; host?: string; origin?: string | null } = {},
  ): Promise<FakeResponse> {
    const handler = posts.get("placement");
    if (!handler) {
      throw new Error("No POST placement route was registered.");
    }
    const res = fakeResponse();
    const headers: Record<string, string> = {
      host: options.host ?? "localhost:7472",
    };
    if (options.origin !== null) {
      headers.origin = options.origin ?? SAME;
    }
    await handler(
      {
        method: "POST",
        headers,
        body: form,
        socket: { remoteAddress: options.address ?? "127.0.0.1" },
      },
      res,
    );
    return res;
  }

  const rewardApi = () => {
    const update = vi.fn(async () => true);
    const reward = {
      id: "r1",
      title: "First?",
      cost: 100,
      isEnabled: true,
      isPaused: false,
      shouldRedemptionsSkipRequestQueue: true,
      maxPerStreamSetting: { isEnabled: true, maxPerStream: 10 },
      maxPerUserPerStreamSetting: { isEnabled: true, maxPerUserPerStream: 1 },
    };
    const list = vi.fn(async () => [reward]);
    return { update, list, reward };
  };

  async function launchWith(extra: Record<string, unknown> = {}) {
    await service.run({
      scriptDataDir: serviceDir,
      modules: { logger, httpServer: { registerCustomRoute }, ...extra },
    } as never);
  }

  const valid = {
    enabled: "on",
    title: "First?",
    cost: "250",
    places: "7",
  };

  // @spec LBR-019
  it("LBR-019: registers a GET and a POST route named placement", async () => {
    await launchWith();
    expect(routes.has("placement")).toBe(true);
    expect(posts.has("placement")).toBe(true);
  });

  // @spec LBR-020
  it("LBR-020: answers the settings, with the defaults when there is no file, and that rewards are not available", async () => {
    await launchWith();
    const res = await get("placement" as never);
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual({
      enabled: false,
      title: "First?",
      cost: 100,
      places: 10,
      available: false,
    });
  });

  // @spec LBR-020
  it("LBR-020: says rewards are available when Firebot offers the rewards API, and carries over a file that exists", async () => {
    fs.mkdirSync(serviceDir, { recursive: true });
    fs.writeFileSync(
      settingsFile(),
      JSON.stringify({
        enabled: true,
        title: "Early",
        cost: 300,
        places: 4,
      }),
    );
    const { update, list } = rewardApi();
    await launchWith({
      eventManager: { on: vi.fn() },
      twitchApi: {
        streams: { getStreamersCurrentStream: async () => null },
        channelRewards: {
          getCustomChannelRewards: list,
          updateCustomChannelReward: update,
        },
      },
    });
    const res = await get("placement" as never);
    expect(JSON.parse(res.body)).toEqual({
      enabled: true,
      title: "Early",
      cost: 300,
      places: 4,
      available: true,
    });
  });

  // @spec LBR-021
  it.each([
    ["a remote address", { address: "203.0.113.5" }],
    ["a host that is not this machine", { host: "example.com" }],
    ["no origin", { origin: null }],
    ["another site as its origin", { origin: "http://evil.example" }],
  ])(
    "LBR-021: refuses a POST from %s and writes nothing",
    async (_name, options) => {
      await launchWith();
      const res = await post(valid, options);
      expect(res.statusCode).toBe(403);
      expect(fs.existsSync(settingsFile())).toBe(false);
    },
  );

  // @spec LBR-021
  it("LBR-021: refuses a GET from a remote address", async () => {
    await launchWith();
    expect(
      (await get("placement" as never, { address: "203.0.113.5" })).statusCode,
    ).toBe(403);
  });

  // @spec LBR-022
  it.each([
    ["a blank title", { title: "  " }],
    ["a title over 45 characters", { title: "x".repeat(46) }],
    ["a cost of zero", { cost: "0" }],
    ["a cost that is not a number", { cost: "lots" }],
    ["a fractional cost", { cost: "1.5" }],
    ["places of zero", { places: "0" }],
    ["places over 1000", { places: "1001" }],
  ])(
    "LBR-022: refuses %s with a message and writes nothing",
    async (_name, change) => {
      await launchWith();
      const res = await post({ ...valid, ...change });
      expect(res.statusCode).toBe(400);
      expect(JSON.parse(res.body).error).toEqual(expect.any(String));
      expect(fs.existsSync(settingsFile())).toBe(false);
    },
  );

  // @spec LBR-023
  it("LBR-023: writes the four settings, replacing the file, and answers them", async () => {
    fs.mkdirSync(serviceDir, { recursive: true });
    fs.writeFileSync(
      settingsFile(),
      JSON.stringify({ enabled: false, titles: ["old"], extra: 1 }),
    );
    await launchWith();
    const res = await post(valid);
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual({
      enabled: true,
      title: "First?",
      cost: 250,
      places: 7,
      available: false,
    });
    expect(JSON.parse(fs.readFileSync(settingsFile(), "utf8"))).toEqual({
      enabled: true,
      title: "First?",
      cost: 250,
      places: 7,
    });
  });

  // @spec LBR-023
  it("LBR-023: saves the switch off when it is left out of the form", async () => {
    await launchWith();
    await post({ title: "First?", cost: "100", places: "10" });
    expect(JSON.parse(fs.readFileSync(settingsFile(), "utf8")).enabled).toBe(
      false,
    );
  });

  // @spec LBR-024
  it("LBR-024: says the settings could not be saved when the file cannot be written", async () => {
    // A file where the data folder should be.
    fs.writeFileSync(serviceDir, "not a folder");
    await launchWith();
    const res = await post(valid);
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).error).toMatch(/could not be saved/);
  });

  // @spec LBR-025
  it("LBR-025: looks at the reward at once after switching it on while live", async () => {
    const { update, list, reward } = rewardApi();
    reward.isEnabled = false;
    await launchWith({
      eventManager: { on: vi.fn() },
      twitchApi: {
        streams: { getStreamersCurrentStream: async () => ({}) },
        channelRewards: {
          getCustomChannelRewards: list,
          updateCustomChannelReward: update,
        },
      },
    });
    await post({ ...valid, cost: "100", places: "10" });
    await vi.waitFor(() =>
      expect(update).toHaveBeenCalledWith(
        expect.objectContaining({ isEnabled: true }),
      ),
    );
  });

  // @spec LBR-026
  it("LBR-026: disables the reward after switching it off", async () => {
    const { update, list } = rewardApi();
    await launchWith({
      eventManager: { on: vi.fn() },
      twitchApi: {
        streams: { getStreamersCurrentStream: async () => ({}) },
        channelRewards: {
          getCustomChannelRewards: list,
          updateCustomChannelReward: update,
        },
      },
    });
    await post({ title: "First?", cost: "100", places: "10" });
    await vi.waitFor(() =>
      expect(update).toHaveBeenCalledWith(
        expect.objectContaining({ isEnabled: false }),
      ),
    );
  });
});
