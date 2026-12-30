// Fails when tracked files or a commit range contain machine- or account-specific data (GEN-001).
// Usage: node tools/check-generic.mjs [<base>..<head>]
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { pathToFileURL } from "node:url";

const PATTERNS = [
  [
    "user home path",
    /(?:\/home\/|\/Users\/|[A-Za-z]:(?:\\{1,2}|\/)Users(?:\\{1,2}|\/))[A-Za-z0-9._-]+/,
  ],
  ["session link", /claude\.ai\/code\/session_[A-Za-z0-9]+/],
  [
    "secret",
    /gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|\bsk-[A-Za-z0-9_-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  ],
];
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const ALLOWED_EMAIL =
  /^(?:noreply@(?:github|anthropic)\.com|.+@users\.noreply\.github\.com|.+@example\.(?:com|org))$/;
const COMMIT_EMAIL = /^(?:noreply@github\.com|.+@users\.noreply\.github\.com)$/;

/**
 * Returns the content of the lines a patch adds, without their diff markers. File headers are
 * told apart by position (before the first hunk), so content that itself starts with "++" is kept.
 */
function addedLines(patch) {
  const added = [];
  let markers = 0; // Marker columns in the current hunk; 0 while in a file header.
  for (const line of patch.split("\n")) {
    if (line.startsWith("diff ")) {
      markers = 0;
    } else if (line.startsWith("@@")) {
      markers = line.indexOf(" ") - 1;
    } else if (markers && line.slice(0, markers).includes("+")) {
      added.push(line.slice(markers));
    }
  }
  return added.join("\n");
}

/** Returns the kinds of violation found in a piece of text, never the matched value. */
export function scanText(text) {
  const found = PATTERNS.filter(([, pattern]) => pattern.test(text)).map(
    ([kind]) => kind,
  );
  if ((text.match(EMAIL) ?? []).some((email) => !ALLOWED_EMAIL.test(email))) {
    found.push("email address");
  }
  return found;
}

// @spec GEN-001, GEN-003
export function check(cwd, range) {
  const git = (...args) =>
    execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    });
  const problems = [];

  for (const file of git("ls-files", "-z").split("\0").filter(Boolean)) {
    if (basename(file) === "package-lock.json") {
      continue;
    }
    let content;
    try {
      content = readFileSync(`${cwd}/${file}`, "utf8");
    } catch (error) {
      if (error.code === "ENOENT") {
        continue;
      } // Deleted in the working tree but not yet staged.
      throw error;
    }
    for (const kind of scanText(content)) {
      problems.push(`${file}: ${kind}`);
    }
  }

  if (range) {
    for (const sha of git("rev-list", range).split("\n").filter(Boolean)) {
      const [author, committer, message] = git(
        "show",
        "-s",
        "--format=%ae%x00%ce%x00%B",
        sha,
      ).split("\0");
      const short = sha.slice(0, 7);
      if (!COMMIT_EMAIL.test(author)) {
        problems.push(
          `commit ${short}: author email is not a GitHub noreply address`,
        );
      }
      if (!COMMIT_EMAIL.test(committer)) {
        problems.push(
          `commit ${short}: committer email is not a GitHub noreply address`,
        );
      }
      for (const kind of scanText(message)) {
        problems.push(`commit ${short} message: ${kind}`);
      }
      // Added lines are checked too, so a value removed by a later commit still counts.
      const patch = git(
        "show",
        "--format=",
        "--unified=0",
        sha,
        "--",
        ".",
        ":(exclude,glob)**/package-lock.json",
      );
      for (const kind of scanText(addedLines(patch))) {
        problems.push(`commit ${short} diff: ${kind}`);
      }
    }
  }
  return problems;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const problems = check(process.cwd(), process.argv[2]);
  problems.forEach((problem) => console.error(problem));
  console.log(
    problems.length
      ? `${problems.length} problem(s) found`
      : "No machine-specific data found",
  );
  process.exitCode = problems.length ? 1 : 0;
}
