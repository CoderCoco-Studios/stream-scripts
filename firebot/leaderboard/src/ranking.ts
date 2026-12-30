import type { Database } from "sql.js";
import { KNOWN_BOTS_SCHEMA, type PointRecord } from "./store";

export interface Standing {
  name: string;
  score: number;
}

export interface RankedViewer extends Standing {
  userId: string;
}

const SHOWN = 5;

export interface PlacedViewer extends RankedViewer {
  places: [number, number, number]; // firsts, seconds, thirds
}

interface Viewer extends PlacedViewer {
  latest: number; // time of the record the name came from
}

function compareNames(a: string, b: string): number {
  const left = a.toLowerCase();
  const right = b.toLowerCase();
  return left < right ? -1 : left > right ? 1 : 0;
}

function sorted(viewers: Viewer[]): Viewer[] {
  return viewers.sort(
    (a, b) =>
      b.score - a.score ||
      b.places[0] - a.places[0] ||
      b.places[1] - a.places[1] ||
      b.places[2] - a.places[2] ||
      compareNames(a.name, b.name),
  );
}

function bestFirst(viewers: Viewer[]): RankedViewer[] {
  return sorted(viewers).map(({ userId, name, score }) => ({
    userId,
    name,
    score,
  }));
}

// Every viewer in the records, best first.
// @spec LB-008, LB-009
export function rankAll(records: PointRecord[]): RankedViewer[] {
  const viewers = new Map<string, Viewer>();
  for (const { userId, user, at, points, data } of records) {
    let viewer = viewers.get(userId);
    if (!viewer) {
      viewer = {
        userId,
        name: user,
        score: 0,
        places: [0, 0, 0],
        latest: -Infinity,
      };
      viewers.set(userId, viewer);
    }
    viewer.score += points;
    if (data.type === "placement") {
      if ((data.place as number) <= 3) {
        viewer.places[(data.place as number) - 1] += 1;
      }
    }
    const time = Date.parse(at);
    if (time >= viewer.latest) {
      viewer.name = user;
      viewer.latest = time;
    }
  }

  return bestFirst([...viewers.values()]);
}

const placements = (place: number) =>
  `sum(CASE WHEN type = 'placement' THEN json_extract(data, '$.place') = ${place} ELSE 0 END)`;

// The leaderboard as shown, added up by the database so that no record has to be read out of it.
// `between` limits it to records from the first instant up to, not including, the second. Times
// are compared as instants, since text in different ISO 8601 forms does not sort by time. With
// one max() in the query, SQLite takes `user` from the row that has it: the viewer's latest name.
// @spec LB-008, LB-009, LB-010, LB-055
export function standings(
  db: Database,
  between?: [number, number],
): Standing[] {
  return rankedViewers(db, between)
    .slice(0, SHOWN)
    .map(({ name, score }) => ({ name, score }));
}

// Every viewer with records in the span (or ever), best first, with their placements.
// @spec LB-008, LB-009, LB-010, LBS-043
export function rankedViewers(
  db: Database,
  between?: [number, number],
): PlacedViewer[] {
  // Registered each time, as saving the database forgets it.
  db.create_function("instant", (at: string) => Date.parse(at));
  db.exec(KNOWN_BOTS_SCHEMA);
  const rows =
    db.exec(
      `SELECT user_id, user, max(instant(at)), sum(points), ${placements(1)}, ${placements(2)}, ${placements(3)}
       FROM points WHERE user_id NOT IN (SELECT user_id FROM known_bots) ${between ? "AND instant(at) >= ? AND instant(at) < ?" : ""} GROUP BY user_id`,
      between,
    )[0]?.values ?? [];
  const viewers = rows.map(
    ([userId, user, latest, score, first, second, third]) => ({
      userId: userId as string,
      name: user as string,
      score: score as number,
      places: [first, second, third] as Viewer["places"],
      latest: latest as number,
    }),
  );
  return sorted(viewers).map(({ userId, name, score, places }) => ({
    userId,
    name,
    score,
    places,
  }));
}
