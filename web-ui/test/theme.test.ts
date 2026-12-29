import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../src/theme.css", import.meta.url), "utf8");

// @spec WUI-032
describe("cursors", () => {
  it("WUI-032: pressable buttons and tabs show a pointer, disabled ones not-allowed", () => {
    expect(css).toMatch(/button:not\(:disabled\)[^{]*\{\s*cursor: pointer/);
    expect(css).toMatch(/\[role="tab"\]/);
    expect(css).toMatch(/button:disabled[^{]*\{\s*cursor: not-allowed/);
  });
});
