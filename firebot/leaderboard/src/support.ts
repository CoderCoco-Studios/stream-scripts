// What each Twitch event is worth: support for the channel, and watch streaks. Event IDs and data fields are Firebot 5.67.0's.

export interface Award {
  points: number;
  data: { type: string; [field: string]: unknown };
}

const SUB_POINTS = 500;
const GIFT_POINTS = 250; // per sub gifted
const POINTS_PER_100_BITS = 50;
const POINTS_PER_RAIDER = 20;
const MAX_RAID_POINTS = 2000;
const POINTS_PER_STREAK_STEP = 100; // per stream watched, or per month subscribed
const MAX_STREAK_POINTS = 1000;

// A missing or unusable number counts as none.
function count(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : 0;
}

function gift(subs: number): Award {
  return { points: GIFT_POINTS * subs, data: { type: "gift", count: subs } };
}

const streakPoints = (length: number) =>
  Math.min(length * POINTS_PER_STREAK_STEP, MAX_STREAK_POINTS);

// Firebot's `streak` is the months in a row when the viewer shares them and empty when not. It is
// also 1 on a first sub, which is not a streak.
// @spec LB-020, LB-100
function sub({ subPlan, isResub, streak }: Record<string, unknown>): Award[] {
  const resub = isResub === true;
  const months = resub ? count(streak) : 0;
  return [
    { points: SUB_POINTS, data: { type: "sub", plan: subPlan, resub } },
    { points: streakPoints(months), data: { type: "sub-streak", months } },
  ];
}

function awardsFor(
  eventId: string | undefined,
  eventData: Record<string, unknown>,
): Award[] {
  switch (eventId) {
    case "sub":
      return sub(eventData);
    case "subs-gifted":
      return [gift(1)];
    case "community-subs-gifted":
      return [gift(count(eventData.subCount))];
    case "cheer":
    case "bits-powerup-message-effect":
    case "bits-powerup-celebration":
    case "bits-powerup-gigantified-emote": {
      const bits = count(eventData.bits);
      return [
        {
          points: Math.floor(bits / 100) * POINTS_PER_100_BITS,
          data: { type: "bits", bits },
        },
      ];
    }
    case "raid": {
      const viewers = count(eventData.viewerCount);
      return [
        {
          points: Math.min(viewers * POINTS_PER_RAIDER, MAX_RAID_POINTS),
          data: { type: "raid", viewers },
        },
      ];
    }
    // @spec LB-099
    case "watch-streak": {
      const streak = count(eventData.streakCount);
      return [
        {
          points: streakPoints(streak),
          data: { type: "watch-streak", streak },
        },
      ];
    }
    default:
      return [];
  }
}

// Empty when the event earns nothing. An anonymous event carries the streamer's name, so it is
// never awarded.
// @spec LB-020, LB-021, LB-022, LB-023, LB-024, LB-025
export function eventAwards(
  eventId: string | undefined,
  eventData: Record<string, unknown>,
): Award[] {
  if (eventData.isAnonymous === true) {
    return [];
  }
  return awardsFor(eventId, eventData).filter((award) => award.points > 0);
}
