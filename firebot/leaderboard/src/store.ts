// The only code that touches the point history, so a database can replace the file by
// replacing this module. Everything is synchronous: nothing can run between a read and the
// write that follows it.
import * as fs from "node:fs";
import * as path from "node:path";

export interface PointRecord {
  id: string;
  userId: string;
  user: string; // display name at the time
  at: string; // ISO 8601
  points: number;
  // `type` names the kind of event; the other fields belong to that type.
  data: { type: string; [field: string]: unknown };
}

const FILE_NAME = "points.json";
const VERSION = 1;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isRecord(value: unknown): value is PointRecord {
  if (!isObject(value) || !isObject(value.data)) return false;
  const { id, userId, user, at, points, data } = value;
  if (typeof id !== "string" || !id || typeof userId !== "string" || !userId) return false;
  if (typeof user !== "string" || typeof at !== "string" || Number.isNaN(Date.parse(at))) return false;
  if (typeof points !== "number" || !Number.isFinite(points)) return false;
  if (typeof data.type !== "string" || !data.type) return false;
  if (data.type !== "placement") return true;
  return (
    [1, 2, 3].includes(data.place as number) &&
    (data.redemptionId === undefined || typeof data.redemptionId === "string")
  );
}

// @spec LB-007
export function loadRecords(dataDir: string): PointRecord[] {
  const file = path.join(dataDir, FILE_NAME);
  let content: string;
  try {
    content = fs.readFileSync(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error(`${file} is not valid JSON.`);
  }
  if (!isObject(parsed) || parsed.version !== VERSION || !Array.isArray(parsed.records)) {
    throw new Error(`${file} is not a version ${VERSION} record file.`);
  }
  const bad = parsed.records.findIndex((record) => !isRecord(record));
  if (bad !== -1) {
    throw new Error(`${file} has a malformed record at position ${bad + 1}.`);
  }
  return parsed.records as PointRecord[];
}

// @spec LB-006
export function appendRecord(dataDir: string, record: PointRecord): void {
  const records = [...loadRecords(dataDir), record];
  fs.mkdirSync(dataDir, { recursive: true });
  const file = path.join(dataDir, FILE_NAME);
  // Renaming over the original means a write that fails midway cannot truncate the history.
  const temporary = `${file}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify({ version: VERSION, records }, null, 2));
  fs.renameSync(temporary, file);
}
