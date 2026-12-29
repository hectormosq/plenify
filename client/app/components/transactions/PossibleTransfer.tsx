import { useId } from "react";
import { Button } from "@mui/material";
import Amount from "@app/components/amount/Amount";
import { formatDate } from "@app/components/accounts/wording";
import { signedAmount, Transaction, TransactionMark } from "@app/models/transaction";
import { plenifyService } from "@app/services";
import { accountName } from "@app/services/accounts";
import {
  acceptTransferSuggestion,
  rejectTransferSuggestion,
  transferCandidates,
} from "@app/services/transferSuggestions";
import MarkLabel from "./MarkLabel";
import TransactionLink from "./TransactionLink";
import classes from "./PossibleTransfer.module.scss";

export function TransferSide({ transaction }: { transaction: Transaction }) {
  return (
    <div className={classes.side}>
      <TransactionLink id={transaction.id!} description={transaction.description} />
      <MarkLabel mark={transaction.mark} />
      <span>{formatDate(transaction.date)}</span>
      <span>{accountName(plenifyService, transaction.accountId ?? "")}</span>
      <Amount value={signedAmount(transaction.amount, transaction.transactionType)} currency={transaction.currency} />
    </div>
  );
}

interface CandidateProps {
  transaction: Transaction;
  candidate: Transaction;
  onChanged: (outcome: string) => void;
}

const isMarked = ({ mark }: Transaction) => mark === TransactionMark.TRANSFER;

function Candidate({ transaction, candidate, onChanged }: CandidateProps) {
  const sideId = useId();
  const linksOnly = isMarked(transaction) && isMarked(candidate);

  const accept = () => {
    if (!acceptTransferSuggestion(plenifyService, transaction.id!, candidate.id!)) return;
    onChanged(linksOnly ? "Linked them." : "Marked both as Transfer and linked them.");
  };

  const reject = () => {
    if (!rejectTransferSuggestion(plenifyService, transaction.id!, candidate.id!)) return;
    onChanged("Not a Transfer: this pair won't be offered again.");
  };

  return (
    <li className={classes.candidate}>
      <div id={sideId}>
        <TransferSide transaction={candidate} />
      </div>
      <div className={classes.actions}>
        <Button variant="outlined" size="small" aria-describedby={sideId} onClick={accept}>
          {linksOnly ? "Link the two" : "Mark both as Transfer"}
        </Button>
        <Button size="small" aria-describedby={sideId} onClick={reject}>
          Not a Transfer
        </Button>
      </div>
    </li>
  );
}

export default function PossibleTransfer({
  transactionId,
  onChanged,
}: {
  transactionId: string;
  onChanged: (outcome: string) => void;
}) {
  const transaction = plenifyService.getTransaction(transactionId);
  if (!transaction) return null;
  return (
    <ul className={classes.candidates}>
      {transferCandidates(plenifyService, transactionId).map((candidate) => (
        <Candidate key={candidate.id} transaction={transaction} candidate={candidate} onChanged={onChanged} />
      ))}
    </ul>
  );
}
