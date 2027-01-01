// What a question is worth, and what a quick answer earns.
export const POINTS_PER_STAR = 1000;
const FULL_FOR_MS = 60 * 1000;

// @spec QZ-022
export function worth(
  stars: number,
  overrides: Record<string, number>,
): number {
  return overrides[stars] ?? stars * POINTS_PER_STAR;
}

// All of it in the first minute, then a straight line down to half of it at the end of the round.
// @spec QZ-023
export function speedScaled(
  points: number,
  elapsedMs: number,
  roundMs: number,
): number {
  const full = Math.min(FULL_FOR_MS, roundMs);
  if (elapsedMs <= full) {
    return points;
  }
  const used =
    roundMs > full ? Math.min(1, (elapsedMs - full) / (roundMs - full)) : 1;
  return Math.round(points * (1 - 0.5 * used));
}

// In a one-guess round: all of it for a guess at the instant the question was posted, then a
// straight line down to half of it at the end of the guess window.
// @spec QZ-078
export function guessScaled(
  points: number,
  elapsedMs: number,
  windowMs: number,
): number {
  const used =
    windowMs > 0 ? Math.min(1, Math.max(0, elapsedMs / windowMs)) : 1;
  return Math.round(points * (1 - 0.5 * used));
}
