"use client";

import { useState } from "react";
import { Button } from "@mui/material";
import Amount from "@app/components/amount/Amount";
import { formatDate, plural } from "@app/components/accounts/wording";
import OtherSide from "@app/components/transactions/OtherSide";
import TransactionLink from "@app/components/transactions/TransactionLink";
import { isValidDate, signedAmount, Transaction } from "@app/models/transaction";
import { plenifyService } from "@app/services";
import { accountName } from "@app/services/accounts";
import { transfersWithoutAnotherSide } from "@app/services/linkedTransactions";
import classes from "./TransfersWithoutSide.module.scss";

const PAGE_SIZE = 20;

interface RowProps {
  transaction: Transaction;
  open: boolean;
  onToggle: () => void;
  onChanged: (outcome: string) => void;
}

function Row({ transaction, open, onToggle, onChanged }: RowProps) {
  const { id, date, description, accountId, amount, transactionType, currency } = transaction;
  return (
    <li className={classes.item}>
      <div className={classes.summary}>
        <TransactionLink id={id!} description={description} />
        <span>{isValidDate(date) ? formatDate(date) : "No valid date"}</span>
        <span>{accountName(plenifyService, accountId ?? "") || "Not in an Account"}</span>
        <span className={classes.amount}>
          {Number.isFinite(amount) ? (
            <Amount value={signedAmount(amount, transactionType)} currency={currency} />
          ) : (
            "No valid amount"
          )}
        </span>
        <Button size="small" aria-expanded={open} onClick={onToggle}>
          {open ? "Close" : "Other side"}
        </Button>
      </div>
      {open && <OtherSide transactionId={id!} onChanged={onChanged} />}
    </li>
  );
}

export default function TransfersWithoutSide({ onChanged }: { onChanged: () => void }) {
  const [openId, setOpenId] = useState("");
  const [shown, setShown] = useState(PAGE_SIZE);
  const [outcome, setOutcome] = useState<{ text: string }>();
  const transfers = transfersWithoutAnotherSide(plenifyService);

  if (!transfers.length && !outcome) return null;

  const changed = (text: string) => {
    setOutcome({ text });
    onChanged();
  };

  return (
    <section className={classes.section} aria-label="Transfers without another side">
      <h3>{plural(transfers.length, "Transfer")} without another side</h3>
      <p className={classes.hint}>They already stay out of the totals. Link each to its other side, or create it.</p>
      {outcome && <p role="status">{outcome.text}</p>}
      <ul className={classes.list}>
        {transfers.slice(0, shown).map((transaction) => (
          <Row
            key={transaction.id}
            transaction={transaction}
            open={openId === transaction.id}
            onToggle={() => setOpenId(openId === transaction.id ? "" : transaction.id!)}
            onChanged={changed}
          />
        ))}
      </ul>
      {shown < transfers.length && (
        <Button size="small" onClick={() => setShown((current) => current + PAGE_SIZE)}>
          Show more
        </Button>
      )}
    </section>
  );
}
