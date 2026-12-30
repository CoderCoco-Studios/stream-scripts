// What the script asks of the running Firebot: whether the stream is live, who is in chat, who a
// name belongs to, and whether the streamer says the stream is over. Also what it keeps in memory
// between runs.
import type { SqlJsStatic } from "sql.js";
import { nowMs, scopedMemory } from "./clock";
import type { Log } from "../../../shared/log";

export interface FirebotModules {
  // Firebot's logger, a winston logger.
  logger?: {
    info?: (message: string) => void;
    warn?: (message: string) => void;
  };
  twitchApi?: {
    streams?: {
      getStreamersCurrentStream?: () => Promise<{ startDate?: Date } | null>;
    };
    users?: {
      getUsersByNames?: (usernames: string[]) => Promise<TwitchUser[]>;
    };
    chat?: { getAllChatters?: () => Promise<ListedChatter[]> };
  };
  frontendCommunicator?: {
    fireEventAsync?: (name: string, data: unknown) => Promise<unknown>;
    send?: (name: string, data: unknown) => void;
  };
  effectRunner?: { processEffects?: (context: unknown) => unknown };
  viewerDatabase?: { getAllUsernamesWithIds?: () => Promise<KnownViewer[]> };
  // Firebot's restriction manager, which can check a viewer's roles.
  restrictionManager?: {
    runRestrictionPredicates?: (
      trigger: unknown,
      restrictions: unknown,
    ) => Promise<{ success?: boolean } | undefined>;
  };
}

export interface TwitchUser {
  id: string;
  name: string; // the username
  displayName: string;
}

// A viewer in Firebot's viewer database.
export interface KnownViewer {
  id: string;
  username: string;
  displayName: string;
}

// A viewer as Twitch lists them in chat.
export interface ListedChatter {
  userId: string;
  userName: string;
  userDisplayName: string;
}

export interface Account {
  username?: string;
  userId?: string;
  loggedIn?: boolean;
}

export interface LiveStream {
  startedAt: number;
}

interface Shared {
  sqlite?: Promise<SqlJsStatic>;
  // The last database file that passed the record check, and its bytes.
  checked?: { file: string; content: Buffer };
  live?: { askedAt: number; answer: Promise<LiveStream | null> };
  // Settles when the last work waiting its turn (counting a message, ending a stream) is done.
  counting?: Promise<unknown>;
  dialogOpen?: boolean;
  // A leaderboard service with an unknown contract has been reported since Firebot started.
  serviceIgnored?: boolean;
  // The version has been logged since Firebot started.
  startLogged?: boolean;
  // The log of the latest run, and when each fallback was last logged.
  log?: Log;
  fallbackAt?: Map<string, number>;
  // Whether a viewer is a Known Bot, by user ID, and when that was asked.
  knownBots?: Map<string, { bot: boolean; askedAt: number }>;
  // Advanced when a stream starts or ends, so a lurk run that began earlier can tell.
  lurkEpoch?: number;
}

const LIVE_FOR_MS = 60 * 1000;
// Firebot discards the effects of a run that takes over 10 seconds.
const LOOKUP_LIMIT_MS = 3 * 1000;
// Firebot drops the effects of a run longer than 10 seconds; this leaves time for the rest of it.
const LOOKUP_TIMEOUT_MS = 5 * 1000;

// Firebot loads the script file afresh on every run, so anything that must outlive a run
// is kept on globalThis.
export function shared(): Shared {
  // A practice stage's calls have a memory of their own.
  const scoped = scopedMemory();
  if (scoped) {
    return scoped as Shared;
  }
  const holder = globalThis as unknown as Record<symbol, Shared | undefined>;
  return (holder[Symbol.for("stream-scripts.leaderboard")] ??= {});
}

const FALLBACK_QUIET_MS = 10 * 60_000;

