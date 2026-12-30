// Practice mode: a pretend stream for the leaderboard and the quiz. The stage gives the real script
// code a pretend Firebot (live check, chatters, chat), a pretend clock and a practice folder of its
// own, so the streamer can try everything with no stream running and none of it reaches the real
// standings.
import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import type { SqlJsStatic } from "sql.js";
import { inScope } from "./clock";
import * as leaderboard from "./leaderboard";
import type { RunRequest, ScriptResult } from "./leaderboard";
import type { Settings } from "./rewards";
import { standingsData } from "./standings";
import {
  appendRecords,
  loadFileRecords,
  openSqlite,
  readStore,
  type PointRecord,
} from "./store";

export const PRACTICE_FOLDER = "practice";
export const PREFIX = "practice_";
export const QUIZ_FACTORY_KEY = Symbol.for("stream-scripts.quiz.practice");

const MINUTE = 60 * 1000;
const ACTIVE_MS = 5 * MINUTE;
const MINUTE_CHOICES = [1, 5, 10, 40];
const STARTING_VIEWERS = [
  "amy",
  "bea",
  "cal",
  "dee",
  "eli",
  "fay",
  "gus",
  "hal",
  "ivy",
  "jon",
  "kit",
  "lou",
];
const STREAMER = {
  username: `${PREFIX}streamer`,
  userId: `${PREFIX}streamer-id`,
  loggedIn: true,
};
const BOT = {
  username: `${PREFIX}bot`,
  userId: `${PREFIX}bot-id`,
  loggedIn: true,
};

// What the stage gives a practice quiz, and what it gives back. The quiz script publishes a factory
// under QUIZ_FACTORY_KEY; the stage does without a quiz when it finds none.
export interface PretendTimers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(id: unknown): void;
}

export interface QuizHost {
  now(): number;
  say(message: string): void;
  award(
    winner: { userId: string; user: string },
    points: number,
    data: Record<string, unknown>,
  ): boolean;
  isLive(): boolean;
  isBarred(who: { userId: string; username: string }): boolean;
  timers: PretendTimers;
}

export interface QuizChatter {
  userId: string;
  username: string;
  display: string;
  text: string;
}

export interface QuizPractice {
  start(): Promise<void>;
  stop(): void;
  onStream(live: boolean): void;
  onChat(chatter: QuizChatter): void;
  onRedemption(redeemed: QuizChatter & { rewardId: string }): Promise<void>;
  info(): {
    rewards: { id: string; name: string; stars: number }[];
    open?: { question: string; stars: number; category: string };
  };
}

export interface QuizFactory {
  create(host: QuizHost): QuizPractice;
}

export interface Viewer {
  name: string;
  userId: string;
  bot: boolean;
  lurking: boolean;
  lastActive: number | undefined;
}

export interface ChatLine {
  at: number;
  from: string; // a viewer's name, or "bot"
  text: string;
}

export type ActionResult =
  | { ok: true; points: number; place?: number; chat: ChatLine[] }
  | { ok: false; error: string; chat: ChatLine[] };

export interface PracticeState {
  live: boolean;
  startedAt: number | undefined;
  time: number;
  viewers: { name: string; bot: boolean; lurking: boolean }[];
  chat: ChatLine[];
  reward: {
    enabled: boolean;
    title: string;
    cost: number;
    places: number;
    taken: { name: string; place: number; points: number }[];
  };
  quiz: ReturnType<QuizPractice["info"]> | undefined;
}

export interface PracticeOptions {
  // The service's data folder; the practice folder is inside it.
  dataDir: string;
  // The `First?` settings as the service reads them.
  settings: () => Settings;
  // The real time, which the pretend clock starts from.
  now?: () => number;
  // The quiz script's factory; found on globalThis when not given.
  quiz?: QuizFactory;
}

// Timers that fire when the pretend clock reaches them.
class Timers implements PretendTimers {
  private items = new Map<
    number,
    { at: number; fn: () => void; every?: number; order: number }
  >();
  private next = 1;

  constructor(private readonly clock: () => number) {}

