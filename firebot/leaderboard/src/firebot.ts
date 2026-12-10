// What the script asks of the running Firebot: whether the stream is live, and whether the
// streamer says it is over. Also what it keeps in memory between runs.
import type { SqlJsStatic } from "sql.js";

export interface FirebotModules {
  // Firebot's logger, a winston logger.
  logger?: { info?: (message: string) => void };
  twitchApi?: {
    streams?: { getStreamersCurrentStream?: () => Promise<{ startDate?: Date } | null> };
    users?: { getUsersByNames?: (usernames: string[]) => Promise<{ id: string }[]> };
  };
  frontendCommunicator?: {
    fireEventAsync?: (name: string, data: unknown) => Promise<unknown>;
    send?: (name: string, data: unknown) => void;
  };
  effectRunner?: { processEffects?: (context: unknown) => unknown };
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
  dialogOpen?: boolean;
}

const LIVE_FOR_MS = 60 * 1000;
// Firebot discards the effects of a run that takes over 10 seconds.
const LOOKUP_LIMIT_MS = 3 * 1000;

// Firebot loads the script file afresh on every run, so anything that must outlive a run
// is kept on globalThis.
export function shared(): Shared {
  const holder = globalThis as unknown as Record<symbol, Shared | undefined>;
  return (holder[Symbol.for("stream-scripts.leaderboard")] ??= {});
}

async function askTwitch(modules: FirebotModules | undefined): Promise<LiveStream | null> {
  try {
    const stream = await modules!.twitchApi!.streams!.getStreamersCurrentStream!();
    if (!stream) return null;
    const startedAt = stream.startDate?.getTime();
    return { startedAt: Number.isFinite(startedAt) ? (startedAt as number) : Date.now() };
  } catch {
    return null;
  }
}

// Null when offline or when Twitch cannot be asked. A "live" answer is reused for a minute, and
// messages arriving while it is being fetched share it. "Offline" is never reused, so the first
// messages of a stream are not missed.
// @spec LB-031
export function liveStream(modules: FirebotModules | undefined): Promise<LiveStream | null> {
  const state = shared();
  if (!state.live || Date.now() - state.live.askedAt >= LIVE_FOR_MS) {
    const asked = { askedAt: Date.now(), answer: askTwitch(modules) };
    state.live = asked;
    void asked.answer.then((stream) => {
      if (!stream && state.live === asked) state.live = undefined;
    });
  }
  return state.live.answer;
}

export function forgetLiveStream(): void {
  shared().live = undefined;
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
  if (logins.length === 0) return [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const users = await Promise.race([
      modules!.twitchApi!.users!.getUsersByNames!(logins),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Twitch did not answer.")), LOOKUP_LIMIT_MS);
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

// For a failure after the run has returned, when there is no result left to report it in.
export function showError(modules: FirebotModules | undefined, message: string): void {
  modules?.frontendCommunicator?.send?.("error", message);
}

// The dialog renders its description as HTML.
function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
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
  if (state.dialogOpen) return;
  const communicator = modules?.frontendCommunicator;
  if (!communicator?.fireEventAsync) throw new Error("Firebot offers no way to open a dialog.");

  const award = leader ? ` and give <b>${escapeHtml(leader)}</b> the points for chatting the most` : "";
  const answer = communicator.fireEventAsync("openGetInputModal", {
    config: {
      label: "Leaderboard: is the stream over?",
      descriptionText: `Leave "yes" and save to end the stream${award}. If the stream only dropped, press Cancel.`,
      inputType: "text",
      model: "yes",
      saveText: "End stream",
    },
    validation: { required: true },
  });
  state.dialogOpen = true;

  Promise.resolve(answer)
    .finally(() => {
      state.dialogOpen = false;
    })
    .then((value) => onAnswer(typeof value === "string" && value.trim().toLowerCase() === "yes"))
    .catch(onFailure);
}
