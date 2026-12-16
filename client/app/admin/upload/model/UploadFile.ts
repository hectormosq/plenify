import { FormState } from "react-hook-form";
import { NumberFormat } from "./numberFormat";
import { DateFormat } from "./dateFormat";

export type UploadFileConfigFormProps = {
  maxLength: number;
  rows: string[][];
  onFormChange: (formState : UploadFileConfigFormState) => void;
};

export type DynamicColumns = {
  [key: `column-${number}`]: string;
};

export type UploadFileConfigFormValues = {
  date: string | FromIndex
  dateFormat?: DateFormat;
  description: string | FromIndex
  amount: number | FromIndex
  numberFormat?: NumberFormat | "";
  accountId?: string;
  selectedRow: number | "";
  calculatedTransactionType: boolean;
};

export type UploadFileConfigFormState = Partial<FormState<UploadFileConfigFormValues>> & {values: UploadFileConfigFormValues, name?: string}

export type FromIndex = {fromIndex: number}

export function isFromIndex(value: unknown): value is FromIndex {
  return !!value && typeof value === "object" && !!("fromIndex" in value);
}

export function dateColumnCells(rows: unknown[][], values: { date?: unknown; selectedRow?: number | "" }): unknown[] {
  const { date, selectedRow } = values;
  if (!isFromIndex(date) || selectedRow === "" || selectedRow === undefined) return [];
  return rows.slice(selectedRow).map((row) => row[date.fromIndex]);
}

export type UploadFileConfigOptions = "date" | "description" | "amount";



export const columnOptions = [
    { key: "date", label: "Date" },
    { key: "description", label: "Description" },
    { key: "amount", label: "Amount" },
  ];
