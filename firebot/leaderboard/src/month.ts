// Calendar months in the machine's local time.
import type { PointRecord } from "./store";

export interface Month {
  year: number;
  index: number; // 0 for January
}

const NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export function monthOf(date: Date): Month {
  return { year: date.getFullYear(), index: date.getMonth() };
}

export function monthBefore({ year, index }: Month): Month {
  return index === 0
    ? { year: year - 1, index: 11 }
    : { year, index: index - 1 };
}

export function monthName({ index }: Month): string {
  return NAMES[index];
}

export function monthKey({ year, index }: Month): string {
  return `${year}-${String(index + 1).padStart(2, "0")}`;
}

// The month's first instant and the next month's, in milliseconds.
export function monthSpan({ year, index }: Month): [number, number] {
  return [
    new Date(year, index, 1).getTime(),
    new Date(year, index + 1, 1).getTime(),
  ];
}

export function inMonth(records: PointRecord[], month: Month): PointRecord[] {
  const key = monthKey(month);
  return records.filter(({ at }) => monthKey(monthOf(new Date(at))) === key);
}

export function formatDay(date: Date): string {
  return `${date.getDate()} ${monthName(monthOf(date))} ${date.getFullYear()}`;
}
