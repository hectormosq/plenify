import { TransactionMark } from "@app/models/transaction";
import { MARK_TEXT } from "./markText";
import classes from "./MarkLabel.module.scss";

export const dimmedRow = (mark?: TransactionMark) => (mark ? classes.dimmed : "");

export const dimmedCategories = (mark?: TransactionMark) => (mark ? classes.dimmedCategories : "");

export default function MarkLabel({ mark }: { mark?: TransactionMark }) {
  return mark ? <span className={classes.label}>{MARK_TEXT[mark]}</span> : null;
}
