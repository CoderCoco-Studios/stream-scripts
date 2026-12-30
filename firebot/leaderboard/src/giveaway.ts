// The monthly giveaway: who can win, the draw, the saved results and what is announced.
import { randomInt } from "node:crypto";
import type { Database } from "sql.js";
import { formatDay, inMonth, monthKey, monthName, type Month } from "./month";
import { rankAll, type RankedViewer } from "./ranking";
import type { PointRecord } from "./store";

export interface Winner {
  userId: string;
  user: string;
  points: number;
}

export interface Winners {
  top: Winner[];
  random: Winner | null;
}

export interface SavedGiveaway {
  drawnAt: Date;
  winners: Winners;
}

const TOP_PLACES = ["1st", "2nd", "3rd"];
const PRACTICE = "🧪 Practice only, nothing saved.";
// Points earned by playing. A type not listed here cannot affect anyone's chance of a prize.
const PLAY_TYPES = new Set([
  "placement",
  "first-chat",
  "top-chatter",
  "lurk",
  "watch-streak",
  "fishing",
  "quiz",
]);

// Added beside `points` without a new user_version, like the session tables.
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS giveaways (
    month           TEXT NOT NULL,
    drawn_at        TEXT NOT NULL,
    support_counted INTEGER NOT NULL,
    winners         TEXT NOT NULL
  );
`;

// Everyone who can win, best first. `active` holds the IDs of those who chatted or redeemed in
// the month. `barred` is asked about each viewer under every name they have been recorded with.
// @spec LB-061, LB-062, LB-063
export function eligibleViewers(
  records: PointRecord[],
  month: Month,
  countSupport: boolean,
  active: Set<string>,
  barred: (userId: string, name: string) => boolean,
): RankedViewer[] {
  const excluded = new Set(
    records
      .filter(({ userId, user }) => barred(userId, user))
      .map(({ userId }) => userId),
  );
  const counted = inMonth(records, month).filter(
    ({ data }) => countSupport || PLAY_TYPES.has(data.type),
  );
  return rankAll(counted).filter(
    ({ userId, score }) =>
      score > 0 && active.has(userId) && !excluded.has(userId),
  );
}

const winner = ({ userId, name, score }: RankedViewer): Winner => ({
  userId,
  user: name,
  points: score,
});

// @spec LB-065, LB-066
export function drawWinners(eligible: RankedViewer[]): Winners {
  const rest = eligible.slice(TOP_PLACES.length);
  return {
    top: eligible.slice(0, TOP_PLACES.length).map(winner),
    random: rest.length ? winner(rest[randomInt(rest.length)]) : null,
  };
}

// The newest result for the month, if any.
export function savedGiveaway(
  db: Database,
  month: Month,
): SavedGiveaway | undefined {
  db.exec(SCHEMA);
  const statement = db.prepare(
    "SELECT drawn_at, winners FROM giveaways WHERE month = ? ORDER BY rowid DESC",
  );
  try {
    statement.bind([monthKey(month)]);
    if (!statement.step()) {
      return undefined;
    }
    const [drawnAt, winners] = statement.get();
    return {
      drawnAt: new Date(drawnAt as string),
      winners: JSON.parse(winners as string) as Winners,
    };
  } finally {
    statement.free();
  }
}

// @spec LB-068, LB-070
export function saveGiveaway(
  db: Database,
  month: Month,
  countSupport: boolean,
  winners: Winners,
  now: Date,
): true {
  db.exec(SCHEMA);
  db.run(
    "INSERT INTO giveaways (month, drawn_at, support_counted, winners) VALUES (?, ?, ?, ?)",
    [
      monthKey(month),
      now.toISOString(),
      countSupport ? 1 : 0,
      JSON.stringify(winners),
    ],
  );
  return true;
}

const title = (month: Month) => `${monthName(month)} ${month.year}`;

const places = (top: Winner[]) =>
  top.map(
    ({ user, points }, index) => `${TOP_PLACES[index]} ${user} (${points} pts)`,
  );

// @spec LB-067, LB-069
export function winnersMessage(
  month: Month,
  { top, random }: Winners,
  drawnAt?: Date,
): string {
  const drawn = drawnAt ? ` (drawn ${formatDay(drawnAt)})` : "";
  const parts = [
    ...places(top),
    ...(random ? [`Random draw: ${random.user}`] : []),
  ];
  return `🎉 ${title(month)} giveaway winners${drawn}! ${parts.join(" | ")}`;
}

// @spec LB-071
export function nobodyMessage(month: Month): string {
  return `No one is eligible for the ${title(month)} giveaway: winners need points and a chat message or channel point redemption that month`;
}

// @spec LB-064
export function notDrawnMessage(practice: boolean): string {
  const message =
    "The giveaway draw did not happen: Twitch could not look up the excluded usernames or the fishing bot account. Check their spelling and try again.";
  return practice ? `${PRACTICE} ${message}` : message;
}

// @spec LB-135
export function botsNotCheckedMessage(practice: boolean): string {
  const message =
    "The giveaway draw did not happen: Firebot could not check which viewers are known bots. Try again in a moment.";
  return practice ? `${PRACTICE} ${message}` : message;
}

// Names no random winner, so nobody is told they won something that was not saved.
// @spec LB-073
export function practiceMessage(
  month: Month,
  eligible: RankedViewer[],
): string {
  if (eligible.length === 0) {
    return `${PRACTICE} ${nobodyMessage(month)}`;
  }
  const others = eligible.length - TOP_PLACES.length;
  const parts = places(eligible.slice(0, TOP_PLACES.length).map(winner));
  if (others > 0) {
    parts.push(`Random draw: 1 of ${others} other viewers`);
  }
  return `${PRACTICE} ${title(month)} giveaway: ${parts.join(" | ")}`;
}
