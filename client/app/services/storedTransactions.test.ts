/**
 * @jest-environment node
 */
import { storedRecordHints } from "./storedTransactions";

describe("storedRecordHints", () => {
  it("explains a missing date, a mis-decoded description and an unknown type", () => {
    expect(
      storedRecordHints({ description: "From SavingsÂ Plus", transactionType: "expense" })
    ).toEqual([
      "No date was stored: the file's date couldn't be read when it was uploaded.",
      "The description has Â or Ã: the file was read as Latin-1 instead of UTF-8.",
      'The type "expense" is neither INCOME nor EXPENSE.',
    ]);
    expect(storedRecordHints({ date: 1, description: "Groceries", transactionType: "EXPENSE" })).toEqual([]);
  });
});
