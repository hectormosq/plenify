import { Fragment, ReactNode, useId } from "react";
import Link from "next/link";
import { Button } from "@mui/material";
import Amount from "@app/components/amount/Amount";
import { formatDate, plural } from "@app/components/accounts/wording";
import { transactionHref } from "@app/components/transactions/transactionRoutes";
import { SourceRecordKind, sourceRecordKindOf } from "@app/models/sources";
import {
  descriptionText,
  isTransactionMark,
  isTransactionType,
  NO_MARK,
  SplitPart,
  TransactionType,
} from "@app/models/transaction";
import { MARK_FIELD_NAME, MARK_TEXT } from "@app/components/transactions/markText";
import { plenifyService } from "@app/services";
import { ACCEPTED_LINK, withAbsorbed } from "@app/services/changeHistory";
import { undoReimbursement } from "@app/services/reimbursements";
import { undoTransferAcceptance } from "@app/services/linkedTransactions";
import { Tables } from "@app/services/plenify";
import { isFiniteNumber, isStoredDate } from "@app/services/storedTransactions";
import { FieldChange, HistoryEntry, historyOf, restoreValue, undoChange } from "@app/services/transactionHistory";
import type { TransactionField } from "@app/services/transactionValues";
import { TYPE_TEXT } from "./typeText";
import classes from "./History.module.scss";

export interface Outcome {
  text: string;
  separatedId?: string;
}

const FIELD_NAMES: Record<TransactionField, string> = {
  amount: "Amount",
  currency: "Currency",
  date: "Date",
  description: "Description",
  notes: "Notes",
  tags: "Categories",
  accountId: "Account",
  transactionType: "Type",
  mark: MARK_FIELD_NAME,
  split: "Split",
};

const RECORD_TEXT: Record<SourceRecordKind, string> = {
  [SourceRecordKind.BANK]: "a record from the bank",
  [SourceRecordKind.FILE]: "a record from an uploaded file",
  [SourceRecordKind.MANUAL]: "a record typed by hand",
  [SourceRecordKind.LEGACY]: "a record from before Sources",
};

const OTHERS_SHOWN_INLINE = 3;

const recordText = (recordId: string) =>
  plenifyService.store.hasRow(Tables.sourceRecords, recordId)
    ? RECORD_TEXT[sourceRecordKindOf(plenifyService.store.getRow(Tables.sourceRecords, recordId))]
    : "a Source record that is no longer stored";

const nameIn = (table: Tables.accounts | Tables.categories, id: unknown) =>
  plenifyService.store.getCell(table, String(id), "name");

const categoryNames = (ids: unknown) =>
  Array.isArray(ids) && ids.length
    ? ids.map((id) => nameIn(Tables.categories, id) ?? "A Category that no longer exists").join(", ")
    : "None";

const partsShown = (parts: SplitPart[], currency: string) =>
  parts.map(({ id, amount, categories, excluded }) => (
    <span key={id} className={classes.part}>
      <Amount value={amount} currency={currency} /> {categoryNames(categories)}
      {excluded && ", Excluded"}
    </span>
  ));

function valueShown(field: TransactionField, value: unknown, currency: string): ReactNode {
  switch (field) {
    case "amount":
      return isFiniteNumber(value) ? <Amount value={value} currency={currency} /> : "No valid amount";
    case "date":
      return isStoredDate(value) ? formatDate(new Date(value)) : "No valid date";
    case "tags":
      return categoryNames(value);
    case "accountId":
      return value ? String(nameIn(Tables.accounts, value) ?? "An Account that no longer exists") : "Not in an Account";
    case "transactionType":
      return isTransactionType(value) ? TYPE_TEXT[value] : "Unknown type";
    case "split":
      return Array.isArray(value) ? partsShown(value as SplitPart[], currency) : "Not split";
    case "mark":
      return MARK_TEXT[isTransactionMark(value) ? value : NO_MARK];
    default:
      return String(value).trim() || "None";
  }
}

interface TransactionNameProps {
  id: string;
  openedId: string;
  description?: string;
}

function TransactionName({ id, openedId, description }: TransactionNameProps) {
  if (id === openedId) return "this Transaction";
  const transaction = plenifyService.getTransaction(id);
  if (transaction) return <Link href={transactionHref(id)}>{descriptionText(transaction.description)}</Link>;
  if (description !== undefined) return descriptionText(description);
  return withAbsorbed(plenifyService, [openedId]).has(id) ? "the joined Transaction" : "a Transaction that no longer exists";
}

function TransactionNames({ ids, openedId }: { ids: string[]; openedId: string }) {
  const names = ids.map((id, index) => (
    <Fragment key={id}>
      {index > 0 && ", "}
      <TransactionName id={id} openedId={openedId} />
    </Fragment>
  ));
  if (ids.length <= OTHERS_SHOWN_INLINE) return names;
  return (
    <details className={classes.others}>
      <summary>{plural(ids.length, "Transaction")}</summary>
      {names}
    </details>
  );
}

