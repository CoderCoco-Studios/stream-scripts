// Release helpers used by .github/workflows/release.yml.
// Usage: node tools/release.mjs version <auto|major|minor|patch>
//        node tools/release.mjs notes <changelog> <summary> <output>
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const GIT_CLIFF = "git-cliff@2.14.2";
const FIRST_VERSION = "v0.1.0";

function gitCliff(cwd, args) {
  return execFileSync(
    "npx",
    ["--yes", GIT_CLIFF, "--config", "cliff.toml", "--bumped-version", ...args],
    {
      cwd,
      encoding: "utf8",
    },
  );
}

// @spec REL-006, REL-007, REL-008
export function nextVersion(cwd, bump, cliff = gitCliff) {
  const tags = execFileSync("git", ["tag", "--list", "v*"], {
    cwd,
    encoding: "utf8",
  })
    .split("\n")
    .filter(Boolean);
  if (tags.length === 0) {
    return FIRST_VERSION;
  }

  const next = cliff(cwd, bump === "auto" ? [] : ["--bump", bump]).trim();
  // git-cliff answers with the latest tag when no commit since it counts.
  if (tags.includes(next)) {
    throw new Error(`There is nothing to release since ${next}.`);
  }
  return next;
}

// @spec REL-009, REL-010
export function releaseNotes(changelog, summary) {
  const intro = summary?.trim() || "_AI summary unavailable._";
  return `${intro}\n\n<details>\n<summary>Full changelog</summary>\n\n${changelog.trim()}\n</details>\n`;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [command, ...args] = process.argv.slice(2);
  if (command === "version") {
    console.log(nextVersion(process.cwd(), args[0] || "auto"));
  } else if (command === "notes") {
    const [changelog, summary, output] = args;
    writeFileSync(
      output,
      releaseNotes(
        readFileSync(changelog, "utf8"),
        existsSync(summary) ? readFileSync(summary, "utf8") : undefined,
      ),
    );
  } else {
    console.error(
      "Usage: release.mjs version <bump> | notes <changelog> <summary> <output>",
    );
    process.exitCode = 1;
  }
}
