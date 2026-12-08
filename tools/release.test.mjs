import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// These check how the workflows are wired. Only a real tag push exercises them end to end.
const read = (name) => readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const release = read("release.yml");
const ci = read("ci.yml");

describe("release", () => {
  // @spec REL-001
  it("REL-001: CI tests on Linux and Windows", () => {
    expect(ci).toContain("os: [ubuntu-latest, windows-latest]");
    expect(ci).toContain("pull_request:");
    expect(ci).toContain("npm test");
  });

  // @spec REL-002
  it("REL-002: packages the scripts, installer and version", () => {
    expect(release).toContain("cp firebot/countdown/dist/*.js installer/install.ps1 package/");
    expect(release).toContain('echo "$GITHUB_REF_NAME" > package/VERSION');
  });

  // @spec REL-003
  it("REL-003: publishes the zip and install.cmd", () => {
    expect(release).toContain('gh release create "$GITHUB_REF_NAME" stream-scripts.zip installer/install.cmd');
  });

  // @spec REL-004
  it("REL-004: publishing waits for the CI jobs", () => {
    expect(ci).toContain("workflow_call:");
    expect(release).toContain("uses: ./.github/workflows/ci.yml");
    expect(release).toContain("needs: verify");
  });

  // @spec REL-005
  it("REL-005: refuses a tag that is not on main before publishing", () => {
    const guard = release.indexOf('git merge-base --is-ancestor "$GITHUB_SHA" origin/main');
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(release.indexOf("gh release create"));
    expect(release).toContain("fetch-depth: 0");
  });
});
