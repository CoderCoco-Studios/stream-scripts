// Runs esbuild with the arguments it is given, plus a define that stamps the release version.
// Usage, from a script folder: node ../build.mjs <esbuild arguments>; output goes to dist unless --outdir is given
// @spec REL-014, REL-015
import { execFileSync } from "node:child_process";

const version = process.env.STREAM_SCRIPTS_VERSION || "0.0.0-dev";
const args = process.argv.slice(2);
if (!args.some((arg) => arg.startsWith("--outdir"))) args.push("--outdir=dist");
execFileSync("npx", ["esbuild", ...args, `--define:__STREAM_SCRIPTS_VERSION__=${JSON.stringify(version)}`], {
  stdio: "inherit",
  shell: process.platform === "win32",
});
