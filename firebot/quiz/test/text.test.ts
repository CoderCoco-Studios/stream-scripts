// Answer matching and hints.
import { describe, expect, it } from "vitest";
import { isCorrect, letterHint, normalise, shuffledOrder } from "../src/text";

describe("answers", () => {
  // @spec QZ-016
  it("ignores capitals, punctuation, a leading article and extra spaces", () => {
    expect(normalise("  The   Beatles! ", false)).toBe("beatles");
    expect(
      isCorrect("the beatles", { answer: "Beatles", extra: [], quote: false }),
    ).toBe(true);
    expect(
      isCorrect("A. Lincoln", {
        answer: "The Lincoln",
        extra: [],
        quote: false,
      }),
    ).toBe(true);
  });

  // @spec QZ-016
  it("accepts an extra accepted answer", () => {
    expect(
      isCorrect("honest abe", {
        answer: "Abraham Lincoln",
        extra: ["Honest Abe"],
        quote: false,
      }),
    ).toBe(true);
  });

  // @spec QZ-016, QZ-019
  it("accepts a small slip in a long answer only", () => {
    expect(
      isCorrect("beetles", { answer: "Beatles", extra: [], quote: false }),
    ).toBe(true);
    expect(isCorrect("mars", { answer: "Mark", extra: [], quote: false })).toBe(
      false,
    );
    expect(isCorrect("rom", { answer: "Rome", extra: [], quote: false })).toBe(
      false,
    );
    expect(isCorrect("1969", { answer: "1968", extra: [], quote: false })).toBe(
      false,
    );
    expect(isCorrect("1968", { answer: "1968", extra: [], quote: false })).toBe(
      true,
    );
  });

  // @spec QZ-017
  it("needs exact spelling for a quote, but not capitals or punctuation", () => {
    const quote = {
      answer: "Houston, we have a problem",
      extra: [],
      quote: true,
    };
    expect(isCorrect("houston we have a problem!", quote)).toBe(true);
    expect(isCorrect("houston we have a problm", quote)).toBe(false);
    expect(isCorrect("we have a problem", quote)).toBe(false);
    expect(normalise("The Force", true)).toBe("the force");
  });
});

describe("letter hints", () => {
  // @spec QZ-012
  it("reveals more letters each time and always shows spaces and punctuation", () => {
    const order = shuffledOrder("Mars rover", () => 0);
    const first = letterHint("Mars rover", order, 1, 5);
    const later = letterHint("Mars rover", order, 4, 5);
    const shown = (hint: string) => (hint.match(/[A-Za-z]/g) ?? []).length;
    expect(shown(later)).toBeGreaterThan(shown(first));
    expect(first).toContain("/");
  });

  // @spec QZ-013
  it("never reveals the whole answer", () => {
    const order = shuffledOrder("Hi", () => 0.3);
    expect(letterHint("Hi", order, 9, 5)).toContain("_");
    const one = shuffledOrder("A", () => 0.3);
    expect(letterHint("A", one, 9, 5)).toBe("_");
  });

  it("keeps punctuation visible", () => {
    const order = shuffledOrder("Dr. No", () => 0);
    expect(letterHint("Dr. No", order, 1, 5)).toContain(".");
  });
});
