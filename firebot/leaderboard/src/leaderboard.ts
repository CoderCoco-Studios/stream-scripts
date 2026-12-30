import { randomUUID } from "node:crypto";
import * as path from "node:path";
import { performance } from "node:perf_hooks";
import { inPractice, nowDate } from "./clock";
import {
  activeViewers,
  isRecordedActive,
  isRedemptionEvent,
  markActive,
} from "./activity";
import {
  askIfStreamIsOver,
  chattersNow,
  forgetLiveStream,
  inArrivalOrder,
  liveStream,
  shared,
  showError,
  userIdsOf,
  viewerNamed,
  type Account,
  type FirebotModules,
} from "./firebot";
import { parseCatch, type Catch } from "./fishing";
import {
  botsNotCheckedMessage,
  drawWinners,
  eligibleViewers,
  nobodyMessage,
  notDrawnMessage,
  practiceMessage,
  saveGiveaway,
  savedGiveaway,
  winnersMessage,
} from "./giveaway";
import {
  DRAW_CHECK_MS,
  LURK_CHECK_MS,
  LURK_CHECKS_PER_RUN,
  canCheckKnownBots,
  isKnownBot,
  keptAnswer,
  knownBotAnswers,
} from "./knownbots";
import { awardLurk, forgetLurkSeen } from "./lurk";
import {
  folderName,
  LEADERBOARD_SCRIPT_NAME,
  SERVICE_SCRIPT_NAME,
} from "./names";
import { recognisedTitle } from "./rewards";
import { VERSION } from "./version";
import { logFor, type Log } from "../../../shared/log";
import {
  monthBefore,
  monthName,
  monthOf,
  monthSpan,
  type Month,
} from "./month";
import { standings, type Standing } from "./ranking";
import {
  announcement,
  countMessage,
  currentSession,
  endSession,
  placeViewer,
  placementPoints,
  forgetStreamStarted,
  isDue,
  justStartedAt,
  markStreamStarted,
  type Chatter,
} from "./session";
import {
  appendRecords,
  describeAward,
  onRecordInserted,
  countRecords,
  hasRedemption,
  loadRecords,
  openSqlite,
  readStore,
  serviceObject,
  SERVICE_CONTRACT,
  updateStore,
} from "./store";
import { eventAwards } from "./support";
import type { Database, SqlJsStatic } from "sql.js";

export interface LeaderboardParams {
  place: number | string;
  sourceName: string;
  excludedUsers?: string;
  endStream?: boolean | string;
  period?: string;
  giveaway?: string;
  giveawaySupport?: boolean | string;
  lurk?: boolean | string;
  fishingBot?: string;
}

