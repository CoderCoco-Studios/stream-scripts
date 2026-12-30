// The only code that touches the point history. sql.js works on a copy of the database in
// memory, so a write reads the file, changes the copy and renames a new file over the old one.
// Everything after openSqlite() is synchronous: nothing can run between a read and the write
// that follows it.
import * as fs from "node:fs";
import * as path from "node:path";
import initSqlJs, { type Database, type SqlJsStatic } from "sql.js";
// Embedded in the bundle, because only the script file itself is installed.
import wasm from "sql.js/dist/sql-wasm.wasm";
import { shared } from "./firebot";

export interface PointRecord {
  id: string;
  userId: string;
  user: string; // display name at the time
  at: string; // ISO 8601
  points: number;
  // `type` names the kind of event; the other fields belong to that type.
  data: { type: string; [field: string]: unknown };
}

export const DATABASE_NAME = "points.sqlite";
const JSON_NAME = "points.json";
const VERSION = 1;

// The leaderboard service's object on globalThis, through which the script reads and writes the
// history while the service runs.
export const SERVICE_KEY = Symbol.for("stream-scripts.leaderboard.service");
export const SERVICE_CONTRACT = 1;

export interface ServiceHandle {
  contract: number;
  dataDir: string;
  read<T>(dataDir: string, fn: (db: Database) => T): T;
  update<T>(
    dataDir: string,
    fn: (db: Database) => T | undefined,
  ): T | undefined;
}

// Whatever is on globalThis under the service's key, checked or not.
export function serviceObject(): Partial<ServiceHandle> | undefined {
  const value = (globalThis as unknown as Record<symbol, unknown>)[SERVICE_KEY];
  return isObject(value) ? (value as Partial<ServiceHandle>) : undefined;
}

// The service, when it is running with a contract this script knows and owns this folder.
// @spec LB-124, LB-125
function serviceFor(dataDir: string): ServiceHandle | undefined {
  const service = serviceObject();
  if (
    service?.contract !== SERVICE_CONTRACT ||
    typeof service.dataDir !== "string" ||
    typeof service.read !== "function" ||
    typeof service.update !== "function" ||
    path.resolve(service.dataDir) !== path.resolve(dataDir)
  ) {
    return undefined;
  }
  return service as ServiceHandle;
}

export const SCHEMA = `
  CREATE TABLE points (
    id      TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    user    TEXT NOT NULL,
    at      TEXT NOT NULL,
    points  INTEGER NOT NULL,
    type    TEXT NOT NULL,
    data    TEXT NOT NULL
  );
  PRAGMA user_version = ${VERSION};
`;

// Viewers Firebot has reported as Known Bots, left out of every ranking.
// @spec LBS-042
export const KNOWN_BOTS_SCHEMA =
  "CREATE TABLE IF NOT EXISTS known_bots (user_id TEXT PRIMARY KEY);";

// Added beside `points` without a new user_version, so any version of the script reads the file.
export const SESSION_SCHEMA = `
  CREATE TABLE IF NOT EXISTS stream_sessions (
    id               TEXT PRIMARY KEY,
    started_at       TEXT NOT NULL,
    last_activity_at TEXT NOT NULL,
    ended_at         TEXT,
    outcome          TEXT
  );
  CREATE TABLE IF NOT EXISTS stream_online (
    live_since TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS stream_chatters (
    session_id      TEXT NOT NULL,
    user_id         TEXT NOT NULL,
    user            TEXT NOT NULL,
    position        INTEGER NOT NULL,
    messages        INTEGER NOT NULL,
    last_counted_at TEXT NOT NULL,
    PRIMARY KEY (session_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS lurk_seen (
    user_id TEXT PRIMARY KEY,
    seen_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS viewer_activity (
    month   TEXT NOT NULL,
    user_id TEXT NOT NULL,
    PRIMARY KEY (month, user_id)
  );
  ${KNOWN_BOTS_SCHEMA}
`;

