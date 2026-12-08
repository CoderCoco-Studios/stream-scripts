import { STOP_COUNTDOWN, type ParameterDefinition, type RunRequest, type ScriptResult } from "./types";

interface TickParams {
  endTime: number | string; // ms since epoch
  sourceName: string;
}

// @spec CD-001, CD-002
export function formatRemaining(msLeft: number): string {
  if (msLeft <= 0) {
    return "Starting now!";
  }
  const totalSeconds = Math.ceil(msLeft / 1000);
  const mm = String(Math.floor(totalSeconds / 60)).padStart(2, "0");
  const ss = String(totalSeconds % 60).padStart(2, "0");
  return `Stream starts in ${mm}:${ss}`;
}

export function getScriptManifest() {
  return {
    name: "Countdown Tick",
    description: "Writes the remaining time to an OBS text source.",
    author: "me",
    version: "1.0",
  };
}

export function getDefaultParameters(): Record<keyof TickParams, ParameterDefinition> {
  return {
    endTime: { type: "number", default: 0, title: "End time", description: "Countdown end (ms since epoch)" },
    sourceName: { type: "string", default: "Countdown", title: "Text source name", description: "OBS text source name" },
  };
}

// @spec CD-003, CD-004, CD-005
export function run(runRequest: RunRequest<TickParams>): ScriptResult {
  const endTime = Number(runRequest.parameters.endTime);
  const sourceName = runRequest.parameters.sourceName;

  if (!Number.isFinite(endTime) || !sourceName) {
    return { success: false, errorMessage: "endTime and sourceName are required.", effects: [] };
  }

  const msLeft = endTime - Date.now();
  const effects: ScriptResult["effects"] = [
    {
      type: "firebot:obs-set-source-text",
      textSourceName: sourceName,
      textSource: "static",
      text: formatRemaining(msLeft),
    },
  ];
  if (msLeft <= 0) {
    effects.push({ ...STOP_COUNTDOWN });
  }

  return { success: true, effects };
}
