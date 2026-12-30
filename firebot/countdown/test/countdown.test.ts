import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as start from "../src/countdown-start";
import * as tick from "../src/countdown-tick";

describe("countdown", () => {
  beforeEach(() => vi.useFakeTimers({ now: 1_000_000 }));
  afterEach(() => vi.useRealTimers());

  // @spec CD-001
  it("CD-001: shows mm:ss rounded up", () => {
    expect(tick.formatRemaining(272_000)).toBe("Stream starts in 04:32");
    expect(tick.formatRemaining(1)).toBe("Stream starts in 00:01");
  });

  // @spec CD-002
  it("CD-002: shows the finished text at zero or below", () => {
    expect(tick.formatRemaining(0)).toBe("Starting now!");
    expect(tick.formatRemaining(-5)).toBe("Starting now!");
  });

  // @spec CD-003
  it("CD-003: returns one OBS text effect", () => {
    const result = tick.run({
      parameters: {
        endTime: String(Date.now() + 272_000),
        sourceName: "Countdown",
      },
    });
    expect(result.effects).toEqual([
      {
        type: "firebot:obs-set-source-text",
        textSourceName: "Countdown",
        textSource: "static",
        text: "Stream starts in 04:32",
      },
    ]);
  });

  // @spec CD-010
  it("CD-010: fills the time tokens of a custom countdown text", () => {
    expect(tick.formatRemaining(3_905_000, "{h}h {mm}m {ss}s")).toBe(
      "1h 05m 05s",
    );
    expect(tick.formatRemaining(3_905_000, "{mm}:{ss}")).toBe("65:05");
    expect(tick.formatRemaining(65_000, "{m}:{ss} ({m} min) {nope}")).toBe(
      "1:05 (1 min) {nope}",
    );
  });

  // @spec CD-011
  it("CD-011: passes both texts from the start script to the tick", () => {
    const [, loop] = start.run({
      parameters: {
        minutes: 5,
        sourceName: "Countdown",
        countdownText: "Soon: {m}",
        finishedText: "",
      },
    }).effects;
    const [nested] = (
      loop.effectList as {
        list: { parameters: Record<string, { value: unknown }> }[];
      }
    ).list;
    const parameters = Object.fromEntries(
      Object.entries(nested.parameters).map(([key, p]) => [key, p.value]),
    );
    expect(
      tick.run({ parameters: parameters as never }).effects[0],
    ).toMatchObject({ text: "Soon: 5" });
    vi.advanceTimersByTime(300_000);
    expect(
      tick.run({ parameters: parameters as never }).effects[0],
    ).toMatchObject({ text: "" });
  });

  // @spec CD-012
  it("CD-012: falls back to the default texts", () => {
    const [, loop] = start.run({
      parameters: { minutes: 5, sourceName: "Countdown", countdownText: "" },
    }).effects;
    expect(loop).toMatchObject({
      effectList: {
        list: [
          {
            parameters: {
              countdownText: { value: "Stream starts in {mm}:{ss}" },
              finishedText: { value: "Starting now!" },
            },
          },
          { type: "firebot:delay" },
        ],
      },
    });
  });

  // @spec CD-009
  it("CD-009: the tick ends the loop at zero", () => {
    const result = tick.run({
      parameters: { endTime: Date.now(), sourceName: "Countdown" },
    });
    const [, loop] = start.run({
      parameters: { minutes: 5, sourceName: "Countdown" },
    }).effects;
    expect(result.effects).toEqual([
      expect.objectContaining({ text: "Starting now!" }),
      {
        type: "firebot:stop-effect-execution",
        target: "specificList",
        listId: (loop.effectList as { id: string }).id,
        bubbleStop: true,
      },
    ]);
  });

  // @spec CD-004
  it("CD-004: rejects bad tick parameters", () => {
    for (const parameters of [
      { endTime: "soon", sourceName: "Countdown" },
      { endTime: 1, sourceName: "" },
    ]) {
      expect(tick.run({ parameters })).toMatchObject({
        success: false,
        effects: [],
      });
    }
  });

  // @spec CD-005
  it("CD-005: loops the tick once a second", () => {
    const [, loop] = start.run({
      parameters: { minutes: "5", sourceName: "Countdown" },
    }).effects;
    expect(loop).toMatchObject({
      type: "firebot:loopeffects",
      loopMode: "count",
      loopCount: "302",
      effectList: {
        list: [
          {
            type: "firebot:customscript",
            scriptName: "countdown-tick.js",
            parameters: { endTime: { value: Date.now() + 300_000 } },
          },
          { type: "firebot:delay", delay: 1 },
        ],
      },
    });
  });

  // @spec CD-007
  it("CD-007: stops a running countdown before starting", () => {
    const [stop, loop] = start.run({
      parameters: { minutes: 5, sourceName: "Countdown" },
    }).effects;
    expect(stop).toEqual({
      type: "firebot:stop-effect-execution",
      target: "specificList",
      listId: (loop.effectList as { id: string }).id,
      bubbleStop: true,
    });
    expect((loop.effectList as { id: string }).id).toBeTruthy();
  });

  // @spec CD-008
  it("CD-008: gives every parameter a title", () => {
    for (const script of [start, tick]) {
      for (const definition of Object.values(script.getDefaultParameters())) {
        expect(definition.title).toBeTruthy();
      }
    }
  });

  // @spec CD-006
  it("CD-006: rejects bad start parameters", () => {
    for (const parameters of [
      { minutes: 0, sourceName: "Countdown" },
      { minutes: 5, sourceName: "" },
    ]) {
      expect(start.run({ parameters })).toMatchObject({
        success: false,
        effects: [],
      });
    }
  });
});
