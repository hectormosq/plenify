"use client";

import { useRef, useState } from "react";
import { Button } from "@mui/material";
import Amount from "@app/components/amount/Amount";
import CategoryTag from "@app/components/categories/CategoryTag";
import { plenifyService } from "@app/services";
import { undoMatch } from "@app/services/matcher";
import {
  differentMovementsDecisionOf,
  joinCandidate,
  keptAsDifferentMovements,
  markDifferentMovements,
  matchesToReview,
  revertDifferentMovements,
  reviewOf,
} from "@app/services/matchesToReview";
import { transactionsWithPossibleTransfer } from "@app/services/transferSuggestions";
import PossibleTransfers from "./PossibleTransfers";
import { categoriesShownOf, isValidDate, MatchMark, signedAmount, Transaction } from "@app/models/transaction";
import { plural } from "@app/components/accounts/wording";
import { SOURCE_KIND_TEXT } from "@app/components/transactions/sourceKindText";
import { MATCH_MARK_LABELS } from "@app/components/transactions/MatchMarks";
import MarkLabel, { dimmedCategories, dimmedRow } from "@app/components/transactions/MarkLabel";
import SplitLabel from "@app/components/transactions/SplitLabel";
import classes from "./MatchesToReview.module.scss";

const descriptionOf = (transaction?: Transaction) => transaction?.description.trim() || "No description";

function TransactionSummary({ transaction, note }: { transaction: Transaction; note?: string }) {
  return (
    <div className={`${classes.summary} ${dimmedRow(transaction.mark)}`}>
      <h4 className={classes.description}>{descriptionOf(transaction)}</h4>
      <MarkLabel mark={transaction.mark} />
      <SplitLabel split={transaction.split} currency={transaction.currency} />
      <div className={classes.details}>
        <span>{isValidDate(transaction.date) ? transaction.date.toLocaleDateString() : "No valid date"}</span>
        <Amount value={signedAmount(transaction.amount, transaction.transactionType)} currency={transaction.currency} />
      </div>
      {transaction.notes && <div className={classes.muted}>{transaction.notes}</div>}
      <div className={`${classes.categories} ${dimmedCategories(transaction.mark)}`}>
        {categoriesShownOf(transaction)?.map((tag) => <CategoryTag key={tag} id={tag} />)}
      </div>
      {note && <div className={classes.muted}>{note}</div>}
    </div>
  );
}

const hasMark = (transaction: Transaction | undefined, mark: MatchMark) => !!transaction?.matchMarks?.includes(mark);

