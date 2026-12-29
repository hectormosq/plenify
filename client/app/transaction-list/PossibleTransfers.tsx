import { useState } from "react";
import PossibleTransfer, { TransferSide } from "@app/components/transactions/PossibleTransfer";
import { descriptionText } from "@app/models/transaction";
import { plenifyService } from "@app/services";
import { transferCandidates } from "@app/services/transferSuggestions";
import classes from "./PossibleTransfers.module.scss";

interface EntryProps {
  transactionId: string;
  outcome?: string;
  onDecided: (outcome: string) => void;
}

function Entry({ transactionId, outcome, onDecided }: EntryProps) {
  const transaction = plenifyService.getTransaction(transactionId);
  const isLeft = transferCandidates(plenifyService, transactionId).length > 0;
  if (!transaction) return null;
  return (
    <section className={classes.entry} aria-label={`Possible Transfer: ${descriptionText(transaction.description)}`}>
      {outcome && (
        <p role="status" className={classes.outcome}>
          {outcome}
        </p>
      )}
      <TransferSide transaction={transaction} />
      {isLeft ? (
        <>
          <p className={classes.hint}>May be one Transfer with:</p>
          <PossibleTransfer transactionId={transactionId} onChanged={onDecided} />
        </>
      ) : (
        !outcome && <p className={classes.hint}>No candidate is left for it.</p>
      )}
    </section>
  );
}

export default function PossibleTransfers({
  transactionIds,
  onChanged,
}: {
  transactionIds: string[];
  onChanged: () => void;
}) {
  const [outcomes, setOutcomes] = useState<Record<string, string>>({});

  if (!transactionIds.length) return null;

  const decided = (transactionId: string, outcome: string) => {
    setOutcomes((current) => ({ ...current, [transactionId]: outcome }));
    onChanged();
  };

  return (
    <section className={classes.section} aria-label="Possible Transfers">
      <h3>Possible Transfers ({transactionIds.length})</h3>
      <p className={classes.hint}>The same amount left one Account and reached another. Nothing is marked until you say so.</p>
      {transactionIds.map((transactionId) => (
        <Entry
          key={transactionId}
          transactionId={transactionId}
          outcome={outcomes[transactionId]}
          onDecided={(outcome) => decided(transactionId, outcome)}
        />
      ))}
    </section>
  );
}
