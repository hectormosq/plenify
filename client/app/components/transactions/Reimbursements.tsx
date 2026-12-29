import { useState } from "react";
import { Button, TextField } from "@mui/material";
import Amount from "@app/components/amount/Amount";
import CategoryTag from "@app/components/categories/CategoryTag";
import { formatDate } from "@app/components/accounts/wording";
import { descriptionText, signedAmount } from "@app/models/transaction";
import { plenifyService } from "@app/services";
import { accountName } from "@app/services/accounts";
import {
  ExpenseToReimburse,
  expensesToReimburse,
  givenBackOf,
  Portion,
  reimbursablePartsOf,
  reimburse,
  reimbursementsOf,
  TransactionEnd,
  undoReimbursement,
} from "@app/services/reimbursements";
import TransactionLink from "./TransactionLink";
import classes from "./Reimbursements.module.scss";

const EXPENSES_SHOWN = 8;

interface ReimbursementsProps {
  transactionId: string;
  onChanged: (outcome: string) => void;
}

function Linked({ transactionId, onChanged }: ReimbursementsProps) {
  const links = reimbursementsOf(plenifyService, transactionId);
  if (!links.length) return null;

  const undo = (linkId: string) => {
    undoReimbursement(plenifyService, linkId);
    onChanged("Reimbursement undone.");
  };

  return (
    <ul className={classes.links}>
      {links.map(({ id, role, amount, otherId }) => {
        const other = plenifyService.getTransaction(otherId)!;
        return (
          <li key={id} className={classes.link}>
            <span>{role === "expense" ? "Repaid by" : "Repays"}</span>
            <TransactionLink id={otherId} description={other.description} />
            <span>{formatDate(other.date)}</span>
            <span>{accountName(plenifyService, other.accountId ?? "")}</span>
            <Amount value={amount} currency={other.currency} />
            <Button className={classes.undo} size="small" variant="outlined" onClick={() => undo(id)}>
              Undo reimbursement
            </Button>
          </li>
        );
      })}
    </ul>
  );
}

interface PartChoiceProps {
  expense: ExpenseToReimburse;
  onChoose: (part: Portion) => void;
}

function PartChoice({ expense: { transaction, choices }, onChoose }: PartChoiceProps) {
  return (
    <>
      <p>
        {descriptionText(transaction.description)} · {formatDate(transaction.date)}
      </p>
      <p>Which part does it repay?</p>
      <ul className={classes.results}>
        {choices.map((choice) => (
          <li key={choice.part}>
            <Button className={classes.result} variant="outlined" onClick={() => onChoose(choice)}>
              <Amount value={choice.amount} currency={transaction.currency} />
              {choice.categories.map((category) => (
                <CategoryTag key={category} id={category} />
              ))}
              {choice.excluded && <span>Excluded</span>}
            </Button>
          </li>
        ))}
      </ul>
    </>
  );
}

interface FindExpenseProps {
  payment: TransactionEnd;
  onDone: () => void;
  onChanged: (outcome: string) => void;
}

function FindExpense({ payment, onDone, onChanged }: FindExpenseProps) {
  const [search, setSearch] = useState("");
  const [asked, setAsked] = useState<ExpenseToReimburse>();
  const found = expensesToReimburse(plenifyService, payment, search);

  const link = (expenseId: string, part: string) => {
    if (!reimburse(plenifyService, payment, { transaction: expenseId, part })) return;
    onDone();
    onChanged("Linked: the same amount no longer counts on either side.");
  };

  const choose = (expense: ExpenseToReimburse) => {
    if (expense.choices.length > 1) setAsked(expense);
    else link(expense.transaction.id!, expense.choices[0].part);
  };

  return (
    <div className={classes.search}>
      {asked ? (
        <PartChoice expense={asked} onChoose={({ part }) => link(asked.transaction.id!, part)} />
      ) : (
        <>
          <TextField
            size="small"
            label="Find the expense by description, date or amount"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <ul className={classes.results}>
            {found.slice(0, EXPENSES_SHOWN).map((expense) => {
              const { id, description, date, accountId, amount, transactionType, currency } = expense.transaction;
              return (
                <li key={id}>
                  <Button className={classes.result} variant="outlined" onClick={() => choose(expense)}>
                    <span className={classes.description}>{descriptionText(description)}</span>
                    <span>{formatDate(date)}</span>
                    <span>{accountName(plenifyService, accountId ?? "")}</span>
                    <Amount value={signedAmount(amount, transactionType)} currency={currency} />
                  </Button>
                </li>
              );
            })}
          </ul>
          {!found.length && <p className={classes.hint}>No expense in this currency matches.</p>}
          {found.length > EXPENSES_SHOWN && (
            <p className={classes.hint}>{found.length - EXPENSES_SHOWN} more. Search to narrow them down.</p>
          )}
        </>
      )}
      <div className={classes.actions}>
        {asked && <Button onClick={() => setAsked(undefined)}>Back</Button>}
        <Button onClick={onDone}>Cancel</Button>
      </div>
    </div>
  );
}

export default function Reimbursements({ transactionId, onChanged }: ReimbursementsProps) {
  const [payingPart, setPayingPart] = useState<string>();
  const transaction = plenifyService.getTransaction(transactionId)!;
  const parts = reimbursablePartsOf(plenifyService, transactionId);
  const givenBack = givenBackOf(plenifyService, transactionId);
  const searching = parts.some(({ part }) => part === payingPart);

  return (
    <div className={classes.reimbursements}>
      {givenBack > 0 && (
        <p>
          <Amount value={givenBack} currency={transaction.currency} /> of{" "}
          <Amount value={transaction.amount} currency={transaction.currency} /> given back
        </p>
      )}
      <Linked transactionId={transactionId} onChanged={onChanged} />
      {searching ? (
        <FindExpense
          payment={{ transaction: transactionId, part: payingPart! }}
          onDone={() => setPayingPart(undefined)}
          onChanged={onChanged}
        />
      ) : (
        <div className={classes.actions}>
          {parts.map(({ part, amount }) => (
            <Button key={part} variant="outlined" onClick={() => setPayingPart(part)}>
              This repays…
              {part && (
                <span className={classes.partAmount}>
                  <Amount value={amount} currency={transaction.currency} />
                </span>
              )}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