export function MatchDecision({ transactionId, onChanged }: { transactionId: string; onChanged: () => void }) {
  const [, rerender] = useState(0);
  const [outcome, setOutcome] = useState<string>();
  const openedAt = useRef(Date.now());
  const transaction = plenifyService.getTransaction(transactionId);
  const [label] = useState(() =>
    hasMark(transaction, MatchMark.POSSIBLE_MATCH)
      ? `Possible match: ${descriptionOf(transaction)}`
      : `Match decision: ${descriptionOf(transaction)}`
  );
  const review = hasMark(transaction, MatchMark.POSSIBLE_MATCH) ? reviewOf(plenifyService, transactionId) : undefined;
  const differentMovements = review ? undefined : differentMovementsDecisionOf(plenifyService, transactionId);

  const decided = (text?: string) => {
    setOutcome(text);
    rerender((count) => count + 1);
    onChanged();
  };
  const secondsToDecide = () => Math.round((Date.now() - openedAt.current) / 1000);

  const join = (candidate: Transaction) => {
    if (joinCandidate(plenifyService, transactionId, candidate.id ?? "", { secondsToDecide: secondsToDecide() })) {
      decided(`Joined "${descriptionOf(candidate)}": it is now one Transaction.`);
    }
  };

  return (
    <section className={classes.decision} aria-label={label}>
      {outcome && (
        <p role="status" className={classes.outcome}>
          {outcome}
        </p>
      )}
      {!transaction && !outcome && <p className={classes.muted}>This Transaction no longer exists.</p>}
      {transaction && review && (
        <>
          <div className={classes.waiting}>
            <TransactionSummary transaction={transaction} note={SOURCE_KIND_TEXT[review.sourceKind]} />
          </div>
          <p className={classes.muted}>
            {review.candidates.length
              ? `May be the same movement as ${plural(review.candidates.length, "Transaction")}, most similar first:`
              : "No candidate is left for it."}
          </p>
          <div className={classes.candidates}>
            {review.candidates.map((candidate) => (
              <article key={candidate.id} className={classes.candidate}>
                <TransactionSummary transaction={candidate} note={candidate.typedByHand ? "Typed by hand: joining it is final" : undefined} />
                <Button variant="outlined" size="small" onClick={() => join(candidate)}>
                  Join this one
                </Button>
              </article>
            ))}
          </div>
          <Button
            size="small"
            onClick={() => {
              markDifferentMovements(plenifyService, transactionId, { secondsToDecide: secondsToDecide() });
              decided("Kept as different movements: this pair won't be offered again.");
            }}
          >
            Different movements
          </Button>
        </>
      )}
      {transaction && hasMark(transaction, MatchMark.MATCHED_AUTOMATICALLY) && (
        <>
          <TransactionSummary transaction={transaction} note={MATCH_MARK_LABELS[MatchMark.MATCHED_AUTOMATICALLY]} />
          <Button
            variant="outlined"
            size="small"
            onClick={() => {
              undoMatch(plenifyService, transactionId);
              decided("Match undone: the movement it joined is its own Transaction again.");
            }}
          >
            Undo match
          </Button>
        </>
      )}
      {transaction && hasMark(transaction, MatchMark.POSSIBLE_GAP_OR_DUPLICATE) && (
        <>
          <TransactionSummary transaction={transaction} />
          <p className={classes.muted}>
            {MATCH_MARK_LABELS[MatchMark.POSSIBLE_GAP_OR_DUPLICATE]}: another Source covers this date for the same
            Account, but nothing from it matches this one.
          </p>
        </>
      )}
      {transaction && differentMovements && !outcome && (
        <>
          <TransactionSummary transaction={transaction} />
          <p className={classes.muted}>
            Kept as a different movement from {plural(differentMovements.candidates.length, "Transaction")}.
          </p>
        </>
      )}
      {transaction && differentMovements && (
        <Button
          size="small"
          onClick={() => {
            revertDifferentMovements(plenifyService, transactionId);
            decided(undefined);
          }}
        >
          Undo
        </Button>
      )}
    </section>
  );
}

export default function MatchesToReview({ onChanged }: { onChanged: () => void }) {
  const [transactionIds] = useState(() => matchesToReview(plenifyService));
  const [keptApartIds] = useState(() => keptAsDifferentMovements(plenifyService));
  const [transferIds] = useState(() => transactionsWithPossibleTransfer(plenifyService));
  const waiting = transactionIds.length + transferIds.length;

  return (
    <section className={classes.section} aria-label="Matches to review">
      <h3>Matches to review ({waiting})</h3>
      {waiting === 0 && <p className={classes.muted}>No matches to review.</p>}
      {transactionIds.map((transactionId) => (
        <MatchDecision key={transactionId} transactionId={transactionId} onChanged={onChanged} />
      ))}
      <PossibleTransfers transactionIds={transferIds} onChanged={onChanged} />
      {keptApartIds.length > 0 && (
        <section className={classes.section} aria-label="Kept as different movements">
          <h3>Kept as different movements ({keptApartIds.length})</h3>
          {keptApartIds.map((transactionId) => (
            <MatchDecision key={transactionId} transactionId={transactionId} onChanged={onChanged} />
          ))}
        </section>
      )}
    </section>
  );
}
