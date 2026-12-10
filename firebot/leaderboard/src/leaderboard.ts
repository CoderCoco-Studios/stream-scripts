import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import {
  askIfStreamIsOver,
  forgetLiveStream,
  inArrivalOrder,
  liveStream,
  showError,
  type Account,
  type FirebotModules,
} from "./firebot";
import { rank, type Standing } from "./ranking";
import {
  announcement,
  countMessage,
  currentSession,
  endSession,
  forgetStreamStarted,
  isDue,
  justStartedAt,
  markStreamStarted,
  type Chatter,
} from "./session";
import { appendRecord, loadRecords, openSqlite, readStore, updateStore, type PointRecord } from "./store";
import { supportAward } from "./support";
import type { SqlJsStatic } from "sql.js";

export interface LeaderboardParams {
  place: number | string;
  sourceName: string;
  excludedUsers?: string;
  endStream?: boolean | string;
}

export interface RunRequest {
  parameters: LeaderboardParams;
  scriptDataDir: string;
  trigger: {
    type: "channel_reward" | "command" | "event" | "hotkey" | "manual";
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
  modules?: FirebotModules;
  firebot?: { accounts?: { streamer?: Account; bot?: Account } };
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
  type: "string" | "number" | "boolean";
  default: string | number | boolean;
  title: string;
  description: string;
}

const POINTS: Record<number, number> = { 1: 500, 2: 300, 3: 100 };
const NO_POINTS = "No points yet";

export function getScriptManifest() {
  return {
    name: "Leaderboard",
    description:
      "Awards points for first, second and third redemptions, chatting, subs, gifts, bits and raids, and shows a leaderboard.",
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
    excludedUsers: {
      type: "string",
      default: "",
      title: "Excluded usernames",
      description:
        "Accounts that earn no chat points, separated by commas. The streamer and bot accounts are always excluded. Used on the Chat Message event",
    },
    endStream: {
      type: "boolean",
      default: false,
      title: "End stream",
      description:
        "On a hotkey, or a command you send yourself: end the stream now and award the top chatter. Ignored on events",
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

function obsEffects({ parameters: { sourceName } }: RunRequest, standings: Standing[]): Effect[] {
  if (!sourceName?.trim()) return [];
  return [{ type: "firebot:obs-set-source-text", textSourceName: sourceName, textSource: "static", text: obsText(standings) }];
}

const botMessage = (message: string): Effect => ({ type: "firebot:chat", message, chatter: "Bot" });

const nothing = (): ScriptResult => ({ success: true, effects: [] });

function failed(error: unknown): ScriptResult {
  return { success: false, errorMessage: `Leaderboard: ${(error as Error).message}`, effects: [] };
}

interface Measurements {
  databaseMs: number;
  records?: number; // unknown when the run fails before reading them
  quiet?: boolean; // a successful run that is not worth a log line
}

function timed<T>(measurements: Measurements, work: () => T): T {
  const start = performance.now();
  try {
    return work();
  } finally {
    measurements.databaseMs += performance.now() - start;
  }
}

async function openTimed(measurements: Measurements) {
  const start = performance.now();
  try {
    return await openSqlite();
  } finally {
    measurements.databaseMs += performance.now() - start;
  }
}

function sameName(a: string | undefined, b: string | undefined): boolean {
  return !!a && !!b && a.toLowerCase() === b.toLowerCase();
}

function isAccount(account: Account | undefined, userId: string | undefined, username: string): boolean {
  if (!account?.loggedIn) return false;
  return (!!userId && userId === account.userId) || sameName(username, account.username);
}

// @spec LB-030
function isExcluded(list: unknown, names: (string | undefined)[]): boolean {
  const excluded = String(list ?? "")
    .split(",")
    .map((name) => name.trim().replace(/^@/, ""));
  return excluded.some((entry) => names.some((name) => sameName(name, entry)));
}

// Undefined when the message can earn nothing.
// @spec LB-029
function chatterOf({ trigger, parameters, firebot }: RunRequest): Chatter | undefined {
  const { userId, username, eventData = {} } = trigger.metadata;
  if (trigger.type !== "event" || !userId) return undefined;
  const { streamer, bot } = firebot?.accounts ?? {};
  if (isAccount(streamer, userId, username) || isAccount(bot, userId, username)) return undefined;
  const displayName = eventData.userDisplayName as string | undefined;
  if (isExcluded(parameters.excludedUsers, [username, displayName])) return undefined;
  return { userId, name: displayName || username };
}

// @spec LB-028, LB-031, LB-036, LB-038, LB-039, LB-051
async function performChat(runRequest: RunRequest, measurements: Measurements): Promise<ScriptResult> {
  const unchanged = () => {
    measurements.quiet = true;
    return nothing();
  };
  const chatter = chatterOf(runRequest);
  if (!chatter) return unchanged();
  // Taken before any wait: the message is timed from when it arrived, not from when it is counted.
  const arrivedAt = new Date();

  const dataDir = runRequest.scriptDataDir;
  const sqlite = await openTimed(measurements);
  // Asked before Twitch is, so that most messages need no network call.
  if (!timed(measurements, () => readStore(sqlite, dataDir, (db) => isDue(db, chatter.userId, arrivedAt.getTime())))) {
    return unchanged();
  }
  // The database is read afresh here, and nothing yields between that and the write.
  const counted = await inArrivalOrder(liveStream(runRequest.modules), (stream) =>
    timed(measurements, () =>
      updateStore(sqlite, dataDir, (db) => {
        const startedAt = stream?.startedAt ?? justStartedAt(db, arrivedAt.getTime());
        return startedAt === undefined ? undefined : countMessage(db, chatter, startedAt, arrivedAt);
      }),
    ),
  );
  if (!counted) return unchanged();
  const records = timed(measurements, () => loadRecords(sqlite, dataDir));
  measurements.records = records.length;
  return { success: true, effects: counted.award ? obsEffects(runRequest, rank(records)) : [] };
}

function log({ modules }: RunRequest, message: string): void {
  try {
    modules?.logger?.info?.(`Leaderboard: ${message}`);
  } catch {
    // Logging must never break a run.
  }
}

// Ends the open session, or the given one, and returns what to show. Undefined when there is
// nothing to end. Called through afterWaitingChat.
// @spec LB-050
function finishStream(
  sqlite: SqlJsStatic,
  runRequest: RunRequest,
  sessionId?: string,
): { effects: Effect[]; records: number } | undefined {
  const dataDir = runRequest.scriptDataDir;
  const ended = updateStore(sqlite, dataDir, (db) => endSession(db, new Date(), sessionId));
  if (!ended) return undefined;
  const records = loadRecords(sqlite, dataDir);
  return {
    effects: [...obsEffects(runRequest, rank(records)), botMessage(announcement(ended.winner))],
    records: records.length,
  };
}

// Runs `work` once every chat message that has already arrived is counted; later ones wait for it.
// The wait is bounded by the status check's timeout.
// @spec LB-040
function afterWaitingChat<T>(work: () => T): Promise<T> {
  return inArrivalOrder(Promise.resolve(), work);
}

// The run has already returned by the time the streamer answers, so the effects are handed to
// Firebot directly.
// @spec LB-042, LB-053
async function endAfterDialog(sqlite: SqlJsStatic, runRequest: RunRequest, sessionId: string): Promise<void> {
  let finished: ReturnType<typeof finishStream>;
  try {
    finished = await afterWaitingChat(() => finishStream(sqlite, runRequest, sessionId));
  } catch (error) {
    const problem = `the stream was not ended: ${(error as Error).message}`;
    log(runRequest, problem);
    showError(runRequest.modules, `Leaderboard: ${problem} Use the End stream hotkey or command to try again.`);
    return;
  }
  if (!finished) return;
  log(runRequest, "stream ended from the dialog");
  const { type, metadata } = runRequest.trigger;
  const { username, event, eventSource } = metadata;
  await runRequest.modules?.effectRunner?.processEffects?.({
    trigger: { type, metadata: { username, event, eventSource, eventData: {} } },
    effects: { id: randomUUID(), list: finished.effects.map((effect) => ({ ...effect, id: randomUUID() })) },
  });
}

// @spec LB-052
async function performStreamStarted(runRequest: RunRequest, measurements: Measurements): Promise<ScriptResult> {
  if (runRequest.trigger.type !== "event") return nothing();
  forgetLiveStream();
  const sqlite = await openTimed(measurements);
  timed(measurements, () => updateStore(sqlite, runRequest.scriptDataDir, (db) => markStreamStarted(db, new Date())));
  return nothing();
}

// @spec LB-041, LB-045, LB-046, LB-054
async function performStreamEnded(runRequest: RunRequest, measurements: Measurements): Promise<ScriptResult> {
  if (runRequest.trigger.type !== "event") return nothing();
  forgetLiveStream();
  const sqlite = await openTimed(measurements);
  const session = timed(measurements, () => {
    updateStore(sqlite, runRequest.scriptDataDir, forgetStreamStarted);
    return readStore(sqlite, runRequest.scriptDataDir, currentSession);
  });
  if (!session) return nothing();

  askIfStreamIsOver(
    runRequest.modules,
    session.leader,
    async (over) => {
      if (over) await endAfterDialog(sqlite, runRequest, session.id);
      else log(runRequest, "stream not ended: the dialog was cancelled or answered with something other than yes");
    },
    (error) => log(runRequest, `stream end dialog failed: ${error.message}`),
  );
  return nothing();
}

// The fallback for when the dialog is lost. A command counts only from the streamer, whatever
// restrictions Firebot has on it.
// @spec LB-047, LB-048, LB-049
async function performEndStream(runRequest: RunRequest, measurements: Measurements): Promise<ScriptResult> {
  const { type, metadata } = runRequest.trigger;
  const streamer = runRequest.firebot?.accounts?.streamer;
  const fromStreamer =
    type === "hotkey" || (type === "command" && isAccount(streamer, metadata.userId, metadata.username));
  if (!fromStreamer) return nothing();

  const sqlite = await openTimed(measurements);
  const finished = await afterWaitingChat(() => timed(measurements, () => finishStream(sqlite, runRequest)));
  if (!finished) return { success: true, effects: [botMessage("No stream to end")] };
  measurements.records = finished.records;
  return { success: true, effects: finished.effects };
}

// A redemption, a support event or a request to show the leaderboard.
// @spec LB-005, LB-006, LB-007, LB-011, LB-012, LB-013, LB-014, LB-017, LB-018, LB-019
async function performLeaderboard(runRequest: RunRequest, measurements: Measurements): Promise<ScriptResult> {
  const fromEvent = isTwitchEvent(runRequest.trigger);
  // An event run has no Place: the event decides what is recorded.
  const place = fromEvent ? undefined : parsePlace(runRequest.parameters.place);
  if (!fromEvent && place === undefined) {
    return { success: false, errorMessage: "Place must be 0, 1, 2 or 3.", effects: [] };
  }

  // The only await: from here on nothing yields, so two runs cannot interleave.
  const sqlite = await openTimed(measurements);
  const records: PointRecord[] = timed(measurements, () => {
    if (fromEvent) {
      recordSupport(sqlite, runRequest);
    } else if (place) {
      recordPlacement(sqlite, runRequest, place);
    }
    return loadRecords(sqlite, runRequest.scriptDataDir);
  });
  measurements.records = records.length;

  const standings = rank(records);
  const effects = obsEffects(runRequest, standings);
  if (place === 0) effects.push(botMessage(chatText(standings)));
  return { success: true, effects };
}

async function perform(runRequest: RunRequest, measurements: Measurements): Promise<ScriptResult> {
  const { trigger, parameters } = runRequest;
  try {
    if (isTwitchEvent(trigger)) {
      const event = trigger.metadata.event?.id;
      if (event === "chat-message") return await performChat(runRequest, measurements);
      if (event === "stream-online") return await performStreamStarted(runRequest, measurements);
      if (event === "stream-offline") return await performStreamEnded(runRequest, measurements);
    } else if (parameters.endStream === true || parameters.endStream === "true") {
      return await performEndStream(runRequest, measurements);
    }
    return await performLeaderboard(runRequest, measurements);
  } catch (error) {
    return failed(error);
  }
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
    if (!(success && measurements.quiet)) logRun(runRequest, success, performance.now() - start, measurements);
  }
}
