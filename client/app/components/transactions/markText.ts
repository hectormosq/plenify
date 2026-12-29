import { MarkChoice, NO_MARK, TransactionMark } from "@app/models/transaction";

export const MARK_FIELD_NAME = "In totals";

export const SPLIT_HAS_NO_MARK = "A split Transaction can't be marked. Exclude its parts instead.";

export const MARKED_HAS_NO_SPLIT = "Remove the mark to split this Transaction.";

export const MARK_TEXT: Record<MarkChoice, string> = {
  [NO_MARK]: "Counts",
  [TransactionMark.EXCLUDED]: "Excluded",
  [TransactionMark.TRANSFER]: "Transfer",
};