// Logs a fallback that would otherwise be silent, at most once every ten minutes for each kind.
// @spec LOG-006
export function noteFallback(kind: string, message: string): void {
  const state = shared();
  const now = Date.now();
  const last = state.fallbackAt?.get(kind);
  if (last !== undefined && now - last < FALLBACK_QUIET_MS) {
    return;
  }
  (state.fallbackAt ??= new Map()).set(kind, now);
  try {
    state.log?.warn(message);
  } catch {
    // Logging must never break a run.
  }
}

async function askTwitch(
  modules: FirebotModules | undefined,
): Promise<LiveStream | null> {
  try {
    const stream =
      await modules!.twitchApi!.streams!.getStreamersCurrentStream!();
    if (!stream) {
      return null;
    }
    const startedAt = stream.startDate?.getTime();
    return {
      startedAt: Number.isFinite(startedAt) ? (startedAt as number) : nowMs(),
    };
  } catch {
    noteFallback(
      "live",
      "could not ask Twitch whether the stream is live, so the stream is treated as offline.",
    );
    return null;
  }
}

// A lookup Twitch has not answered in time is unreadable; whatever it says later is ignored.
async function askTwitchInTime(
  modules: FirebotModules | undefined,
): Promise<LiveStream | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      noteFallback(
        "live",
        "Twitch did not say in time whether the stream is live, so the stream is treated as offline.",
      );
      resolve(null);
    }, LOOKUP_TIMEOUT_MS);
  });
  try {
    return await Promise.race([askTwitch(modules), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

// Null when offline or when Twitch cannot be asked. A "live" answer is reused for a minute, and
// messages arriving while it is being fetched share it. "Offline" is never reused, so the first
// messages of a stream are not missed.
// @spec LB-031
export function liveStream(
  modules: FirebotModules | undefined,
): Promise<LiveStream | null> {
  const state = shared();
  if (!state.live || nowMs() - state.live.askedAt >= LIVE_FOR_MS) {
    const asked = { askedAt: nowMs(), answer: askTwitchInTime(modules) };
    state.live = asked;
    void asked.answer.then((stream) => {
      if (!stream && state.live === asked) {
        state.live = undefined;
      }
    });
  }
  return state.live.answer;
}

export function forgetLiveStream(): void {
  shared().live = undefined;
}

// Everyone in chat now. Empty when Twitch cannot be asked or does not answer in time; Firebot
// also answers with an empty list when its request fails.
// @spec LB-095
export async function chattersNow(
  modules: FirebotModules | undefined,
): Promise<ListedChatter[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<ListedChatter[]>((resolve) => {
    timer = setTimeout(() => {
      noteFallback(
        "chatters",
        "Twitch did not list the chatters in time, so nobody is counted as present.",
      );
      resolve([]);
    }, LOOKUP_TIMEOUT_MS);
  });
  try {
    return await Promise.race([
      modules!.twitchApi!.chat!.getAllChatters!(),
      timeout,
    ]);
  } catch {
    noteFallback(
      "chatters",
      "Twitch could not list the chatters, so nobody is counted as present.",
    );
    return [];
  } finally {
    clearTimeout(timer);
  }
}

// The Twitch user IDs behind some usernames. Undefined when Twitch cannot be asked, does not
// answer in time or knows none of them.
// @spec LB-064, LB-077
export async function userIdsOf(
  modules: FirebotModules | undefined,
  usernames: string[],
): Promise<string[] | undefined> {
  // Twitch rejects a whole request over one name that cannot be a username.
  const logins = usernames.filter((name) => /^[a-z0-9_]+$/.test(name));
  if (logins.length === 0) {
    return [];
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const users = await Promise.race([
      modules!.twitchApi!.users!.getUsersByNames!(logins),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("Twitch did not answer.")),
          LOOKUP_LIMIT_MS,
        );
      }),
    ]);
    // Firebot answers with an empty list when the request fails.
    return users.length ? users.map((user) => user.id) : undefined;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

// Undefined when the lookup fails or does not answer in time.
export async function within<T>(
  milliseconds: number,
  lookup: () => Promise<T>,
): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<undefined>((resolve) => {
    timer = setTimeout(resolve, milliseconds, undefined);
  });
  try {
    return await Promise.race([lookup(), timeout]);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

// The viewer a display name belongs to. Twitch looks up usernames only, so a display name in
// another script is found in Firebot's viewer database, which also stands in when Twitch does not
// answer.
// @spec LB-106
export async function viewerNamed(
  modules: FirebotModules | undefined,
  displayName: string,
): Promise<KnownViewer | undefined> {
  const name = displayName.toLowerCase();
  if (/^[a-z0-9_]+$/.test(name)) {
    const user = (
      await within(LOOKUP_LIMIT_MS, () =>
        modules!.twitchApi!.users!.getUsersByNames!([name]),
      )
    )?.[0];
    if (user) {
      return {
        id: user.id,
        username: user.name,
        displayName: user.displayName,
      };
    }
  }
  const known = await within(LOOKUP_LIMIT_MS, () =>
    modules!.viewerDatabase!.getAllUsernamesWithIds!(),
  );
  return (
    known?.find((viewer) => viewer.username?.toLowerCase() === name) ??
    known?.find((viewer) => viewer.displayName?.toLowerCase() === name)
  );
}

// Runs `work` once `pending` has settled and all work queued before it is done, so that a message
// whose status check answers first cannot overtake an earlier one, and ending a stream cannot
// overtake a message.
// @spec LB-037
export function inArrivalOrder<A, T>(
  pending: Promise<A>,
  work: (answer: A) => T,
): Promise<T> {
  const state = shared();
  const done = Promise.all([pending, state.counting]).then(([answer]) =>
    work(answer),
  );
  state.counting = done.catch(() => {});
  return done;
}

// For a failure after the run has returned, when there is no result left to report it in.
export function showError(
  modules: FirebotModules | undefined,
  message: string,
): void {
  modules?.frontendCommunicator?.send?.("error", message);
}

// The dialog renders its description as HTML.
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

// Asks the streamer whether the stream is over and returns at once; `onAnswer` hears the result.
// Does nothing while a dialog is already waiting, because Firebot gives every answer to every
// waiting dialog. Throws when the dialog cannot be requested.
// @spec LB-041, LB-043, LB-044, LB-045
export function askIfStreamIsOver(
  modules: FirebotModules | undefined,
  leader: string | undefined,
  onAnswer: (over: boolean) => unknown,
  onFailure: (error: Error) => void,
): void {
  const state = shared();
  if (state.dialogOpen) {
    return;
  }
  const communicator = modules?.frontendCommunicator;
  if (!communicator?.fireEventAsync) {
    throw new Error("Firebot offers no way to open a dialog.");
  }

  // Chat can still be counted while the dialog waits, so the leader named may not be the winner.
  const award = leader
    ? ` and gives the points for chatting the most to whoever has chatted the most when you press Yes (right now <b>${escapeHtml(leader)}</b>)`
    : "";
  // Firebot's input dialog is the only one a script can open and hear back from. A hidden input
  // leaves its message and two buttons, and the confirm button sends the value back unchanged.
  const answer = communicator.fireEventAsync("openGetInputModal", {
    config: {
      label: "Leaderboard: is the stream over?",
      descriptionText: `Yes ends the stream${award}. If the stream only dropped, press Cancel.`,
      inputType: "hidden",
      model: "yes",
      saveText: "Yes, end stream",
    },
    validation: { required: true },
  });
  state.dialogOpen = true;

  Promise.resolve(answer)
    .finally(() => {
      state.dialogOpen = false;
    })
    .then((value) =>
      onAnswer(
        typeof value === "string" && value.trim().toLowerCase() === "yes",
      ),
    )
    .catch(onFailure);
}
