import type { ParameterDefinition, RunRequest, ScriptResult } from "./types";

interface StartParams {
  minutes: number | string;
  sourceName: string;
}

const TICK_SCRIPT = "countdown-tick.js";

export function getScriptManifest() {
  return {
    name: "Countdown Start",
    description: "Starts a countdown that updates an OBS text source every second.",
    author: "me",
    version: "1.0",
  };
}

export function getDefaultParameters(): Record<keyof StartParams, ParameterDefinition> {
  return {
    minutes: { type: "number", default: 5, description: "Countdown length in minutes" },
    sourceName: { type: "string", default: "Countdown", description: "OBS text source name" },
  };
}

// @spec CD-005, CD-006
export function run(runRequest: RunRequest<StartParams>): ScriptResult {
  const minutes = Number(runRequest.parameters.minutes);
  const sourceName = runRequest.parameters.sourceName;

  if (!Number.isFinite(minutes) || minutes <= 0 || !sourceName) {
    return { success: false, errorMessage: "minutes must be above 0 and sourceName is required.", effects: [] };
  }

  const endTime = Date.now() + minutes * 60000;
  // One tick per second, plus a final one that lands on "Starting now!".
  const ticks = Math.ceil(minutes * 60) + 1;

  return {
    success: true,
    effects: [
      {
        type: "firebot:loopeffects",
        loopMode: "count",
        loopCount: String(ticks),
        effectList: {
          list: [
            {
              type: "firebot:customscript",
              scriptName: TICK_SCRIPT,
              parameters: {
                endTime: { type: "number", value: endTime },
                sourceName: { type: "string", value: sourceName },
              },
            },
            { type: "firebot:delay", delay: 1 },
          ],
        },
      },
    ],
  };
}
