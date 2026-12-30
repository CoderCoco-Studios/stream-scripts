// Answer matching and hints.

export interface Answerable {
  answer: string;
  extra: string[];
  quote: boolean;
}

// Capitals, accents and punctuation never matter. Outside a quote, so does a leading article.
export function normalise(text: string, quote: boolean): string {
  const plain = text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  return quote ? plain : plain.replace(/^(the|a|an)\s+/, "");
}

function distance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) {
      row[j] = Math.min(
        previous[j] + 1,
        row[j - 1] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    previous = row;
  }
  return previous[b.length];
}

// How many slips an answer forgives: none for a number, a short answer or a quote.
function slips(answer: string, quote: boolean): number {
  if (quote || /\d/.test(answer)) {
    return 0;
  }
  const letters = answer.replace(/\s/g, "").length;
  if (letters <= 4) {
    return 0;
  }
  return letters >= 9 ? 2 : 1;
}

// @spec QZ-016, QZ-017, QZ-019
export function isCorrect(
  message: string,
  { answer, extra, quote }: Answerable,
): boolean {
  const said = normalise(message, quote);
  if (!said) {
    return false;
  }
  return [answer, ...extra].some((accepted) => {
    const wanted = normalise(accepted, quote);
    return (
      !!wanted &&
      (said === wanted || distance(said, wanted) <= slips(wanted, quote))
    );
  });
}

// The order the letters of an answer are revealed in.
export function shuffledOrder(answer: string, random: () => number): number[] {
  const order = [...answer].flatMap((character, index) =>
    /[\p{L}\p{N}]/u.test(character) ? [index] : [],
  );
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

// The answer with `level` of `levels` of its letters shown, never all of them. Spaces and
// punctuation are always shown; words are told apart by a slash.
// @spec QZ-012, QZ-013
export function letterHint(
  answer: string,
  order: number[],
  level: number,
  levels: number,
): string {
  const revealed = new Set(
    order.slice(
      0,
      Math.min(order.length - 1, Math.ceil((order.length * level) / levels)),
    ),
  );
  return [...answer]
    .map((character, index) => {
      if (character === " ") {
        return "/";
      }
      if (!/[\p{L}\p{N}]/u.test(character)) {
        return character;
      }
      return revealed.has(index) ? character : "_";
    })
    .join(" ");
}
