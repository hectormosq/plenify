import { useState } from "react";
import { Button, MenuItem, TextField } from "@mui/material";
import Amount from "@app/components/amount/Amount";
import { formatDate } from "@app/components/accounts/wording";
import { descriptionText, signedAmount, Transaction, TransactionMark } from "@app/models/transaction";
import { MARK_TEXT } from "./markText";
import { plenifyService } from "@app/services";
import { accountName } from "@app/services/accounts";
import {
  accountsToMirrorIn,
  createMirror,
  followedTransactionOf,
  linkTransfer,
  mirrorOf,
  otherSideCandidates,
  otherSideOf,
  unlinkTransfer,
  withMirrorDeleted,
} from "@app/services/linkedTransactions";
import MirrorDialog from "./MirrorDialog";
import TransactionLink from "./TransactionLink";
import classes from "./OtherSide.module.scss";

interface OtherSideProps {
  transactionId: string;
  onChanged: (outcome: string) => void;
}

const nameOfAccountOf = ({ accountId }: Transaction) => accountName(plenifyService, accountId ?? "");

const summaryOf = ({ mark, ...transaction }: Transaction) =>
  [
    formatDate(transaction.date),
    nameOfAccountOf(transaction),
    descriptionText(transaction.description),
    ...(mark === TransactionMark.EXCLUDED ? [MARK_TEXT[mark]] : []),
  ].join(" · ");

function Linked({ transactionId, otherId, onChanged }: OtherSideProps & { otherId: string }) {
  const [asking, setAsking] = useState(false);
  const other = plenifyService.getTransaction(otherId)!;
  const mirrorId = mirrorOf(plenifyService, transactionId);

  const unlink = () => {
    setAsking(false);
    unlinkTransfer(plenifyService, transactionId);
    onChanged("Unlinked.");
  };

  const unlinkAndDelete = () => {
    setAsking(false);
    withMirrorDeleted(plenifyService, transactionId, () => unlinkTransfer(plenifyService, transactionId));
    onChanged("Unlinked, and the other side was deleted.");
  };

  return (
    <>
      <div className={classes.other}>
        <TransactionLink id={otherId} description={other.description} />
        <span>{formatDate(other.date)}</span>
        <span>{nameOfAccountOf(other)}</span>
        <Amount value={signedAmount(other.amount, other.transactionType)} currency={other.currency} />
      </div>
      {mirrorId && <p className={classes.hint}>Plenify created it, and it follows this one&apos;s date and amount.</p>}
      {followedTransactionOf(plenifyService, transactionId) && (
        <p className={classes.hint}>Plenify created this one, and it follows that one&apos;s date and amount.</p>
      )}
      <div className={classes.row}>
        <Button variant="outlined" onClick={() => (mirrorId ? setAsking(true) : unlink())}>
          Unlink
        </Button>
      </div>
      {asking && (
        <MirrorDialog mirrorId={mirrorId!} onKeep={unlink} onDelete={unlinkAndDelete} onCancel={() => setAsking(false)} />
      )}
    </>
  );
}

interface ChoiceProps {
  label: string;
  action: string;
  options: { id: string; text: string }[];
  onChoose: (id: string) => void;
}

function Choice({ label, action, options, onChoose }: ChoiceProps) {
  const [chosen, setChosen] = useState("");
  const offered = options.some((option) => option.id === chosen) ? chosen : "";

  return (
    <div className={classes.row}>
      <TextField
        select
        size="small"
        label={label}
        value={offered}
        onChange={(event) => setChosen(event.target.value)}
        className={classes.choice}
      >
        {options.map(({ id, text }) => (
          <MenuItem key={id} value={id} className={classes.option}>
            {text}
          </MenuItem>
        ))}
      </TextField>
      <Button variant="outlined" disabled={!offered} onClick={() => onChoose(offered)}>
        {action}
      </Button>
    </div>
  );
}

function Unlinked({ transactionId, onChanged }: OtherSideProps) {
  const candidates = otherSideCandidates(plenifyService, transactionId);
  const accounts = accountsToMirrorIn(plenifyService, transactionId);

  const link = (otherId: string) => {
    if (linkTransfer(plenifyService, transactionId, otherId)) onChanged("Linked.");
  };

  const create = (accountId: string) => {
    if (!createMirror(plenifyService, transactionId, accountId)) return;
    onChanged(`Other side created in ${accountName(plenifyService, accountId)}.`);
  };

  return (
    <>
      {candidates.length > 0 && (
        <Choice
          label="Transaction on the other side"
          action="Link"
          options={candidates.map((candidate) => ({ id: candidate.id!, text: summaryOf(candidate) }))}
          onChoose={link}
        />
      )}
      {accounts.length > 0 && (
        <Choice
          label="Account kept by hand"
          action="Create other side"
          options={accounts.map(({ id, name }) => ({ id, text: name }))}
          onChoose={create}
        />
      )}
      <p className={classes.hint}>
        {candidates.length || accounts.length
          ? "An Account fed by a bank or file gets its side by import."
          : "Nothing can be linked yet. An Account fed by a bank or file gets its side by import."}
      </p>
    </>
  );
}

export default function OtherSide({ transactionId, onChanged }: OtherSideProps) {
  const otherId = otherSideOf(plenifyService, transactionId);
  return (
    <div className={classes.otherSide}>
      {otherId ? (
        <Linked transactionId={transactionId} otherId={otherId} onChanged={onChanged} />
      ) : (
        <Unlinked transactionId={transactionId} onChanged={onChanged} />
      )}
    </div>
  );
}