  setTimeout(fn: () => void, ms: number): number {
    const id = this.next++;
    this.items.set(id, { at: this.clock() + ms, fn, order: id });
    return id;
  }

  setInterval(fn: () => void, ms: number): number {
    const id = this.next++;
    this.items.set(id, {
      at: this.clock() + ms,
      fn,
      every: ms,
      order: id,
    });
    return id;
  }

  clearTimeout(id: unknown): void {
    this.items.delete(id as number);
  }

  clearInterval(id: unknown): void {
    this.items.delete(id as number);
  }

  // The earliest timer due by `time`, taken out (an interval is set again).
  take(time: number): { at: number; fn: () => void } | undefined {
    let best:
      | [number, { at: number; fn: () => void; every?: number; order: number }]
      | undefined;
    for (const entry of this.items) {
      if (entry[1].at > time) {
        continue;
      }
      if (
        !best ||
        entry[1].at < best[1].at ||
        (entry[1].at === best[1].at && entry[1].order < best[1].order)
      ) {
        best = entry;
      }
    }
    if (!best) {
      return undefined;
    }
    const [id, item] = best;
    const due = { at: item.at, fn: item.fn };
    if (item.every) {
      item.at += item.every;
    } else {
      this.items.delete(id);
    }
    return due;
  }

  clear(): void {
    this.items.clear();
  }
}

const settle = async () => {
  for (let round = 0; round < 3; round += 1) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
};

const viewerFor = (name: string): Viewer => ({
  name,
  userId: `id-${name}`,
  bot: false,
  lurking: false,
  lastActive: undefined,
});
const practiceName = (name: string) => {
  const clean = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "");
  return clean.startsWith(PREFIX) ? clean : `${PREFIX}${clean}`;
};

export class PracticeStage {
  private viewers: Viewer[] = STARTING_VIEWERS.map((name) =>
    viewerFor(`${PREFIX}${name}`),
  );
  private chatLog: ChatLine[] = [];
  // Every line ever logged, so an action can find its own lines even once the log is full.
  private chatCount = 0;
  private live = false;
  private startedAt: number | undefined;
  private time: number;
  private memory: object = {};
  private readonly timers: Timers;
  private quiz: QuizPractice | undefined;
  private quizRunning = false;
  readonly practiceDir: string;

  private constructor(
    private readonly options: PracticeOptions,
    private readonly sqlite: SqlJsStatic,
  ) {
    this.practiceDir = path.join(options.dataDir, PRACTICE_FOLDER);
    this.time = (options.now ?? Date.now)();
    this.timers = new Timers(() => this.time);
  }

  // The quiz as the quiz script offers it now, so a quiz started or changed after the stage was made is
  // found when a stream starts.
  private findQuiz(): QuizPractice | undefined {
    const factory =
      this.options.quiz ??
      ((globalThis as unknown as Record<symbol, QuizFactory | undefined>)[
        QUIZ_FACTORY_KEY
      ] as QuizFactory | undefined);
    return factory && typeof factory.create === "function"
      ? factory.create(this.quizHost())
      : undefined;
  }

  // @spec PRC-001, PRC-004
  static async create(options: PracticeOptions): Promise<PracticeStage> {
    const memory = {};
    const sqlite = await inScope({ now: () => Date.now(), memory }, () =>
      openSqlite(),
    );
    const stage = new PracticeStage(options, sqlite);
    stage.memory = memory;
    return stage;
  }

  // Runs `work` with the pretend time and memory.
  private within<T>(work: () => T): T {
    return inScope({ now: () => this.time, memory: this.memory }, work);
  }

