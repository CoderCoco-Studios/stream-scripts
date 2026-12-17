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
