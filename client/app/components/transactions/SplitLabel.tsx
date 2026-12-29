import Amount from "@app/components/amount/Amount";
import { countedAmount, Transaction } from "@app/models/transaction";
import classes from "./MarkLabel.module.scss";

export default function SplitLabel({ transaction }: { transaction: Transaction }) {
  return transaction.split ? (
    <span className={classes.label}>
      Split · <Amount value={countedAmount(transaction)} currency={transaction.currency} /> counts
    </span>
  ) : null;
}
