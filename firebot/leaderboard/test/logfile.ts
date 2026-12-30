import fs from "node:fs";
import path from "node:path";

// The messages in the scripts' log files beside a script's data folder, oldest first.
export function logLines(dataDir: string, script?: string): string[] {
  const folder = path.join(path.dirname(dataDir), "stream-scripts-logs");
  if (!fs.existsSync(folder)) {
    return [];
  }
  return fs
    .readdirSync(folder)
    .sort()
    .flatMap((name) =>
      fs
        .readFileSync(path.join(folder, name), "utf8")
        .split("\n")
        .filter(Boolean),
    )
    .map((line) => /^\[[^\]]+\] \[(\w+)\] \[([^\]]+)\] (.*)$/.exec(line))
    .filter(
      (match): match is RegExpExecArray =>
        match !== null && (!script || match[2] === script),
    )
    .map((match) => match[3]);
}
