// Stream sessions: who has chatted since the stream began, kept in the database so that a
// dropped stream or a Firebot restart loses nothing. Every function here works on an open
// database and is synchronous.
import { randomUUID } from "node:crypto";
import type { Database, SqlValue } from "sql.js";
import { insertRecord, type PointRecord } from "./store";

export interface Chatter {
  userId: string;
  name: string;
}

const FIRST_CHAT_POINTS = [500, 300, 100];
const TOP_CHATTER_POINTS = 1000;
const COUNT_EVERY_MS = 60 * 1000;
const EXPIRES_AFTER_MS = 8 * 60 * 60 * 1000;
const TRUST_STREAM_STARTED_MS = 5 * 60 * 1000;

function row(
  db: Database,
  sql: string,
  values: SqlValue[] = [],
): SqlValue[] | undefined {
  const statement = db.prepare(sql);
  try {
    statement.bind(values);
    return statement.step() ? statement.get() : undefined;
  } finally {
    statement.free();
  }
}

function openSession(
  db: Database,
): { id: string; lastActivityAt: number } | undefined {
  const found = row(
    db,
    "SELECT id, last_activity_at FROM stream_sessions WHERE ended_at IS NULL ORDER BY rowid DESC",
  );
  return (
    found && {
      id: found[0] as string,
      lastActivityAt: Date.parse(found[1] as string),
    }
  );
}

function chatterIn(db: Database, sessionId: string, userId: string) {
  const found = row(
    db,
    "SELECT last_counted_at FROM stream_chatters WHERE session_id = ? AND user_id = ?",
    [sessionId, userId],
  );
  return found && { lastCountedAt: Date.parse(found[0] as string) };
}

// False when the viewer's last counted message is less than a minute old.
// @spec LB-039
export function isDue(db: Database, userId: string, now: number): boolean {
  const session = openSession(db);
  const chatter = session && chatterIn(db, session.id, userId);
  return !chatter || now - chatter.lastCountedAt >= COUNT_EVERY_MS;
}

// True when a session the streamer ended counted a message in the broadcast now live. When they
// ended it does not matter: an earlier stream's session may be ended after this one has started.
// @spec LB-033
function alreadyEnded(db: Database, streamStartedAt: number): boolean {
  const last = row(
    db,
    "SELECT max(last_activity_at) FROM stream_sessions WHERE outcome = 'ended'",
  )?.[0];
  return typeof last === "string" && Date.parse(last) >= streamStartedAt;
}

// @spec LB-052
export function markStreamStarted(db: Database, now: Date): true {
  db.run("DELETE FROM stream_online");
  db.run("INSERT INTO stream_online (live_since) VALUES (?)", [
    now.toISOString(),
  ]);
  return true;
}

// Undefined when there was nothing to forget.
export function forgetStreamStarted(db: Database): true | undefined {
  db.run("DELETE FROM stream_online");
  return db.getRowsModified() > 0 ? true : undefined;
}

// When the stream went live, if Firebot said so in the few minutes before `at`. Twitch can go on
// reporting "offline" for that long. A start later than `at` does not count: a session would then
// hold activity older than its stream, and ending it would not stop that stream opening another.
// @spec LB-051
export function justStartedAt(db: Database, at: number): number | undefined {
  const since = Date.parse(
    String(row(db, "SELECT live_since FROM stream_online")?.[0]),
  );
  const age = at - since;
  return age >= 0 && age < TRUST_STREAM_STARTED_MS ? since : undefined;
}

function close(
  db: Database,
  sessionId: string,
  outcome: "ended" | "expired",
  now: Date,
): void {
  db.run("UPDATE stream_sessions SET ended_at = ?, outcome = ? WHERE id = ?", [
    now.toISOString(),
    outcome,
    sessionId,
  ]);
}

