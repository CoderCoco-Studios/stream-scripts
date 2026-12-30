import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextVersion, releaseNotes } from "./release.mjs";

// Version and notes logic is tested directly. The workflow checks only cover wiring;
// a real run is the only end-to-end test.
const read = (path) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(
    /\r\n/g,
    "\n",
  );
const release = read(".github/workflows/release.yml");
const ci = read(".github/workflows/ci.yml");
const job = (name) =>
  release
    .split(/\n(?=  [a-z]+:\n)/)
    .find((block) => block.startsWith(`  ${name}:\n`));

describe("release version", () => {
  let repo;
  const git = (...args) =>
    execFileSync("git", args, { cwd: repo, encoding: "utf8" });
  const commit = () =>
    git(
      "-c",
      "user.email=t@example.com",
      "-c",
      "user.name=t",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "-qm",
      "feat: x",
      "--allow-empty",
    );

  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), "release-"));
    git("init", "-q");
    commit();
  });
  afterEach(() => rmSync(repo, { recursive: true, force: true }));

  // @spec REL-007
  it("REL-007: the first release is v0.1.0 whatever bump is chosen", () => {
    const cliff = vi.fn();
    expect(nextVersion(repo, "major", cliff)).toBe("v0.1.0");
    expect(cliff).not.toHaveBeenCalled();
  });

  // @spec REL-006
  it("REL-006: later versions come from git-cliff, honouring the chosen bump", () => {
    git("tag", "v0.1.0");
    commit();
    const cliff = vi.fn(() => "v0.2.0\n");
    expect(nextVersion(repo, "auto", cliff)).toBe("v0.2.0");
    expect(cliff).toHaveBeenLastCalledWith(repo, []);
    nextVersion(repo, "minor", cliff);
    expect(cliff).toHaveBeenLastCalledWith(repo, ["--bump", "minor"]);
  });

  // @spec REL-008
  it("REL-008: fails when there is nothing new to release", () => {
    git("tag", "v0.1.0");
    expect(() => nextVersion(repo, "auto", () => "v0.1.0")).toThrow(
      "nothing to release",
    );
  });
});

describe("release notes", () => {
  // @spec REL-009
  it("REL-009: puts the summary above the collapsed full changelog", () => {
    expect(releaseNotes("\n\n### Features\n\n- A\n\n", "New things.\n")).toBe(
      "New things.\n\n<details>\n<summary>Full changelog</summary>\n\n### Features\n\n- A\n</details>\n",
    );
  });

  // @spec REL-010
  it("REL-010: uses a placeholder when there is no summary", () => {
    for (const summary of [undefined, "  \n"]) {
      expect(releaseNotes("- A", summary)).toMatch(
        /^_AI summary unavailable\._\n\n<details>/,
      );
    }
  });
});

describe("release workflow", () => {
  // Every script folder is checked and built by one loop, so none has to be named.
  const buildsEveryScript = (workflow) => {
    expect(workflow).toMatch(
      /for dir in firebot\/\*\/; do\s+\(\s+cd "\$dir"\s+npm ci\s+npm run typecheck\s+npm run build\s+\)\s+done/,
    );
    expect(workflow).not.toContain("firebot/countdown");
  };

  // @spec REL-001
  it("REL-001: CI builds every script and tests on Linux and Windows", () => {
    expect(ci).toContain("os: [ubuntu-latest, windows-latest]");
    expect(ci).toContain("pull_request:");
    expect(ci).toContain("npm test");
    // Windows runners default to PowerShell.
    expect(ci).toContain("shell: bash");
    buildsEveryScript(ci);
  });

  // @spec REL-012
  it("REL-012: runs only when started by hand", () => {
    expect(release).toContain("workflow_dispatch:");
    expect(release).toContain("options: [auto, major, minor, patch]");
    expect(release).not.toMatch(/\n  push:/);
  });

  // @spec REL-002
  it("REL-002: packages every script and setup file, the installer and version", () => {
    buildsEveryScript(job("publish"));
    expect(release).toContain(
      "cp firebot/*/dist/*.js firebot/*/*.firebotsetup installer/install.ps1 package/",
    );
    expect(release).toContain('echo "$TAG" > package/VERSION');
  });

  // @spec REL-013
  it("REL-013: builds every script with the tag, without its v, as STREAM_SCRIPTS_VERSION", () => {
    const publish = job("publish");
    expect(publish).toMatch(
      /- name: Build every script\n(?:.*\n)*?\s+run: \|\n\s+export STREAM_SCRIPTS_VERSION="\$\{TAG#v\}"/,
    );
  });

  // @spec REL-003
  it("REL-003: publishes and tags the verified commit with the zip, install.cmd and setup files", () => {
    expect(release).toContain(
      'gh release create "$TAG" stream-scripts.zip installer/install.cmd firebot/*/*.firebotsetup --target',
    );
    expect(release).toContain('--target "$GITHUB_SHA"');
  });

  // @spec REL-004
  it("REL-004: publishing waits for the CI jobs", () => {
    expect(ci).toContain("workflow_call:");
    expect(job("verify")).toContain("uses: ./.github/workflows/ci.yml");
    expect(job("publish")).toContain("needs: [verify, prepare, summarize]");
    expect(job("publish")).toContain("needs.verify.result == 'success'");
    expect(job("publish")).toContain("needs.prepare.result == 'success'");
  });

  // @spec REL-005
  it("REL-005: refuses a commit that is not on main", () => {
    expect(job("prepare")).toContain(
      'git merge-base --is-ancestor "$GITHUB_SHA" origin/main',
    );
    expect(job("prepare")).toContain("fetch-depth: 0");
  });

  // @spec REL-011
  it("REL-011: the summary step never holds a write token", () => {
    const summarize = job("summarize");
    expect(summarize).toContain("contents: read");
    expect(summarize).not.toContain(": write");
    // Without this the action trades an OIDC token for an app token that can write.
    expect(summarize).toContain("github_token: ${{ github.token }}");
    expect(summarize).toContain("persist-credentials: false");
    expect(release.match(/contents: write/g)).toHaveLength(1);
    expect(job("publish")).not.toContain("claude-code-action");
  });
});
