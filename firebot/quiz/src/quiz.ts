// The quiz: a Firebot startup script that hears chat and channel point redemptions, posts
// questions and hints as the bot, and records each winner as leaderboard points.
import { VERSION } from "./version";
import { logFor } from "../../../shared/log";
import { randomUUID } from "node:crypto";
import { Quiz } from "./engine";
import { needsChoicesFromModel, warmModel } from "./localai";
import { loadData, saveData, type Loaded } from "./data";
import type { Deps } from "./model";
import { practiceFactory } from "./practice";
import { registerPage, type PageModules } from "./page";
import {
  pauseRewards,
  removeReward,
  syncRewards,
  type RewardsApi,
} from "./rewards";
import { Trivia } from "./trivia";

// The leaderboard service's object on globalThis, through which points are recorded.
const SERVICE_KEY = Symbol.for("stream-scripts.leaderboard.service");
const SERVICE_CONTRACT = 1;
// Where the leaderboard service finds the quiz to practise with.
const PRACTICE_KEY = Symbol.for("stream-scripts.quiz.practice");

interface Db {
  run(sql: string, params?: unknown[]): unknown;
}
interface Service {
  contract?: unknown;
  dataDir?: unknown;
  update?: (dataDir: string, fn: (db: Db) => boolean | undefined) => unknown;
}

interface TriggeredEvent {
  event?: { id?: string };
  source?: { id?: string };
  meta?: Record<string, unknown>;
}

export interface QuizModules extends PageModules {
  logger?: {
    info?(message: string): void;
    error?(message: string): void;
    warn?(message: string): void;
  };
  eventManager?: {
    on(name: string, listener: (event: TriggeredEvent) => void): unknown;
    off?(name: string, listener: (event: TriggeredEvent) => void): unknown;
  };
  twitchApi?: {
    chat?: {
      sendChatMessage?: (
        message: string,
        replyToId?: string | null,
        asBot?: boolean,
      ) => Promise<unknown>;
    };
    streams?: { getStreamersCurrentStream?: () => Promise<unknown> };
    channelRewards?: RewardsApi;
  };
  restrictionManager?: {
    runRestrictionPredicates?: (
      trigger: unknown,
      restrictions: unknown,
    ) => Promise<{ success?: boolean } | undefined>;
  };
}

export interface QuizRunRequest {
  scriptDataDir: string;
  modules?: QuizModules;
  firebot?: {
    accounts?: { streamer?: { userId?: string }; bot?: { userId?: string } };
  };
}

// @spec QZ-001
export function getScriptManifest() {
  return {
    name: "Quiz",
    description:
      "Posts a trivia question every so often and gives leaderboard points to the first viewer to answer it. Manage it at http://localhost:7472/integrations/stream-scripts/quiz.",
    author: "me",
    version: VERSION,
    startupOnly: true,
  };
}

// @spec QZ-001
export function getDefaultParameters(): Record<string, never> {
  return {};
}

// A restriction that passes for a viewer who has the Known Bot role.
const KNOWN_BOT_RESTRICTION = {
  mode: "all",
  restrictions: [
    { type: "firebot:permissions", mode: "roles", roleIds: ["viewerlistbot"] },
  ],
};

let stopRunning: (() => void) | undefined;

const text = (value: unknown): string =>
  typeof value === "string" ? value : "";

