import { ReactNode, useState } from "react";
import Link from "next/link";
import { Button } from "@mui/material";
import Amount from "@app/components/amount/Amount";
import CategoryTag from "@app/components/categories/CategoryTag";
import { formatDate } from "@app/components/accounts/wording";
import MatchMarks from "@app/components/transactions/MatchMarks";
import TransactionMarkSelector from "@app/components/buttons/TransactionMarkSelector";
import { MARK_FIELD_NAME, MARK_TEXT, SPLIT_HAS_NO_MARK } from "@app/components/transactions/markText";
import { usePlenifyState } from "@app/hooks/usePlenifyState";
import StoredRecord from "@app/components/transactions/StoredRecord";
import {
  categoriesShownOf,
  descriptionText,
  MarkChoice,
  NO_MARK,
  signedAmount,
  SplitPart,
  Transaction,
} from "@app/models/transaction";
import { transactionHref } from "@app/components/transactions/transactionRoutes";
import { plenifyService } from "@app/services";
import { detachRecord } from "@app/services/matcher";
import { editTransactionByUser } from "@app/services/userEdits";
import { AttentionProblem, StoredTransaction, storedTransactionOf } from "@app/services/storedTransactions";
import History, { Outcome } from "./History";
import SourceRecords from "./SourceRecords";
import Split from "./Split";
import { TYPE_TEXT } from "./typeText";
import classes from "./TransactionDetail.module.scss";

function Detail({ name, children, className = "" }: { name: string; children: ReactNode; className?: string }) {
  return (
    <div className={`${classes.detail} ${className}`}>
      <dt>{name}</dt>
      <dd>{children}</dd>
    </div>
  );
}

interface DetailsProps {
  transaction: Transaction;
  stored: StoredTransaction;
  onMark: (mark: MarkChoice) => void;
}

function Details({ transaction, stored, onMark }: DetailsProps) {
  const categories = categoriesShownOf(transaction);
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
          {categories.length ? categories.map((tag) => <CategoryTag key={tag} id={tag} />) : "None"}
        </span>
      </Detail>
      <Detail name="Notes">{transaction.notes || "None"}</Detail>
      <Detail name="Type">{unless("Unknown type", TYPE_TEXT[transaction.transactionType])}</Detail>
      <Detail name={MARK_FIELD_NAME} className={classes.choice}>
        <TransactionMarkSelector
          size="small"
          value={transaction.mark ?? NO_MARK}
          onChange={onMark}
          disabled={!!transaction.split}
        />
        {transaction.split && <span className={classes.hint}>{SPLIT_HAS_NO_MARK}</span>}
      </Detail>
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
  const { activeFromDate, setActiveDate } = usePlenifyState();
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

  const changed = (next: Outcome) => {
    setOutcome(next);
    if (activeFromDate) setActiveDate(activeFromDate);
  };

  const markTransaction = (choice: MarkChoice) => {
    if (choice === (transaction.mark ?? NO_MARK)) return;
    editTransactionByUser(plenifyService, { id: transactionId, mark: choice });
    changed({ text: choice ? `Marked ${MARK_TEXT[choice]}.` : "Mark removed." });
  };

  const saveSplit = (split: SplitPart[]) => {
    editTransactionByUser(plenifyService, { id: transactionId, split });
    changed({
      text: !split.length ? "Split undone." : transaction.split ? "Split saved." : `Split into ${split.length} parts.`,
    });
  };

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
      <Details transaction={transaction} stored={stored} onMark={markTransaction} />
      <MatchMarks transaction={transaction} />
      <Split transaction={transaction} onSave={saveSplit} />
      {outcome && <OutcomeMessage outcome={outcome} />}
      <SourceRecords
        transactionId={transactionId}
        records={stored.sourceRecords}
        onDetach={(recordId) => changed({ text: "Detached.", separatedId: detachRecord(plenifyService, recordId) })}
      />
      <History transactionId={transactionId} onChanged={changed} />
      <details className={classes.stored}>
        <summary>Stored record</summary>
        <StoredRecord transaction={stored} />
      </details>
    </article>
  );
}
