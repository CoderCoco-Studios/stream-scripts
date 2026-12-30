// The quiz in practice mode: a second engine that runs on the stage's pretend clock and timers and
// awards into the practice folder, with its own copy of the quiz's questions and winners so
// nothing practised reaches the real quiz.
import { Quiz } from "./engine";
import type { Chatter, Deps, QuizData, Timers } from "./model";
import type { Question } from "./choose";

// The stage's side, as the leaderboard service gives it.
export interface Host {
  now(): number;
  say(message: string): void;
  award(
    winner: { userId: string; user: string },
    points: number,
    data: Record<string, unknown>,
  ): boolean;
  isLive(): boolean;
  isBarred(who: { userId: string; username: string }): boolean;
  timers: Timers;
}

interface QuestionSource {
  question(
    wanted: { stars?: number; category?: string },
    asked: Set<string>,
  ): Promise<Question | undefined>;
  categories(): string[];
}

export interface Practice {
  start(): Promise<void>;
  stop(): void;
  onStream(live: boolean): void;
  onChat(chatter: Chatter): void;
  onRedemption(redeemed: Chatter & { rewardId: string }): Promise<void>;
  info(): {
    rewards: { id: string; name: string; stars: number }[];
    open?: { question: string; stars: number; category: string };
  };
}

// @spec PRC-027, PRC-028, PRC-030
export function practiceFactory(source: {
  data: () => QuizData;
  trivia: QuestionSource | undefined;
}) {
  return {
    create(host: Host): Practice {
      const data = structuredClone(source.data());
      const deps: Deps = {
        now: () => host.now(),
        random: Math.random,
        say: (message) => host.say(message),
        log: () => undefined,
        ready: () => true,
        award: (winner, points, extra) => host.award(winner, points, extra),
        setRewardsPaused: () => undefined,
        serviceQuestion: async (wanted, asked) =>
          source.trivia?.question(wanted, asked),
        serviceCategories: () => source.trivia?.categories() ?? [],
        isLive: async () => host.isLive(),
        isBarred: async ({ userId, username }) =>
          host.isBarred({ userId, username }) ||
          data.settings.excluded.includes(username.toLowerCase()),
        save: () => undefined,
        timers: host.timers,
      };
      const quiz = new Quiz(data, deps);
      return {
        start: () => quiz.start(),
        stop: () => quiz.stop(),
        onStream: (live) => quiz.onStream(live),
        onChat: (chatter) => quiz.onChat(chatter),
        onRedemption: (redeemed) => quiz.onRedemption(redeemed),
        info: () => {
          const open = quiz.open;
          return {
            rewards: data.settings.rewards.flatMap(({ id, name, stars }) =>
              id ? [{ id, name, stars }] : [],
            ),
            ...(open
              ? {
                  open: {
                    question: open.question.question,
                    stars: open.question.stars,
                    category: open.question.category,
                  },
                }
              : {}),
          };
        },
      };
    },
  };
}
