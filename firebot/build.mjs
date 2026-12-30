// Bundles a script folder with esbuild and stamps the release version into it.
// Usage, from a script folder: node ../build.mjs <entry>... [--bundle] [--platform=<p>] [--format=<f>]
//   [--target=<t>] [--loader:.<ext>=<loader>] [--outdir=<dir>]
// An entry is a file, or `<name>=<file>` to name the output. Output goes to --outdir, else $STREAM_SCRIPTS_OUTDIR, else dist.
// The esbuild API is used, not its command line, because a quoted define does not survive cmd.exe.
// @spec REL-014, REL-015
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const { build } = await import(
  pathToFileURL(
    createRequire(join(process.cwd(), "package.json")).resolve("esbuild"),
  ).href
);

const options = {
  entryPoints: [],
  outdir: process.env.STREAM_SCRIPTS_OUTDIR || "dist",
  loader: {},
  logLevel: "info",
};
for (const arg of process.argv.slice(2)) {
  const flag = /^--([a-z]+)(?:=(.*))?$/.exec(arg);
  const loader = /^--loader:(\.[^=]+)=(.+)$/.exec(arg);
  if (loader) {
    options.loader[loader[1]] = loader[2];
  } else if (flag && flag[1] === "bundle") {
    options.bundle = true;
  } else if (
    flag &&
    ["platform", "format", "target", "outdir"].includes(flag[1]) &&
    flag[2]
  ) {
    options[flag[1]] = flag[2];
  } else if (arg.startsWith("--")) {
    throw new Error(`Unsupported build option ${arg}`);
  } else {
    const named = /^([^=]+)=(.+)$/.exec(arg);
    options.entryPoints.push(named ? { out: named[1], in: named[2] } : arg);
  }
}
const version = process.env.STREAM_SCRIPTS_VERSION || "0.0.0-dev";
options.define = { __STREAM_SCRIPTS_VERSION__: JSON.stringify(version) };
await build(options);
