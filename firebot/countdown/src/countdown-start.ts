import { LOOP_LIST_ID, STOP_COUNTDOWN, type ParameterDefinition, type RunRequest, type ScriptResult } from "./types";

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
    minutes: { type: "number", default: 5, title: "Minutes", description: "Countdown length in minutes" },
    sourceName: { type: "string", default: "Countdown", title: "Text source name", description: "OBS text source name" },
  };
}

// @spec CD-005, CD-006, CD-007
export function run(runRequest: RunRequest<StartParams>): ScriptResult {
  const minutes = Number(runRequest.parameters.minutes);
  const sourceName = runRequest.parameters.sourceName;

  if (!Number.isFinite(minutes) || minutes <= 0 || !sourceName) {
    return { success: false, errorMessage: "minutes must be above 0 and sourceName is required.", effects: [] };
  }

  const endTime = Date.now() + minutes * 60000;
  // An upper bound: the tick ends the loop when it reaches zero. The two spare passes cover
  // the tick at zero and a delay that fires slightly early.
  const ticks = Math.ceil(minutes * 60) + 2;

  return {
    success: true,
    effects: [
      { ...STOP_COUNTDOWN },
      {
        type: "firebot:loopeffects",
        loopMode: "count",
        loopCount: String(ticks),
        effectList: {
          id: LOOP_LIST_ID,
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