// @spec QZ-001, QZ-002, QZ-003
export async function run(runRequest: QuizRunRequest): Promise<void> {
  stopRunning?.();
  const modules = runRequest.modules;
  const logger = modules?.logger;
  const dir = runRequest.scriptDataDir;
  // Faults are errors; everything else goes only to the script's own log file.
  // @spec LOG-001, LOG-004, LOG-005, LOG-008
  const file = logFor("quiz", "Quiz", dir, logger);
  const log = (message: string) => file.error(message);
  const note = (message: string) => file.info(message);
  const loaded: Loaded = loadData(dir);
  note(
    `version ${VERSION} started; enabled=${loaded.data.settings.enabled} interval=${loaded.data.settings.intervalMinutes}min round=${loaded.data.settings.roundMinutes}min questions=${loaded.data.questions.length}`,
  );
  if (loaded.faulty) {
    log(
      "quiz.json could not be read, so it is left as it is and the defaults are used. Fix or remove it, then restart Firebot.",
    );
  }
  // Only the current run may save: a stopped one still waiting on a request must not overwrite a newer one's data.
  let active = true;
  const persist = () => {
    // @spec QZ-069
    if (active && !loaded.faulty && !saveData(dir, loaded)) {
      log("quiz.json could not be written, so the last change is not saved.");
    }
  };
  const syncNow = async () => {
    if (!active) {
      return;
    }
    if (
      await syncRewards(
        rewardsApi,
        loaded.data.settings.rewards,
        log,
        !!quiz.open,
      )
    ) {
      persist();
    }
  };
  const streamerId = runRequest.firebot?.accounts?.streamer?.userId;
  const botId = runRequest.firebot?.accounts?.bot?.userId;
  const rewardsApi = modules?.twitchApi?.channelRewards;
  const trivia = new Trivia(undefined, Math.random, log);
  let reportedService = false;

  // @spec QZ-002, QZ-024, QZ-025
  const service = ():
    { dataDir: string; update: NonNullable<Service["update"]> } | undefined => {
    const found = (
      globalThis as unknown as Record<symbol, Service | undefined>
    )[SERVICE_KEY];
    if (
      found?.contract === SERVICE_CONTRACT &&
      typeof found.dataDir === "string" &&
      typeof found.update === "function"
    ) {
      return { dataDir: found.dataDir, update: found.update };
    }
    return undefined;
  };

  // Said once until the model next answers, so a model that is not installed
  // does not fill the log every round.
  let modelFailureReported = false;
  const deps: Deps = {
    now: () => Date.now(),
    random: Math.random,
    log,
    note,
    ready: () => !!service(),
    say: (message) => {
      void Promise.resolve(
        modules?.twitchApi?.chat?.sendChatMessage?.(message, null, true),
      ).catch(() => log("a message could not be posted in chat."));
    },
    award: ({ userId, user }, points, data) => {
      const handle = service();
      if (!handle) {
        return false;
      }
      try {
        const result = handle.update(handle.dataDir, (db) => {
          db.run(
            "INSERT INTO points (id, user_id, user, at, points, type, data) VALUES (?, ?, ?, ?, ?, ?, ?)",
            [
              randomUUID(),
              userId,
              user,
              new Date().toISOString(),
              points,
              "quiz",
              JSON.stringify(data),
            ],
          );
          return true;
        });
        if (result === true) {
          note(
            `points recorded: kind=quiz points=${points} stars=${String(data.stars)} category=${String(data.category)} seconds=${String(data.seconds)}`,
          );
        }
        return result === true;
      } catch {
        return false;
      }
    },
    setRewardsPaused: (paused) =>
      pauseRewards(rewardsApi, loaded.data.settings.rewards, paused, log),
    serviceQuestion: (wanted, asked) => trivia.question(wanted, asked),
    // @spec QZ-070, QZ-071
    needsChoices: async (question) => {
      const verdict = await needsChoicesFromModel(
        question.question,
        question.choices ?? [],
        loaded.data.settings.localAi,
      );
      if (verdict === undefined && !modelFailureReported) {
        modelFailureReported = true;
        log(
          "the local AI check gave no answer, so the wording check alone is used. Is Ollama running with the model downloaded?",
        );
      } else if (verdict !== undefined) {
        modelFailureReported = false;
      }
      return verdict;
    },
    warmModel: () => warmModel(loaded.data.settings.localAi),
    serviceCategories: () => trivia.categories(),
    loadCategories: () => trivia.loadCategories(),
    isLive: async () => {
      try {
        return !!(await modules?.twitchApi?.streams?.getStreamersCurrentStream?.());
      } catch {
        return false;
      }
    },
    // @spec QZ-018
    isBarred: async ({ userId, username }) => {
      if (userId === streamerId || userId === botId) {
        return true;
      }
      if (loaded.data.settings.excluded.includes(username.toLowerCase())) {
        return true;
      }
      try {
        const result =
          await modules?.restrictionManager?.runRestrictionPredicates?.(
            { type: null, metadata: { userId, username } },
            KNOWN_BOT_RESTRICTION,
          );
        // A check that cannot finish is not a pass: the account stays barred rather than winning by default.
        return result?.success !== false;
      } catch {
        log("the Known Bot check failed, so the viewer was treated as barred.");
        return true;
      }
    },
    isStreamer: ({ userId }) => !!streamerId && userId === streamerId,
    save: persist,
  };

  const quiz = new Quiz(loaded.data, deps);

  const handler = ({ event, source, meta }: TriggeredEvent) => {
    if (source?.id !== "twitch" || !meta) {
      return;
    }
    const who = {
      userId: text(meta.userId),
      username: text(meta.username),
      display: text(meta.userDisplayName) || text(meta.username),
    };
    if (!who.userId) {
      return;
    }
    if (event?.id === "chat-message") {
      const chatMessage = (meta.chatMessage ?? {}) as {
        isBroadcaster?: boolean;
        isBot?: boolean;
      };
      if (
        chatMessage.isBroadcaster ||
        chatMessage.isBot ||
        who.userId === streamerId ||
        who.userId === botId
      ) {
        return;
      }
      quiz.onChat({ ...who, text: text(meta.messageText) });
    } else if (event?.id === "channel-reward-redemption") {
      void quiz.onRedemption({
        ...who,
        text: text(meta.messageText),
        rewardId: text(meta.rewardId),
      });
    } else if (event?.id === "stream-online") {
      quiz.onStream(true);
    } else if (event?.id === "stream-offline") {
      quiz.onStream(false);
    }
  };
  modules?.eventManager?.on("event-triggered", handler);

  registerPage(modules, {
    quiz,
    persist,
    canSave: () => !loaded.faulty,
    log,
    syncRewards: syncNow,
    removeReward: (reward) => removeReward(rewardsApi, reward, log),
  });

  // A round needs the service to record its points; without it the quiz says so once and waits.
  const checkService = setInterval(() => {
    if (service() || reportedService) {
      return;
    }
    reportedService = true;
    log(
      "the leaderboard service is not running, so quiz points cannot be recorded. Start it, then restart Firebot.",
    );
  }, 60 * 1000);

  // @spec PRC-027
  const practice = practiceFactory({ data: () => loaded.data, trivia });
  (globalThis as unknown as Record<symbol, unknown>)[PRACTICE_KEY] = practice;

  stopRunning = () => {
    clearInterval(checkService);
    const holder = globalThis as unknown as Record<symbol, unknown>;
    if (holder[PRACTICE_KEY] === practice) {
      delete holder[PRACTICE_KEY];
    }
    modules?.eventManager?.off?.("event-triggered", handler);
    quiz.stop();
    active = false;
  };

  // Firebot gives a startup script 10 seconds to start: what takes longer carries on behind it.
  void (async () => {
    if (loaded.data.settings.serviceOn) {
      await trivia.loadCategories();
    }
    if (active) {
      await syncNow();
    }
  })();
  await quiz.start();
}

// @spec QZ-026
export function stop(): void {
  stopRunning?.();
  stopRunning = undefined;
}
