import { useState } from "react";
import { Button } from "@mui/material";
import Amount from "@app/components/amount/Amount";
import CategoryTag from "@app/components/categories/CategoryTag";
import { MARKED_HAS_NO_SPLIT } from "@app/components/transactions/markText";
import SplitEditor, { newSplit } from "@app/components/transactions/SplitEditor";
import { canBeSplit, countedSumOf, isCompleteSplit, SplitPart, Transaction } from "@app/models/transaction";
import classes from "./Split.module.scss";

function Parts({ transaction }: { transaction: Transaction }) {
  return (
    <>
      <p>
        <Amount value={countedSumOf(transaction.split!)} currency={transaction.currency} /> of{" "}
        <Amount value={transaction.amount} currency={transaction.currency} /> counts
      </p>
      <ul className={classes.parts}>
        {transaction.split!.map(({ id, amount, categories, excluded }) => (
          <li key={id} className={`${classes.part} ${excluded ? classes.excluded : ""}`}>
            <Amount value={amount} currency={transaction.currency} />
            <span className={classes.categories}>
              {categories.map((category) => (
                <CategoryTag key={category} id={category} />
              ))}
            </span>
            {excluded && <span>Excluded</span>}
          </li>
        ))}
      </ul>
    </>
  );
}

interface SplitProps {
  transaction: Transaction;
  onSave: (split: SplitPart[]) => void;
}

export default function Split({ transaction, onSave }: SplitProps) {
  const [draft, setDraft] = useState<SplitPart[]>();
  const { split, amount, currency, mark } = transaction;

  const save = (parts: SplitPart[]) => {
    onSave(parts);
    setDraft(undefined);
  };

  return (
    <section className={classes.section} aria-labelledby="split">
      <h2 id="split">Split</h2>
      {draft ? (
        <>
          <SplitEditor total={amount} currency={currency ?? ""} parts={draft} onChange={setDraft} />
          <div className={classes.actions}>
            <Button variant="contained" disabled={!isCompleteSplit(draft, amount)} onClick={() => save(draft)}>
              Save split
            </Button>
            <Button onClick={() => setDraft(undefined)}>Cancel</Button>
          </div>
        </>
      ) : split ? (
        <>
          <Parts transaction={transaction} />
          <div className={classes.actions}>
            <Button variant="outlined" onClick={() => setDraft(split)}>
              Edit split
            </Button>
            <Button color="secondary" onClick={() => save([])}>
              Undo split
            </Button>
          </div>
        </>
      ) : (
        <>
          <div className={classes.actions}>
            <Button variant="outlined" disabled={!canBeSplit({ amount, mark })} onClick={() => setDraft(newSplit())}>
              Split
            </Button>
          </div>
          {mark && <p className={classes.hint}>{MARKED_HAS_NO_SPLIT}</p>}
        </>
      )}
    </section>
  );
}
