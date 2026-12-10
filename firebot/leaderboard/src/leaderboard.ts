import { randomUUID } from "node:crypto";
import { rank, type Standing } from "./ranking";
import { appendRecord, loadRecords, openSqlite } from "./store";
import type { SqlJsStatic } from "sql.js";

export interface LeaderboardParams {
  place: number | string;
  sourceName: string;
}

export interface RunRequest {
  parameters: LeaderboardParams;
  scriptDataDir: string;
  trigger: {
    type: "channel_reward" | "command" | "manual";
    metadata: {
      username: string;
      userId?: string;
      userDisplayName?: string;
      redemptionId?: string;
    };
  };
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
    description: "Records first, second and third redemptions and shows a points leaderboard.",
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
      description: "1, 2 or 3 records that placement. 0 only shows the leaderboard",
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

// @spec LB-005, LB-006, LB-007, LB-011, LB-012, LB-013, LB-014, LB-017, LB-018
export async function run(runRequest: RunRequest): Promise<ScriptResult> {
  const place = parsePlace(runRequest.parameters.place);
  if (place === undefined) {
    return { success: false, errorMessage: "Place must be 0, 1, 2 or 3.", effects: [] };
  }

  let standings: Standing[];
  try {
    // The only await: from here on nothing yields, so two runs cannot interleave.
    const sqlite = await openSqlite();
    if (place > 0) {
      recordPlacement(sqlite, runRequest, place);
    }
    standings = rank(loadRecords(sqlite, runRequest.scriptDataDir));
  } catch (error) {
    return { success: false, errorMessage: `Leaderboard: ${(error as Error).message}`, effects: [] };
  }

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
