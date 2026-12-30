// LurkBaits catches, as the game's default chat message words them:
// "@Name you caught a common Salmon weighing 10.8kg worth 11 gold! You now have 68 gold"
import type { Award } from "./support";

const POINTS_PER_GOLD = 10;
const MAX_CATCH_POINTS = 1000;

const CATCH =
  /^\s*@(\S+) you caught an? (\S+) (.+?) weighing (\d[\d,]*(?:\.\d+)?) ?kg worth (\d[\d,]*) gold\b/i;

export interface Catch {
  name: string; // the viewer's display name
  award: Award;
}

const number = (text: string) => Number(text.replace(/,/g, ""));

// Undefined when the message announces no catch, or one worth nothing.
// @spec LB-102, LB-103, LB-108
export function parseCatch(message: unknown): Catch | undefined {
  const found = typeof message === "string" ? CATCH.exec(message) : null;
  if (!found) {
    return undefined;
  }
  const [, name, rarity, fish, weight, worth] = found;
  const gold = number(worth);
  if (!(gold > 0)) {
    return undefined;
  }
  return {
    name,
    award: {
      points: Math.min(gold * POINTS_PER_GOLD, MAX_CATCH_POINTS),
      data: {
        type: "fishing",
        rarity,
        fish,
        weight: number(weight),
        gold,
      },
    },
  };
}
