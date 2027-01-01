import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadData, saveData } from "../src/data";
import { DEFAULT_SETTINGS } from "../src/model";

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "quiz-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("the quiz's data file", () => {
  // @spec QZ-003
  it("is saved by renaming a temporary file over it, and read back", () => {
    const loaded = loadData(dir);
    loaded.data.settings.intervalMinutes = 20;
    saveData(dir, loaded);
    expect(fs.readdirSync(dir)).toEqual(["quiz.json"]);
    expect(loadData(dir).data.settings.intervalMinutes).toBe(20);
  });

  // @spec QZ-069
  it("reports a file that cannot be written instead of throwing", () => {
    const loaded = loadData(dir);
    fs.mkdirSync(path.join(dir, "quiz.json"));
    expect(saveData(dir, loaded)).toBe(false);
  });

  it("starts from the defaults when there is no file", () => {
    const { data, faulty } = loadData(dir);
    expect(data.settings).toEqual(DEFAULT_SETTINGS);
    expect(data.questions).toEqual([]);
    expect(faulty).toBe(false);
  });

  // @spec QZ-004
  it("leaves a file that is not valid untouched, runs on the defaults and never overwrites it", () => {
    fs.writeFileSync(path.join(dir, "quiz.json"), "{ not json");
    const loaded = loadData(dir);
    expect(loaded.faulty).toBe(true);
    expect(loaded.data.settings).toEqual(DEFAULT_SETTINGS);
    expect(saveData(dir, loaded)).toBe(false);
    expect(fs.readFileSync(path.join(dir, "quiz.json"), "utf8")).toBe(
      "{ not json",
    );
  });

  // @spec QZ-039, QZ-047
  it("drops a reward with no whole number of stars and an answer nobody could type", () => {
    fs.writeFileSync(
      path.join(dir, "quiz.json"),
      JSON.stringify({
        settings: {
          rewards: [
            { name: "Bad", cost: 5, stars: -1 },
            { name: "Good", cost: 5, stars: 2 },
          ],
        },
        questions: [
          {
            id: "x",
            question: "Q",
            answer: "!!",
            category: "C",
            stars: 1,
          },
        ],
      }),
    );
    const { data } = loadData(dir);
    expect(data.settings.rewards.map(({ name }) => name)).toEqual(["Good"]);
    expect(data.settings.rewards[0].key).toBeTruthy();
    expect(data.questions).toHaveLength(0);
  });

  // @spec QZ-082
  it("replaces a saved 30-second window the streamer did not choose, and keeps one they did", () => {
    const write = (settings: Record<string, unknown>) =>
      fs.writeFileSync(
        path.join(dir, "quiz.json"),
        JSON.stringify({ settings, questions: [], winners: [] }),
      );
    write({ guessSeconds: 30 });
    expect(loadData(dir).data.settings.guessSeconds).toBe(90);
    write({ guessSeconds: 30, guessChosen: true });
    expect(loadData(dir).data.settings).toMatchObject({
      guessSeconds: 30,
      guessChosen: true,
    });
    write({ guessSeconds: 45 });
    expect(loadData(dir).data.settings.guessSeconds).toBe(45);
    write({});
    expect(loadData(dir).data.settings.guessSeconds).toBe(90);
  });

  // @spec QZ-073
  it("keeps the local AI settings and mends bad ones", () => {
    fs.writeFileSync(
      path.join(dir, "quiz.json"),
      JSON.stringify({
        settings: {
          localAi: {
            on: true,
            model: "qwen3:0.6b",
            address: "http://localhost:1234",
          },
        },
      }),
    );
    expect(loadData(dir).data.settings.localAi).toEqual({
      on: true,
      model: "qwen3:0.6b",
      address: "http://localhost:1234",
    });
    fs.writeFileSync(
      path.join(dir, "quiz.json"),
      JSON.stringify({
        settings: {
          localAi: { on: "yes", model: 5, address: "https://example.com" },
        },
      }),
    );
    expect(loadData(dir).data.settings.localAi).toEqual(
      DEFAULT_SETTINGS.localAi,
    );
  });

  // @spec QZ-072
  it("replaces a cloud model name with the default", () => {
    fs.writeFileSync(
      path.join(dir, "quiz.json"),
      JSON.stringify({
        settings: { localAi: { on: true, model: "gpt-oss:120b-cloud" } },
      }),
    );
    expect(loadData(dir).data.settings.localAi.model).toBe(
      DEFAULT_SETTINGS.localAi.model,
    );
  });

  it("mends fields that are missing or the wrong type", () => {
    fs.writeFileSync(
      path.join(dir, "quiz.json"),
      JSON.stringify({
        settings: { intervalMinutes: "soon", ownWeight: 5 },
        questions: [
          {
            id: "x",
            question: "Q",
            answer: "A",
            category: "C",
            stars: 2,
          },
          { nope: 1 },
        ],
      }),
    );
    const { data, faulty } = loadData(dir);
    expect(faulty).toBe(false);
    expect(data.settings.intervalMinutes).toBe(40);
    expect(data.settings.ownWeight).toBe(5);
    expect(data.questions).toHaveLength(1);
    expect(data.questions[0]).toMatchObject({
      extra: [],
      hints: [],
      quote: false,
      source: "own",
    });
  });
});
