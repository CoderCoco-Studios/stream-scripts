// Lurk points: everyone in chat earns for staying while the stream is live. Every function here
// works on an open database and is synchronous.
import { randomUUID } from "node:crypto";
import type { Database } from "sql.js";
import type { Chatter } from "./session";
import { insertRecord } from "./store";

const LURK_POINTS = 50;
// Awards are 10 minutes apart. A timer set to exactly that can fire a little early by this clock,
// so a run is due half a minute sooner.
const APART_MS = 9.5 * 60 * 1000;

// False when an award was made too close to `at`. Reading it from the records means a restart
// forgets nothing.
// @spec LB-093
export function isLurkDue(db: Database, at: number): boolean {
  const near = db.exec("SELECT 1 FROM points WHERE type = 'lurk' AND at > ? AND at < ? LIMIT 1", [
    new Date(at - APART_MS).toISOString(),
    new Date(at + APART_MS).toISOString(),
  ]);
  return near.length === 0;
}

// One award for everyone present. Undefined when nothing is awarded, so that nothing is written
// and a later run can try again.
// @spec LB-091, LB-093, LB-095
export function awardLurk(db: Database, present: Chatter[], now: Date): true | undefined {
  if (present.length === 0 || !isLurkDue(db, now.getTime())) return undefined;
  for (const { userId, name } of present) {
    insertRecord(db, {
      id: randomUUID(),
      userId,
      user: name,
      at: now.toISOString(),
      points: LURK_POINTS,
      data: { type: "lurk" },
    });
  }
  return true;
}
