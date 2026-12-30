import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../src/theme.css", import.meta.url), "utf8");

// @spec WUI-032
describe("cursors", () => {
  it("WUI-032: pressable buttons and tabs show a pointer, disabled ones not-allowed", () => {
    const rule = (cursor: string) =>
      css.match(new RegExp(`([^{}]*)\\{\\s*cursor: ${cursor}`))?.[1] ?? "";
    expect(rule("pointer")).toContain("button:not(:disabled)");
    expect(rule("pointer")).toContain('[role="tab"]:not(');
    expect(rule("not-allowed")).toContain("button:disabled");
    expect(rule("not-allowed")).toContain('[role="tab"]:disabled');
  });
});
