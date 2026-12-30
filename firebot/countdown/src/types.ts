// Fixed ID of the looped effect list, so it can be stopped from outside the loop.
export const LOOP_LIST_ID = "stream-scripts-countdown";

// Ends the countdown loop. Without bubbling, Firebot only ends the current pass.
export const STOP_COUNTDOWN = {
  type: "firebot:stop-effect-execution",
  target: "specificList",
  listId: LOOP_LIST_ID,
  bubbleStop: true,
};

export const DEFAULT_COUNTDOWN_TEXT = "Stream starts in {mm}:{ss}";
export const DEFAULT_FINISHED_TEXT = "Starting now!";

export const TEXT_PARAMETERS: Record<
  "countdownText" | "finishedText",
  ParameterDefinition
> = {
  countdownText: {
    type: "string",
    default: DEFAULT_COUNTDOWN_TEXT,
    title: "Countdown text",
    description:
      "Shown while counting. Tokens: {h} hours, {m} or {mm} minutes, {ss} seconds",
  },
  finishedText: {
    type: "string",
    default: DEFAULT_FINISHED_TEXT,
    title: "Finished text",
    description: "Shown at zero. Leave empty to blank the source",
  },
};

export interface Effect {
  type: string;
  [field: string]: unknown;
}

export interface ScriptResult {
  success: boolean;
  errorMessage?: string;
  effects: Effect[];
}

export interface RunRequest<P> {
  parameters: P;
  // Where Firebot keeps this script's data, and Firebot's logger; absent where Firebot gives none.
  scriptDataDir?: string;
  modules?: {
    logger?: {
      info?: (message: string) => void;
      warn?: (message: string) => void;
      error?: (message: string) => void;
    };
  };
}

// The countdown that is running, kept between runs of the two scripts.
export interface CountdownState {
  endTime: number;
  finished: boolean;
}
export const COUNTDOWN_STATE = Symbol.for("stream-scripts.countdown");

export interface ParameterDefinition {
  type: "string" | "number";
  default: string | number;
  title: string;
  description: string;
}
