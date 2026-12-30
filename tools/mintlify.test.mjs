import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = new URL("../", import.meta.url);
// fileURLToPath, not .pathname, so the paths also work on Windows.
const path = (p) => fileURLToPath(new URL(p, root));
const read = (p) =>
  existsSync(path(p))
    ? readFileSync(path(p), "utf8").replace(/\r\n/g, "\n")
    : "";

const mdxUnder = (dir, base = dir) => {
  if (!existsSync(path(dir))) {
    return [];
  }
  return readdirSync(path(dir)).flatMap((name) => {
    const rel = `${dir}/${name}`;
    if (statSync(path(rel)).isDirectory()) {
      return mdxUnder(rel, base);
    }
    return name.endsWith(".mdx") ? [rel.slice(base.length + 1)] : [];
  });
};
const docsJson = () => JSON.parse(read("mintlify/docs.json") || "{}");
const navPages = (node) =>
  Array.isArray(node)
    ? node.flatMap(navPages)
    : node && typeof node === "object"
      ? Object.entries(node).flatMap(([key, value]) =>
          key === "pages"
            ? value.flatMap((p) => (typeof p === "string" ? [p] : navPages(p)))
            : navPages(value),
        )
      : [];
const frontmatter = (text) => {
  const block = text.match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? "";
  return Object.fromEntries(
    [...block.matchAll(/^([A-Za-z]+):\s*(.*)$/gm)].map(([, key, value]) => [
      key,
      value.replace(/^"(.*)"$/, "$1").trim(),
    ]),
  );
};

describe("mintlify pages", () => {
  // @spec MINT-001
  it("MINT-001: has every page", () => {
    const pages = [
      "index",
      "install",
      "troubleshooting",
      "countdown",
      ...[
        "index",
        "points",
        "fishing",
        "giveaway",
        "ending-a-stream",
        "manual-setup",
        "standings-page",
        "data",
      ].map((p) => `leaderboard/${p}`),
    ];
    for (const page of pages) {
      expect(existsSync(path(`mintlify/${page}.mdx`)), page).toBe(true);
    }
  });

  // @spec MINT-002
  it("MINT-002: every page has a title and a description", () => {
    const files = mdxUnder("mintlify");
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const fm = frontmatter(read(`mintlify/${file}`));
      expect(fm.title, file).toBeTruthy();
      expect(fm.description, file).toBeTruthy();
    }
  });

  // @spec MINT-003
  it("MINT-003: no page hard-codes the parent site's prefix", () => {
    for (const file of mdxUnder("mintlify")) {
      expect(read(`mintlify/${file}`), file).not.toMatch(
        /(?:\]\(|href=")\/stream-scripts\//,
      );
    }
  });
});

describe("mintlify navigation", () => {
  // @spec MINT-004
  it("MINT-004: docs.json holds only $schema and navigation", () => {
    expect(Object.keys(docsJson()).sort()).toEqual(["$schema", "navigation"]);
  });

  // @spec MINT-005
  it("MINT-005: every page is in the navigation exactly once", () => {
    const pages = navPages(docsJson().navigation);
    for (const file of mdxUnder("mintlify")) {
      expect(
        pages.filter((p) => p === file.replace(/\.mdx$/, "")),
        file,
      ).toHaveLength(1);
    }
  });

  // @spec MINT-006
  it("MINT-006: every navigation entry is a page that exists", () => {
    const pages = navPages(docsJson().navigation);
    expect(pages.length).toBeGreaterThan(0);
    for (const page of pages) {
      expect(existsSync(path(`mintlify/${page}.mdx`)), page).toBe(true);
    }
  });
});

describe("mintlify publishing", () => {
  const workflow = () => read(".github/workflows/notify-docs.yml");

  // @spec MINT-007
  it("MINT-007: notify-docs.yml runs for mintlify/ pushes to main and by hand only", () => {
    const on = workflow().match(/\non:\n((?:[ \t]+.*\n|\n)*)/)?.[1] ?? "";
    expect(
      [...on.matchAll(/^ {2}([a-z_]+):/gm)].map((m) => m[1]).sort(),
    ).toEqual(["push", "workflow_dispatch"]);
    expect(on).toMatch(/branches: \[main\]/);
    expect(on).toMatch(/paths: \["mintlify\/\*\*"\]/);
  });

  // @spec MINT-008
  it("MINT-008: notify-docs.yml dispatches to the docs repo as the org's docs app", () => {
    const text = workflow();
    expect(text).toMatch(/uses: actions\/create-github-app-token@/);
    expect(text).toContain("client-id: ${{ vars.DOCS_APP_CLIENT_ID }}");
    expect(text).toContain("private-key: ${{ secrets.DOCS_APP_PRIVATE_KEY }}");
    expect(text).toMatch(/owner: codercoco-studios\n\s+repositories: docs\n/);
    expect(text).toContain(
      "gh api repos/codercoco-studios/docs/dispatches -f event_type=docs-updated",
    );
    expect(text).toContain("GH_TOKEN: ${{ steps.app-token.outputs.token }}");
  });
});

describe("mintlify preview", () => {
  // @spec MINT-009
  it("MINT-009: docs:preview mirrors mintlify/ to a temp dir and adds theme and name there", () => {
    const pkg = JSON.parse(read("package.json"));
    expect(pkg.scripts?.["docs:preview"]).toBe("node bin/mint-preview.mjs");
    const script = read("bin/mint-preview.mjs");
    expect(script).toContain("mkdtempSync(join(tmpdir()");
    expect(script).toMatch(/theme: ["']mint["']/);
    expect(script).toMatch(/name: ["']Stream scripts["']/);
    expect(script).toMatch(
      /writeFileSync\(\s*join\(target, ["']docs\.json["']\)/,
    );
    expect(script).toMatch(/["']mint@latest["'],\s*["']dev["']/);
  });
});
