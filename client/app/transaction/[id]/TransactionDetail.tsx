import { ReactNode, useState } from "react";
import Link from "next/link";
import { Button } from "@mui/material";
import Amount from "@app/components/amount/Amount";
import CategoryTag from "@app/components/categories/CategoryTag";
import { formatDate } from "@app/components/accounts/wording";
import MatchMarks from "@app/components/transactions/MatchMarks";
import StoredRecord from "@app/components/transactions/StoredRecord";
import { descriptionText, signedAmount, Transaction } from "@app/models/transaction";
import { transactionHref } from "@app/components/transactions/transactionRoutes";
import { plenifyService } from "@app/services";
import { detachRecord } from "@app/services/matcher";
import { AttentionProblem, StoredTransaction, storedTransactionOf } from "@app/services/storedTransactions";
import History, { Outcome } from "./History";
import SourceRecords from "./SourceRecords";
import { TYPE_TEXT } from "./typeText";
import classes from "./TransactionDetail.module.scss";

function Detail({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className={classes.detail}>
      <dt>{name}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Details({ transaction, stored }: { transaction: Transaction; stored: StoredTransaction }) {
  const unless = (problem: AttentionProblem, value: ReactNode) =>
    stored.problems.includes(problem) ? <span className={classes.missing}>{problem}</span> : value;

  return (
    <dl className={classes.details}>
      <Detail name="Amount">
        {unless(
          "No valid amount",
          <Amount
            value={signedAmount(transaction.amount, transaction.transactionType)}
            currency={transaction.currency}
          />
        )}
      </Detail>
      <Detail name="Date">{unless("No valid date", formatDate(transaction.date))}</Detail>
      <Detail name="Account">{stored.accountName}</Detail>
      <Detail name="Categories">
        <span className={classes.categories}>
          {transaction.tags.length ? transaction.tags.map((tag) => <CategoryTag key={tag} id={tag} />) : "None"}
        </span>
      </Detail>
      <Detail name="Notes">{transaction.notes || "None"}</Detail>
      <Detail name="Type">{unless("Unknown type", TYPE_TEXT[transaction.transactionType])}</Detail>
    </dl>
  );
}

function OutcomeMessage({ outcome: { text, separatedId } }: { outcome: Outcome }) {
  return (
    <p role="status" className={classes.outcome}>
      {text}
      {separatedId && (
        <>
          {" "}
          <Link href={transactionHref(separatedId)}>
            {descriptionText(plenifyService.getTransaction(separatedId)?.description)}
          </Link>{" "}
          is now a Transaction of its own.
        </>
      )}
    </p>
  );
}

export default function TransactionDetail({ transactionId }: { transactionId: string }) {
  const [outcome, setOutcome] = useState<Outcome>();
  const transaction = plenifyService.getTransaction(transactionId);
  const stored = storedTransactionOf(plenifyService, transactionId);
  if (!transaction || !stored) {
    return (
      <div className={classes.page}>
        <p>This Transaction no longer exists.</p>
        <Link href="/transaction-list">Back to the list</Link>
      </div>
    );
  }

  return (
    <article className={classes.page}>
      <header className={classes.header}>
        <h1 className={stored.problems.includes("No description") ? classes.missing : undefined}>
          {descriptionText(transaction.description)}
        </h1>
        <Button component={Link} href={`/admin/add/${transactionId}`} variant="outlined">
          Edit transaction
        </Button>
      </header>
      <Details transaction={transaction} stored={stored} />
      <MatchMarks transaction={transaction} />
      {outcome && <OutcomeMessage outcome={outcome} />}
      <SourceRecords
        transactionId={transactionId}
        records={stored.sourceRecords}
        onDetach={(recordId) => setOutcome({ text: "Detached.", separatedId: detachRecord(plenifyService, recordId) })}
      />
      <History transactionId={transactionId} onChanged={setOutcome} />
      <details className={classes.stored}>
        <summary>Stored record</summary>
        <StoredRecord transaction={stored} />
      </details>
    </article>
  );
}
