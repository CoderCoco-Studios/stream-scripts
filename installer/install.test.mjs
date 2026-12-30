import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const here = fileURLToPath(new URL(".", import.meta.url));
const PROFILE = "Test Profile";

// The installer is Windows-only; CI runs these on a Windows runner.
describe.skipIf(process.platform !== "win32")(
  "installer",
  { timeout: 60_000 },
  () => {
    let root, appData, scripts;

    // A temp APPDATA stands in for the machine, so the real Firebot folder is never touched.
    beforeEach(() => {
      root = mkdtempSync(join(tmpdir(), "installer-"));
      appData = join(root, "appdata");
      const firebot = join(appData, "Firebot", "v5");
      scripts = join(firebot, "profiles", PROFILE, "scripts");
      mkdirSync(firebot, { recursive: true });
      writeFileSync(
        join(firebot, "global-settings.json"),
        JSON.stringify({ profiles: { loggedInProfile: PROFILE } }),
      );
    });
    afterEach(() => rmSync(root, { recursive: true, force: true }));

    // `contents` maps a shipped file name to its text; other files contain the version, and a
    // setup file is JSON, as Firebot's are.
    function release(version, names, contents = {}) {
      const dir = join(root, `release-${version}`);
      mkdirSync(dir);
      copyFileSync(join(here, "install.ps1"), join(dir, "install.ps1"));
      writeFileSync(join(dir, "VERSION"), version);
      names.forEach((name) =>
        writeFileSync(
          join(dir, name),
          contents[name] ??
            (name.endsWith(".firebotsetup")
              ? JSON.stringify({ version })
              : version),
        ),
      );
      const zip = join(root, `${version}.zip`);
      const tar = join(process.env.SystemRoot, "System32", "tar.exe");
      execFileSync(tar, [
        "-a",
        "-cf",
        zip,
        "-C",
        dir,
        "install.ps1",
        "VERSION",
        ...names,
      ]);
      return zip;
    }

    // Never launches the real Firebot unless a test passes its own FIREBOT_EXE.
    // Does not prompt either, unless a test passes `input` or clears STREAM_SCRIPTS_NO_PROMPT.
    function install(zip, extraEnv = {}, input = "") {
      const env = {
        ...process.env,
        APPDATA: appData,
        STREAM_SCRIPTS_ZIP: zip,
        STREAM_SCRIPTS_NO_LAUNCH: "1",
        STREAM_SCRIPTS_NO_PROMPT: "1",
        ...extraEnv,
      };
      delete env.FIREBOT_SCRIPTS_DIR;
      for (const [name, value] of Object.entries(extraEnv)) {
        if (value === undefined) {
          delete env[name];
        }
      }
      return spawnSync("cmd.exe", ["/d", "/c", join(here, "install.cmd")], {
        env,
        encoding: "utf8",
        input,
      });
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
      writeFileSync(
        join(firebot, "global-settings.json"),
        JSON.stringify({ profiles: { loggedInProfile: profile } }),
      );
      const result = install(release("v1", ["a.js"]));
      expect(result.status, result.stderr).toBe(0);
      expect(
        existsSync(join(firebot, "profiles", profile, "scripts", "a.js")),
      ).toBe(true);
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
      const manifest = readFileSync(
        join(scripts, "stream-scripts.manifest.json"),
        "utf8",
      ).replace(/^﻿/, "");
      expect(JSON.parse(manifest)).toEqual({ version: "v1", files: ["a.js"] });
    });

    const QUESTION = (id, replaceToken, extra = {}) => ({
      id,
      question: id,
      replaceToken,
      answerType: "text",
      ...extra,
    });
    const setupFile = (
      questions = [
        QUESTION("my-name", "%%MY_NAME%%", { defaultAnswer: "Default" }),
      ],
    ) =>
      JSON.stringify({
        name: "s",
        importQuestions: questions,
        components: { events: [{ name: "hi %%MY_NAME%% and %%MY_NAME%%" }] },
      });
    const installedSetup = () =>
      JSON.parse(
        readFileSync(join(scripts, "a.firebotsetup"), "utf8").replace(
          /^\uFEFF/,
          "",
        ),
      );
    const settings = () =>
      JSON.parse(
        readFileSync(
          join(scripts, "stream-scripts.settings.json"),
          "utf8",
        ).replace(/^\uFEFF/, ""),
      );

    // @spec INST-007
    it("INST-007: answers a setup's questions in the installed copy only", () => {
      const zip = release("v1", ["a.js", "a.firebotsetup"], {
        "a.firebotsetup": setupFile(),
      });
      expect(install(zip).status).toBe(0);
      const installed = installedSetup();
      expect(installed.importQuestions).toEqual([]);
      expect(installed.components.events[0].name).toBe(
        "hi Default and Default",
      );
      expect(
        readFileSync(join(root, "release-v1", "a.firebotsetup"), "utf8"),
      ).toBe(setupFile());
    });

    // @spec INST-007
    it("INST-007: escapes an answer so the setup stays valid JSON", () => {
      const zip = release("v1", ["a.js", "a.firebotsetup"], {
        "a.firebotsetup": setupFile(),
      });
      const answer = 'say "hi" \\ back';
      expect(install(zip, { STREAM_SCRIPTS_MY_NAME: answer }).status).toBe(0);
      expect(installedSetup().components.events[0].name).toBe(
        `hi ${answer} and ${answer}`,
      );
    });

    // @spec INST-007
    it("INST-007: copies a setup that has no questions unchanged", () => {
      const plain = JSON.stringify({ name: "s", components: {} });
      expect(
        install(
          release("v1", ["a.js", "a.firebotsetup"], {
            "a.firebotsetup": plain,
          }),
        ).status,
      ).toBe(0);
      expect(
        JSON.parse(
          readFileSync(join(scripts, "a.firebotsetup"), "utf8").replace(
            /^\uFEFF/,
            "",
          ),
        ),
      ).toEqual(JSON.parse(plain));
    });

    // @spec INST-008, INST-013
    it("INST-008, INST-013: answers from the environment, else the suggestion: saved, else default, else empty", () => {
      const noDefault = setupFile([QUESTION("my-name", "%%MY_NAME%%")]);
      expect(
        install(
          release("v1", ["a.js", "a.firebotsetup"], {
            "a.firebotsetup": noDefault,
          }),
        ).status,
      ).toBe(0);
      expect(installedSetup().components.events[0].name).toBe("hi  and ");

      const withDefault = release("v2", ["a.js", "a.firebotsetup"], {
        "a.firebotsetup": setupFile(),
      });
      rmSync(join(scripts, "stream-scripts.settings.json"));
      expect(install(withDefault).status).toBe(0);
      expect(installedSetup().components.events[0].name).toBe(
        "hi Default and Default",
      );

      expect(
        install(withDefault, { STREAM_SCRIPTS_MY_NAME: "Env" }).status,
      ).toBe(0);
      expect(installedSetup().components.events[0].name).toBe("hi Env and Env");

      expect(install(withDefault).status).toBe(0);
      expect(installedSetup().components.events[0].name).toBe("hi Env and Env");
      expect(
        install(withDefault, { STREAM_SCRIPTS_MY_NAME: "Newer" }).status,
      ).toBe(0);
      expect(installedSetup().components.events[0].name).toBe(
        "hi Newer and Newer",
      );
    });

    // @spec INST-009
    it("INST-009: saves the answers, keeps them out of the manifest and keeps them when the release changes", () => {
      const zip = release("v1", ["a.js", "a.firebotsetup"], {
        "a.firebotsetup": setupFile(),
      });
      expect(install(zip, { STREAM_SCRIPTS_MY_NAME: "Kept" }).status).toBe(0);
      expect(settings()).toEqual({ "my-name": "Kept" });
      const manifest = readFileSync(
        join(scripts, "stream-scripts.manifest.json"),
        "utf8",
      ).replace(/^\uFEFF/, "");
      expect(JSON.parse(manifest).files).not.toContain(
        "stream-scripts.settings.json",
      );
      expect(install(release("v2", ["a.js"])).status).toBe(0);
      expect(settings()).toEqual({ "my-name": "Kept" });
    });

    // @spec INST-012
    it("INST-012: asks each question, taking a typed answer, Enter for the suggestion and - for empty", () => {
      const three = setupFile([
        QUESTION("one", "%%ONE%%", {
          question: "First?",
          helpText: "About the first.",
          defaultAnswer: "D1",
        }),
        QUESTION("two", "%%TWO%%", { defaultAnswer: "D2" }),
        QUESTION("three", "%%THREE%%", { defaultAnswer: "D3" }),
      ]);
      const zip = release("v1", ["a.js", "a.firebotsetup"], {
        "a.firebotsetup": three,
      });
      const result = install(
        zip,
        { STREAM_SCRIPTS_NO_PROMPT: undefined },
        "Typed\n\n-\n",
      );
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain("First?");
      expect(result.stdout).toContain("About the first.");
      expect(settings()).toEqual({ one: "Typed", two: "D2", three: "" });
    });

    // @spec INST-012
    it("INST-012: suggests the saved answer on an update and skips a question its variable answers", () => {
      const two = setupFile([
        QUESTION("one", "%%ONE%%", { defaultAnswer: "D1" }),
        QUESTION("two", "%%TWO%%"),
      ]);
      const zip = release("v1", ["a.js", "a.firebotsetup"], {
        "a.firebotsetup": two,
      });
      expect(
        install(zip, { STREAM_SCRIPTS_NO_PROMPT: undefined }, "Saved\nOther\n")
          .status,
      ).toBe(0);
      const result = install(
        zip,
        { STREAM_SCRIPTS_NO_PROMPT: undefined, STREAM_SCRIPTS_TWO: "FromEnv" },
        "\n",
      );
      expect(result.stdout).toContain("[Saved]");
      expect(settings()).toEqual({ one: "Saved", two: "FromEnv" });
    });

    // @spec INST-013
    it("INST-013: uses the suggestion when there is nothing to read", () => {
      const zip = release("v1", ["a.js", "a.firebotsetup"], {
        "a.firebotsetup": setupFile(),
      });
      const result = install(zip, { STREAM_SCRIPTS_NO_PROMPT: undefined });
      expect(result.status, result.stderr).toBe(0);
      expect(settings()).toEqual({ "my-name": "Default" });
    });

    describe("tags", () => {
      const TAG = { id: "t-1", name: "Mine" };
      const tagged = () =>
        JSON.stringify({
          name: "s",
          components: { commands: [{ sortTags: [TAG.id] }] },
          streamScriptsSortTags: { commands: [TAG] },
        });
      const tagsPath = () => join(scripts, "..", "sort-tags.json");
      // The profile folder exists before an install; the test setup only makes the Firebot folder.
      const seedTags = (text) => {
        mkdirSync(join(scripts, ".."), { recursive: true });
        writeFileSync(tagsPath(), text);
      };
      const tagsFile = () =>
        JSON.parse(readFileSync(tagsPath(), "utf8").replace(/^\uFEFF/, ""));
      const shipped = () =>
        release("v1", ["a.js", "a.firebotsetup"], {
          "a.firebotsetup": tagged(),
        });
      const run = (extraEnv = {}, zip = shipped()) =>
        install(zip, { STREAM_SCRIPTS_FIREBOT_RUNNING: "0", ...extraEnv });

      // @spec INST-014
      it("INST-014: creates the tag file and installs the setup without the tag list", () => {
        const result = run();
        expect(result.status, result.stderr).toBe(0);
        expect(tagsFile()).toEqual({ commands: [TAG] });
        const installed = installedSetup();
        expect(installed.streamScriptsSortTags).toBeUndefined();
        expect(installed.components.commands[0].sortTags).toEqual([TAG.id]);
      });

      // @spec INST-014
      it("INST-014: keeps other tags and lists, and adds a tag once", () => {
        seedTags(
          JSON.stringify({
            commands: [{ id: "x", name: "Other" }],
            events: [{ id: "e", name: "E" }],
          }),
        );
        const zip = shipped();
        expect(run({}, zip).status).toBe(0);
        expect(run({}, zip).status).toBe(0);
        expect(tagsFile()).toEqual({
          commands: [{ id: "x", name: "Other" }, TAG],
          events: [{ id: "e", name: "E" }],
        });
      });

      // @spec INST-014
      it("INST-014: does not add a tag whose id is already there under another name", () => {
        seedTags(
          JSON.stringify({ commands: [{ id: TAG.id, name: "Renamed" }] }),
        );
        expect(run().status).toBe(0);
        expect(tagsFile()).toEqual({
          commands: [{ id: TAG.id, name: "Renamed" }],
        });
      });

      // @spec INST-015
      it("INST-015: leaves the tag file alone and says so while Firebot is running", () => {
        const result = run({ STREAM_SCRIPTS_FIREBOT_RUNNING: "1" });
        expect(result.status, result.stderr).toBe(0);
        expect(existsSync(tagsPath())).toBe(false);
        expect(result.stdout).toContain("Firebot is running");
      });

      // @spec INST-015
      it("INST-015: never overwrites a tag file it cannot read", () => {
        seedTags("{ not json");
        const result = run();
        expect(result.status, result.stderr).toBe(0);
        expect(readFileSync(tagsPath(), "utf8")).toBe("{ not json");
        expect(result.stdout).toContain("Could not read");
      });
    });

    describe("startup scripts", () => {
      const ID = "8f6e9af4-6aa0-4635-9ae6-d0481e1351e6";
      const pluginsPath = () => join(scripts, "..", "plugins.json");
      // The profile folder exists before an install; the test setup only makes the Firebot folder.
      const seed = (text) => {
        mkdirSync(join(scripts, ".."), { recursive: true });
        writeFileSync(pluginsPath(), text);
      };
      const read = () =>
        JSON.parse(readFileSync(pluginsPath(), "utf8").replace(/^\uFEFF/, ""));
      const shipped = () => release("v1", ["a.js", "leaderboard-service.js"]);
      const run = (extraEnv = {}, zip = shipped()) =>
        install(zip, { STREAM_SCRIPTS_FIREBOT_RUNNING: "0", ...extraEnv });
      const entry = {
        id: ID,
        fileName: "leaderboard-service.js",
        enabled: true,
        legacyImport: true,
        parameters: {},
      };

      // @spec INST-016, INST-017
      it("INST-016, INST-017: creates plugins.json with the entry when it does not exist", () => {
        const result = run();
        expect(result.status, result.stderr).toBe(0);
        expect(read()).toEqual({ [ID]: entry });
        expect(
          existsSync(join(scripts, "..", "startup-scripts-config.json")),
        ).toBe(false);
      });

      // @spec INST-016
      it("INST-016: registers the quiz script too, with an id of its own", () => {
        const result = run(
          {},
          release("v1", ["a.js", "leaderboard-service.js", "quiz.js"]),
        );
        expect(result.status, result.stderr).toBe(0);
        const entries = Object.values(read());
        expect(entries.map(({ fileName }) => fileName).sort()).toEqual([
          "leaderboard-service.js",
          "quiz.js",
        ]);
        expect(new Set(entries.map(({ id }) => id)).size).toBe(2);
      });

      // @spec INST-016
      it("INST-016: registers nothing when the release does not ship the script", () => {
        expect(run({}, release("v1", ["a.js"])).status).toBe(0);
        expect(existsSync(pluginsPath())).toBe(false);
      });

      // @spec INST-016
      it("INST-016: changes nothing when run again", () => {
        const zip = shipped();
        expect(run({}, zip).status).toBe(0);
        const before = readFileSync(pluginsPath(), "utf8");
        expect(run({}, zip).status).toBe(0);
        expect(readFileSync(pluginsPath(), "utf8")).toBe(before);
      });

      // @spec INST-016
      it("INST-016: leaves the file alone when it already names the script", () => {
        const own = JSON.stringify({
          other: {
            id: "other",
            fileName: "leaderboard-service.js",
            enabled: false,
            parameters: {},
          },
        });
        seed(own);
        expect(run().status).toBe(0);
        expect(readFileSync(pluginsPath(), "utf8")).toBe(own);
      });

      // @spec INST-016
      it("INST-016: adds nothing when the older startup script file names the script, and never writes it", () => {
        const legacy = JSON.stringify({
          gone: {
            id: "gone",
            name: "Mine",
            scriptName: "leaderboard-service.js",
            parameters: {},
          },
        });
        const legacyPath = join(scripts, "..", "startup-scripts-config.json");
        mkdirSync(join(scripts, ".."), { recursive: true });
        writeFileSync(legacyPath, legacy);
        expect(run().status).toBe(0);
        expect(existsSync(pluginsPath())).toBe(false);
        expect(readFileSync(legacyPath, "utf8")).toBe(legacy);
      });

      // @spec INST-016, INST-019
      it("INST-016, INST-019: does not add a plugin back after it was removed from a fresh profile", () => {
        const zip = shipped();
        expect(run({}, zip).status).toBe(0);
        const record = join(scripts, "stream-scripts.startup.json");
        expect(JSON.parse(readFileSync(record, "utf8"))).toEqual([
          "leaderboard-service.js",
        ]);
        expect(
          JSON.parse(
            readFileSync(
              join(scripts, "stream-scripts.manifest.json"),
              "utf8",
            ).replace(/^\uFEFF/, ""),
          ).files,
        ).not.toContain("stream-scripts.startup.json");
        writeFileSync(pluginsPath(), "{}");
        expect(run({}, zip).status).toBe(0);
        expect(readFileSync(pluginsPath(), "utf8")).toBe("{}");
      });

      // @spec INST-019
      it("INST-019: records nothing when registration was skipped, so it is tried again", () => {
        const zip = shipped();
        expect(run({ STREAM_SCRIPTS_FIREBOT_RUNNING: "1" }, zip).status).toBe(
          0,
        );
        expect(existsSync(join(scripts, "stream-scripts.startup.json"))).toBe(
          false,
        );
        expect(run({}, zip).status).toBe(0);
        expect(read()).toEqual({ [ID]: entry });
      });

      // @spec INST-016
      it("INST-016: still registers when the older file does not name the script or cannot be read", () => {
        const legacyPath = join(scripts, "..", "startup-scripts-config.json");
        mkdirSync(join(scripts, ".."), { recursive: true });
        writeFileSync(legacyPath, "{ not json");
        expect(run().status).toBe(0);
        expect(read()).toEqual({ [ID]: entry });
      });

      // @spec INST-017
      it("INST-017: keeps every other entry and the file's own text", () => {
        const text =
          '{\n    "x": {\n        "id": "x",\n        "n": 1.50,\n        "s": "<&>\\u00e9"\n    }\n}\n';
        seed(text);
        expect(run().status).toBe(0);
        const updated = readFileSync(pluginsPath(), "utf8");
        expect(
          updated.startsWith(text.slice(0, text.lastIndexOf("}") - 1)),
        ).toBe(true);
        expect(read()).toEqual({
          x: { id: "x", n: 1.5, s: "<&>\u00e9" },
          [ID]: entry,
        });
      });

      // @spec INST-018
      it("INST-018: leaves the file alone and says so while Firebot is running", () => {
        seed("{}");
        const result = run({ STREAM_SCRIPTS_FIREBOT_RUNNING: "1" });
        expect(result.status, result.stderr).toBe(0);
        expect(readFileSync(pluginsPath(), "utf8")).toBe("{}");
        expect(result.stdout).toContain("Firebot is running");
        expect(result.stdout).toContain("leaderboard-service.js");
      });

      // @spec INST-018
      it("INST-018: never overwrites a file it cannot read as a JSON object", () => {
        const zip = shipped();
        for (const text of ["{ not json", "[1]"]) {
          seed(text);
          const result = run({}, zip);
          expect(result.status, result.stderr).toBe(0);
          expect(readFileSync(pluginsPath(), "utf8")).toBe(text);
          expect(result.stdout).toContain("add leaderboard-service.js");
        }
      });
    });

    describe("launching Firebot", () => {
      let fake, log;
      beforeEach(() => {
        log = join(root, "launched.txt");
        fake = join(root, "fake-firebot.cmd");
        writeFileSync(fake, `@echo off\r\necho %~1>> "${log}"\r\n`);
      });
      const waitForLog = () => {
        for (let i = 0; i < 100 && !existsSync(log); i++) {
          spawnSync("ping.exe", ["-n", "1", "127.0.0.1"]);
        }
        return existsSync(log) ? readFileSync(log, "utf8").trim() : "";
      };

      // @spec INST-010
      it("INST-010: starts Firebot with the installed setup file", () => {
        const zip = release("v1", ["a.js", "a.firebotsetup"]);
        const result = install(zip, {
          STREAM_SCRIPTS_NO_LAUNCH: undefined,
          FIREBOT_EXE: fake,
        });
        expect(result.status, result.stderr).toBe(0);
        expect(waitForLog()).toBe(join(scripts, "a.firebotsetup"));
        // Printed even when launched: Firebot can miss the path while it is still starting.
        expect(result.stdout).toContain(
          `import (File > Firebot Setups): ${join(scripts, "a.firebotsetup")}`,
        );
      });

      // @spec INST-010
      it("INST-010: does not start Firebot when STREAM_SCRIPTS_NO_LAUNCH is set", () => {
        const zip = release("v1", ["a.js", "a.firebotsetup"]);
        expect(install(zip, { FIREBOT_EXE: fake }).status).toBe(0);
        expect(existsSync(log)).toBe(false);
      });

      // @spec INST-011
      it("INST-011: still succeeds and prints the setup path when Firebot is not found", () => {
        const zip = release("v1", ["a.js", "a.firebotsetup"]);
        const result = install(zip, {
          STREAM_SCRIPTS_NO_LAUNCH: undefined,
          FIREBOT_EXE: join(root, "missing.exe"),
          LOCALAPPDATA: join(root, "no-local"),
        });
        expect(result.status, result.stderr).toBe(0);
        expect(result.stdout).toContain(join(scripts, "a.firebotsetup"));
      });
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
  },
);
