import { categoriesShownOf, isValidDate, Transaction } from "@app/models/transaction";
import SplitLabel from "./SplitLabel";
import moment from "moment";
import { Card } from "@mui/material";
import CategoryTag from "../categories/CategoryTag";
import classes from "./transaction-list.module.css";
import Link from "next/link";
import Amount from "../amount/Amount";
import MatchMarks from "./MatchMarks";
import MarkLabel, { dimmedCategories, dimmedRow } from "./MarkLabel";
import TransactionLink from "./TransactionLink";

export default function TransactionList(props: {
  transactionList: Transaction[];
}) {
  const { transactionList } = props;

  return (
    <>
      {transactionList && transactionList.length > 0 ? (
        <Card>
          {transactionList.map((transaction) => (
            <div key={transaction.id} className={`${classes.row} ${dimmedRow(transaction.mark)}`}>
              <div className={classes.descriptionContainer}>
                <TransactionLink id={transaction.id!} description={transaction.description} />
                <MarkLabel mark={transaction.mark} />
                <SplitLabel split={transaction.split} currency={transaction.currency} />
                <MatchMarks transaction={transaction} />
                <div className={`${classes.categories} ${dimmedCategories(transaction.mark)}`}>
                  {transaction.tags &&
                    categoriesShownOf(transaction).map((tag: string) => {
                      return (
                        <CategoryTag
                          id={tag}
                          key={transaction.id! +tag}
                        />
                      );
                    })}
                </div>
              </div>
              <div>{isValidDate(transaction.date) ? moment(transaction.date).fromNow() : "No valid date"}</div>
              <div>
                {Number.isFinite(transaction.amount) ? (
                  <Amount value={transaction.amount} currency={transaction.currency} />
                ) : (
                  "No valid amount"
                )}
              </div>
              <Link href={`/admin/add/${transaction.id}`}>Edit</Link>
            </div>
          ))}
        </Card>
      ) : (
        <div>No items in list</div>
      )}
    </>
  );
}
