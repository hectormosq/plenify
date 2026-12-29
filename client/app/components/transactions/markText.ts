import { MarkChoice, NO_MARK, TransactionMark } from "@app/models/transaction";

export const MARK_FIELD_NAME = "In totals";

export const MARK_TEXT: Record<MarkChoice, string> = {
  [NO_MARK]: "Counts",
  [TransactionMark.EXCLUDED]: "Excluded",
  [TransactionMark.TRANSFER]: "Transfer",
};
