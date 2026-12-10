// What each Twitch event is worth. Event IDs and data fields are Firebot 5.67.0's.

export interface Award {
  points: number;
  data: { type: string; [field: string]: unknown };
}

const SUB_POINTS = 500;
const GIFT_POINTS = 250; // per sub gifted
const POINTS_PER_100_BITS = 50;
const POINTS_PER_RAIDER = 20;
const MAX_RAID_POINTS = 2000;

// A missing or unusable number counts as none.
function count(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : 0;
}

function gift(subs: number): Award {
  return { points: GIFT_POINTS * subs, data: { type: "gift", count: subs } };
}

function awardFor(eventId: string | undefined, eventData: Record<string, unknown>): Award | undefined {
  switch (eventId) {
    case "sub":
      return { points: SUB_POINTS, data: { type: "sub", plan: eventData.subPlan, resub: eventData.isResub === true } };
    case "subs-gifted":
      return gift(1);
    case "community-subs-gifted":
      return gift(count(eventData.subCount));
    case "cheer":
    case "bits-powerup-message-effect":
    case "bits-powerup-celebration":
    case "bits-powerup-gigantified-emote": {
      const bits = count(eventData.bits);
      return { points: Math.floor(bits / 100) * POINTS_PER_100_BITS, data: { type: "bits", bits } };
    }
    case "raid": {
      const viewers = count(eventData.viewerCount);
      return { points: Math.min(viewers * POINTS_PER_RAIDER, MAX_RAID_POINTS), data: { type: "raid", viewers } };
    }
    default:
      return undefined;
  }
}

// Undefined when the event earns nothing. An anonymous event carries the streamer's name, so
// it is never awarded.
// @spec LB-020, LB-021, LB-022, LB-023, LB-024, LB-025
export function supportAward(eventId: string | undefined, eventData: Record<string, unknown>): Award | undefined {
  if (eventData.isAnonymous === true) return undefined;
  const award = awardFor(eventId, eventData);
  return award && award.points > 0 ? award : undefined;
}
