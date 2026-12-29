import type PlenifyService from "./plenify";
import { Tables } from "./plenify";
import { isCompleteSplit, SplitPart } from "../models/transaction";
import { parsedJson } from "./changeHistory";

export function partsByTransaction(service: PlenifyService): Record<string, SplitPart[]> {
  const rows = Object.entries(service.store.getTable(Tables.parts)).sort(
    ([, a], [, b]) => Number(a.position) - Number(b.position)
  );
  const grouped: Record<string, SplitPart[]> = {};
  for (const [id, row] of rows) {
    (grouped[String(row.transaction)] ??= []).push({
      id,
      amount: Number(row.amount),
      categories: parsedJson<string[]>(row.categories, []),
      excluded: row.excluded === true,
    });
  }
  return grouped;
}

export const partsOf = (service: PlenifyService, transactionId: string): SplitPart[] =>
  partsByTransaction(service)[transactionId] ?? [];

export const categoriesOrDefault = (service: PlenifyService, categories: string[]) =>
  categories.length ? categories : [service.defaultCategoryId!];

export function assertSplitFits(parts: SplitPart[], amount: number, mark?: string) {
  if (!parts.length) return;
  if (!isCompleteSplit(parts, amount)) {
    throw new Error("A Split needs two or more parts, each above zero, that add up to the Transaction.");
  }
  if (mark) throw new Error("A split Transaction can't be marked Excluded or Transfer as a whole.");
}