  // The script's view of Firebot.
  // @spec PRC-010, PRC-011, PRC-012, PRC-013, PRC-014
  private modules(): NonNullable<RunRequest["modules"]> {
    const find = (name: string) =>
      this.viewers.find((viewer) => viewer.name === name.toLowerCase());
    return {
      logger: { info: () => undefined, warn: () => undefined },
      twitchApi: {
        streams: {
          getStreamersCurrentStream: async () =>
            this.live
              ? { startDate: new Date(this.startedAt ?? this.time) }
              : null,
        },
        users: {
          getUsersByNames: async (names: string[]) =>
            names.flatMap((name) => {
              const viewer = find(name);
              return viewer
                ? [
                    {
                      id: viewer.userId,
                      name: viewer.name,
                      displayName: viewer.name,
                    },
                  ]
                : [];
            }),
        },
        chat: {
          getAllChatters: async () =>
            this.viewers
              .filter(
                (viewer) =>
                  viewer.lurking ||
                  (viewer.lastActive !== undefined &&
                    this.time - viewer.lastActive <= ACTIVE_MS),
              )
              .map((viewer) => ({
                userId: viewer.userId,
                userName: viewer.name,
                userDisplayName: viewer.name,
              })),
        },
      },
      // The streamer pressing the End stream button answers the dialog "yes".
      frontendCommunicator: {
        fireEventAsync: async () => "yes",
        send: () => undefined,
      },
      effectRunner: { processEffects: (context: unknown) => this.say(context) },
      viewerDatabase: {
        getAllUsernamesWithIds: async () =>
          this.viewers.map((viewer) => ({
            id: viewer.userId,
            username: viewer.name,
            displayName: viewer.name,
          })),
      },
      restrictionManager: {
        runRestrictionPredicates: async (trigger: unknown) => {
          const userId = (trigger as { metadata?: { userId?: string } })
            .metadata?.userId;
          return {
            success: this.viewers.some(
              (viewer) => viewer.userId === userId && viewer.bot,
            ),
          };
        },
      },
    };
  }

  // Chat effects reach the practice chat log, which is as far as they go.
  private say(context: unknown): void {
    const list =
      (
        context as {
          effects?: { list?: { type?: string; message?: string }[] };
        }
      ).effects?.list ?? [];
    this.sayEffects(list);
  }

  private sayEffects(effects: { type?: string; message?: string }[]): void {
    for (const effect of effects) {
      if (
        effect.type === "firebot:chat" &&
        typeof effect.message === "string"
      ) {
        this.log("bot", effect.message);
      }
    }
  }

  private log(from: string, text: string): void {
    this.chatLog.push({ at: this.time, from, text });
    this.chatCount += 1;
    if (this.chatLog.length > 500) {
      this.chatLog.splice(0, this.chatLog.length - 500);
    }
  }

  private async call(
    trigger: RunRequest["trigger"],
    parameters: Partial<RunRequest["parameters"]> = {},
  ): Promise<ScriptResult> {
    const result = await this.within(() =>
      leaderboard.run({
        parameters: { place: 0, sourceName: "Leaderboard", ...parameters },
        scriptDataDir: this.practiceDir,
        trigger,
        firebot: { accounts: { streamer: STREAMER, bot: BOT } },
        modules: this.modules(),
      }),
    );
    this.sayEffects(result.effects as { type?: string; message?: string }[]);
    return result;
  }

  private eventOf(
    id: string,
    viewer: { name: string; userId: string },
    eventData: Record<string, unknown> = {},
  ): RunRequest["trigger"] {
    return {
      type: "event",
      metadata: {
        username: viewer.name,
        userId: viewer.userId,
        userDisplayName: viewer.name,
        event: { id },
        eventSource: { id: "twitch" },
        eventData: { userDisplayName: viewer.name, ...eventData },
      },
    };
  }

  private viewer(name: string): Viewer | undefined {
    return this.viewers.find((viewer) => viewer.name === name);
  }

  // The lines logged since `since` lines had been logged in all.
  private chatSince(since: number): ChatLine[] {
    return this.chatLog.slice(
      Math.max(0, this.chatLog.length - (this.chatCount - since)),
    );
  }

  private fail(error: string, since: number): ActionResult {
    return { ok: false, error, chat: this.chatSince(since) };
  }