function WhatHappened({ entry, openedId }: { entry: HistoryEntry; openedId: string }) {
  const { change, joined, otherIds } = entry;
  const others = <TransactionNames ids={otherIds} openedId={openedId} />;
  const theOther = otherIds.length ? others : "a Transaction that no longer exists";
  switch (change.action) {
    case "link":
      return (
        <>
          Linked to {theOther}
          {change.after[ACCEPTED_LINK] ? ", as suggested" : ""}
        </>
      );
    case "unlink":
      return <>Unlinked from {theOther}</>;
    case "reimburse":
      return (
        <>
          {plenifyService.getTransaction(openedId)?.transactionType === TransactionType.INCOME ? "Repays " : "Repaid by "}
          {theOther}
        </>
      );
    case "undoReimbursement":
      return <>Reimbursement with {theOther} undone</>;
    case "notATransfer":
      return <>Not a Transfer with {theOther}</>;
    case "mirror":
      return <>Created the other side, {theOther}</>;
    case "edit":
      return otherIds.length ? <>Edited together with {others}</> : "Edited";
    case "match":
      return (
        <>
          {change.automatic ? "Matched automatically with " : joined ? "Joined with " : "Matched with "}
          {joined ? (
            <TransactionName id={joined.id} openedId={openedId} description={joined.description} />
          ) : (
            recordText(change.record)
          )}
        </>
      );
    case "undoMatch":
      return change.chosen ? (
        <>Match undone: separated from {theOther}</>
      ) : (
        "Match undone: the record left this Transaction"
      );
    case "detach":
      return change.chosen === change.transaction ? <>Detached from {theOther}</> : <>Detached {theOther} as a Transaction of its own</>;
    case "differentMovements":
      return <>Kept as a different movement from {theOther}</>;
    case "undoDifferentMovements":
      return <>No longer kept as a different movement from {theOther}</>;
    case "dismiss":
      return <>Skipped {recordText(change.record)}</>;
    case "restore":
      return <>Restored {recordText(change.record)}</>;
  }
}

interface FieldProps {
  change: FieldChange;
  currency: HistoryEntry["currency"];
  onRestore: () => void;
}

function Field({ change: { field, from, to, restorable }, currency, onRestore }: FieldProps) {
  const nameId = useId();
  const fromId = useId();
  return (
    <div className={classes.field}>
      <dt id={nameId}>{FIELD_NAMES[field]}</dt>
      <dd>
        <span id={fromId}>{valueShown(field, from, currency.from)}</span> <span aria-label="to">→</span>{" "}
        <span>{valueShown(field, to, currency.to)}</span>
      </dd>
      {restorable && (
        <Button className={classes.restore} size="small" aria-describedby={`${nameId} ${fromId}`} onClick={onRestore}>
          Restore this value
        </Button>
      )}
    </div>
  );
}

interface EntryProps {
  entry: HistoryEntry;
  openedId: string;
  onChanged: (outcome: Outcome) => void;
}

function Entry({ entry, openedId, onChanged }: EntryProps) {
  const titleId = useId();
  const { change, fields, fromJoined, joined, undoable, reimbursementId, acceptedLinkId } = entry;

  const undo = () => {
    if (reimbursementId) {
      undoReimbursement(plenifyService, reimbursementId);
      return onChanged({ text: "Reimbursement undone." });
    }
    if (acceptedLinkId) {
      undoTransferAcceptance(plenifyService, acceptedLinkId);
      return onChanged({ text: "Transfer undone." });
    }
    const separatedId = undoChange(plenifyService, change);
    onChanged(
      change.action === "match"
        ? { text: "Match undone.", separatedId }
        : { text: "No longer kept as different movements." }
    );
  };

  const restore = (field: FieldChange) => {
    restoreValue(plenifyService, openedId, field);
    onChanged({ text: `Restored: ${FIELD_NAMES[field.field]}.` });
  };

  return (
    <li className={classes.entry}>
      <div id={titleId} className={classes.title}>
        <WhatHappened entry={entry} openedId={openedId} />
      </div>
      <div className={classes.secondary}>
        <time dateTime={new Date(change.ts).toISOString()}>{new Date(change.ts).toLocaleString()}</time>
        {change.automatic ? " · by the app" : " · by you"}
      </div>
      {fromJoined && <div className={classes.secondary}>From the joined Transaction</div>}
      {fields.length > 0 && (
        <dl className={classes.fields}>
          {fields.map((field) => (
            <Field key={field.field} change={field} currency={entry.currency} onRestore={() => restore(field)} />
          ))}
        </dl>
      )}
      {joined?.notesNotCarriedOver && (
        <p className={classes.lostNotes}>Its notes were not carried over: {joined.notesNotCarriedOver}</p>
      )}
      {(undoable || reimbursementId || acceptedLinkId) && (
        <Button className={classes.undo} variant="outlined" size="small" aria-describedby={titleId} onClick={undo}>
          Undo
        </Button>
      )}
    </li>
  );
}

interface HistoryProps {
  transactionId: string;
  onChanged: (outcome: Outcome) => void;
}

export default function History({ transactionId, onChanged }: HistoryProps) {
  const entries = historyOf(plenifyService, transactionId);
  return (
    <section aria-labelledby="history">
      <h2 id="history">History</h2>
      {entries.length ? (
        <ol className={classes.list}>
          {entries.map((entry) => (
            <Entry key={entry.change.id} entry={entry} openedId={transactionId} onChanged={onChanged} />
          ))}
        </ol>
      ) : (
        <p className={classes.secondary}>Nothing has changed since it was recorded.</p>
      )}
    </section>
  );
}
