import { DateParseFormat } from "./UploadFile";

const time = String.raw`(?:[ T](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?`;
const twoNumbersThen = (yearDigits: number) =>
  new RegExp(String.raw`^(\d{1,2})([/.-])(\d{1,2})\2(\d{${yearDigits}})${time}$`);
const yearFirst = new RegExp(String.raw`^(\d{4})([/.-])(\d{1,2})\2(\d{1,2})${time}$`);

type CalendarParts = { year: number; month: number; day: number };

const readersByFormat: Record<DateParseFormat, { pattern: RegExp; parts: (numbers: number[]) => CalendarParts }> = {
  DDMMYYYY: { pattern: twoNumbersThen(4), parts: ([day, month, year]) => ({ year, month, day }) },
  MMDDYYYY: { pattern: twoNumbersThen(4), parts: ([month, day, year]) => ({ year, month, day }) },
  YYYYMMDD: { pattern: yearFirst, parts: ([year, month, day]) => ({ year, month, day }) },
  DDMMYY: { pattern: twoNumbersThen(2), parts: ([day, month, year]) => ({ year: 2000 + year, month, day }) },
};

export function parseDate(cell: unknown, format: DateParseFormat): Date | null {
  if (cell instanceof Date) return spreadsheetDay(cell);
  if (typeof cell !== "string") return null;
  const reader = readersByFormat[format];
  const match = reader.pattern.exec(cell.trim());
  if (!match) return null;
  const [first, , second, third, hours, minutes, seconds] = match.slice(1);
  if (!isTimeOfDay(hours, minutes, seconds)) return null;
  return calendarDay(reader.parts([first, second, third].map(Number)));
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
