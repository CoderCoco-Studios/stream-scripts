// What the quiz keeps and what it needs from Firebot.
import type { Question } from "./choose";
import { DEFAULT_LOCAL_AI, type LocalAi } from "./localai";

export interface RewardSetting {
  key: string; // stable, so a page left open cannot remove a different reward
  id?: string; // the reward's ID in Twitch, once the quiz has created it
  name: string;
  cost: number;
  stars: number;
}

export interface Settings {
  enabled: boolean;
  serviceOn: boolean;
  localAi: LocalAi;
  intervalMinutes: number;
  roundMinutes: number;
  hintMinutes: number;
  guessSeconds: number; // how long a one-guess round takes
  // Set when the streamer saved a guess window on the page that differs from the default.
  guessChosen?: boolean;
  ownWeight: number;
  worth: Record<string, number>; // star level -> points, overriding 1,000 for each star
  excluded: string[]; // lower-case usernames that cannot win or start a round
  rewards: RewardSetting[];
}

export interface Winner {
  user: string;
  points: number;
  stars: number;
  at: string;
}

export interface QuizData {
  settings: Settings;
  questions: Question[];
  winners: Winner[];
}

// The longest guess window. A timer cannot be set much past 24 days, and a longer window is no use.
export const MAX_GUESS_SECONDS = 600;

// The default before it was raised; data files written then hold it without the streamer choosing it.
export const EARLIER_GUESS_SECONDS = 30;

export const DEFAULT_SETTINGS: Settings = {
  enabled: true,
  serviceOn: true,
  localAi: DEFAULT_LOCAL_AI,
  intervalMinutes: 40,
  roundMinutes: 5,
  hintMinutes: 1,
  guessSeconds: 90,
  ownWeight: 3,
  worth: {},
  excluded: [],
  rewards: [],
};

export interface Chatter {
  userId: string;
  username: string;
  display: string;
  text: string;
}

export interface Deps {
  now(): number;
  random(): number;
  say(message: string): void;
  log(message: string): void;
  // Something that happened, for the script's own log file; never a viewer's name or id.
  note?(message: string): void;
  // Whether the leaderboard service is there to record points.
  ready(): boolean;
  // Records the points; false when the service could not.
  award(
    winner: { userId: string; user: string },
    points: number,
    data: Record<string, unknown>,
  ): boolean;
  setRewardsPaused(paused: boolean): void;
  // A question from the trivia service, never one in `asked`.
  serviceQuestion(
    wanted: { stars?: number; category?: string },
    asked: Set<string>,
  ): Promise<Question | undefined>;
  serviceCategories(): string[];
  // Fetches the service's categories when they are not loaded yet.
  loadCategories?(): Promise<void>;
  // Whether the question cannot be read without its options, by the model on
  // this machine: undefined when it gives no answer.
  needsChoices?(question: Question): Promise<boolean | undefined>;
  // Loads the model ahead of a round; failures are its own to swallow.
  warmModel?(): Promise<void>;
  isLive(): Promise<boolean>;
  // The streamer, the bot account, a Known Bot or someone the streamer excluded.
  isBarred(who: { userId: string; username: string }): Promise<boolean>;
  // The streamer's own account: barred from winning, but its redeems may start a round.
  isStreamer?(who: { userId: string }): boolean;
  save(data: QuizData): void;
  // The timers the engine's tick and its rounds use; real ones when left out. Practice mode gives
  // timers that fire when its pretend clock reaches them.
  timers?: Timers;
}

export interface Timers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(id: unknown): void;
}
