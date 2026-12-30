import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// The sidebar and base-path modules are imported; everything else is read as text, because
// VitePress is installed only under site/ and the root test job does not install it.
const root = new URL("../", import.meta.url);
// fileURLToPath, not .pathname, so the paths also work on Windows.
const path = (p) => fileURLToPath(new URL(p, root));
const read = (p) =>
  existsSync(path(p))
    ? readFileSync(path(p), "utf8").replace(/\r\n/g, "\n")
    : "";
const exists = (p) => existsSync(path(p));
const SITE_URL = "https://codercoco-studios.github.io/stream-scripts/";

const ci = () => read(".github/workflows/ci.yml");
const siteYml = () => read(".github/workflows/site.yml");
const jobOf = (workflow, name) =>
  workflow
    .split(/\n(?=  [a-z-]+:\n)/)
    .find((block) => block.startsWith(`  ${name}:\n`)) ?? "";
const siteJob = () => jobOf(ci(), "site");
const triggers = (workflow) => {
  const block = workflow.match(/\non:\n((?:[ \t]+.*\n|\n)*)/)?.[1] ?? "";
  return [...block.matchAll(/^ {2}([a-z_]+):/gm)].map((m) => m[1]).sort();
};

const sidebar = async () =>
  (await import(new URL("site/.vitepress/sidebar.mjs", root).href)).default;
const linksOf = (items) =>
  items.flatMap((i) => [
    ...(i.link ? [i.link] : []),
    ...linksOf(i.items ?? []),
  ]);
const fileFor = (link) =>
  `site${link.endsWith("/") ? `${link}index.md` : `${link}.md`}`;

const markdownUnder = (dir, base = dir) => {
  if (!existsSync(path(dir))) {
    return [];
  }
  return readdirSync(path(dir)).flatMap((name) => {
    if (name === "node_modules" || name === ".vitepress") {
      return [];
    }
    const rel = `${dir}/${name}`;
    if (statSync(path(rel)).isDirectory()) {
      return markdownUnder(rel, base);
    }
    return name.endsWith(".md") ? [rel.slice(base.length + 1)] : [];
  });
};

const trackedReadmes = () =>
  execFileSync("git", ["ls-files", "*README.md"], {
    cwd: path("."),
    encoding: "utf8",
  })
    .split("\n")
    .filter((f) => f && /(^|\/)README\.md$/.test(f));
const siteLinks = (file) =>
  [...read(file).matchAll(/\]\(([^)\s]+)\)/g)]
    .map((m) => m[1])
    .filter((u) => u.startsWith(SITE_URL));

describe("site pages", () => {
  // @spec SITE-001
  it("SITE-001: has every page of the site", () => {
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
        "data",
        "standings-page",
      ].map((p) => `leaderboard/${p}`),
    ];
    for (const page of pages) {
      expect(exists(`site/${page}.md`), `site/${page}.md`).toBe(true);
    }
  });

  // @spec SITE-002
  it("SITE-002: every page but the home page is the target of exactly one sidebar link", async () => {
    const targets = linksOf(await sidebar()).map(fileFor);
    const pages = markdownUnder("site")
      .filter((p) => p !== "index.md")
      .map((p) => `site/${p}`);
    expect(pages.length).toBeGreaterThan(0);
    for (const page of pages) {
      expect(
        targets.filter((t) => t === page),
        page,
      ).toHaveLength(1);
    }
  });

  // @spec SITE-003
  it("SITE-003: every sidebar link points at a page that exists", async () => {
    const links = linksOf(await sidebar());
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      expect(exists(fileFor(link)), link).toBe(true);
    }
  });

  // @spec SITE-004
  it("SITE-004: search is VitePress's local index", () => {
    expect(read("site/.vitepress/config.mjs")).toMatch(
      /search:\s*\{\s*provider:\s*["']local["']/,
    );
  });
});

