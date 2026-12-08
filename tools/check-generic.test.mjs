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
  const git = (...args) => execFileSync("git", args, { cwd: repo, encoding: "utf8" });
  const commit = (email, message) =>
    git("-c", `user.email=${email}`, "-c", "user.name=t", "-c", "commit.gpgsign=false", "commit", "-qm", message, "--allow-empty");

  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), "generic-"));
    git("init", "-q");
    commit(noreply, "base");
  });
  afterEach(() => rmSync(repo, { recursive: true, force: true }));

  it("GEN-001: recognises paths, emails, session links and secrets", () => {
    expect(scanText(unixHome)).toEqual(["user home path"]);
    expect(scanText(windowsHome)).toEqual(["user home path"]);
    expect(scanText(personalEmail)).toEqual(["email address"]);
    expect(scanText(sessionLink)).toEqual(["session link"]);
    expect(scanText(token)).toEqual(["secret"]);
    expect(scanText("%APPDATA%\\Firebot and $HOME/project " + noreply)).toEqual([]);
  });

  it("GEN-001: this repository's tracked files are clean", () => {
    expect(check(fileURLToPath(new URL("..", import.meta.url)))).toEqual([]);
  });

  it("GEN-003: reports a violating file", () => {
    writeFileSync(join(repo, "notes.txt"), unixHome);
    git("add", "notes.txt");
    expect(check(repo)).toEqual(["notes.txt: user home path"]);
  });

  it("GEN-003: reports a violating commit in the range", () => {
    commit(personalEmail, "change");
    expect(check(repo, "HEAD~1..HEAD")).toHaveLength(2);
  });
});
