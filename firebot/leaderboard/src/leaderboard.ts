import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { rank, type Standing } from "./ranking";
import { appendRecord, loadRecords, openSqlite, type PointRecord } from "./store";
import { supportAward } from "./support";
import type { SqlJsStatic } from "sql.js";

export interface LeaderboardParams {
  place: number | string;
  sourceName: string;
}

export interface RunRequest {
  parameters: LeaderboardParams;
  scriptDataDir: string;
  trigger: {
    type: "channel_reward" | "command" | "event" | "manual";
    metadata: {
      username: string;
      userId?: string;
      userDisplayName?: string;
      redemptionId?: string;
      // Present when an event ran the script.
      event?: { id: string };
      eventSource?: { id: string };
      eventData?: Record<string, unknown>;
    };
  };
  // Firebot's logger, a winston logger.
  modules?: { logger?: { info?: (message: string) => void } };
}

export interface Effect {
  type: string;
  [field: string]: unknown;
}

export interface ScriptResult {
  success: boolean;
  errorMessage?: string;
  effects: Effect[];
}

export interface ParameterDefinition {
  type: "string" | "number";
  default: string | number;
  title: string;
  description: string;
}

const POINTS: Record<number, number> = { 1: 500, 2: 300, 3: 100 };
const NO_POINTS = "No points yet";

export function getScriptManifest() {
  return {
    name: "Leaderboard",
    description: "Awards points for first, second and third redemptions, subs, gifts, bits and raids, and shows a leaderboard.",
    author: "me",
    version: "1.0",
  };
}

// @spec LB-016
export function getDefaultParameters(): Record<keyof LeaderboardParams, ParameterDefinition> {
  return {
    place: {
      type: "number",
      default: 0,
      title: "Place",
      description: "1, 2 or 3 records that placement. 0 only shows the leaderboard. Ignored on events",
    },
    sourceName: {
      type: "string",
      default: "",
      title: "Text source name",
      description: "OBS text source to update. Leave empty to leave OBS alone",
    },
  };
}

// Number() reads a blank string as 0, so blanks are rejected first.
// @spec LB-005
function parsePlace(value: unknown): number | undefined {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return undefined;
  const place = Number(value);
  return [0, 1, 2, 3].includes(place) ? place : undefined;
}

// @spec LB-001, LB-002, LB-003, LB-004
function recordPlacement(sqlite: SqlJsStatic, { scriptDataDir, trigger }: RunRequest, place: number): void {
  const { userId, userDisplayName, username, redemptionId } = trigger.metadata;
  if (trigger.type !== "channel_reward" || !userId) return;
  if (redemptionId && loadRecords(sqlite, scriptDataDir).some((record) => record.data.redemptionId === redemptionId)) {
    return;
  }

  appendRecord(sqlite, scriptDataDir, {
    id: randomUUID(),
    userId,
    user: userDisplayName || username,
    at: new Date().toISOString(),
    points: POINTS[place],
    data: { type: "placement", place, ...(redemptionId ? { redemptionId } : {}) },
  });
}

// A simulated or manually fired event keeps the Twitch source but has the trigger type "manual".
function isTwitchEvent({ type, metadata }: RunRequest["trigger"]): boolean {
  return (type === "event" || type === "manual") && metadata.eventSource?.id === "twitch";
}

// @spec LB-025, LB-026
function recordSupport(sqlite: SqlJsStatic, { scriptDataDir, trigger }: RunRequest): void {
  const { userId, username, event, eventData = {} } = trigger.metadata;
  if (trigger.type !== "event" || !userId) return;
  const award = supportAward(event?.id, eventData);
  if (!award) return;

  appendRecord(sqlite, scriptDataDir, {
    id: randomUUID(),
    userId,
    user: (eventData.userDisplayName as string | undefined) || username,
    at: new Date().toISOString(),
    ...award,
  });
}

// @spec LB-011, LB-015
function obsText(standings: Standing[]): string {
  if (standings.length === 0) return NO_POINTS;
  const lines = standings.map(({ name, score }, index) => `${index + 1}. ${name} - ${score} pts`);
  return ["🏆 Leaderboard", ...lines].join("\n");
}

// @spec LB-013, LB-015
function chatText(standings: Standing[]): string {
  if (standings.length === 0) return NO_POINTS;
  return `🏆 ${standings.map(({ name, score }, index) => `${index + 1}. ${name} (${score})`).join(" | ")}`;
}

interface Measurements {
  databaseMs: number;
  records?: number; // unknown when the run fails before reading them
}

// @spec LB-005, LB-006, LB-007, LB-011, LB-012, LB-013, LB-014, LB-017, LB-018, LB-019
async function perform(runRequest: RunRequest, measurements: Measurements): Promise<ScriptResult> {
  const fromEvent = isTwitchEvent(runRequest.trigger);
  // An event run has no Place: the event decides what is recorded.
  const place = fromEvent ? undefined : parsePlace(runRequest.parameters.place);
  if (!fromEvent && place === undefined) {
    return { success: false, errorMessage: "Place must be 0, 1, 2 or 3.", effects: [] };
  }

  let records: PointRecord[];
  const databaseStart = performance.now();
  try {
    // The only await: from here on nothing yields, so two runs cannot interleave.
    const sqlite = await openSqlite();
    if (fromEvent) {
      recordSupport(sqlite, runRequest);
    } else if (place) {
      recordPlacement(sqlite, runRequest, place);
    }
    records = loadRecords(sqlite, runRequest.scriptDataDir);
  } catch (error) {
    return { success: false, errorMessage: `Leaderboard: ${(error as Error).message}`, effects: [] };
  } finally {
    measurements.databaseMs = performance.now() - databaseStart;
  }
  measurements.records = records.length;
  const standings = rank(records);

  const effects: Effect[] = [];
  const sourceName = runRequest.parameters.sourceName;
  if (sourceName?.trim()) {
    effects.push({
      type: "firebot:obs-set-source-text",
      textSourceName: sourceName,
      textSource: "static",
      text: obsText(standings),
    });
  }
  if (place === 0) {
    effects.push({ type: "firebot:chat", message: chatText(standings), chatter: "Bot" });
  }
  return { success: true, effects };
}

// Nothing about a viewer goes in the line. Error messages are left out too, as they hold paths.
// @spec LB-027
function logRun({ modules, trigger }: RunRequest, success: boolean, totalMs: number, measured: Measurements): void {
  try {
    modules?.logger?.info?.(
      `Leaderboard: trigger=${trigger.type} success=${success} total=${Math.round(totalMs)}ms ` +
        `database=${Math.round(measured.databaseMs)}ms records=${measured.records ?? "unknown"}`,
    );
  } catch {
    // Logging must never break a run.
  }
}

// @spec LB-027
export async function run(runRequest: RunRequest): Promise<ScriptResult> {
  const start = performance.now();
  const measurements: Measurements = { databaseMs: 0 };
  let success = false;
  try {
    const result = await perform(runRequest, measurements);
    success = result.success;
    return result;
  } finally {
    logRun(runRequest, success, performance.now() - start, measurements);
  }
}
