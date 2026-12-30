// Lurk points: everyone in chat is paid for the minutes they were there while the stream is live.
// Every function here works on an open database and is synchronous.
import { randomUUID } from "node:crypto";
import type { Database } from "sql.js";
import type { Chatter } from "./session";
import { insertRecord } from "./store";

const POINTS_PER_MINUTE = 5;
// A viewer seen less than this long ago is not paid yet, so that a timer firing early, or two
// timers, cannot pay the same time twice.
const MIN_APART_MS = 30 * 1000;
// A viewer last seen longer ago than this is taken to have left in between: a missed run still
// pays, a restart or a long failure does not.
const MAX_GAP_MS = 2 * 60 * 1000;

// What a run changed. Undefined when it changed nothing, so that nothing is written.
export interface LurkRun {
  awarded: number;
}

// The time each viewer was last seen, by user ID. Reading it from the database means a restart
// forgets nothing.
// @spec LB-126
function lastSeen(db: Database): Map<string, number> {
  const rows =
    db.exec("SELECT user_id, seen_at FROM lurk_seen")[0]?.values ?? [];
  return new Map(
    rows.map(([userId, at]) => [userId as string, Date.parse(at as string)]),
  );
}

// Forgets when everyone was last seen: a stream is starting or ending, so the next one starts
// every viewer afresh.
// @spec LB-130
export function forgetLurkSeen(db: Database): true | undefined {
  if (db.exec("SELECT 1 FROM lurk_seen LIMIT 1").length === 0) {
    return undefined;
  }
  db.run("DELETE FROM lurk_seen");
  return true;
}

// Pays each viewer present for the time since they were last seen, and notes that they were seen
// now. Everyone else's last-seen time is forgotten. Undefined when nothing changed.
// @spec LB-091, LB-093, LB-095, LB-126, LB-127, LB-128
export function awardLurk(
  db: Database,
  present: Chatter[],
  now: Date,
): LurkRun | undefined {
  if (present.length === 0) {
    return undefined;
  }
  const at = now.toISOString();
  const seen = lastSeen(db);
  const here = new Set(present.map(({ userId }) => userId));
  let changed = false;
  let awarded = 0;

  for (const [userId] of seen) {
    if (here.has(userId)) {
      continue;
    }
    db.run("DELETE FROM lurk_seen WHERE user_id = ?", [userId]);
    changed = true;
  }
  for (const { userId, name } of present) {
    const before = seen.get(userId);
    const apart = before === undefined ? Infinity : now.getTime() - before;
    if (apart < MIN_APART_MS) {
      continue;
    }
    if (apart <= MAX_GAP_MS) {
      insertRecord(db, {
        id: randomUUID(),
        userId,
        user: name,
        at,
        points: Math.round((apart / 60000) * POINTS_PER_MINUTE),
        data: { type: "lurk" },
      });
      awarded += 1;
    }
    db.run(
      "INSERT OR REPLACE INTO lurk_seen (user_id, seen_at) VALUES (?, ?)",
      [userId, at],
    );
    changed = true;
  }
  return changed ? { awarded } : undefined;
}
