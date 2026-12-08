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
    const result = tick.run({ parameters: { endTime: String(Date.now() + 272_000), sourceName: "Countdown" } });
    expect(result.effects).toEqual([
      {
        type: "firebot:obs-set-source-text",
        textSourceName: "Countdown",
        textSource: "static",
        text: "Stream starts in 04:32",
      },
    ]);
  });

  // @spec CD-009
  it("CD-009: the tick ends the loop at zero", () => {
    const result = tick.run({ parameters: { endTime: Date.now(), sourceName: "Countdown" } });
    const [, loop] = start.run({ parameters: { minutes: 5, sourceName: "Countdown" } }).effects;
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
    for (const parameters of [{ endTime: "soon", sourceName: "Countdown" }, { endTime: 1, sourceName: "" }]) {
      expect(tick.run({ parameters })).toMatchObject({ success: false, effects: [] });
    }
  });

  // @spec CD-005
  it("CD-005: loops the tick once a second", () => {
    const [, loop] = start.run({ parameters: { minutes: "5", sourceName: "Countdown" } }).effects;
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
    const [stop, loop] = start.run({ parameters: { minutes: 5, sourceName: "Countdown" } }).effects;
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
    for (const parameters of [{ minutes: 0, sourceName: "Countdown" }, { minutes: 5, sourceName: "" }]) {
      expect(start.run({ parameters })).toMatchObject({ success: false, effects: [] });
    }
  });
});
