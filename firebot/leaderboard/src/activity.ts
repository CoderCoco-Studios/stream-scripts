// Who was active in a month: they sent a chat message or redeemed channel points in it. Only an
// active viewer can win that month's giveaway, which keeps out viewer-list bots. Every function
// here is synchronous.
import type { Database } from "sql.js";
import { inMonth, monthKey, monthOf, type Month } from "./month";
import type { PointRecord } from "./store";

// Firebot's events for redeeming one of the streamer's rewards or one of Twitch's own.
const REDEMPTION_EVENTS = new Set([
  "channel-reward-redemption",
  "channel-reward-redemption-single-message-bypass-sub-mode",
  "channel-reward-redemption-send-highlighted-message",
  "channel-reward-redemption-random-sub-emote-unlock",
  "channel-reward-redemption-chosen-sub-emote-unlock",
  "channel-reward-redemption-chosen-modified-sub-emote-unlock",
]);
// Records that a viewer only gets by chatting or redeeming.
const EVIDENCE_TYPES = new Set(["placement", "first-chat"]);

export const isRedemptionEvent = (eventId: string | undefined) =>
  REDEMPTION_EVENTS.has(eventId ?? "");

export function isRecordedActive(
  db: Database,
  userId: string,
  at: Date,
): boolean {
  const key = monthKey(monthOf(at));
  return (
    db.exec("SELECT 1 FROM viewer_activity WHERE month = ? AND user_id = ?", [
      key,
      userId,
    ]).length > 0
  );
}

// Undefined when the viewer was already recorded for the month.
// @spec LB-115
export function markActive(
  db: Database,
  userId: string,
  at: Date,
): true | undefined {
  db.run(
    "INSERT OR IGNORE INTO viewer_activity (month, user_id) VALUES (?, ?)",
    [monthKey(monthOf(at)), userId],
  );
  return db.getRowsModified() > 0 ? true : undefined;
}

// The user IDs of everyone active in the month. Point records and stream sessions show it too,
// so a month from before activity was recorded can still be drawn.
// @spec LB-112
export function activeViewers(
  db: Database,
  records: PointRecord[],
  month: Month,
): Set<string> {
  const key = monthKey(month);
  const active = new Set(
    inMonth(records, month)
      .filter(({ data }) => EVIDENCE_TYPES.has(data.type))
      .map(({ userId }) => userId),
  );
  const rows = (sql: string, values: string[] = []) =>
    db.exec(sql, values)[0]?.values ?? [];
  for (const [userId] of rows(
    "SELECT user_id FROM viewer_activity WHERE month = ?",
    [key],
  )) {
    active.add(userId as string);
  }
  for (const [userId, at] of rows(
    "SELECT user_id, last_counted_at FROM stream_chatters",
  )) {
    if (monthKey(monthOf(new Date(at as string))) === key) {
      active.add(userId as string);
    }
  }
  return active;
}
