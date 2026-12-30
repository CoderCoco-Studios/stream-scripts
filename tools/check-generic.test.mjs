import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { check, scanText } from "./check-generic.mjs";

// Samples are assembled at run time so that this file passes the check itself.
const unixHome = ["", "home", "someone", "project"].join("/");
const windowsHome = ["C:", "Users", "someone"].join("\\");
const personalEmail = ["someone", "mail.invalid"].join("@");
const noreply = ["1+someone", "users.noreply.github.com"].join("@");
const sessionLink = ["claude.ai", "code", "session_abc123"].join("/");
const token = "ghp_" + "a".repeat(36);

describe("repository hygiene", () => {
  let repo;
  const git = (...args) =>
    execFileSync("git", args, { cwd: repo, encoding: "utf8" });
  const commit = (email, message) =>
    git(
      "-c",
      `user.email=${email}`,
      "-c",
      "user.name=t",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "-qm",
      message,
      "--allow-empty",
    );

  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), "generic-"));
    git("init", "-q");
    commit(noreply, "base");
  });
  afterEach(() => rmSync(repo, { recursive: true, force: true }));

  // @spec GEN-001
  it("GEN-001: recognises paths, emails, session links and secrets", () => {
    expect(scanText(unixHome)).toEqual(["user home path"]);
    expect(scanText(windowsHome)).toEqual(["user home path"]);
    expect(scanText(personalEmail)).toEqual(["email address"]);
    expect(scanText(sessionLink)).toEqual(["session link"]);
    expect(scanText(token)).toEqual(["secret"]);
    expect(scanText("%APPDATA%\\Firebot and $HOME/project " + noreply)).toEqual(
      [],
    );
  });

  // @spec GEN-001
  it("GEN-001: this repository's tracked files are clean", () => {
    expect(check(fileURLToPath(new URL("..", import.meta.url)))).toEqual([]);
  });

  // @spec GEN-003
  it("GEN-003: reports a violating file", () => {
    writeFileSync(join(repo, "notes.txt"), unixHome);
    git("add", "notes.txt");
    expect(check(repo)).toEqual(["notes.txt: user home path"]);
  });

  // @spec GEN-003
  it("GEN-003: reports a violating commit in the range", () => {
    commit(personalEmail, "change");
    expect(check(repo, "HEAD~1..HEAD")).toHaveLength(2);
  });

  const addThenRemove = (content) => {
    writeFileSync(join(repo, "code.js"), content + "\n");
    git("add", "code.js");
    commit(noreply, "add");
    git("rm", "-q", "code.js");
    commit(noreply, "remove");
    return check(repo, "HEAD~2..HEAD");
  };

  // @spec GEN-003
  it("GEN-003: ignores a tracked file deleted but not yet staged", () => {
    writeFileSync(join(repo, "gone.txt"), "text");
    git("add", "gone.txt");
    rmSync(join(repo, "gone.txt"));
    expect(check(repo)).toEqual([]);
  });

  // @spec GEN-003
  it("GEN-003: scans added lines that start with ++", () => {
    expect(addThenRemove(`++counter; // ${token}`)).toEqual([
      expect.stringMatching(/diff: secret$/),
    ]);
  });

  // @spec GEN-003
  it("GEN-003: allows a permitted address added on its own line", () => {
    expect(addThenRemove(["noreply", "github.com"].join("@"))).toEqual([]);
  });

  // @spec GEN-003
  it("GEN-003: reports a personal address added on its own line", () => {
    expect(addThenRemove(personalEmail)).toEqual([
      expect.stringMatching(/diff: email address$/),
    ]);
  });
});
