import { DateFormat, detectDateFormat, parseDate } from "./dateFormat";

const day = (year: number, month: number, date: number) => new Date(year, month - 1, date);

describe("parseDate", () => {
  it("reads the day first in DDMMYYYY", () => {
    expect(parseDate("05/03/2025", "DDMMYYYY")).toEqual(day(2025, 3, 5));
  });

  it.each([
    ["05-03-2025", "DDMMYYYY"],
    ["05.03.2025", "DDMMYYYY"],
    ["5/3/2025", "DDMMYYYY"],
    ["05/03/2025 14:30", "DDMMYYYY"],
    ["05/03/2025 14:30:59", "DDMMYYYY"],
    ["03/05/2025", "MMDDYYYY"],
    ["2025-03-05", "YYYYMMDD"],
    ["2025/03/05", "YYYYMMDD"],
    ["2025-03-05T14:30:00", "YYYYMMDD"],
    ["2025-03-05T14:30:00.000Z", "YYYYMMDD"],
    ["2025-03-05 14:30", "YYYYMMDD"],
    ["20250305", "YYYYMMDD"],
    ["05032025", "DDMMYYYY"],
    ["03052025", "MMDDYYYY"],
    ["05 03 2025", "DDMMYYYY"],
    [" 05/03/2025 ", "DDMMYYYY"],
  ] as const)("reads %p as %s on 5 March 2025", (cell, format) => {
    expect(parseDate(cell, format)).toEqual(day(2025, 3, 5));
  });

  it("uses a spreadsheet date cell as it is, whatever the format", () => {
    expect(parseDate(new Date(2025, 2, 5, 10, 30), "MMDDYYYY")).toEqual(day(2025, 3, 5));
  });

  it.each([[""], ["DDMMYY"]])("can't read a date with an unknown Date format %p", (format) => {
    expect(parseDate("29/09/2026", format as DateFormat)).toBeNull();
  });

  it("can't read an invalid date cell", () => {
    expect(parseDate(new Date(NaN), "DDMMYYYY")).toBeNull();
  });

  it.each([
    ["13/01/2025", "MMDDYYYY"],
    ["05/03/25", "DDMMYYYY"],
    ["5032025", "DDMMYYYY"],
    ["05/03-2025", "DDMMYYYY"],
    ["2025035", "YYYYMMDD"],
    ["05/03/2025 99:99", "DDMMYYYY"],
    ["31/02/2025", "DDMMYYYY"],
    ["2025-03-15", "DDMMYYYY"],
    ["Coffee", "DDMMYYYY"],
    ["", "DDMMYYYY"],
  ] as const)("can't read %p as %s", (cell, format) => {
    expect(parseDate(cell, format)).toBeNull();
  });
});

describe("detectDateFormat", () => {
  it("picks the only format that reads the most dates", () => {
    expect(detectDateFormat(["29/09/2026", "27/09/2026", "05/09/2026"])).toBe("DDMMYYYY");
    expect(detectDateFormat(["09/29/2026", "09/05/2026"])).toBe("MMDDYYYY");
    expect(detectDateFormat(["2026-09-29", "Total"])).toBe("YYYYMMDD");
  });

  it.each([
    [["05/03/2026", "04/03/2026"]],
    [[new Date(2026, 8, 29)]],
    [["Total", ""]],
    [[]],
  ])("can't tell from %p", (cells) => {
    expect(detectDateFormat(cells)).toBeUndefined();
  });
});