// Loaded once and kept between runs, as chat runs the script often.
export function openSqlite(): Promise<SqlJsStatic> {
  const state = shared();
  if (!state.sqlite) {
    const loading = initSqlJs({
      wasmBinary: wasm.buffer.slice(
        wasm.byteOffset,
        wasm.byteOffset + wasm.byteLength,
      ) as ArrayBuffer,
    });
    state.sqlite = loading;
    loading.catch(() => {
      if (state.sqlite === loading) {
        state.sqlite = undefined;
      }
    });
  }
  return state.sqlite;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isRecord(value: unknown): value is PointRecord {
  if (!isObject(value) || !isObject(value.data)) {
    return false;
  }
  const { id, userId, user, at, points, data } = value;
  if (typeof id !== "string" || !id || typeof userId !== "string" || !userId) {
    return false;
  }
  if (
    typeof user !== "string" ||
    typeof at !== "string" ||
    Number.isNaN(Date.parse(at))
  ) {
    return false;
  }
  if (typeof points !== "number" || !Number.isFinite(points)) {
    return false;
  }
  if (typeof data.type !== "string" || !data.type) {
    return false;
  }
  if (data.type !== "placement") {
    return true;
  }
  return (
    Number.isInteger(data.place) &&
    (data.place as number) >= 1 &&
    (data.redemptionId === undefined || typeof data.redemptionId === "string")
  );
}

function readIfPresent(file: string): Buffer | undefined {
  try {
    return fs.readFileSync(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return undefined;
    }
    throw error;
  }
}

function withDatabase<T>(
  sqlite: SqlJsStatic,
  content: Buffer | undefined,
  use: (db: Database) => T,
): T {
  const db = new sqlite.Database(content);
  try {
    return use(db);
  } finally {
    db.close();
  }
}

function parseData(text: unknown): unknown {
  if (typeof text !== "string") {
    return undefined;
  }
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

// Every record in an open database, each checked. Throws on the first malformed one.
// @spec LB-007
export function recordsIn(db: Database, file: string): PointRecord[] {
  const notOurs = `${file} is not a version ${VERSION} points database.`;
  let rows;
  try {
    if (db.exec("PRAGMA user_version")[0].values[0][0] !== VERSION) {
      throw new Error(notOurs);
    }
    rows =
      db.exec(
        "SELECT id, user_id, user, at, points, type, data FROM points ORDER BY rowid",
      )[0]?.values ?? [];
  } catch {
    throw new Error(notOurs);
  }

  return rows.map(([id, userId, user, at, points, type, text], index) => {
    const record = {
      id,
      userId,
      user,
      at,
      points,
      data: parseData(text),
    };
    if (!isRecord(record) || record.data.type !== type) {
      throw new Error(
        `${file} has a malformed record at position ${index + 1}.`,
      );
    }
    return record;
  });
}

// @spec LB-007
function readDatabase(
  sqlite: SqlJsStatic,
  content: Buffer,
  file: string,
): PointRecord[] {
  return withDatabase(sqlite, content, (db) => recordsIn(db, file));
}

function parseJsonHistory(content: string, file: string): PointRecord[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error(`${file} is not valid JSON.`);
  }
  if (
    !isObject(parsed) ||
    parsed.version !== VERSION ||
    !Array.isArray(parsed.records)
  ) {
    throw new Error(`${file} is not a version ${VERSION} record file.`);
  }
  const bad = parsed.records.findIndex((record) => !isRecord(record));
  if (bad !== -1) {
    throw new Error(`${file} has a malformed record at position ${bad + 1}.`);
  }
  return parsed.records as PointRecord[];
}

// Told of every record that is written, so a run can log the award. Never given a name or id.
// @spec LB-139
let recorded: ((record: PointRecord) => void) | undefined;
export function onRecordInserted(
  listener: ((record: PointRecord) => void) | undefined,
): void {
  recorded = listener;
}

// The fields of a record that say why it was awarded; nothing that names a viewer or a redemption.
export function describeAward(record: PointRecord): string {
  const detail = ["place", "messages", "stars", "category", "seconds"]
    .filter((key) => record.data[key] !== undefined)
    .map((key) => `${key}=${String(record.data[key])}`);
  return [
    `kind=${record.data.type}`,
    `points=${record.points}`,
    ...detail,
  ].join(" ");
}

export function insertRecord(
  db: Database,
  record: PointRecord,
  quiet = false,
): void {
  const { id, userId, user, at, points, data } = record;
  db.run(
    "INSERT INTO points (id, user_id, user, at, points, type, data) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [id, userId, user, at, points, data.type, JSON.stringify(data)],
  );
  if (!quiet) {
    pending.push(record);
  }
}

// Records written by the update that is running. They are announced only once it has been accepted,
// so the log never holds an award that was rolled back or not saved.
let pending: PointRecord[] = [];

function settled<T>(
  write: () => T,
  accepted: (result: T) => boolean = () => true,
): T {
  pending = [];
  try {
    const result = write();
    const records = accepted(result) ? pending : [];
    pending = [];
    for (const record of records) {
      try {
        recorded?.(record);
      } catch {
        // Logging must never break a write.
      }
    }
    return result;
  } catch (error) {
    pending = [];
    throw error;
  }
}

// What is written was checked before it was changed, so the next run need not check it again.
// @spec LB-006, LB-111
function writeDatabase(dataDir: string, db: Database): void {
  fs.mkdirSync(dataDir, { recursive: true });
  const file = path.join(dataDir, DATABASE_NAME);
  // Renaming over the original means a write that fails midway cannot truncate the history.
  const temporary = `${file}.tmp`;
  const { buffer, byteOffset, byteLength } = db.export();
  const content = Buffer.from(buffer, byteOffset, byteLength);
  fs.writeFileSync(temporary, content);
  fs.renameSync(temporary, file);
  shared().checked = { file, content };
}

// The database is written before the JSON file is renamed, so a failure never loses history.
// @spec LB-017, LB-018
function importJsonHistory(
  sqlite: SqlJsStatic,
  dataDir: string,
): PointRecord[] {
  const file = path.join(dataDir, JSON_NAME);
  const content = readIfPresent(file);
  if (!content) {
    return [];
  }

  const records = parseJsonHistory(content.toString("utf8"), file);
  withDatabase(sqlite, undefined, (db) => {
    db.exec(SCHEMA);
    // Throws on a repeated id, before anything is written.
    for (const record of records) {
      insertRecord(db, record, true);
    }
    writeDatabase(dataDir, db);
  });
  fs.renameSync(file, `${file}.imported`);
  return records;
}

// @spec LB-124
export function loadRecords(
  sqlite: SqlJsStatic,
  dataDir: string,
): PointRecord[] {
  const service = serviceFor(dataDir);
  if (service) {
    return service.read(dataDir, (db) =>
      recordsIn(db, path.join(dataDir, DATABASE_NAME)),
    );
  }
  return loadFileRecords(sqlite, dataDir);
}

// Reads the file itself, never through the service: checks every record, or imports a JSON
// history when there is no database.
// @spec LB-007, LB-017
export function loadFileRecords(
  sqlite: SqlJsStatic,
  dataDir: string,
): PointRecord[] {
  const file = path.join(dataDir, DATABASE_NAME);
  const content = readIfPresent(file);
  return content
    ? readDatabase(sqlite, content, file)
    : importJsonHistory(sqlite, dataDir);
}

// The records are saved together or not at all. Returns how many records there are then.
// @spec LB-006, LB-100, LB-124
export function appendRecords(
  sqlite: SqlJsStatic,
  dataDir: string,
  records: PointRecord[],
): number {
  const service = serviceFor(dataDir);
  if (service) {
    return settled(
      () =>
        service.update(dataDir, (db) => {
          for (const record of records) {
            insertRecord(db, record);
          }
          return countRecords(db);
        }) as number,
    );
  }
  const content = checkedContent(sqlite, dataDir);
  return settled(() =>
    withDatabase(sqlite, content, (db) => {
      if (!content) {
        db.exec(SCHEMA);
      }
      for (const record of records) {
        insertRecord(db, record);
      }
      const total = countRecords(db);
      writeDatabase(dataDir, db);
      return total;
    }),
  );
}

export function countRecords(db: Database): number {
  return db.exec("SELECT count(*) FROM points")[0].values[0][0] as number;
}

export function hasRedemption(db: Database, redemptionId: string): boolean {
  const found = db.exec(
    "SELECT 1 FROM points WHERE type = 'placement' AND json_extract(data, '$.redemptionId') = ? LIMIT 1",
    [redemptionId],
  );
  return found.length > 0;
}

// The database file's bytes, once it is known to be good. Every record is checked only when the
// bytes differ from the last ones that passed or that the script wrote, as checking a long
// history takes too much of the time Firebot gives a run.
// @spec LB-007, LB-111
function checkedContent(
  sqlite: SqlJsStatic,
  dataDir: string,
): Buffer | undefined {
  const file = path.join(dataDir, DATABASE_NAME);
  const content = readIfPresent(file);
  const { checked } = shared();
  if (content && checked?.file === file && checked.content.equals(content)) {
    return content;
  }

  // Imports a JSON history and refuses a bad database before anything is changed.
  loadFileRecords(sqlite, dataDir);
  const loaded = readIfPresent(file);
  // A copy, because sql.js may change the bytes a database is opened with.
  if (loaded) {
    shared().checked = { file, content: Buffer.from(loaded) };
  }
  return loaded;
}

// The database with the session tables present, whether or not the file has them yet.
function withSessions<T>(
  sqlite: SqlJsStatic,
  dataDir: string,
  use: (db: Database) => T,
): T {
  const content = checkedContent(sqlite, dataDir);
  return withDatabase(sqlite, content, (db) => {
    if (!content) {
      db.exec(SCHEMA);
    }
    db.exec(SESSION_SCHEMA);
    return use(db);
  });
}

// Writes nothing.
// @spec LB-124
export function readStore<T>(
  sqlite: SqlJsStatic,
  dataDir: string,
  read: (db: Database) => T,
): T {
  const service = serviceFor(dataDir);
  if (service) {
    return service.read(dataDir, read);
  }
  return withSessions(sqlite, dataDir, read);
}

// Writes the file only when `change` returns something; undefined means nothing changed.
// @spec LB-032, LB-035, LB-036, LB-124
export function updateStore<T>(
  sqlite: SqlJsStatic,
  dataDir: string,
  change: (db: Database) => T | undefined,
): T | undefined {
  const service = serviceFor(dataDir);
  if (service) {
    return settled(
      () => service.update(dataDir, change),
      (result) => result !== undefined,
    );
  }
  return settled(
    () =>
      withSessions(sqlite, dataDir, (db) => {
        const result = change(db);
        if (result !== undefined) {
          writeDatabase(dataDir, db);
        }
        return result;
      }),
    (result) => result !== undefined,
  );
}
