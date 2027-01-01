// The addresses of the routes the application calls: each script's own prefix, on the same origin as the page.
// @spec WUI-025
export const LEADERBOARD = "/integrations/leaderboard";
export const QUIZ = "/integrations/quiz";

// The shape of the standings page's `data` answer.
// @spec WUI-008
export interface Row {
  name: string;
  score: number;
  places: [number, number, number];
  columns: number[];
}

export interface Period {
  titles: string[]; // one per entry of a row's columns
  rows: Row[];
}

export interface StandingsData {
  monthName: string;
  allTime: Period;
  month: Period;
}

// The shape of the quiz page's `data` answer.
export interface QuizQuestion {
  id: string;
  question: string;
  answer: string;
  extra: string[];
  hints: string[];
  category: string;
  stars: number;
  quote: boolean;
}

export interface QuizReward {
  key: string;
  name: string;
  cost: number;
  stars: number;
}

export interface QuizSettings {
  enabled: boolean;
  serviceOn: boolean;
  localAi: { on: boolean; model: string; address: string };
  intervalMinutes: number;
  roundMinutes: number;
  hintMinutes: number;
  guessSeconds: number;
  ownWeight: number;
  worth: Record<string, number>;
  excluded: string[];
  rewards: QuizReward[];
}

export interface QuizPageData {
  open: {
    question: string;
    answer: string;
    category: string;
    stars: number;
  } | null;
  winners: { user: string; points: number; stars: number }[];
  questions: QuizQuestion[];
  settings: QuizSettings;
}

// The shape of the `placement` route's answer.
// @spec WUI-019
export interface PlacementSettings {
  enabled: boolean;
  title: string;
  cost: number;
  places: number;
  available: boolean;
}

// The shapes the `practice` routes answer. A stage exists only after it is begun.
// @spec PRC-033, PRC-034
export interface PracticeChatLine {
  at: number;
  from: string; // a viewer's name, or "bot"
  text: string;
}

export interface PracticeViewer {
  name: string;
  bot: boolean;
  lurking: boolean;
}

export interface PracticeState {
  live: boolean;
  time: number;
  viewers: PracticeViewer[];
  chat: PracticeChatLine[];
  reward: {
    enabled: boolean;
    title: string;
    cost: number;
    places: number;
    taken: { name: string; place: number; points: number }[];
  };
  quiz?: {
    rewards: { id: string; name: string; stars: number }[];
    open?: { question: string; stars: number; category: string };
  };
}

export type PracticeResult =
  { ok: true; points: number; place?: number } | { ok: false; error: string };

export interface PracticeAnswer {
  active: boolean;
  state?: PracticeState;
  result?: PracticeResult;
  error?: string;
}
