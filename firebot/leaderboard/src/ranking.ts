import type { PointRecord } from "./store";

export interface Standing {
  name: string;
  score: number;
}

export interface RankedViewer extends Standing {
  userId: string;
}

const SHOWN = 5;

interface Viewer extends RankedViewer {
  places: [number, number, number]; // firsts, seconds, thirds
  latest: number; // time of the record the name came from
}

function compareNames(a: string, b: string): number {
  const left = a.toLowerCase();
  const right = b.toLowerCase();
  return left < right ? -1 : left > right ? 1 : 0;
}

// Every viewer in the records, best first.
// @spec LB-008, LB-009
export function rankAll(records: PointRecord[]): RankedViewer[] {
  const viewers = new Map<string, Viewer>();
  for (const { userId, user, at, points, data } of records) {
    let viewer = viewers.get(userId);
    if (!viewer) {
      viewer = { userId, name: user, score: 0, places: [0, 0, 0], latest: -Infinity };
      viewers.set(userId, viewer);
    }
    viewer.score += points;
    if (data.type === "placement") {
      viewer.places[(data.place as number) - 1] += 1;
    }
    const time = Date.parse(at);
    if (time >= viewer.latest) {
      viewer.name = user;
      viewer.latest = time;
    }
  }

  return [...viewers.values()]
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.places[0] - a.places[0] ||
        b.places[1] - a.places[1] ||
        b.places[2] - a.places[2] ||
        compareNames(a.name, b.name),
    )
    .map(({ userId, name, score }) => ({ userId, name, score }));
}

// The leaderboard as shown.
// @spec LB-010
export function rank(records: PointRecord[]): Standing[] {
  return rankAll(records)
    .slice(0, SHOWN)
    .map(({ name, score }) => ({ name, score }));
}
