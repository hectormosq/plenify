export type DateFormat = "DDMMYYYY" | "MMDDYYYY" | "YYYYMMDD";

export const dateFormatOptions: { key: DateFormat; label: string }[] = [
  { key: "DDMMYYYY", label: "DDMMYYYY" },
  { key: "MMDDYYYY", label: "MMDDYYYY" },
  { key: "YYYYMMDD", label: "YYYYMMDD" },
];

const separator = String.raw`([/.\- ])`;
const time = String.raw`(?:[ T](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?`;
const twoNumbersThenYear = new RegExp(String.raw`^(\d{1,2})${separator}(\d{1,2})\2(\d{4})${time}$`);
const yearThenTwoNumbers = new RegExp(String.raw`^(\d{4})${separator}(\d{1,2})\2(\d{1,2})${time}$`);
const compactTwoNumbersThenYear = /^(\d{2})(\d{2})(\d{4})(?=$|[ T])/;
const compactYearThenTwoNumbers = /^(\d{4})(\d{2})(\d{2})(?=$|[ T])/;

type CalendarParts = { year: number; month: number; day: number };

type DateReader = {
  pattern: RegExp;
  compact: RegExp;
  parts: (numbers: number[]) => CalendarParts;
};

const readersByFormat: Record<DateFormat, DateReader> = {
  DDMMYYYY: {
    pattern: twoNumbersThenYear,
    compact: compactTwoNumbersThenYear,
    parts: ([day, month, year]) => ({ year, month, day }),
  },
  MMDDYYYY: {
    pattern: twoNumbersThenYear,
    compact: compactTwoNumbersThenYear,
    parts: ([month, day, year]) => ({ year, month, day }),
  },
  YYYYMMDD: {
    pattern: yearThenTwoNumbers,
    compact: compactYearThenTwoNumbers,
    parts: ([year, month, day]) => ({ year, month, day }),
  },
};

export function parseDate(cell: unknown, format: DateFormat): Date | null {
  if (cell instanceof Date) return spreadsheetDay(cell);
  if (typeof cell !== "string") return null;
  const reader = readersByFormat[format];
  if (!reader) return null;
  const withSeparators = cell.trim().replace(reader.compact, "$1-$2-$3");
  const match = reader.pattern.exec(withSeparators);
  if (!match) return null;
  const [firstNumber, , secondNumber, thirdNumber, hours, minutes, seconds] = match.slice(1);
  if (!isTimeOfDay(hours, minutes, seconds)) return null;
  return calendarDay(reader.parts([firstNumber, secondNumber, thirdNumber].map(Number)));
}

export function detectDateFormat(cells: unknown[]): DateFormat | undefined {
  const readCounts = dateFormatOptions.map(({ key }) => ({
    format: key,
    count: cells.filter((cell) => parseDate(cell, key) !== null).length,
  }));
  const most = Math.max(...readCounts.map(({ count }) => count));
  const best = readCounts.filter(({ count }) => count === most);
  return most > 0 && best.length === 1 ? best[0].format : undefined;
}

function spreadsheetDay(cell: Date) {
  if (Number.isNaN(cell.getTime())) return null;
  return new Date(cell.getFullYear(), cell.getMonth(), cell.getDate());
}

function isTimeOfDay(hours?: string, minutes?: string, seconds?: string) {
  if (hours === undefined) return true;
  return Number(hours) <= 23 && Number(minutes) <= 59 && Number(seconds ?? 0) <= 59;
}

function calendarDay({ year, month, day }: CalendarParts) {
  const date = new Date(year, month - 1, day);
  const exists = date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
  return exists ? date : null;
}
