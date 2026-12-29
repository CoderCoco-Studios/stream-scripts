// The time the script reads and the memory it keeps between runs. A practice stage runs a call
// inside a scope that supplies both, so the real script code can run against a pretend clock and a
// memory of its own; a call outside any scope reads real time and the real memory.
import { AsyncLocalStorage } from "node:async_hooks";

export interface Scope {
  // The pretend time, in milliseconds since 1970.
  now(): number;
  // The script's memory for the duration of the scope.
  memory: object;
}

const scopes = new AsyncLocalStorage<Scope>();

// Runs `work`, and everything it waits for, inside `scope`.
// @spec PRC-043, PRC-044
export function inScope<T>(scope: Scope, work: () => T): T {
  return scopes.run(scope, work);
}

// @spec PRC-043, PRC-045
export const nowMs = (): number => scopes.getStore()?.now() ?? Date.now();

// @spec PRC-043, PRC-045
export const nowDate = (): Date => new Date(nowMs());

// @spec PRC-044, PRC-045
export const scopedMemory = (): object | undefined => scopes.getStore()?.memory;

// Whether the call is a practice stage's, whose runs must leave no trace outside the practice folder.
// @spec PRC-055
export const inPractice = (): boolean => scopes.getStore() !== undefined;