// Counts one message sent while the stream was live. Returns undefined when it changes nothing,
// otherwise any points it earned.
// @spec LB-028, LB-034, LB-037, LB-039
export function countMessage(
  db: Database,
  { userId, name }: Chatter,
  streamStartedAt: number,
  now: Date,
): { award?: PointRecord } | undefined {
  const at = now.toISOString();
  let session = openSession(db);
  if (session && streamStartedAt - session.lastActivityAt > EXPIRES_AFTER_MS) {
    close(db, session.id, "expired", now);
    session = undefined;
  }
  if (!session) {
    if (alreadyEnded(db, streamStartedAt)) {
      return undefined;
    }
    session = { id: randomUUID(), lastActivityAt: now.getTime() };
    db.run(
      "INSERT INTO stream_sessions (id, started_at, last_activity_at) VALUES (?, ?, ?)",
      [session.id, at, at],
    );
  }

  const known = chatterIn(db, session.id, userId);
  if (known && now.getTime() - known.lastCountedAt < COUNT_EVERY_MS) {
    return undefined;
  }
  db.run("UPDATE stream_sessions SET last_activity_at = ? WHERE id = ?", [
    at,
    session.id,
  ]);
  if (known) {
    db.run(
      "UPDATE stream_chatters SET user = ?, messages = messages + 1, last_counted_at = ? WHERE session_id = ? AND user_id = ?",
      [name, at, session.id, userId],
    );
    return {};
  }

  const position =
    (row(db, "SELECT count(*) FROM stream_chatters WHERE session_id = ?", [
      session.id,
    ])![0] as number) + 1;
  db.run(
    "INSERT INTO stream_chatters (session_id, user_id, user, position, messages, last_counted_at) VALUES (?, ?, ?, ?, 1, ?)",
    [session.id, userId, name, position, at],
  );
  const points = FIRST_CHAT_POINTS[position - 1];
  if (!points) {
    return {};
  }
  const award: PointRecord = {
    id: randomUUID(),
    userId,
    user: name,
    at,
    points,
    data: { type: "first-chat", place: position, sessionId: session.id },
  };
  insertRecord(db, award);
  return { award };
}

// Most counted messages; among equals, who got there first.
function topChatter(db: Database, sessionId: string) {
  const found = row(
    db,
    "SELECT user_id, user, messages FROM stream_chatters WHERE session_id = ? ORDER BY messages DESC, last_counted_at, position",
    [sessionId],
  );
  return (
    found && {
      userId: found[0] as string,
      name: found[1] as string,
      messages: found[2] as number,
    }
  );
}

export function currentSession(
  db: Database,
): { id: string; leader?: string } | undefined {
  const session = openSession(db);
  return (
    session && { id: session.id, leader: topChatter(db, session.id)?.name }
  );
}

// Ends the open session and awards its top chatter. Undefined when there is no open session, or
// it is not the one asked for.
// @spec LB-040
export function endSession(
  db: Database,
  now: Date,
  sessionId?: string,
): { winner: string } | undefined {
  const session = openSession(db);
  if (!session || (sessionId && session.id !== sessionId)) {
    return undefined;
  }
  close(db, session.id, "ended", now);
  const top = topChatter(db, session.id);
  if (!top) {
    return undefined;
  }
  insertRecord(db, {
    id: randomUUID(),
    userId: top.userId,
    user: top.name,
    at: now.toISOString(),
    points: TOP_CHATTER_POINTS,
    data: {
      type: "top-chatter",
      messages: top.messages,
      sessionId: session.id,
    },
  });
  return { winner: top.name };
}

// @spec LB-050
export function announcement(winner: string): string {
  return `🏆 ${winner} chatted the most this stream and earns ${TOP_CHATTER_POINTS} points!`;
}

const PLACEMENT_POINTS = [500, 300, 100];
const LATER_PLACEMENT_POINTS = 50;

export const placementPoints = (place: number) =>
  PLACEMENT_POINTS[place - 1] ?? LATER_PLACEMENT_POINTS;

// When this stream began: the time Firebot said it went live, else the open session's start, else
// the longest a session lasts before it expires.
function streamSince(db: Database, now: Date): number {
  const live = row(db, "SELECT live_since FROM stream_online")?.[0];
  if (typeof live === "string" && !Number.isNaN(Date.parse(live))) {
    return Date.parse(live);
  }
  const session = row(
    db,
    "SELECT started_at FROM stream_sessions WHERE ended_at IS NULL ORDER BY rowid DESC",
  )?.[0];
  if (typeof session === "string" && !Number.isNaN(Date.parse(session))) {
    return Date.parse(session);
  }
  return now.getTime() - EXPIRES_AFTER_MS;
}

// Records a viewer's redemption of the placement reward and returns their place, or undefined when
// the viewer already has a place this stream.
// @spec LBR-016, LBR-018
export function placeViewer(
  db: Database,
  viewer: Chatter,
  now: Date,
  redemptionId?: string,
): number | undefined {
  const since = new Date(streamSince(db, now)).toISOString();
  const count = (extra: string, values: SqlValue[] = []) =>
    row(
      db,
      `SELECT count(*) FROM points WHERE type = 'placement' AND at >= ? ${extra}`,
      [since, ...values],
    )![0] as number;
  if (count("AND user_id = ?", [viewer.userId]) > 0) {
    return undefined;
  }
  const place = count("") + 1;
  insertRecord(db, {
    id: randomUUID(),
    userId: viewer.userId,
    user: viewer.name,
    at: now.toISOString(),
    points: placementPoints(place),
    data: {
      type: "placement",
      place,
      ...(redemptionId ? { redemptionId } : {}),
    },
  });
  return place;
}
