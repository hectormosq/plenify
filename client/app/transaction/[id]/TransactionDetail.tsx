import { ReactNode, useState } from "react";
import Link from "next/link";
import { Button } from "@mui/material";
import Amount from "@app/components/amount/Amount";
import CategoryTag from "@app/components/categories/CategoryTag";
import { formatDate } from "@app/components/accounts/wording";
import MatchMarks from "@app/components/transactions/MatchMarks";
import TransactionMarkSelector from "@app/components/buttons/TransactionMarkSelector";
import { HELD_BY_A_REIMBURSEMENT, MARK_FIELD_NAME, MARK_TEXT, SPLIT_HAS_NO_MARK } from "@app/components/transactions/markText";
import { usePlenifyState } from "@app/hooks/usePlenifyState";
import StoredRecord from "@app/components/transactions/StoredRecord";
import {
  categoriesShownOf,
  descriptionText,
  MarkChoice,
  NO_MARK,
  TransactionMark,
  signedAmount,
  SplitPart,
  Transaction,
} from "@app/models/transaction";
import { transactionHref } from "@app/components/transactions/transactionRoutes";
import { plenifyService } from "@app/services";
import { detachRecord } from "@app/services/matcher";
import { editTransactionByUser } from "@app/services/userEdits";
import {
  followedTransactionOf,
  mirrorLostBy,
  otherSideOf,
  withMirrorDeleted,
} from "@app/services/linkedTransactions";
import MirrorDialog from "@app/components/transactions/MirrorDialog";
import OtherSide from "@app/components/transactions/OtherSide";
import PossibleTransfer from "@app/components/transactions/PossibleTransfer";
import { transferCandidates } from "@app/services/transferSuggestions";
import Reimbursements from "@app/components/transactions/Reimbursements";
import { lockedPartsOf, reimbursablePartsOf } from "@app/services/reimbursements";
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

const FOLLOWS_THE_OTHER_SIDE = "It follows the other side of its Transfer, so it can't be edited on its own.";

interface DetailsProps {
  transaction: Transaction;
  stored: StoredTransaction;
  follows: boolean;
  held: boolean;
  onMark: (mark: MarkChoice) => void;
}

function Details({ transaction, stored, follows, held, onMark }: DetailsProps) {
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
          disabled={!!transaction.split || follows || held}
        />
        {transaction.split && <span className={classes.hint}>{SPLIT_HAS_NO_MARK}</span>}
        {follows && <span className={classes.hint}>{FOLLOWS_THE_OTHER_SIDE}</span>}
        {held && <span className={classes.hint}>{HELD_BY_A_REIMBURSEMENT}</span>}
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
  const [markAsked, setMarkAsked] = useState<{ choice: MarkChoice; mirrorId: string }>();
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

  const saveMark = (choice: MarkChoice, deletingMirror = false) => {
    const save = () => editTransactionByUser(plenifyService, { id: transactionId, mark: choice });
    if (deletingMirror) withMirrorDeleted(plenifyService, transactionId, save);
    else save();
    setMarkAsked(undefined);
    changed({ text: choice ? `Marked ${MARK_TEXT[choice]}.` : "Mark removed." });
  };

  const markTransaction = (choice: MarkChoice) => {
    if (choice === (transaction.mark ?? NO_MARK)) return;
    const mirrorId = mirrorLostBy(plenifyService, { id: transactionId, mark: choice });
    if (mirrorId) setMarkAsked({ choice, mirrorId });
    else saveMark(choice);
  };

  const follows = !!followedTransactionOf(plenifyService, transactionId);
  const hasAnotherSide =
    transaction.mark === TransactionMark.TRANSFER || !!otherSideOf(plenifyService, transactionId);

  const lockedParts = lockedPartsOf(plenifyService, transactionId);
  const hasReimbursements = lockedParts.size > 0 || reimbursablePartsOf(plenifyService, transactionId).length > 0;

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
          {follows ? "Delete transaction" : "Edit transaction"}
        </Button>
      </header>
      <Details
        transaction={transaction}
        stored={stored}
        follows={follows}
        held={lockedParts.has("")}
        onMark={markTransaction}
      />
      <MatchMarks transaction={transaction} />
      {hasAnotherSide && (
        <section className={classes.section} aria-labelledby="other-side">
          <h2 id="other-side">Other side</h2>
          <OtherSide transactionId={transactionId} onChanged={(text) => changed({ text })} />
        </section>
      )}
      {transferCandidates(plenifyService, transactionId).length > 0 && (
        <section className={classes.section} aria-labelledby="possible-transfer">
          <h2 id="possible-transfer">Possible Transfer</h2>
          <PossibleTransfer transactionId={transactionId} onChanged={(text) => changed({ text })} />
        </section>
      )}
      <Split transaction={transaction} lockedParts={lockedParts} onSave={saveSplit} />
      {hasReimbursements && (
        <section className={classes.section} aria-labelledby="reimbursements">
          <h2 id="reimbursements">Reimbursements</h2>
          <Reimbursements transactionId={transactionId} onChanged={(text) => changed({ text })} />
        </section>
      )}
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
      {markAsked && (
        <MirrorDialog
          mirrorId={markAsked.mirrorId}
          onKeep={() => saveMark(markAsked.choice)}
          onDelete={() => saveMark(markAsked.choice, true)}
          onCancel={() => setMarkAsked(undefined)}
        />
      )}
    </article>
  );
}
