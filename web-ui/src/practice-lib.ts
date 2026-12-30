// What the Practice section works out without the page: the request for an action, the clock as the
// streamer reads it, and a line saying what an action did.
// @spec PRC-037
import type { PracticeResult } from "./api";

export const MINUTE_CHOICES = [1, 5, 10, 40] as const;

// The form the `practice` route takes for an action.
export function actionBody(
  action: string,
  fields: Record<string, string | number | undefined> = {},
): URLSearchParams {
  const body = new URLSearchParams({ action });
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined) {
      body.set(key, String(value));
    }
  }
  return body;
}

// The pretend time of day, as the streamer's computer shows it.
export function clockText(time: number, locale?: string): string {
  return new Date(time).toLocaleTimeString(locale, {
    hour: "2-digit",
    minute: "2-digit",
  });
}

// One line for what an action did.
export function resultText(
  result: PracticeResult | undefined,
): string | undefined {
  if (!result) {
    return undefined;
  }
  if (!result.ok) {
    return result.error;
  }
  if (result.place !== undefined) {
    return `Place ${result.place}: ${result.points} points.`;
  }
  return result.points > 0 ? `${result.points} points awarded.` : "Done.";
}