describe("READMEs", () => {
  // @spec SITE-005
  it("SITE-005: the three READMEs each link to the published site", () => {
    for (const file of [
      "README.md",
      "firebot/leaderboard/README.md",
      "firebot/countdown/README.md",
    ]) {
      expect(siteLinks(file).length, file).toBeGreaterThan(0);
    }
  });

  // @spec SITE-006
  it("SITE-006: every README link to the site names a page file", () => {
    const all = trackedReadmes().flatMap((file) =>
      siteLinks(file).map((url) => ({ file, url })),
    );
    expect(all.length).toBeGreaterThan(0);
    for (const { file, url } of all) {
      const rest = url.slice(SITE_URL.length).replace(/#.*$/, "");
      const page =
        rest === "" || rest.endsWith("/")
          ? `site/${rest}index.md`
          : `site/${rest}.md`;
      expect(exists(page), `${file}: ${url}`).toBe(true);
    }
  });

  // @spec SITE-007
  it("SITE-007: README.md says how to set the Pages source to GitHub Actions", () => {
    const readme = read("README.md");
    expect(readme).toContain("Settings");
    expect(readme).toContain("Pages");
    expect(readme).toContain("GitHub Actions");
  });
});

describe("site build", () => {
  // @spec SITE-008
  it("SITE-008: npm run build is vitepress build and the output folder is left at its default", () => {
    const pkg = JSON.parse(read("site/package.json") || "{}");
    expect(pkg.scripts?.build).toBe("vitepress build");
    expect(read("site/.vitepress/config.mjs")).not.toMatch(/\boutDir\b/);
  });

  // @spec SITE-009
  it("SITE-009: dead links are not ignored, so the build fails on them", () => {
    const config = read("site/.vitepress/config.mjs");
    expect(config).not.toMatch(/ignoreDeadLinks/);
    expect(config).toMatch(/cleanUrls:\s*true/);
  });

  // @spec SITE-010
  it("SITE-010: a SITE_BASE path gets exactly one slash at each end", async () => {
    const { siteBase } = await import(
      new URL("site/.vitepress/base.mjs", root).href
    );
    for (const value of ["docs", "/docs", "/docs/"]) {
      expect(siteBase(value)).toBe("/docs/");
    }
    expect(siteBase("/stream-scripts")).toBe("/stream-scripts/");
    expect(read("site/.vitepress/config.mjs")).toContain(
      "siteBase(process.env.SITE_BASE)",
    );
  });

  // @spec SITE-011
  it("SITE-011: unset, empty or / gives /", async () => {
    const { siteBase } = await import(
      new URL("site/.vitepress/base.mjs", root).href
    );
    for (const value of [undefined, "", "/"]) {
      expect(siteBase(value)).toBe("/");
    }
  });
});

describe("site workflows", () => {
  // @spec SITE-012
  it("SITE-012: ci.yml builds the site with SITE_BASE unset and read-only permissions", () => {
    const workflow = ci();
    const job = siteJob();
    expect(workflow).toContain("pull_request:");
    expect(workflow).toMatch(/push:\n\s+branches: \[main\]/);
    expect(job).toContain("npm ci");
    expect(job).toContain("npm run build");
    expect(job).toMatch(/working-directory: site/);
    expect(job).not.toContain("SITE_BASE");
    expect(workflow).not.toContain("SITE_BASE");
    expect(job).not.toContain(": write");
    expect(workflow).toMatch(/\npermissions:\n  contents: read\n/);
  });

  // @spec SITE-013
  it("SITE-013: a push to main builds with the configure-pages base path and publishes", () => {
    const workflow = siteYml();
    const build = jobOf(workflow, "build");
    expect(workflow).toMatch(/push:\n\s+branches: \[main\]/);
    expect(build).toContain("actions/configure-pages");
    expect(build).toMatch(/id: pages/);
    expect(build).toContain("SITE_BASE: ${{ steps.pages.outputs.base_path }}");
    expect(build).toContain("actions/upload-pages-artifact");
    expect(build).toContain("path: site/.vitepress/dist");
    expect(jobOf(workflow, "deploy")).toContain("actions/deploy-pages");
  });

  // @spec SITE-014
  it("SITE-014: started by hand on main it publishes like a push", () => {
    const deploy = jobOf(siteYml(), "deploy");
    expect(triggers(siteYml())).toContain("workflow_dispatch");
    expect(deploy).toContain("if: github.ref == 'refs/heads/main'");
  });

  // @spec SITE-015
  it("SITE-015: started by hand on another branch it builds and does not publish", () => {
    const workflow = siteYml();
    expect(triggers(workflow)).toContain("workflow_dispatch");
    expect(jobOf(workflow, "build")).not.toMatch(/\n    if:/);
    expect(jobOf(workflow, "deploy")).toContain(
      "if: github.ref == 'refs/heads/main'",
    );
  });

  // @spec SITE-016
  it("SITE-016: a failed build does not publish", () => {
    const deploy = jobOf(siteYml(), "deploy");
    expect(deploy).toMatch(/needs: build\n/);
    expect(deploy).not.toMatch(/always\(\)|!cancelled\(\)|failure\(\)/);
  });

  // @spec SITE-017
  it("SITE-017: the build job holds no write permission", () => {
    const workflow = siteYml();
    const build = jobOf(workflow, "build");
    expect(build).not.toContain(": write");
    expect(workflow.match(/pages: write/g) ?? []).toHaveLength(1);
    expect(jobOf(workflow, "deploy")).toMatch(/pages: write/);
    expect(jobOf(workflow, "deploy")).toMatch(/id-token: write/);
    expect(jobOf(workflow, "deploy")).toMatch(
      /environment:\s*\n\s+name: github-pages/,
    );
  });

  // @spec SITE-018
  it("SITE-018: a newer run waits for the one in progress", () => {
    expect(siteYml()).toMatch(
      /\nconcurrency:\n  group: pages\n  cancel-in-progress: false\n/,
    );
  });

  // @spec SITE-019
  it("SITE-019: runs only for pushes to main and by hand", () => {
    const workflow = siteYml();
    expect(triggers(workflow)).toEqual(["push", "workflow_dispatch"]);
    expect(workflow).toMatch(/push:\n\s+branches: \[main\]/);
  });
});
