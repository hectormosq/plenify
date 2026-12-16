import { TransactionType } from "@/app/models/transaction";
import { processRow } from "./processRow";
import { UploadFileConfigFormValues } from "./UploadFile";

const mapping = (numberFormat: UploadFileConfigFormValues["numberFormat"]): UploadFileConfigFormValues => ({
  date: { fromIndex: 0 },
  dateFormat: "DDMMYYYY",
  description: { fromIndex: 1 },
  amount: { fromIndex: 2 },
  numberFormat,
  selectedRow: 1,
  calculatedTransactionType: true,
});

describe("processRow", () => {
  it.each([
    [["02/12/2026", "Coffee", "-12,50"], 12.5, TransactionType.EXPENSE],
    [["03/12/2026", "Lunch", "-7,25"], 7.25, TransactionType.EXPENSE],
    [["04/12/2026", "Salary", "1.234,56"], 1234.56, TransactionType.INCOME],
  ])("keeps the decimals of %p in a decimal-comma file", (row, amount, transactionType) => {
    expect(processRow(row, mapping("decimalComma"))).toMatchObject({ amount, transactionType });
  });

  it("leaves an amount that doesn't fit the format invalid instead of reading another number", () => {
    expect(processRow(["02/12/2026", "Odd", "-7.25"], mapping("decimalComma")).amount).toBeNaN();
  });

  it("leaves an empty amount invalid, never 0", () => {
    expect(processRow(["02/12/2026", "Empty", ""], mapping("decimalComma")).amount).toBeNaN();
  });

  it("dates the row with the chosen Date format, never swapping day and month", () => {
    expect(processRow(["05/03/2025", "Coffee", "-3"], mapping("decimalPoint")).date).toEqual(new Date(2025, 2, 5));
    expect(processRow(["13/01/2025", "Lunch", "-12"], mapping("decimalPoint")).date).toEqual(new Date(2025, 0, 13));
  });

  it.each([["31/02/2025"], ["2025-03-15"], [""]])(
    "leaves the date invalid when %p doesn't fit the chosen Date format",
    (cell) => {
      expect(processRow([cell, "Lunch", "-12"], mapping("decimalPoint")).date.getTime()).toBeNaN();
    }
  );

  it("uses a numeric cell as it is", () => {
    const row = ["02/12/2026", "Coffee", -11.5] as unknown as string[];
    expect(processRow(row, mapping("decimalComma"))).toMatchObject({
      amount: 11.5,
      transactionType: TransactionType.EXPENSE,
    });
  });
});
