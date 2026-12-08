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
  description: string;
}
