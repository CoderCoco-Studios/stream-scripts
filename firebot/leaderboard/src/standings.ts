// The standings the page shows, worked out from a database: all time and this month, with each
// viewer's points by column.
import type { Database } from "sql.js";
import { nowDate } from "./clock";
import { monthName, monthOf, monthSpan } from "./month";
import { rankedViewers } from "./ranking";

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
const COLUMN_OF = new Map(
  COLUMNS.flatMap(([title, types], index) =>
    types.map((type) => [type, index] as const),
  ),
);
const OTHER = COLUMNS.length;

export interface DetailRow {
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
    if (!row) {
      columns.set(userId as string, (row = new Array(OTHER + 1).fill(0)));
    }
    row[COLUMN_OF.get(type as string) ?? OTHER] += points as number;
  }
  return viewers.map(({ userId, name, score, places }) => ({
    name,
    score,
    places,
    columns: columns.get(userId) ?? new Array(OTHER + 1).fill(0),
  }));
}

export interface PeriodData {
  titles: string[];
  rows: {
    name: string;
    score: number;
    places: [number, number, number];
    columns: number[];
  }[];
}

// Every viewer in the span, with the column titles that apply: Other only when someone has points in it.
// @spec LBS-033, LBS-034, LBS-035, LBS-036, LBS-037
function periodData(db: Database, between?: [number, number]): PeriodData {
  const rows = detailRows(db, between);
  const withOther = rows.some((row) => row.columns[OTHER] !== 0);
  const keep = withOther ? OTHER + 1 : OTHER;
  return {
    titles: [
      ...COLUMNS.map(([title]) => title),
      ...(withOther ? ["Other"] : []),
    ],
    rows: rows.map((row) => ({ ...row, columns: row.columns.slice(0, keep) })),
  };
}

// What the page shows: all time and this month, as the leaderboard ranks them.
// @spec LBS-026, LBS-027, LBS-029, WUI-008
export function standingsData(handle: {
  dataDir: string;
  read<T>(dataDir: string, fn: (db: Database) => T): T;
}): { monthName: string; allTime: PeriodData; month: PeriodData } {
  const month = monthOf(nowDate());
  return handle.read(handle.dataDir, (db) => ({
    monthName: monthName(month),
    allTime: periodData(db),
    month: periodData(db, monthSpan(month)),
  }));
}
