import { Transaction, TransactionType } from "@/app/models/transaction";
import { isFromIndex, UploadFileConfigFormValues } from "./UploadFile";
import { parseAmount } from "./numberFormat";
import { parseDate } from "./dateFormat";

export function processRow(
  row: string[],
  formValues: UploadFileConfigFormValues
): Transaction {
  const originalAmount =
    parseAmount(_getValue(formValues.amount, row), formValues.numberFormat || "decimalPoint") ?? NaN;
  const normalizedProps = {
    ...(formValues.accountId ? { accountId: formValues.accountId } : {}),
    amount: Math.abs(originalAmount),
    transactionType: _getTransactionType(
      formValues.calculatedTransactionType,
      originalAmount
    ),
    date: parseDate(_getValue(formValues.date, row), formValues.dateFormat || "DDMMYYYY") ?? new Date(NaN),
    description: _getValue(formValues.description, row) as string,
    notes: "",
    tags: [],
  };
  return normalizedProps;
}

function _getValue(prop: unknown, row: string[]) {
  if (isFromIndex(prop)) {
    return row[prop.fromIndex];
  } else {
    return prop;
  }
}

function _getTransactionType(
  isCalculated: boolean,
  amount: number
): TransactionType {
  if (isCalculated) {
    return amount < 0 ? TransactionType.EXPENSE : TransactionType.INCOME;
  }
  throw new Error("Unknown transaction type");
}
