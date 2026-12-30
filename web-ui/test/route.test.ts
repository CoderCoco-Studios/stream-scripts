import { describe, expect, it } from "vitest";
import { BASE, pathOf, sectionOf } from "../src/route";

// @spec WUI-022
describe("which section an address names", () => {
  it.each([
    [`${BASE}/`, "standings"],
    [BASE, "standings"],
    [`${BASE}/quiz`, "quiz"],
    [`${BASE}/quiz/`, "quiz"],
    [`${BASE}/practice`, "practice"],
    [`${BASE}/practice/`, "practice"],
    [`${BASE}/settings`, "settings"],
    [`${BASE}/settings/`, "settings"],
  ])("WUI-022: %s opens %s", (path, section) => {
    expect(sectionOf(path)).toBe(section);
  });

  it.each([
    `${BASE}/nowhere`,
    `${BASE}/quiz/extra`,
    `${BASE}/Quiz`,
    "/",
    "/integrations/quiz",
    "/integrations/leaderboard/",
  ])("WUI-022: opens Standings for %s", (path) => {
    expect(sectionOf(path)).toBe("standings");
  });

  it("WUI-022: gives each section the path that opens it again", () => {
    for (const section of [
      "standings",
      "quiz",
      "practice",
      "settings",
    ] as const) {
      expect(sectionOf(pathOf(section))).toBe(section);
    }
    expect(pathOf("standings")).toBe(`${BASE}/`);
    expect(pathOf("quiz")).toBe(`${BASE}/quiz`);
    expect(pathOf("settings")).toBe(`${BASE}/settings`);
  });
});
