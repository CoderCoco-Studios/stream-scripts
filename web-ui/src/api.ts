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
  intervalMinutes: number;
  roundMinutes: number;
  hintMinutes: number;
  ownWeight: number;
  worth: Record<string, number>;
  excluded: string[];
  rewards: QuizReward[];
}

export interface QuizPageData {
  open: { question: string; answer: string; category: string; stars: number } | null;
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