export interface RunRequest {
  parameters: LeaderboardParams;
  scriptDataDir: string;
  trigger: {
    type:
      | "channel_reward"
      | "command"
      | "event"
      | "hotkey"
      | "manual"
      | "scheduled_task"
      | "timer";
    metadata: {
      username: string;
      userId?: string;
      userDisplayName?: string;
      redemptionId?: string;
      // Present when a command ran the script.
      userCommand?: { args?: string[] };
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
  type: "string" | "number" | "boolean" | "enum";
  default: string | number | boolean;
  title: string;
  description: string;
  // For an enum: the label of each value.
  options?: Record<string, string>;
}

const NO_POINTS = "No points yet";

export function getScriptManifest() {
  return {
    name: LEADERBOARD_SCRIPT_NAME,
    description:
      "Awards points for the first viewers to redeem First?, chatting, lurking, fishing, streaks, subs, gifts, bits and raids, shows an all-time or monthly leaderboard, and draws a monthly giveaway.",
    author: "me",
    version: VERSION,
  };
}

// @spec LB-016
export function getDefaultParameters(): Record<
  keyof LeaderboardParams,
  ParameterDefinition
> {
  return {
    place: {
      type: "number",
      default: 0,
      title: "Place",
      description:
        "1, 2 or 3 records a redemption of the First? reward, and the script works out the place. 0 only shows the leaderboard. Ignored on events",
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
        "Accounts that earn no chat or lurk points and cannot win the giveaway, separated by commas. The streamer and bot accounts are always excluded. Used on the Chat Message event, the lurk points timer and the giveaway",
    },
    endStream: {
      type: "boolean",
      default: false,
      title: "End stream",
      description:
        "On a hotkey, or a command you send yourself: end the stream now and award the top chatter. Ignored on events",
    },
    period: {
      type: "enum",
      default: "all-time",
      options: { "all-time": "All time", month: "This month" },
      title: "Leaderboard period",
      description:
        "Which leaderboard OBS and chat show. Use the same choice on every effect that updates one text source",
    },
    giveaway: {
      type: "enum",
      default: "off",
      options: { off: "Off", current: "This month", previous: "Last month" },
      title: "Giveaway",
      description:
        "On a hotkey, or a command you send yourself: draw that month's winners (top 3 plus one random). Firebot's test button only practises. Ignored on events",
    },
    giveawaySupport: {
      type: "boolean",
      default: false,
      title: "Support points count for giveaway",
      description:
        "Off: only points earned by playing count towards prizes. On: subs, sub streaks, gifts, bits and raids count too. Check your local giveaway laws before turning this on",
    },
    lurk: {
      type: "boolean",
      default: false,
      title: "Lurk points",
      description:
        "On a timer that runs every 60 seconds: give everyone in chat 5 points for each minute they are there while you are live. Known Bots earn nothing. Ignored on events",
    },
    fishingBot: {
      type: "string",
      default: "",
      title: "Fishing bot account",
      description:
        "The account that announces LurkBaits catches in chat. Each catch earns the viewer 10 points per gold, at most 1000. Leave empty to turn fishing points off. Used on the Chat Message event, the lurk points timer and the giveaway",
    },
  };
}

// Number() reads a blank string as 0, so blanks are rejected first.
// @spec LB-005
function parsePlace(value: unknown): number | undefined {
  if (
    typeof value !== "number" &&
    (typeof value !== "string" || !value.trim())
  ) {
    return undefined;
  }
  const place = Number(value);
  return [0, 1, 2, 3].includes(place) ? place : undefined;
}

// A redemption event for the First? reward is run as an event, with the place on the effect.
// @spec LB-121, LB-140
function redemptionPlace({
  trigger,
  parameters,
  scriptDataDir,
}: RunRequest): number | undefined {
  if (
    trigger.type !== "event" ||
    !isTwitchEvent(trigger) ||
    !isRedemptionEvent(trigger.metadata.event?.id)
  ) {
    return undefined;
  }
  const place = parsePlace(parameters.place);
  if (!place || place < 1) {
    return undefined;
  }
  const rewardName = trigger.metadata.eventData?.rewardName;
  return isPlacementReward(rewardName, scriptDataDir) ? place : undefined;
}

// Whether a redeemed reward is the one the service makes. Its title, recorded by the service, is
// read from its data folder beside this script's, so renaming the reward needs no change in
// Firebot.
// @spec LB-140, LBR-029
function isPlacementReward(
  rewardName: unknown,
  scriptDataDir: string,
): boolean {
  if (inPractice()) {
    return true;
  }
  if (typeof rewardName !== "string") {
    return false;
  }
  const serviceDir = path.join(
    path.dirname(scriptDataDir),
    folderName(SERVICE_SCRIPT_NAME),
  );
  const title = recognisedTitle(serviceDir);
  return rewardName.trim().toLowerCase() === title.toLowerCase();
}

// Records the viewer's place in this stream and returns the chat message that tells them, or
// undefined when nothing was recorded. The place is counted here, in order of arrival.
// @spec LB-001, LB-002, LB-003, LB-004, LB-121, LBR-016, LBR-017, LBR-018
function recordPlacement(
  sqlite: SqlJsStatic,
  runRequest: RunRequest,
): string | undefined {
  const { scriptDataDir, trigger } = runRequest;
  const { eventData = {} } = trigger.metadata;
  const fromEvent = trigger.type === "event";
  // Only a Twitch redemption event may place; any other event is not a redemption.
  if (
    fromEvent ? !redemptionPlace(runRequest) : trigger.type !== "channel_reward"
  ) {
    return undefined;
  }
  // An event run is checked for the accounts that earn nothing; a reward run is not.
  const viewer = fromEvent ? chatterOf(runRequest) : undefined;
  if (
    fromEvent &&
    (!viewer || isFishingBot(runRequest, trigger.metadata.username))
  ) {
    return undefined;
  }
  const userId = viewer?.userId ?? trigger.metadata.userId;
  if (!userId) {
    return undefined;
  }
  const redemptionId =
    trigger.metadata.redemptionId ??
    (eventData.redemptionId as string | undefined);
  if (
    redemptionId &&
    readStore(sqlite, scriptDataDir, (db) => hasRedemption(db, redemptionId))
  ) {
    return undefined;
  }
  const name =
    viewer?.name ??
    (trigger.metadata.userDisplayName || trigger.metadata.username);
  const place = updateStore(sqlite, scriptDataDir, (db) =>
    placeViewer(db, { userId, name }, nowDate(), redemptionId),
  );
  return place === undefined ? undefined : placementMessage(name, place);
}

// @spec LBR-017
const placementMessage = (name: string, place: number) =>
  `🏁 @${name} you came number ${place}! +${placementPoints(place)} points`;

// A simulated or manually fired event keeps the Twitch source but has the trigger type "manual".
function isTwitchEvent({ type, metadata }: RunRequest["trigger"]): boolean {
  return (
    (type === "event" || type === "manual") &&
    metadata.eventSource?.id === "twitch"
  );
}

// @spec LB-025, LB-026
function recordEvent(
  sqlite: SqlJsStatic,
  { scriptDataDir, trigger }: RunRequest,
): void {
  const { userId, username, event, eventData = {} } = trigger.metadata;
  if (trigger.type !== "event" || !userId) {
    return;
  }
  const awards = eventAwards(event?.id, eventData);
  if (awards.length === 0) {
    return;
  }

  const user = (eventData.userDisplayName as string | undefined) || username;
  const at = nowDate().toISOString();
  appendRecords(
    sqlite,
    scriptDataDir,
    awards.map((award) => ({
      id: randomUUID(),
      userId,
      user,
      at,
      ...award,
    })),
  );
}

interface Board {
  standings: Standing[];
  month?: string; // the month's name; absent for all time
}

// The leaderboard the effect asks for.
// @spec LB-055, LB-056
function boardFor({ parameters }: RunRequest, db: Database): Board {
  if (parameters.period !== "month") {
    return { standings: standings(db) };
  }
  const month = monthOf(nowDate());
  return {
    standings: standings(db, monthSpan(month)),
    month: monthName(month),
  };
}

const noPoints = ({ month }: Board) =>
  month ? `${NO_POINTS} in ${month}` : NO_POINTS;

// @spec LB-011, LB-015, LB-057, LB-058
function obsText(board: Board): string {
  if (board.standings.length === 0) {
    return noPoints(board);
  }
  const heading = board.month
    ? `🏆 ${board.month} Leaderboard`
    : "🏆 Leaderboard";
  const lines = board.standings.map(
    ({ name, score }, index) => `${index + 1}. ${name} - ${score} pts`,
  );
  return [heading, ...lines].join("\n");
}

// @spec LB-013, LB-015, LB-057, LB-058
function chatText(board: Board): string {
  if (board.standings.length === 0) {
    return noPoints(board);
  }
  const prefix = board.month ? `🏆 ${board.month}:` : "🏆";
  return `${prefix} ${board.standings.map(({ name, score }, index) => `${index + 1}. ${name} (${score})`).join(" | ")}`;
}

const namesTextSource = ({ parameters }: RunRequest) =>
  !!parameters.sourceName?.trim();

function obsEffects(runRequest: RunRequest, board: Board): Effect[] {
  const { sourceName } = runRequest.parameters;
  if (!namesTextSource(runRequest)) {
    return [];
  }
  return [
    {
      type: "firebot:obs-set-source-text",
      textSourceName: sourceName,
      textSource: "static",
      text: obsText(board),
    },
  ];
}

// What the database now says: the leaderboard the effect asks for, and how many records there are.
function readBoard(
  sqlite: SqlJsStatic,
  runRequest: RunRequest,
): { board: Board; records: number } {
  return readStore(sqlite, runRequest.scriptDataDir, (db) => ({
    board: boardFor(runRequest, db),
    records: countRecords(db),
  }));
}

// The OBS update after points are awarded. Without a text source nothing is added up.
function showAward(
  sqlite: SqlJsStatic,
  runRequest: RunRequest,
  measurements: Measurements,
): Effect[] {
  if (!namesTextSource(runRequest)) {
    return [];
  }
  const { board } = timed(measurements, () => readBoard(sqlite, runRequest));
  return obsEffects(runRequest, board);
}

const botMessage = (message: string): Effect => ({
  type: "firebot:chat",
  message,
  chatter: "Bot",
});

const nothing = (): ScriptResult => ({ success: true, effects: [] });

function failed(error: unknown): ScriptResult {
  return {
    success: false,
    errorMessage: `Leaderboard: ${(error as Error).message}`,
    effects: [],
  };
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

function isAccount(
  account: Account | undefined,
  userId: string | undefined,
  username: string,
): boolean {
  if (!account?.loggedIn) {
    return false;
  }
  return (
    (!!userId && userId === account.userId) ||
    sameName(username, account.username)
  );
}

// The Excluded usernames parameter as a list, in lower case.
function excludedNames(list: unknown): string[] {
  return String(list ?? "")
    .split(",")
    .map((name) => name.trim().replace(/^@/, "").toLowerCase())
    .filter(Boolean);
}

// @spec LB-030
function isExcluded(list: unknown, names: (string | undefined)[]): boolean {
  return excludedNames(list).some((entry) =>
    names.some((name) => sameName(name, entry)),
  );
}

// The account that announces catches earns nothing and wins nothing. None is named by default.
const fishingBotName = ({ parameters }: RunRequest): string | undefined =>
  excludedNames(parameters.fishingBot)[0];

// @spec LB-104, LB-105
function isFishingBot(runRequest: RunRequest, username: string): boolean {
  return sameName(username, fishingBotName(runRequest));
}

function isOwnAccount(
  { firebot }: RunRequest,
  userId: string | undefined,
  name: string,
): boolean {
  const { streamer, bot } = firebot?.accounts ?? {};
  return isAccount(streamer, userId, name) || isAccount(bot, userId, name);
}

// A hotkey, or a command the streamer account sent, whatever restrictions Firebot has on it.
function isFromStreamer({
  trigger: { type, metadata },
  firebot,
}: RunRequest): boolean {
  return (
    type === "hotkey" ||
    (type === "command" &&
      isAccount(
        firebot?.accounts?.streamer,
        metadata.userId,
        metadata.username,
      ))
  );
}

// Undefined when the message can earn nothing.
// @spec LB-029
function chatterOf(runRequest: RunRequest): Chatter | undefined {
  const { trigger, parameters } = runRequest;
  const { userId, username, eventData = {} } = trigger.metadata;
  if (trigger.type !== "event" || !userId) {
    return undefined;
  }
  if (isOwnAccount(runRequest, userId, username)) {
    return undefined;
  }
  const displayName = eventData.userDisplayName as string | undefined;
  if (isExcluded(parameters.excludedUsers, [username, displayName])) {
    return undefined;
  }
  return { userId, name: displayName || username };
}

// A chat message run that changes nothing, which is not worth a log line.
function unchanged(measurements: Measurements): ScriptResult {
  measurements.quiet = true;
  return nothing();
}

// Awards the viewer a catch announcement names.
// @spec LB-102, LB-107, LB-108, LB-109
async function performCatch(
  runRequest: RunRequest,
  { name, award }: Catch,
  measurements: Measurements,
): Promise<ScriptResult> {
  const { parameters, scriptDataDir, modules } = runRequest;
  const arrivedAt = nowDate();
  const viewer = await viewerNamed(modules, name);
  if (!viewer) {
    log(
      runRequest,
      "fishing catch not recorded: neither Twitch nor Firebot's viewer database found the viewer",
    );
    return unchanged(measurements);
  }
  const { id: userId, username, displayName } = viewer;
  if (
    isOwnAccount(runRequest, userId, username) ||
    isFishingBot(runRequest, username)
  ) {
    return unchanged(measurements);
  }
  if (isExcluded(parameters.excludedUsers, [username, displayName])) {
    return unchanged(measurements);
  }
  const bot = isKnownBot(modules, { userId, username });
  if (typeof bot === "boolean" ? bot : await bot) {
    return unchanged(measurements);
  }

  const sqlite = await openTimed(measurements);
  measurements.records = timed(measurements, () =>
    appendRecords(sqlite, scriptDataDir, [
      {
        id: randomUUID(),
        userId,
        user: displayName || username,
        at: arrivedAt.toISOString(),
        ...award,
      },
    ]),
  );
  return {
    success: true,
    effects: showAward(sqlite, runRequest, measurements),
  };
}

// The fishing bot's messages are read for catches. Anyone else's count as chat.
// @spec LB-104, LB-105, LB-108
async function performMessage(
  runRequest: RunRequest,
  measurements: Measurements,
  arrivedAt: Date,
  bot: boolean | Promise<boolean>,
): Promise<ScriptResult> {
  const { type, metadata } = runRequest.trigger;
  if (!isFishingBot(runRequest, metadata.username)) {
    return await performChat(runRequest, measurements, arrivedAt, bot);
  }
  const caught =
    type === "event" ? parseCatch(metadata.eventData?.messageText) : undefined;
  return caught
    ? await performCatch(runRequest, caught, measurements)
    : unchanged(measurements);
}

// Saves that the viewer was active in the month, which writes only the first time.
function noteActivity(
  sqlite: SqlJsStatic,
  dataDir: string,
  userId: string,
  at: Date,
  measurements: Measurements,
): ScriptResult {
  const noted = timed(measurements, () =>
    updateStore(
      sqlite,
      dataDir,
      (db) => markActive(db, userId, at) && { records: countRecords(db) },
    ),
  );
  if (!noted) {
    return unchanged(measurements);
  }
  measurements.records = noted.records;
  return nothing();
}

// @spec LB-114, LB-116, LB-137
async function performRedemption(
  runRequest: RunRequest,
  measurements: Measurements,
  arrivedAt: Date,
): Promise<ScriptResult> {
  const viewer = chatterOf(runRequest);
  if (
    !viewer ||
    isFishingBot(runRequest, runRequest.trigger.metadata.username)
  ) {
    return unchanged(measurements);
  }
  const sqlite = await openTimed(measurements);
  return noteActivity(
    sqlite,
    runRequest.scriptDataDir,
    viewer.userId,
    arrivedAt,
    measurements,
  );
}

// `arrivedAt` is taken before any wait: the message is timed from when it arrived, not from when it
// is counted. A `bot` still being looked up takes the message's place in the queue at once.
// @spec LB-028, LB-031, LB-036, LB-038, LB-039, LB-051, LB-113, LB-116, LB-137
async function performChat(
  runRequest: RunRequest,
  measurements: Measurements,
  arrivedAt: Date,
  bot: boolean | Promise<boolean>,
): Promise<ScriptResult> {
  const chatter = chatterOf(runRequest);
  if (!chatter || bot === true) {
    return unchanged(measurements);
  }

  const dataDir = runRequest.scriptDataDir;
  const sqlite = await openTimed(measurements);
  const count = (stream: Awaited<ReturnType<typeof liveStream>>) =>
    timed(measurements, () =>
      updateStore(sqlite, dataDir, (db) => {
        // Saved with whatever the message counts for, so that one write does both.
        const noted = markActive(db, chatter.userId, arrivedAt);
        const startedAt =
          stream?.startedAt ?? justStartedAt(db, arrivedAt.getTime());
        const result =
          startedAt === undefined
            ? undefined
            : countMessage(db, chatter, startedAt, arrivedAt);
        return noted || result
          ? { award: result?.award, records: countRecords(db) }
          : undefined;
      }),
    );
  if (typeof bot !== "boolean") {
    const waiting = await inArrivalOrder(
      Promise.all([bot, liveStream(runRequest.modules)]),
      ([isBot, stream]) => (isBot ? undefined : count(stream)),
    );
    if (!waiting) {
      return unchanged(measurements);
    }
    measurements.records = waiting.records;
    return {
      success: true,
      effects: waiting.award ? showAward(sqlite, runRequest, measurements) : [],
    };
  }
  // Asked before Twitch is, so that most messages need no network call.
  const { due, active } = timed(measurements, () =>
    readStore(sqlite, dataDir, (db) => ({
      due: isDue(db, chatter.userId, arrivedAt.getTime()),
      active: isRecordedActive(db, chatter.userId, arrivedAt),
    })),
  );
  if (!due) {
    return active
      ? unchanged(measurements)
      : noteActivity(sqlite, dataDir, chatter.userId, arrivedAt, measurements);
  }
  // The database is read afresh here, and nothing yields between that and the write.
  const counted = await inArrivalOrder(liveStream(runRequest.modules), count);
  if (!counted) {
    return unchanged(measurements);
  }
  measurements.records = counted.records;
  return {
    success: true,
    effects: counted.award ? showAward(sqlite, runRequest, measurements) : [],
  };
}

// @spec LOG-001, LOG-004
function logOf({ modules, scriptDataDir }: RunRequest): Log {
  // A practice run writes no log file: its folder is not where the logs belong.
  return logFor(
    "leaderboard",
    "Leaderboard",
    inPractice() ? undefined : scriptDataDir,
    modules?.logger,
  );
}

function log(runRequest: RunRequest, message: string): void {
  logOf(runRequest).info(message);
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
  const ended = updateStore(sqlite, dataDir, (db) =>
    endSession(db, nowDate(), sessionId),
  );
  if (!ended) {
    return undefined;
  }
  const { board, records } = readBoard(sqlite, runRequest);
  return {
    effects: [
      ...obsEffects(runRequest, board),
      botMessage(announcement(ended.winner)),
    ],
    records,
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
async function endAfterDialog(
  sqlite: SqlJsStatic,
  runRequest: RunRequest,
  sessionId: string,
): Promise<void> {
  let finished: ReturnType<typeof finishStream>;
  try {
    finished = await afterWaitingChat(() =>
      finishStream(sqlite, runRequest, sessionId),
    );
  } catch (error) {
    const problem = `the stream was not ended: ${(error as Error).message}`;
    log(runRequest, problem);
    showError(
      runRequest.modules,
      `Leaderboard: ${problem} Use the End stream hotkey or command to try again.`,
    );
    return;
  }
  if (!finished) {
    return;
  }
  log(runRequest, "stream ended from the dialog");
  const { type, metadata } = runRequest.trigger;
  const { username, event, eventSource } = metadata;
  await runRequest.modules?.effectRunner?.processEffects?.({
    trigger: {
      type,
      metadata: {
        username,
        event,
        eventSource,
        eventData: {},
      },
    },
    effects: {
      id: randomUUID(),
      list: finished.effects.map((effect) => ({ ...effect, id: randomUUID() })),
    },
  });
}

function nextLurkEpoch(): void {
  const state = shared();
  state.lurkEpoch = (state.lurkEpoch ?? 0) + 1;
}

// @spec LB-052, LB-130, LB-138
async function performStreamStarted(
  runRequest: RunRequest,
  measurements: Measurements,
): Promise<ScriptResult> {
  if (runRequest.trigger.type !== "event") {
    return nothing();
  }
  forgetLiveStream();
  nextLurkEpoch();
  const sqlite = await openTimed(measurements);
  timed(measurements, () => {
    updateStore(sqlite, runRequest.scriptDataDir, forgetLurkSeen);
    return updateStore(sqlite, runRequest.scriptDataDir, (db) =>
      markStreamStarted(db, nowDate()),
    );
  });
  return nothing();
}

// @spec LB-041, LB-045, LB-046, LB-054, LB-130, LB-138
async function performStreamEnded(
  runRequest: RunRequest,
  measurements: Measurements,
): Promise<ScriptResult> {
  if (runRequest.trigger.type !== "event") {
    return nothing();
  }
  forgetLiveStream();
  nextLurkEpoch();
  const sqlite = await openTimed(measurements);
  const session = timed(measurements, () => {
    updateStore(sqlite, runRequest.scriptDataDir, forgetLurkSeen);
    updateStore(sqlite, runRequest.scriptDataDir, forgetStreamStarted);
    return readStore(sqlite, runRequest.scriptDataDir, currentSession);
  });
  if (!session) {
    return nothing();
  }

  askIfStreamIsOver(
    runRequest.modules,
    session.leader,
    async (over) => {
      if (over) {
        await endAfterDialog(sqlite, runRequest, session.id);
      } else {
        log(
          runRequest,
          "stream not ended: the dialog was cancelled or answered with something other than yes",
        );
      }
    },
    (error) => log(runRequest, `stream end dialog failed: ${error.message}`),
  );
  return nothing();
}

// A raid is the streamer's own end to the stream, so nothing is asked. The event fires when the
// viewers are sent, so a cancelled raid never gets here.
// @spec LB-139, LB-123
async function performRaidOut(
  runRequest: RunRequest,
  measurements: Measurements,
): Promise<ScriptResult> {
  if (runRequest.trigger.type !== "event") {
    return nothing();
  }
  const sqlite = await openTimed(measurements);
  const finished = await afterWaitingChat(() =>
    timed(measurements, () => finishStream(sqlite, runRequest)),
  );
  if (!finished) {
    return nothing();
  }
  log(runRequest, "stream ended by an outgoing raid");
  measurements.records = finished.records;
  return { success: true, effects: finished.effects };
}

// The fallback for when the dialog is lost.
// @spec LB-047, LB-048, LB-049
async function performEndStream(
  runRequest: RunRequest,
  measurements: Measurements,
): Promise<ScriptResult> {
  if (!isFromStreamer(runRequest)) {
    return nothing();
  }

  const sqlite = await openTimed(measurements);
  const finished = await afterWaitingChat(() =>
    timed(measurements, () => finishStream(sqlite, runRequest)),
  );
  if (!finished) {
    return { success: true, effects: [botMessage("No stream to end")] };
  }
  measurements.records = finished.records;
  return { success: true, effects: finished.effects };
}

type GiveawayChoice = "off" | "current" | "previous";

// Undefined for a value that means nothing.
// @spec LB-076
function parseGiveaway(value: unknown): GiveawayChoice | undefined {
  const choice = String(value ?? "").trim() || "off";
  return choice === "off" || choice === "current" || choice === "previous"
    ? choice
    : undefined;
}

// Draws a month's winners, or announces the ones already drawn. A manual trigger only practises.
// @spec LB-059, LB-060, LB-069, LB-070, LB-072, LB-073, LB-074, LB-135
async function performGiveaway(
  runRequest: RunRequest,
  choice: "current" | "previous",
  measurements: Measurements,
): Promise<ScriptResult> {
  const { trigger, parameters, scriptDataDir } = runRequest;
  const practice = trigger.type === "manual";
  if (!practice && !isFromStreamer(runRequest)) {
    return nothing();
  }
  const redraw =
    trigger.type === "command" &&
    trigger.metadata.userCommand?.args?.[0]?.toLowerCase() === "redraw";
  const countSupport = isOn(parameters.giveawaySupport);

  const sqlite = await openTimed(measurements);
  // The fishing bot is looked up too, as its records may hold a display name unlike its username.
  const fishingBot = fishingBotName(runRequest);
  const barredNames = new Set([
    ...excludedNames(parameters.excludedUsers),
    ...(fishingBot ? [fishingBot] : []),
  ]);
  const excludedIds = await userIdsOf(runRequest.modules, [...barredNames]);

  const modules = runRequest.modules;
  const monthAt = (now: Date): Month =>
    choice === "current" ? monthOf(now) : monthBefore(monthOf(now));
  const rankedFor = (month: Month, records: ReturnType<typeof loadRecords>) =>
    eligibleViewers(
      records,
      month,
      countSupport,
      readStore(sqlite, scriptDataDir, (db) =>
        activeViewers(db, records, month),
      ),
      (userId, name) =>
        !!excludedIds?.includes(userId) ||
        isOwnAccount(runRequest, userId, name) ||
        isFishingBot(runRequest, name) ||
        isExcluded(parameters.excludedUsers, [name]),
    );

  // Known bots are asked about before the draw, as nothing may yield inside it. A result that is
  // already saved is announced as it is, so it needs no check.
  // @spec LB-135
  let botsNotChecked = false;
  if (excludedIds && canCheckKnownBots(modules)) {
    const month = monthAt(nowDate());
    const saved =
      !practice &&
      !redraw &&
      readStore(sqlite, scriptDataDir, (db) => savedGiveaway(db, month));
    if (!saved) {
      const asked = rankedFor(month, loadRecords(sqlite, scriptDataDir)).map(
        ({ userId, name }) => ({ userId, username: name }),
      );
      const answers = await knownBotAnswers(modules, asked, DRAW_CHECK_MS);
      botsNotChecked = asked.some(({ userId }) => !answers.has(userId));
    }
  }

  // A viewer's first message of the month may still be waiting to be saved. Nothing yields inside
  // the draw, so two runs cannot draw the same month twice.
  // @spec LB-117
  const message = await afterWaitingChat(() =>
    timed(measurements, () => {
      const now = nowDate();
      const month = monthAt(now);
      const records = loadRecords(sqlite, scriptDataDir);
      measurements.records = records.length;
      const eligible = () =>
        rankedFor(month, records).filter(
          ({ userId }) =>
            !canCheckKnownBots(modules) || keptAnswer(userId) !== true,
        );
      if (!practice && !redraw) {
        const saved = readStore(sqlite, scriptDataDir, (db) =>
          savedGiveaway(db, month),
        );
        if (saved) {
          return winnersMessage(month, saved.winners, saved.drawnAt);
        }
      }
      // Names alone could let an excluded viewer win.
      if (!excludedIds) {
        return notDrawnMessage(practice);
      }
      // Also stops a viewer who became a candidate while the check ran and has no answer.
      const unanswered = () =>
        canCheckKnownBots(modules) &&
        rankedFor(month, records).some(
          ({ userId }) => keptAnswer(userId) === undefined,
        );
      if (botsNotChecked || unanswered()) {
        return botsNotCheckedMessage(practice);
      }
      if (practice) {
        return practiceMessage(month, eligible());
      }

      const candidates = eligible();
      if (candidates.length === 0) {
        return nobodyMessage(month);
      }
      const winners = drawWinners(candidates);
      updateStore(sqlite, scriptDataDir, (db) =>
        saveGiveaway(db, month, countSupport, winners, now),
      );
      return winnersMessage(month, winners);
    }),
  );
  return { success: true, effects: [botMessage(message)] };
}

// Awards everyone in chat. Only a timer may: nobody watching can set one off.
// @spec LB-091, LB-092, LB-094, LB-096, LB-098, LB-134, LB-138
async function performLurk(
  runRequest: RunRequest,
  measurements: Measurements,
): Promise<ScriptResult> {
  const { trigger, parameters, scriptDataDir, modules } = runRequest;
  if (trigger.type !== "timer" && trigger.type !== "scheduled_task") {
    return nothing();
  }
  const arrivedAt = nowDate();
  const epoch = shared().lurkEpoch ?? 0;

  const sqlite = await openTimed(measurements);
  // Together, so that two slow answers still fit in the 10 seconds Firebot waits.
  const [stream, chatters] = await Promise.all([
    liveStream(modules),
    chattersNow(modules),
  ]);
  if (!stream) {
    return nothing();
  }

  const present = new Map<string, Chatter>();
  for (const { userId, userName, userDisplayName } of chatters) {
    if (
      !userId ||
      isOwnAccount(runRequest, userId, userName) ||
      isFishingBot(runRequest, userName)
    ) {
      continue;
    }
    if (isExcluded(parameters.excludedUsers, [userName, userDisplayName])) {
      continue;
    }
    present.set(userId, { userId, name: userDisplayName || userName });
  }
  // A viewer whose answer is missing earns nothing yet, and a known bot never does.
  const answers = await knownBotAnswers(
    modules,
    [...present.values()].map(({ userId, name }) => ({
      userId,
      username: name,
    })),
    LURK_CHECK_MS,
    LURK_CHECKS_PER_RUN,
  );
  for (const userId of [...present.keys()]) {
    if (answers.get(userId) !== false) {
      present.delete(userId);
    }
  }
  // A stream that started or ended during the checks makes what this run saw out of date.
  if ((shared().lurkEpoch ?? 0) !== epoch) {
    return nothing();
  }
  // The database is read afresh here, and nothing yields between that and the write.
  const run = timed(measurements, () =>
    updateStore(sqlite, scriptDataDir, (db) => {
      const result = awardLurk(db, [...present.values()], arrivedAt);
      return result ? { ...result, records: countRecords(db) } : undefined;
    }),
  );
  if (!run) {
    return nothing();
  }
  measurements.records = run.records;
  // Only time that was paid for changes the leaderboard.
  if (run.awarded === 0) {
    return nothing();
  }
  return {
    success: true,
    effects: showAward(sqlite, runRequest, measurements),
  };
}

// A parameter Firebot may have saved as text.
const isOn = (value: unknown) => value === true || value === "true";

// A redemption, an event that awards points or a request to show the leaderboard.
// @spec LB-005, LB-006, LB-007, LB-011, LB-012, LB-013, LB-014, LB-017, LB-018, LB-019
async function performLeaderboard(
  runRequest: RunRequest,
  measurements: Measurements,
): Promise<ScriptResult> {
  const fromEvent = isTwitchEvent(runRequest.trigger);
  // An event run has no Place, except a redemption event for a place's reward.
  const place = fromEvent
    ? redemptionPlace(runRequest)
    : parsePlace(runRequest.parameters.place);
  if (!fromEvent && place === undefined) {
    return {
      success: false,
      errorMessage: "Place must be 0, 1, 2 or 3.",
      effects: [],
    };
  }

  // The only await: from here on nothing yields, so two runs cannot interleave.
  const sqlite = await openTimed(measurements);
  let placed: string | undefined;
  const { board, records } = timed(measurements, () => {
    if (place) {
      placed = recordPlacement(sqlite, runRequest);
    } else if (fromEvent) {
      recordEvent(sqlite, runRequest);
    }
    return readBoard(sqlite, runRequest);
  });
  measurements.records = records;

  const effects = obsEffects(runRequest, board);
  if (place === 0) {
    effects.push(botMessage(chatText(board)));
  }
  if (placed) {
    effects.push(botMessage(placed));
  }
  return { success: true, effects };
}

// A chat message or redemption from a known bot counts for nothing. The sender of a fishing bot's
// catch announcement is not the viewer who caught, who is checked once found.
// @spec LB-133
function fromKnownBot(runRequest: RunRequest): boolean | Promise<boolean> {
  const { type, metadata } = runRequest.trigger;
  const event = metadata.event?.id;
  const { userId, username } = metadata;
  if (
    type !== "event" ||
    !userId ||
    !(event === "chat-message" || isRedemptionEvent(event))
  ) {
    return false;
  }
  if (
    isOwnAccount(runRequest, userId, username) ||
    isFishingBot(runRequest, username)
  ) {
    return false;
  }
  const bot = isKnownBot(runRequest.modules, { userId, username });
  return typeof bot === "boolean" ? bot : bot.catch(() => false);
}

// A channel reward effect list that places a viewer is not a Twitch event, so it is checked here.
// @spec LB-133
async function rewardFromKnownBot({
  trigger,
  parameters,
  modules,
}: RunRequest): Promise<boolean> {
  const { userId, username } = trigger.metadata;
  if (
    trigger.type !== "channel_reward" ||
    !userId ||
    !((parsePlace(parameters.place) ?? 0) > 0)
  ) {
    return false;
  }
  return await isKnownBot(modules, { userId, username });
}

// @spec LB-019, LB-075, LB-076, LB-097
async function perform(
  runRequest: RunRequest,
  measurements: Measurements,
): Promise<ScriptResult> {
  const { trigger, parameters } = runRequest;
  try {
    if (isTwitchEvent(trigger)) {
      const event = trigger.metadata.event?.id;
      const arrivedAt = nowDate();
      const bot = fromKnownBot(runRequest);
      if (event === "chat-message") {
        return await performMessage(runRequest, measurements, arrivedAt, bot);
      }
      if (await bot) {
        return unchanged(measurements);
      }
      if (event === "stream-online") {
        return await performStreamStarted(runRequest, measurements);
      }
      if (event === "stream-offline") {
        return await performStreamEnded(runRequest, measurements);
      }
      if (event === "raid-sent-off") {
        return await performRaidOut(runRequest, measurements);
      }
      if (isRedemptionEvent(event) && !redemptionPlace(runRequest)) {
        return await performRedemption(runRequest, measurements, arrivedAt);
      }
    } else {
      const giveaway = parseGiveaway(parameters.giveaway);
      const endStream = isOn(parameters.endStream);
      const lurk = isOn(parameters.lurk);
      if (!giveaway) {
        throw new Error("Giveaway must be off, current or previous.");
      }
      if (lurk && (endStream || giveaway !== "off")) {
        throw new Error(
          "Use Lurk points on an effect of its own, without End stream or Giveaway.",
        );
      }
      if (giveaway !== "off") {
        if (endStream) {
          throw new Error("Use End stream and Giveaway on separate effects.");
        }
        return await performGiveaway(runRequest, giveaway, measurements);
      }
      if (endStream) {
        return await performEndStream(runRequest, measurements);
      }
      if (lurk) {
        return await performLurk(runRequest, measurements);
      }
      if (await rewardFromKnownBot(runRequest)) {
        return unchanged(measurements);
      }
    }
    return await performLeaderboard(runRequest, measurements);
  } catch (error) {
    return failed(error);
  }
}

// Nothing about a viewer goes in the line. Error messages are left out too, as they hold paths.
// @spec LB-027
function logRun(
  runRequest: RunRequest,
  success: boolean,
  totalMs: number,
  measured: Measurements,
): void {
  const { trigger } = runRequest;
  logOf(runRequest).info(
    `trigger=${trigger.type} success=${success} total=${Math.round(totalMs)}ms ` +
      `database=${Math.round(measured.databaseMs)}ms records=${measured.records ?? "unknown"}`,
  );
}

// A service this version cannot talk to is left alone, so a partly updated install keeps working.
// @spec LB-125
function reportUnknownService(runRequest: RunRequest): void {
  const service = serviceObject();
  const state = shared();
  if (
    !service ||
    service.contract === SERVICE_CONTRACT ||
    state.serviceIgnored
  ) {
    return;
  }
  state.serviceIgnored = true;
  logOf(runRequest).warn(
    `ignoring the leaderboard service, whose contract ${String(service.contract)} this version does not know; opening points.sqlite directly.`,
  );
}

// The version and settings go in the log once for each time Firebot starts, and every record written
// is logged as an award.
// @spec LOG-005, LB-139
function startLog(runRequest: RunRequest): void {
  const log = logOf(runRequest);
  shared().log = log;
  onRecordInserted((record) =>
    log.info(`points recorded: ${describeAward(record)}`),
  );
  const state = shared();
  if (state.startLogged) {
    return;
  }
  state.startLogged = true;
  // The run's parameters can hold account names, so only the version is logged.
  log.info(`version ${VERSION} started`);
}

// @spec LB-027
export async function run(runRequest: RunRequest): Promise<ScriptResult> {
  startLog(runRequest);
  reportUnknownService(runRequest);
  const start = performance.now();
  const measurements: Measurements = { databaseMs: 0 };
  let success = false;
  try {
    const result = await perform(runRequest, measurements);
    success = result.success;
    return result;
  } finally {
    if (!(success && measurements.quiet)) {
      logRun(runRequest, success, performance.now() - start, measurements);
    }
  }
}
