import { describe, expect, it } from "vitest";
import {
  chooseSource,
  dependsOnChoices,
  matchCategory,
  nearestStars,
  pickOwn,
  type Question,
} from "../src/choose";

const q = (
  id: string,
  stars: number,
  category: string,
  lastAsked?: string,
): Question => ({
  id,
  question: id,
  answer: id,
  extra: [],
  hints: [],
  category,
  stars,
  quote: false,
  source: "own",
  lastAsked,
});

describe("choosing", () => {
  // @spec QZ-028
  it("takes the own question asked longest ago, or never asked, within a group", () => {
    const own = [
      q("a", 1, "Music", "2026-01-02"),
      q("b", 1, "Music", "2026-01-01"),
      q("c", 1, "Music"),
      q("d", 2, "Music"),
    ];
    expect(pickOwn(own, { stars: 1, category: "music" }, new Set())?.id).toBe(
      "c",
    );
    expect(
      pickOwn(own.slice(0, 2), { stars: 1, category: "Music" }, new Set())?.id,
    ).toBe("b");
  });

  // @spec QZ-029
  it("skips what was asked this stream", () => {
    const own = [q("a", 1, "Music"), q("b", 1, "Music", "2026-01-01")];
    expect(pickOwn(own, {}, new Set(["a"]))?.id).toBe("b");
    expect(pickOwn(own, {}, new Set(["a", "b"]))).toBeUndefined();
  });

  // @spec QZ-027
  it("weights the own questions, counting only sources that have a question", () => {
    expect(
      chooseSource({
        own: true,
        service: true,
        weight: 3,
        random: () => 0.74,
      }),
    ).toBe("own");
    expect(
      chooseSource({
        own: true,
        service: true,
        weight: 3,
        random: () => 0.76,
      }),
    ).toBe("service");
    expect(
      chooseSource({
        own: false,
        service: true,
        weight: 3,
        random: () => 0,
      }),
    ).toBe("service");
    expect(
      chooseSource({
        own: true,
        service: false,
        weight: 3,
        random: () => 0.99,
      }),
    ).toBe("own");
    expect(
      chooseSource({
        own: false,
        service: false,
        weight: 3,
        random: () => 0,
      }),
    ).toBeUndefined();
  });

  // @spec QZ-035
  it("finds the nearest star level that has a question, lower on a tie", () => {
    expect(nearestStars(4, [1, 2, 6])).toBe(2);
    expect(nearestStars(3, [2, 4])).toBe(2);
    expect(nearestStars(5, [5])).toBe(5);
    expect(nearestStars(2, [])).toBeUndefined();
  });

  // @spec QZ-033, QZ-034
  it("recognises a category by what the viewer typed", () => {
    const known = ["Music", "Science: Computers", "Video Games"];
    expect(matchCategory("music", known)).toBe("Music");
    expect(matchCategory(" VIDEO games! ", known)).toBe("Video Games");
    expect(matchCategory("computers", known)).toBe("Science: Computers");
    expect(matchCategory("cooking", known)).toBeUndefined();
    expect(matchCategory("", known)).toBeUndefined();
  });
});

// @spec QZ-061
describe("dependsOnChoices", () => {
  it.each([
    "Which of the following is NOT a real element?",
    "Of these elements, which has the highest atomic number?",
    "Which element is NOT a noble gas?",
  ])("needs the options: %s", (question) => {
    expect(dependsOnChoices(question)).toBe(true);
  });

  it.each([
    "What does the following expression evaluate to: 2 + 2?",
    "What is not a fruit?",
    "Who painted the Mona Lisa?",
  ])("reads fine alone: %s", (question) => {
    expect(dependsOnChoices(question)).toBe(false);
  });
});
