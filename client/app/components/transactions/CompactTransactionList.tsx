import { Transaction } from "@/app/models/transaction";
import classes from "./CompactTransactionList.module.scss";
import { TransactionService } from "@/app/services/transaction";
import Amount from "@/app/components/amount/Amount";
import MatchMarks from "./MatchMarks";
import TransactionLink from "./TransactionLink";
import markClasses from "./MarkLabel.module.scss";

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
              {transaction.split && <span className={markClasses.label}>Split</span>}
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
