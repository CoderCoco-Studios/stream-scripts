// Which question comes next.
import { normalise } from "./text";

export interface Question {
  id: string;
  question: string;
  answer: string;
  extra: string[];
  hints: string[];
  category: string;
  stars: number;
  quote: boolean;
  source: "own" | "service";
  lastAsked?: string; // ISO 8601; own questions only
  choices?: string[]; // answers the trivia service offers, shown to viewers
}

export interface Wanted {
  stars?: number;
  category?: string;
}

const same = (a: string, b: string) =>
  normalise(a, true) === normalise(b, true);

// The own question asked longest ago, or never, among those that fit and were not asked this stream.
// @spec QZ-028, QZ-029
export function pickOwn(
  own: Question[],
  wanted: Wanted,
  askedThisStream: Set<string>,
): Question | undefined {
  const fits = own.filter(
    (question) =>
      !askedThisStream.has(question.id) &&
      (wanted.stars === undefined || question.stars === wanted.stars) &&
      (wanted.category === undefined ||
        same(question.category, wanted.category)),
  );
  return fits.sort((a, b) =>
    (a.lastAsked ?? "").localeCompare(b.lastAsked ?? ""),
  )[0];
}

// The streamer's own questions are `weight` times as likely, when both sources have a question.
// @spec QZ-027
export function chooseSource(options: {
  own: boolean;
  service: boolean;
  weight: number;
  random: () => number;
}): "own" | "service" | undefined {
  const { own, service, weight, random } = options;
  if (own && service) {
    return random() * (weight + 1) < weight ? "own" : "service";
  }
  return own ? "own" : service ? "service" : undefined;
}

// The star level nearest `stars` among `available`; the lower one when two are as near.
// @spec QZ-035
export function nearestStars(
  stars: number,
  available: number[],
): number | undefined {
  return [...available].sort(
    (a, b) => Math.abs(a - stars) - Math.abs(b - stars) || a - b,
  )[0];
}

// The known category a viewer's text names, or undefined.
// @spec QZ-033, QZ-034
export function matchCategory(
  typed: string,
  known: string[],
): string | undefined {
  const wanted = normalise(typed, true);
  if (!wanted) {
    return undefined;
  }
  const names = known.map((name) => ({ name, text: normalise(name, true) }));
  const exact = names.find(({ text }) => text === wanted);
  if (exact) {
    return exact.name;
  }
  if (wanted.length < 3) {
    return undefined;
  }
  return names.find(
    ({ text }) =>
      text.split(" ").some((word) => word === wanted) || text.includes(wanted),
  )?.name;
}

// Questions that only make sense next to their options, such as "Which of the
// following is NOT a real element?". The options are posted with these.
const NEEDS_CHOICES = new RegExp(
  [
    String.raw`\b(of|from|in|among) (the|these|those) (following|below|listed|options|choices|answers)\b`,
    String.raw`\b(of|from|among) (these|those)\b`,
    String.raw`\bwhich (one )?of (these|those|them|the below)\b`,
    String.raw`\b(these|those|following|listed|below) (options|choices|answers)\b`,
    String.raw`\b(options|choices|answers) (below|above|listed)\b`,
    String.raw`\bnone of the above\b`,
    String.raw`\ball of the above\b`,
  ].join("|"),
  "i",
);

// A capitalised NOT or EXCEPT asks for the odd one out of the options. The
// check is case-sensitive so an ordinary "not" does not trigger it.
const ODD_ONE_OUT = /\b(NOT|EXCEPT)\b/;

export const dependsOnChoices = (question: string): boolean => {
  return NEEDS_CHOICES.test(question) || ODD_ONE_OUT.test(question);
};
