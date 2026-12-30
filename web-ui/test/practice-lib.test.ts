import { describe, expect, it } from "vitest";
import {
  actionBody,
  clockText,
  MINUTE_CHOICES,
  resultText,
} from "../src/practice-lib";

// @spec PRC-037
describe("the Practice section's helpers", () => {
  it("PRC-037: offers the minutes the service accepts", () => {
    expect([...MINUTE_CHOICES]).toEqual([1, 5, 10, 40]);
  });

  it("PRC-037: builds the form for an action and leaves out what is not given", () => {
    const body = actionBody("chat", {
      viewer: "practice_amy",
      text: "hi there",
      extra: undefined,
    });
    expect(body.get("action")).toBe("chat");
    expect(body.get("viewer")).toBe("practice_amy");
    expect(body.get("text")).toBe("hi there");
    expect(body.has("extra")).toBe(false);
    expect(actionBody("advance", { minutes: 5 }).get("minutes")).toBe("5");
  });

  it("PRC-037: reads the pretend time as hours and minutes", () => {
    expect(clockText(Date.parse("2030-03-01T18:40:00Z"), "en-GB")).toMatch(
      /^\d\d:\d\d$/,
    );
  });

  it("PRC-037: says what an action did, or why it was refused", () => {
    expect(resultText(undefined)).toBeUndefined();
    expect(resultText({ ok: false, error: "Start the stream first." })).toBe(
      "Start the stream first.",
    );
    expect(resultText({ ok: true, points: 500, place: 1 })).toBe(
      "Place 1: 500 points.",
    );
    expect(resultText({ ok: true, points: 40 })).toBe("40 points awarded.");
    expect(resultText({ ok: true, points: 0 })).toBe("Done.");
  });
});
