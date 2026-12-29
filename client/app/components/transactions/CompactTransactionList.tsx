import { Transaction } from "@/app/models/transaction";
import classes from "./CompactTransactionList.module.scss";
import { TransactionService } from "@/app/services/transaction";
import Amount from "@/app/components/amount/Amount";
import MatchMarks from "./MatchMarks";
import TransactionLink from "./TransactionLink";
import SplitLabel from "./SplitLabel";

export default function CompactTransactionList(props: {
  transactionList: Transaction[];
}) {
  const { transactionList } = props;
  return (
    <div>
      {transactionList && transactionList.length > 0 ? (
        transactionList.map((transaction) => (
          <div key={transaction.id} className={classes.row}>
            <div className={classes.description}>
              <TransactionLink id={transaction.id!} description={transaction.description} />
              <SplitLabel split={transaction.split} currency={transaction.currency} />
              <MatchMarks transaction={transaction} />
            </div>
            <div className={classes.amount}>
              <Amount value={TransactionService.getAmount(transaction, false)} />
            </div>
          </div>
        ))
      ) : (
        <div>No items in list</div>
      )}
    </div>
  );
}
