import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

// Builds each script the way the release does and reads the version its Firebot manifest reports.
const firebot = fileURLToPath(new URL("../firebot/", import.meta.url));
const scripts = readdirSync(firebot, { withFileTypes: true }).filter((entry) =>
  entry.isDirectory(),
);
const out = mkdtempSync(join(tmpdir(), "version-stamp-"));
afterAll(() => rmSync(out, { recursive: true, force: true }));

function manifests(folder, version) {
  const outdir = join(out, `${folder}-${version ?? "unset"}`);
  // The folder goes in the environment, not an argument, so a path with spaces needs no shell quoting.
  const env = { ...process.env, STREAM_SCRIPTS_OUTDIR: outdir };
  if (version === undefined) {
    delete env.STREAM_SCRIPTS_VERSION;
  } else {
    env.STREAM_SCRIPTS_VERSION = version;
  }
  execFileSync("npm", ["run", "build"], {
    cwd: join(firebot, folder),
    env,
    stdio: "pipe",
    shell: process.platform === "win32",
  });
  const require = createRequire(import.meta.url);
  return readdirSync(outdir)
    .filter((file) => file.endsWith(".js"))
    .map((file) => ({
      file,
      manifest: require(join(outdir, file)).getScriptManifest(),
    }));
}

describe("script version stamp", () => {
  for (const { name } of scripts) {
    // @spec REL-014
    it(`REL-014: ${name} reports STREAM_SCRIPTS_VERSION as its manifest version`, () => {
      const built = manifests(name, "1.2.3");
      expect(built.length).toBeGreaterThan(0);
      for (const { file, manifest } of built) {
        expect(manifest.version, file).toBe("1.2.3");
      }
    }, 60_000);

    // @spec REL-015
    it(`REL-015: ${name} reports 0.0.0-dev when built without STREAM_SCRIPTS_VERSION`, () => {
      for (const { file, manifest } of manifests(name, undefined)) {
        expect(manifest.version, file).toBe("0.0.0-dev");
      }
    }, 60_000);
  }
});
