// Fixed ID of the looped effect list, so it can be stopped from outside the loop.
export const LOOP_LIST_ID = "stream-scripts-countdown";

// Ends the countdown loop. Without bubbling, Firebot only ends the current pass.
export const STOP_COUNTDOWN = {
  type: "firebot:stop-effect-execution",
  target: "specificList",
  listId: LOOP_LIST_ID,
  bubbleStop: true,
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
}

export interface ParameterDefinition {
  type: "string" | "number";
  default: string | number;
  title: string;
  description: string;
}
