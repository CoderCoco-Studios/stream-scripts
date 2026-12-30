// Known Bots left out of the standings, and clearing the leaderboard.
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
import { standings } from "../src/ranking";
import * as service from "../src/service";
import { standingsData } from "../src/standings";
import { SCHEMA, SESSION_SCHEMA } from "../src/store";

vi.mock("../src/assets", () => ({
  PAGE_ASSETS: { app: { js: "", css: "" }, overlay: { js: "", css: "" } },
}));

const HANDLE = Symbol.for("stream-scripts.leaderboard.service");
const SHARED = Symbol.for("stream-scripts.leaderboard");
const SAME = "http://localhost:7472";

let SQL: SqlJsStatic;
let root: string;
let serviceDir: string;
let historyDir: string;
let gets: Map<string, (request: unknown, response: unknown) => unknown>;
let posts: Map<string, (request: unknown, response: unknown) => unknown>;

beforeAll(async () => {
  SQL = await initSqlJs();
});

function seed(rows: [string, string, number][]): void {
  const db = new SQL.Database();
  db.exec(SCHEMA);
  db.exec(SESSION_SCHEMA);
  rows.forEach(([userId, user, points], i) =>
    db.run("INSERT INTO points VALUES (?,?,?,?,?,?,?)", [
      `r${i}`,
      userId,
      user,
      new Date().toISOString(),
      points,
      "lurk",
      JSON.stringify({ type: "lurk" }),
    ]),
  );
  db.run("INSERT INTO stream_online VALUES ('2026-01-01T00:00:00Z')");
  fs.mkdirSync(historyDir, { recursive: true });
  fs.writeFileSync(path.join(historyDir, "points.sqlite"), db.export());
  db.close();
}

function reply() {
  const res = { statusCode: 200, body: "" } as {
    statusCode: number;
    body: string;
  } & Record<string, unknown>;
  res.status = (code: number) => ((res.statusCode = code), res);
  res.set = () => res;
  res.send = (body: string) => ((res.body = body), res);
  return res;
}

async function call(
  table: typeof gets,
  route: string,
  form: Record<string, string> = {},
  origin: string | null = SAME,
) {
  const res = reply();
  const headers: Record<string, string> = { host: "localhost:7472" };
  if (origin) {
    headers.origin = origin;
  }
  await table.get(route)!(
    { headers, body: form, socket: { remoteAddress: "127.0.0.1" } },
    res,
  );
  return res;
}

async function launch(restrictionManager?: unknown) {
  await service.run({
    scriptDataDir: serviceDir,
    modules: {
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      restrictionManager,
      httpServer: {
        registerCustomRoute: (
          prefix: string,
          route: string,
          method: string,
          cb: (a: unknown, b: unknown) => unknown,
        ) => {
          if (prefix === "leaderboard") {
            (method.toUpperCase() === "GET" ? gets : posts).set(route, cb);
          }
          return true;
        },
      },
    },
  } as never);
}

const handle = () =>
  (
    globalThis as unknown as Record<
      symbol,
      { read<T>(d: string, f: (db: Database) => T): T; dataDir: string }
    >
  )[HANDLE];
const names = () =>
  handle().read(historyDir, (db) => standings(db).map((row) => row.name));
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "clear-bots-"));
  serviceDir = path.join(root, "leaderboard-service");
  historyDir = path.join(root, "leaderboard");
  fs.mkdirSync(serviceDir, { recursive: true });
  gets = new Map();
  posts = new Map();
  (globalThis as unknown as Record<symbol, unknown>)[SHARED] = undefined;
});

afterEach(() => {
  delete (globalThis as unknown as Record<symbol, unknown>)[HANDLE];
  (globalThis as unknown as Record<symbol, unknown>)[SHARED] = undefined;
  fs.rmSync(root, { recursive: true, force: true });
});

describe("Known Bots in the standings", () => {
  // @spec LBS-043
  it("LBS-043: leaves listed viewers out of the standings and the columns, and deletes no record", async () => {
    seed([
      ["1", "Real", 100],
      ["2", "SomeBot", 900],
    ]);
    await launch();
    handle().read(historyDir, () => 0);
    const db = new SQL.Database(
      fs.readFileSync(path.join(historyDir, "points.sqlite")),
    );
    db.run("INSERT INTO known_bots VALUES ('2')");
    expect(standings(db).map((row) => row.name)).toEqual(["Real"]);
    expect(
      standingsData({
        dataDir: historyDir,
        read: (_d, fn) => fn(db),
      }).allTime.rows.map((row) => row.name),
    ).toEqual(["Real"]);
    expect(db.exec("SELECT count(*) FROM points")[0].values[0][0]).toBe(2);
  });

  // @spec LBS-044
  it("LBS-044: asks Firebot when the standings are requested and lists the bots it reports", async () => {
    seed([
      ["1", "Real", 100],
      ["2", "SomeBot", 900],
    ]);
    const run = vi.fn(async (trigger: { metadata: { userId: string } }) => ({
      success: trigger.metadata.userId === "2",
    }));
    await launch({ runRestrictionPredicates: run });
    const first = JSON.parse((await call(gets, "data", {}, null)).body);
    expect(first.allTime.rows).toHaveLength(2); // answered without waiting
    await settle();
    expect(names()).toEqual(["Real"]);
    const later = JSON.parse((await call(gets, "data", {}, null)).body);
    expect(later.allTime.rows.map((row: { name: string }) => row.name)).toEqual(
      ["Real"],
    );
  });

  // @spec LBS-045
  it("LBS-045: lists nobody when Firebot offers no check", async () => {
    seed([
      ["1", "Real", 100],
      ["2", "SomeBot", 900],
    ]);
    await launch();
    await call(gets, "data", {}, null);
    await settle();
    expect(names()).toEqual(["SomeBot", "Real"]);
  });
});

