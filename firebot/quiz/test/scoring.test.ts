import { describe, expect, it } from "vitest";
import { guessScaled, speedScaled, worth } from "../src/scoring";

describe("points", () => {
  // @spec QZ-022
  it("is 1,000 for each star, for any number of stars, unless set otherwise", () => {
    expect(worth(1, {})).toBe(1000);
    expect(worth(6, {})).toBe(6000);
    expect(worth(3, { 3: 2500 })).toBe(2500);
    expect(worth(4, { 3: 2500 })).toBe(4000);
  });

  // @spec QZ-023
  it("is all of it in the first minute, falling in a line to half at the end", () => {
    const round = 5 * 60 * 1000;
    expect(speedScaled(3000, 10_000, round)).toBe(3000);
    expect(speedScaled(3000, 60_000, round)).toBe(3000);
    expect(speedScaled(3000, 180_000, round)).toBe(2250);
    expect(speedScaled(3000, round, round)).toBe(1500);
    expect(speedScaled(1001, round, round)).toBe(501);
    expect(speedScaled(3000, 99 * round, round)).toBe(1500);
  });

  it("copes with a round no longer than a minute", () => {
    expect(speedScaled(1000, 30_000, 30_000)).toBe(1000);
  });
});

describe("points in a one-guess round", () => {
  // @spec QZ-078
  it("is all of it at the start, falling in a line to half at the end of the window", () => {
    const window = 30_000;
    expect(guessScaled(3000, 0, window)).toBe(3000);
    expect(guessScaled(3000, 15_000, window)).toBe(2250);
    expect(guessScaled(3000, window, window)).toBe(1500);
    expect(guessScaled(1001, window, window)).toBe(501);
    expect(guessScaled(3000, 99 * window, window)).toBe(1500);
    expect(guessScaled(3000, -5, window)).toBe(3000);
  });
});
