import { Formats, NO_VALID_AMOUNT } from "./formats";

const decimalComma = { language: "es-ES" };
const decimalPoint = { language: "en-US" };

const withPlainSpaces = (text: string) => text.replace(/\s/g, " ");

describe("Formats.amount, the Display format of an amount", () => {
  it.each([
    [12345.6, "12.345,60"],
    [0.5, "0,50"],
    [-11.5, "-11,50"],
  ])("writes %p with a decimal comma as %p", (amount, text) => {
    expect(Formats.amount(amount, decimalComma)).toBe(text);
  });

  it.each([
    [12345.6, "12,345.60"],
    [0.5, "0.50"],
    [-11.5, "-11.50"],
  ])("writes %p with a decimal point as %p", (amount, text) => {
    expect(Formats.amount(amount, decimalPoint)).toBe(text);
  });

  it("always shows two decimals for a whole amount", () => {
    expect(Formats.amount(7, decimalPoint)).toBe("7.00");
  });

  it.each([
    [1.236, "1.24"],
    [1.234, "1.23"],
    [-33.599, "-33.60"],
  ])("rounds %p to two decimals as %p", (amount, text) => {
    expect(Formats.amount(amount, decimalPoint)).toBe(text);
  });

  it.each([0, -0, -0.001, 0.004])("shows %p as an unsigned zero", (amount) => {
    expect(Formats.amount(amount, decimalComma)).toBe("0,00");
    expect(Formats.amount(amount, decimalPoint)).toBe("0.00");
  });

  it("shows the currency in the language's own way", () => {
    expect(withPlainSpaces(Formats.amount(-11.5, { ...decimalComma, currency: "EUR" }))).toBe("-11,50 €");
    expect(withPlainSpaces(Formats.amount(-11.5, { ...decimalPoint, currency: "USD" }))).toBe("-$11.50");
  });

  it("keeps two decimals for a currency that has none of its own", () => {
    expect(withPlainSpaces(Formats.amount(1500, { ...decimalPoint, currency: "JPY" }))).toBe("¥1,500.00");
  });

  it("writes an unknown currency after the amount instead of failing", () => {
    expect(Formats.amount(3.5, { ...decimalComma, currency: "not a currency" })).toBe("3,50 not a currency");
  });

  it("leaves the currency out when there is none", () => {
    expect(Formats.amount(3.5, { ...decimalComma, currency: "" })).toBe("3,50");
  });

  it("follows the browser's language when no language is given", () => {
    expect(Formats.amount(1234.5)).toBe(
      (1234.5).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    );
  });

  it.each([NaN, Infinity, -Infinity])("shows %p as no valid amount instead of a number", (amount) => {
    expect(Formats.amount(amount, decimalComma)).toBe(NO_VALID_AMOUNT);
    expect(Formats.amount(amount, { ...decimalPoint, currency: "EUR" })).toBe(NO_VALID_AMOUNT);
  });

  it.each([
    [1.234, "1,234", "1.234"],
    [1234, "1234,00", "1,234.00"],
    [-0.001, "-0,001", "-0.001"],
    [0, "0,00", "0.00"],
  ])("keeps every significant decimal of %p when asked to", (amount, comma, point) => {
    expect(Formats.amount(amount, { ...decimalComma, allDecimals: true })).toBe(comma);
    expect(Formats.amount(amount, { ...decimalPoint, allDecimals: true })).toBe(point);
  });
});