  private async finish(
    since: number,
    before: Set<string>,
    who?: Viewer,
  ): Promise<ActionResult> {
    await settle();
    const added = this.records().filter(
      (record) =>
        !before.has(record.id) && (!who || record.userId === who.userId),
    );
    const placed = added.find((record) => record.data.type === "placement");
    return {
      ok: true,
      points: added.reduce((sum, record) => sum + record.points, 0),
      ...(placed ? { place: placed.data.place as number } : {}),
      chat: this.chatSince(since),
    };
  }

  private ids(): Set<string> {
    return new Set(this.records().map((record) => record.id));
  }

  // One action at a time, in the order asked for: an action reads and moves the pretend clock, so two
  // running together would see each other half done.
  private queue: Promise<unknown> = Promise.resolve();
  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(work, work);
    this.queue = run.catch(() => undefined);
    return run;
  }

  startStream(): Promise<ActionResult> {
    return this.enqueue(() => this.do_startStream());
  }
  endStream(): Promise<ActionResult> {
    return this.enqueue(() => this.do_endStream());
  }
  chat(name: string, text: string): Promise<ActionResult> {
    return this.enqueue(() => this.do_chat(name, text));
  }
  lurk(names: string[]): Promise<ActionResult> {
    return this.enqueue(() => this.do_lurk(names));
  }
  redeem(name: string): Promise<ActionResult> {
    return this.enqueue(() => this.do_redeem(name));
  }
  redeemQuiz(
    name: string,
    text: string,
    rewardId: string,
  ): Promise<ActionResult> {
    return this.enqueue(() => this.do_redeemQuiz(name, text, rewardId));
  }
  advance(minutes: number): Promise<ActionResult> {
    return this.enqueue(() => this.do_advance(minutes));
  }

  // @spec PRC-015
  private async do_startStream(): Promise<ActionResult> {
    const since = this.chatCount;
    if (this.live) {
      return this.fail("The stream is already live.", since);
    }
    const before = this.ids();
    // Real time moves on between streams. Pretend time only moves when asked, so a new stream starts
    // after every earlier record: the places of the last stream do not count in this one.
    const latest = this.records().reduce(
      (last, record) => Math.max(last, Date.parse(record.at) || 0),
      0,
    );
    if (latest >= this.time) {
      this.time = latest + 1000;
    }
    this.live = true;
    this.startedAt = this.time;
    const result = await this.call(
      this.eventOf("stream-online", {
        name: STREAMER.username,
        userId: STREAMER.userId,
      }),
    );
    if (!result.success) {
      // A stream that did not start is not live, so it can be started again.
      this.live = false;
      this.startedAt = undefined;
      return this.fail(result.errorMessage ?? "The script failed.", since);
    }
    await this.startQuiz();
    return this.finish(since, before);
  }

  // @spec PRC-016
  private async do_endStream(): Promise<ActionResult> {
    const since = this.chatCount;
    if (!this.live) {
      return this.fail("The stream is not live.", since);
    }
    const before = this.ids();
    const result = await this.call(
      this.eventOf("stream-offline", {
        name: STREAMER.username,
        userId: STREAMER.userId,
      }),
    );
    await settle();
    // A stream that did not end stays live, so it can be ended again.
    if (!result.success) {
      return this.fail(result.errorMessage ?? "The script failed.", since);
    }
    this.live = false;
    this.startedAt = undefined;
    this.quiz?.onStream(false);
    this.stopQuiz();
    return this.finish(since, before);
  }

  // @spec PRC-017
  private async do_chat(name: string, text: string): Promise<ActionResult> {
    const since = this.chatCount;
    const viewer = this.viewer(name);
    if (!viewer) {
      return this.fail("That viewer is not in practice.", since);
    }
    if (!this.live) {
      return this.fail("Start the stream first.", since);
    }
    const before = this.ids();
    viewer.lastActive = this.time;
    this.log(viewer.name, text);
    this.quiz?.onChat({
      userId: viewer.userId,
      username: viewer.name,
      display: viewer.name,
      text,
    });
    const result = await this.call(
      this.eventOf("chat-message", viewer, { messageText: text }),
    );
    if (!result.success) {
      return this.fail(result.errorMessage ?? "The script failed.", since);
    }
    return this.finish(since, before, viewer);
  }

  // @spec PRC-018
  private async do_lurk(names: string[]): Promise<ActionResult> {
    const since = this.chatCount;
    if (!this.live) {
      return this.fail("Start the stream first.", since);
    }
    const chosen = names.map((name) => this.viewer(name));
    if (chosen.some((viewer) => !viewer)) {
      return this.fail("That viewer is not in practice.", since);
    }
    for (const viewer of this.viewers) {
      viewer.lurking = chosen.includes(viewer);
    }
    const before = this.ids();
    const result = await this.lurkRun();
    if (!result.success) {
      return this.fail(result.errorMessage ?? "The script failed.", since);
    }
    return this.finish(since, before);
  }

  private lurkRun(): Promise<ScriptResult> {
    return this.call(
      { type: "timer", metadata: { username: STREAMER.username } },
      { lurk: true },
    );
  }

  // The places in the pretend stream.
  private taken(): { name: string; place: number; points: number }[] {
    const since = this.startedAt ?? 0;
    return this.records()
      .filter(
        (record) =>
          record.data.type === "placement" && Date.parse(record.at) >= since,
      )
      .map((record) => ({
        name: record.user,
        place: record.data.place as number,
        points: record.points,
      }))
      .sort((a, b) => a.place - b.place);
  }

  // @spec PRC-019, PRC-020, PRC-021, PRC-022
  private async do_redeem(name: string): Promise<ActionResult> {
    const since = this.chatCount;
    const viewer = this.viewer(name);
    if (!viewer) {
      return this.fail("That viewer is not in practice.", since);
    }
    if (!this.live) {
      return this.fail(
        "The reward is only open while the stream is live.",
        since,
      );
    }
    const taken = this.taken();
    if (taken.some((entry) => entry.name === viewer.name)) {
      return this.fail(
        "Twitch would refuse this: one place per viewer each stream.",
        since,
      );
    }
    if (taken.length >= this.options.settings().places) {
      return this.fail(
        "Twitch would refuse this: every place is taken.",
        since,
      );
    }
    const before = this.ids();
    viewer.lastActive = this.time;
    const result = await this.call(
      this.eventOf("channel-reward-redemption", viewer, {
        redemptionId: randomUUID(),
        rewardName: this.options.settings().title,
      }),
      { place: 1 },
    );
    if (!result.success) {
      return this.fail(result.errorMessage ?? "The script failed.", since);
    }
    const done = await this.finish(since, before, viewer);
    return done.ok && done.place === undefined
      ? this.fail("No place was recorded.", since)
      : done;
  }

  // @spec PRC-023
  private async do_redeemQuiz(
    name: string,
    text: string,
    rewardId: string,
  ): Promise<ActionResult> {
    const since = this.chatCount;
    const viewer = this.viewer(name);
    if (!viewer) {
      return this.fail("That viewer is not in practice.", since);
    }
    if (!this.quiz) {
      return this.fail("The quiz is not running.", since);
    }
    if (!this.live) {
      return this.fail("Start the stream first.", since);
    }
    viewer.lastActive = this.time;
    this.log(viewer.name, text);
    await this.quiz.onRedemption({
      userId: viewer.userId,
      username: viewer.name,
      display: viewer.name,
      text,
      rewardId,
    });
    await settle();
    return { ok: true, points: 0, chat: this.chatSince(since) };
  }

  // @spec PRC-024, PRC-047
  private async do_advance(minutes: number): Promise<ActionResult> {
    const since = this.chatCount;
    if (!MINUTE_CHOICES.includes(minutes)) {
      return this.fail("Choose 1, 5, 10 or 40 minutes.", since);
    }
    const before = this.ids();
    for (let minute = 0; minute < minutes; minute += 1) {
      const target = this.time + MINUTE;
      await this.runTimers(target);
      this.time = target;
      if (this.live && this.viewers.some((viewer) => viewer.lurking)) {
        const result = await this.lurkRun();
        if (!result.success) {
          return this.fail(result.errorMessage ?? "The script failed.", since);
        }
      }
    }
    return this.finish(since, before);
  }

  private async runTimers(until: number): Promise<void> {
    for (
      let due = this.timers.take(until);
      due;
      due = this.timers.take(until)
    ) {
      this.time = Math.max(this.time, due.at);
      this.within(() => due.fn());
      await settle();
    }
  }

  private quizHost(): QuizHost {
    return {
      now: () => this.time,
      say: (message) => this.log("bot", message),
      // @spec PRC-028
      award: ({ userId, user }, points, data) => {
        try {
          this.within(() =>
            appendRecords(this.sqlite, this.practiceDir, [
              {
                id: randomUUID(),
                userId,
                user,
                at: new Date(this.time).toISOString(),
                points,
                data: { ...data, type: "quiz" },
              },
            ]),
          );
          return true;
        } catch {
          return false;
        }
      },
      isLive: () => this.live,
      isBarred: ({ userId }) =>
        this.viewers.some((viewer) => viewer.userId === userId && viewer.bot),
      timers: this.timers,
    };
  }

  private async startQuiz(): Promise<void> {
    if (this.quizRunning) {
      return;
    }
    this.quiz = this.findQuiz();
    if (!this.quiz) {
      return;
    }
    this.quizRunning = true;
    this.quiz.onStream(true);
    await this.quiz.start();
  }

  private stopQuiz(): void {
    if (!this.quizRunning) {
      return;
    }
    this.quizRunning = false;
    this.quiz?.stop();
    this.timers.clear();
  }

  // @spec PRC-026
  addViewer(name: string): boolean {
    const clean = practiceName(name);
    if (clean === PREFIX || this.viewer(clean)) {
      return false;
    }
    this.viewers.push(viewerFor(clean));
    return true;
  }

  removeViewer(name: string): boolean {
    const before = this.viewers.length;
    this.viewers = this.viewers.filter((viewer) => viewer.name !== name);
    return this.viewers.length < before;
  }

  // @spec PRC-012
  markBot(name: string, bot: boolean): boolean {
    const viewer = this.viewer(name);
    if (!viewer) {
      return false;
    }
    viewer.bot = bot;
    return true;
  }

  // Every record in the practice database.
  records(): PointRecord[] {
    return this.within(() => loadFileRecords(this.sqlite, this.practiceDir));
  }

  // @spec PRC-034
  standings() {
    return this.within(() =>
      standingsData({
        dataDir: this.practiceDir,
        read: (dir, fn) => readStore(this.sqlite, dir, fn),
      }),
    );
  }

  // @spec PRC-033
  state(): PracticeState {
    const settings = this.options.settings();
    return {
      live: this.live,
      startedAt: this.startedAt,
      time: this.time,
      viewers: this.viewers.map(({ name, bot, lurking }) => ({
        name,
        bot,
        lurking,
      })),
      chat: [...this.chatLog],
      reward: {
        enabled: settings.enabled,
        title: settings.title,
        cost: settings.cost,
        places: settings.places,
        taken: this.taken(),
      },
      quiz: this.quiz?.info(),
    };
  }

  // @spec PRC-009
  wipe(): Promise<void> {
    // Accepted actions finish first, so none of them writes into the folder after it is removed.
    return this.enqueue(async () => this.doWipe());
  }

  private doWipe(): void {
    this.stopQuiz();
    this.live = false;
    this.startedAt = undefined;
    this.chatLog = [];
    this.chatCount = 0;
    this.memory = { sqlite: (this.memory as { sqlite?: unknown }).sqlite };
    this.timers.clear();
    this.time = (this.options.now ?? Date.now)();
    for (const viewer of this.viewers) {
      Object.assign(viewer, {
        bot: false,
        lurking: false,
        lastActive: undefined,
      });
    }
    fs.rmSync(this.practiceDir, { recursive: true, force: true });
  }

  // Ends the stage; the practice folder stays.
  // @spec PRC-003
  end(): void {
    this.stopQuiz();
  }
}
