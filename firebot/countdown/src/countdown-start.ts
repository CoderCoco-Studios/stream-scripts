import { VERSION } from "./version";
import { logFor } from "../../../shared/log";
import {
  DEFAULT_COUNTDOWN_TEXT,
  DEFAULT_FINISHED_TEXT,
  LOOP_LIST_ID,
  STOP_COUNTDOWN,
  TEXT_PARAMETERS,
  type ParameterDefinition,
  COUNTDOWN_STATE,
  type CountdownState,
  type RunRequest,
  type ScriptResult,
} from "./types";

interface StartParams {
  minutes: number | string;
  sourceName: string;
  countdownText?: string;
  finishedText?: string;
}

const TICK_SCRIPT = "countdown-tick.js";

export function getScriptManifest() {
  return {
    name: "Countdown Start",
    description:
      "Starts a countdown that updates an OBS text source every second.",
    author: "me",
    version: VERSION,
  };
}

export function getDefaultParameters(): Record<
  keyof StartParams,
  ParameterDefinition
> {
  return {
    minutes: {
      type: "number",
      default: 5,
      title: "Minutes",
      description: "Countdown length in minutes",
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

// @spec CD-005, CD-006, CD-007, CD-011, CD-012
export function run(runRequest: RunRequest<StartParams>): ScriptResult {
  const minutes = Number(runRequest.parameters.minutes);
  const sourceName = runRequest.parameters.sourceName;
  // Effects saved before these parameters existed do not carry them.
  const countdownText =
    runRequest.parameters.countdownText || DEFAULT_COUNTDOWN_TEXT;
  const finishedText =
    runRequest.parameters.finishedText ?? DEFAULT_FINISHED_TEXT;

  if (!Number.isFinite(minutes) || minutes <= 0 || !sourceName) {
    return {
      success: false,
      errorMessage: "minutes must be above 0 and sourceName is required.",
      effects: [],
    };
  }

  const endTime = Date.now() + minutes * 60000;
  // @spec LOG-005, LOG-009
  const log = logFor(
    "countdown",
    "Countdown",
    runRequest.scriptDataDir,
    runRequest.modules?.logger,
  );
  const holder = globalThis as unknown as Record<
    symbol,
    CountdownState | undefined
  >;
  const running = holder[COUNTDOWN_STATE];
  if (running && !running.finished && running.endTime > Date.now()) {
    log.info("replaced the countdown that was still running");
  }
  holder[COUNTDOWN_STATE] = { endTime, finished: false };
  log.info(
    `version ${VERSION} started a countdown of ${minutes} minutes for the text source "${sourceName}"`,
  );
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
                countdownText: { type: "string", value: countdownText },
                finishedText: { type: "string", value: finishedText },
              },
            },
            { type: "firebot:delay", delay: 1 },
          ],
        },
      },
    ],
  };
}
