export type NumberFormat = "decimalComma" | "decimalPoint";

export type NumberFormatDetection =
  | { kind: "detected"; format: NumberFormat; evidence: string }
  | { kind: "ambiguous"; sample: string }
  | { kind: "mixed"; decimalCommaExample: string; decimalPointExample: string }
  | { kind: "nothingToDetect" };

const separatorsByFormat: Record<NumberFormat, { thousands: string; decimal: string; pattern: RegExp }> = {
  decimalComma: { thousands: ".", decimal: ",", pattern: /^[-+]?(\d{1,3}(\.\d{3})+|\d+)(,\d+)?-?$/ },
  decimalPoint: { thousands: ",", decimal: ".", pattern: /^[-+]?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?-?$/ },
};

export function parseAmount(cell: unknown, format: NumberFormat): number | null {
  if (typeof cell === "number") return Number.isFinite(cell) ? cell : null;
  if (typeof cell !== "string") return null;
  const compact = cell.replace(/[\s€$£]/g, "");
  const { thousands, decimal, pattern } = separatorsByFormat[format];
  if (!pattern.test(compact)) return null;
  const isTrailingMinus = compact.endsWith("-");
  const value = Number(compact.replace(/-$/, "").split(thousands).join("").replace(decimal, "."));
  if (!Number.isFinite(value)) return null;
  return isTrailingMinus ? -value : value;
}

export function detectNumberFormat(cells: unknown[]): NumberFormatDetection {
  let decimalCommaExample: string | undefined;
  let decimalPointExample: string | undefined;
  let ambiguousSample: string | undefined;
  for (const cell of cells) {
    if (typeof cell !== "string") continue;
    const asDecimalComma = parseAmount(cell, "decimalComma");
    const asDecimalPoint = parseAmount(cell, "decimalPoint");
    if (asDecimalComma !== null && asDecimalPoint === null) decimalCommaExample ??= cell;
    if (asDecimalPoint !== null && asDecimalComma === null) decimalPointExample ??= cell;
    if (asDecimalComma !== null && asDecimalPoint !== null && asDecimalComma !== asDecimalPoint) {
      ambiguousSample ??= cell;
    }
  }
  if (decimalCommaExample && decimalPointExample) {
    return { kind: "mixed", decimalCommaExample, decimalPointExample };
  }
  if (decimalCommaExample) return { kind: "detected", format: "decimalComma", evidence: decimalCommaExample };
  if (decimalPointExample) return { kind: "detected", format: "decimalPoint", evidence: decimalPointExample };
  if (ambiguousSample) return { kind: "ambiguous", sample: ambiguousSample };
  return { kind: "nothingToDetect" };
}

export function browserNumberFormat(): NumberFormat {
  const language = typeof navigator === "undefined" ? undefined : navigator.language;
  const decimal = new Intl.NumberFormat(language).formatToParts(1.5).find((part) => part.type === "decimal");
  return decimal?.value === "," ? "decimalComma" : "decimalPoint";
}
