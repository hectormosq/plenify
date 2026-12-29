import { isValidDate, Transaction } from "@app/models/transaction";
import moment from "moment";
import { Card } from "@mui/material";
import CategoryTag from "../categories/CategoryTag";
import classes from "./transaction-list.module.css";
import Link from "next/link";
import Amount from "../amount/Amount";
import MatchMarks from "./MatchMarks";
import MarkLabel from "./MarkLabel";
import markClasses from "./MarkLabel.module.scss";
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
            <div key={transaction.id} className={`${classes.row} ${transaction.mark ? markClasses.dimmed : ""}`}>
              <div className={classes.descriptionContainer}>
                <TransactionLink id={transaction.id!} description={transaction.description} />
                <MarkLabel mark={transaction.mark} />
                <MatchMarks transaction={transaction} />
                <div className={`${classes.categories} ${transaction.mark ? markClasses.dimmedCategories : ""}`}>
                  {transaction.tags &&
                    transaction.tags.map((tag: string) => {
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
