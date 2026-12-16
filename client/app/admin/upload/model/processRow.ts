import dayjs from "dayjs";
import { Transaction, TransactionType } from "@/app/models/transaction";
import { DateParseFormat, isFromIndex, UploadFileConfigFormValues } from "./UploadFile";
import { parseAmount } from "./numberFormat";

export function processRow(
  row: string[],
  formValues: UploadFileConfigFormValues
): Transaction {
  const originalAmount =
    parseAmount(_getValue(formValues.amount, row), formValues.numberFormat || "decimalPoint") ?? NaN;
  // TODO Read format date in form and use it here

  const datejs = _getDateValue(_getValue(formValues.date, row) as string, formValues.dateFormat || "DDMMYYYY");
  const normalizedProps = {
    ...(formValues.accountId ? { accountId: formValues.accountId } : {}),
    amount: Math.abs(originalAmount),
    transactionType: _getTransactionType(
      formValues.calculatedTransactionType,
      originalAmount
    ),
    // Use dayjs's toDate() but strip time zone by constructing a new Date from formatted string
    date: dayjs(datejs.format()).toDate(),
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

function _getDateValue(value: string, dateFormat: DateParseFormat) {

  return dayjs(value, dateFormat);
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