describe("clearing the leaderboard", () => {
  const copies = () =>
    fs
      .readdirSync(historyDir)
      .filter((file) => file.startsWith("points-before-clear-"));
  const count = () =>
    handle().read(
      historyDir,
      (db) =>
        db.exec(
          "SELECT (SELECT count(*) FROM points), (SELECT count(*) FROM stream_online)",
        )[0].values[0],
    );

  // @spec LBS-046
  it("LBS-046: saves a copy, deletes the points and stream records and keeps the Known Bots", async () => {
    seed([
      ["1", "Real", 100],
      ["2", "Other", 50],
    ]);
    await launch();
    (
      handle() as unknown as {
        update: (d: string, f: (db: Database) => unknown) => unknown;
      }
    ).update(
      historyDir,
      (db) => db.run("INSERT INTO known_bots VALUES ('9')") ?? 1,
    );
    const res = await post({ confirm: "clear" });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.removed).toBe(2);
    expect(copies()).toEqual([body.copy]);
    const saved = new SQL.Database(
      fs.readFileSync(path.join(historyDir, body.copy)),
    );
    expect(saved.exec("SELECT count(*) FROM points")[0].values[0][0]).toBe(2);
    expect(count()).toEqual([0, 0]);
    expect(
      handle().read(
        historyDir,
        (db) => db.exec("SELECT count(*) FROM known_bots")[0].values[0][0],
      ),
    ).toBe(1);
    const onDisk = new SQL.Database(
      fs.readFileSync(path.join(historyDir, "points.sqlite")),
    );
    expect(onDisk.exec("SELECT count(*) FROM points")[0].values[0][0]).toBe(0);
  });

  // @spec LBS-047
  it.each([
    ["no confirmation", {}, SAME, 400],
    ["the wrong confirmation", { confirm: "yes" }, SAME, 400],
    ["another site", { confirm: "clear" }, "http://evil.example", 403],
    ["no origin", { confirm: "clear" }, null, 403],
  ])(
    "LBS-047: deletes nothing with %s",
    async (_name, form, origin, status) => {
      seed([["1", "Real", 100]]);
      await launch();
      expect((await post(form, origin)).statusCode).toBe(status);
      expect(count()).toEqual([1, 1]);
      expect(copies()).toEqual([]);
    },
  );

  // @spec LBS-048
  it("LBS-048: deletes nothing when the copy cannot be saved", async () => {
    seed([["1", "Real", 100]]);
    await launch();
    // Folders already have every name the copy could take, so it cannot be written.
    vi.useFakeTimers({
      now: new Date(2026, 6, 15, 12, 0, 0),
      toFake: ["Date"],
    });
    for (let n = 0; n < 100; n++) {
      fs.mkdirSync(
        path.join(
          historyDir,
          `points-before-clear-20260715-120000${n ? `-${n + 1}` : ""}.sqlite`,
        ),
      );
    }
    const res = await post({ confirm: "clear" });
    vi.useRealTimers();
    expect(res.statusCode).toBe(500);
    expect(JSON.parse(res.body).error).toMatch(/copy could not be saved/);
    expect(count()).toEqual([1, 1]);
  });

  // @spec LBS-046
  it("LBS-046: never replaces an earlier copy made in the same second", async () => {
    seed([["1", "Real", 100]]);
    await launch();
    vi.useFakeTimers({
      now: new Date(2026, 6, 15, 12, 0, 0),
      toFake: ["Date"],
    });
    const first = JSON.parse((await post({ confirm: "clear" })).body);
    const second = JSON.parse((await post({ confirm: "clear" })).body);
    vi.useRealTimers();
    expect(second.copy).not.toBe(first.copy);
    const kept = new SQL.Database(
      fs.readFileSync(path.join(historyDir, first.copy)),
    );
    expect(kept.exec("SELECT count(*) FROM points")[0].values[0][0]).toBe(1);
  });

  const post = (form: Record<string, string>, origin: string | null = SAME) =>
    call(posts, "clear", form, origin);
});
