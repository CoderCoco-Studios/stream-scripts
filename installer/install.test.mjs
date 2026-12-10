import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const here = fileURLToPath(new URL(".", import.meta.url));
const PROFILE = "Test Profile";

// The installer is Windows-only; CI runs these on a Windows runner.
describe.skipIf(process.platform !== "win32")("installer", { timeout: 60_000 }, () => {
  let root, appData, scripts;

  // A temp APPDATA stands in for the machine, so the real Firebot folder is never touched.
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "installer-"));
    appData = join(root, "appdata");
    const firebot = join(appData, "Firebot", "v5");
    scripts = join(firebot, "profiles", PROFILE, "scripts");
    mkdirSync(firebot, { recursive: true });
    writeFileSync(join(firebot, "global-settings.json"), JSON.stringify({ profiles: { loggedInProfile: PROFILE } }));
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  function release(version, names) {
    const dir = join(root, `release-${version}`);
    mkdirSync(dir);
    copyFileSync(join(here, "install.ps1"), join(dir, "install.ps1"));
    writeFileSync(join(dir, "VERSION"), version);
    names.forEach((name) => writeFileSync(join(dir, name), version));
    const zip = join(root, `${version}.zip`);
    const tar = join(process.env.SystemRoot, "System32", "tar.exe");
    execFileSync(tar, ["-a", "-cf", zip, "-C", dir, "install.ps1", "VERSION", ...names]);
    return zip;
  }

  function install(zip) {
    const env = { ...process.env, APPDATA: appData, STREAM_SCRIPTS_ZIP: zip };
    delete env.FIREBOT_SCRIPTS_DIR;
    return spawnSync("cmd.exe", ["/d", "/c", join(here, "install.cmd")], { env, encoding: "utf8" });
  }

  // @spec INST-001, GEN-002
  it("INST-001, GEN-002: installs into the logged-in profile it discovers", () => {
    const result = install(release("v1", ["a.js"]));
    expect(result.status, result.stderr).toBe(0);
    expect(existsSync(join(scripts, "a.js"))).toBe(true);
  });

  // @spec INST-001
  it("INST-001: handles a profile name with non-ASCII characters", () => {
    const profile = "Str\u00e9am \u00dc";
    const firebot = join(appData, "Firebot", "v5");
    writeFileSync(join(firebot, "global-settings.json"), JSON.stringify({ profiles: { loggedInProfile: profile } }));
    const result = install(release("v1", ["a.js"]));
    expect(result.status, result.stderr).toBe(0);
    expect(existsSync(join(firebot, "profiles", profile, "scripts", "a.js"))).toBe(true);
  });

  // @spec INST-002, INST-003
  it("INST-002, INST-003: drops old scripts and keeps unrelated files", () => {
    install(release("v1", ["a.js", "b.js"]));
    writeFileSync(join(scripts, "mine.js"), "keep");
    expect(install(release("v2", ["a.js"])).status).toBe(0);
    expect(existsSync(join(scripts, "b.js"))).toBe(false);
    expect(readFileSync(join(scripts, "mine.js"), "utf8")).toBe("keep");
  });

  // @spec INST-001, INST-006
  it("INST-001, INST-006: installs setup files and says where they are", () => {
    const result = install(release("v1", ["a.js", "a.firebotsetup"]));
    expect(result.status, result.stderr).toBe(0);
    expect(existsSync(join(scripts, "a.firebotsetup"))).toBe(true);
    expect(result.stdout).toContain(join(scripts, "a.firebotsetup"));
  });

  // @spec INST-002
  it("INST-002: drops a setup file the release no longer ships", () => {
    install(release("v1", ["a.js", "a.firebotsetup"]));
    expect(install(release("v2", ["a.js"])).status).toBe(0);
    expect(existsSync(join(scripts, "a.firebotsetup"))).toBe(false);
  });

  // @spec INST-004
  it("INST-004: records the files and prints the version", () => {
    const result = install(release("v1", ["a.js"]));
    expect(result.stdout).toContain("Installed stream-scripts v1");
    const manifest = readFileSync(join(scripts, "stream-scripts.manifest.json"), "utf8").replace(/^﻿/, "");
    expect(JSON.parse(manifest)).toEqual({ version: "v1", files: ["a.js"] });
  });

  // @spec INST-005
  it("INST-005: fails with a message when the release or Firebot is missing", () => {
    const missingRelease = install(join(root, "none.zip"));
    expect(missingRelease.status).toBe(1);
    expect(missingRelease.stderr).toContain("Install failed");

    const zip = release("v1", ["a.js"]);
    rmSync(appData, { recursive: true });
    const missingFirebot = install(zip);
    expect(missingFirebot.status).toBe(1);
    expect(missingFirebot.stderr).toContain("Firebot was not found");
  });
});
