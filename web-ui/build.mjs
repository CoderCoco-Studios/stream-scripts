// Builds each page's interface to one script and one stylesheet, and gathers each page's pair in
// dist/<page>.json for a page script to embed. Run from anywhere: node web-ui/build.mjs
// @spec WUI-001, WUI-005
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(root, "package.json"));
const { build } = require("esbuild");
const dist = join(root, "dist");
const PAGES = ["app", "overlay"];

mkdirSync(dist, { recursive: true });
for (const page of PAGES) {
  const js = join(dist, `${page}.js`);
  const css = join(dist, `${page}.css`);
  await build({
    entryPoints: [join(root, "src", `${page}.tsx`)],
    outfile: js,
    bundle: true,
    minify: true,
    format: "iife",
    target: "es2020",
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
    logLevel: "warning",
  });
  const cli = join(
    dirname(require.resolve("@tailwindcss/cli/package.json")),
    "dist",
    "index.mjs",
  );
  execFileSync(
    process.execPath,
    [cli, "-i", join(root, "src", "theme.css"), "-o", css, "--minify"],
    { cwd: root, stdio: "inherit" },
  );
  writeFileSync(
    join(dist, `${page}.json`),
    JSON.stringify({
      js: readFileSync(js, "utf8"),
      css: readFileSync(css, "utf8"),
    }),
  );
}
