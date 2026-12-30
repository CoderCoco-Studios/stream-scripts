import { VERSION } from "./version";
import { logFor } from "../../../shared/log";
import {
  DEFAULT_COUNTDOWN_TEXT,
  DEFAULT_FINISHED_TEXT,
  STOP_COUNTDOWN,
  TEXT_PARAMETERS,
  COUNTDOWN_STATE,
  type CountdownState,
  type ParameterDefinition,
  type RunRequest,
  type ScriptResult,
} from "./types";

interface TickParams {
  endTime: number | string; // ms since epoch
  sourceName: string;
  countdownText?: string;
  finishedText?: string;
}

// @spec CD-001, CD-002, CD-010, CD-012
export function formatRemaining(
  msLeft: number,
  countdownText?: string,
  finishedText: string = DEFAULT_FINISHED_TEXT,
): string {
  if (msLeft <= 0) {
    return finishedText;
  }
  const template = countdownText || DEFAULT_COUNTDOWN_TEXT;
  const totalSeconds = Math.ceil(msLeft / 1000);
  const totalMinutes = Math.floor(totalSeconds / 60);
  // Minutes only wrap at 60 when the text has somewhere to show the hours.
  const minutes = template.includes("{h}") ? totalMinutes % 60 : totalMinutes;
  const tokens: Record<string, string> = {
    h: String(Math.floor(totalMinutes / 60)),
    m: String(minutes),
    mm: String(minutes).padStart(2, "0"),
    ss: String(totalSeconds % 60).padStart(2, "0"),
  };
  return template.replace(
    /\{(h|mm|m|ss)\}/g,
    (_, name: string) => tokens[name],
  );
}

export function getScriptManifest() {
  return {
    name: "Countdown Tick",
    description: "Writes the remaining time to an OBS text source.",
    author: "me",
    version: VERSION,
  };
}

export function getDefaultParameters(): Record<
  keyof TickParams,
  ParameterDefinition
> {
  return {
    endTime: {
      type: "number",
      default: 0,
      title: "End time",
      description: "Countdown end (ms since epoch)",
    },
    sourceName: {
      type: "string",
      default: "Countdown",
      title: "Text source name",
      description: "OBS text source name",
    },
    ...TEXT_PARAMETERS,
  };
}

// @spec CD-003, CD-004, CD-005
export function run(runRequest: RunRequest<TickParams>): ScriptResult {
  const endTime = Number(runRequest.parameters.endTime);
  const { sourceName, countdownText, finishedText } = runRequest.parameters;

  if (!Number.isFinite(endTime) || !sourceName) {
    return {
      success: false,
      errorMessage: "endTime and sourceName are required.",
      effects: [],
    };
  }

  const msLeft = endTime - Date.now();
  const effects: ScriptResult["effects"] = [
    {
      type: "firebot:obs-set-source-text",
      textSourceName: sourceName,
      textSource: "static",
      text: formatRemaining(msLeft, countdownText, finishedText),
    },
  ];
  if (msLeft <= 0) {
    effects.push({ ...STOP_COUNTDOWN });
    // @spec LOG-009
    const state = (
      globalThis as unknown as Record<symbol, CountdownState | undefined>
    )[COUNTDOWN_STATE];
    if (!state?.finished || state.endTime !== endTime) {
      if (state && state.endTime === endTime) {
        state.finished = true;
      }
      logFor(
        "countdown",
        "Countdown",
        runRequest.scriptDataDir,
        runRequest.modules?.logger,
      ).info("finished");
    }
  }

  return { success: true, effects };
}
