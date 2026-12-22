import Link from "next/link";
import { MatchMark, Transaction } from "@/app/models/transaction";
import { matchDecisionHref } from "./matchRoutes";
import classes from "./MatchMarks.module.scss";

export const MATCH_MARK_LABELS: Record<MatchMark, string> = {
  [MatchMark.POSSIBLE_MATCH]: "Possible match",
  [MatchMark.MATCHED_AUTOMATICALLY]: "Matched automatically",
  [MatchMark.MISSING_FROM_COVERING_SOURCE]: "Possible gap or duplicate",
};

export default function MatchMarks({ transaction }: { transaction: Transaction }) {
  if (!transaction.id || !transaction.matchMarks?.length) return null;
  return (
    <span className={classes.marks}>
      {transaction.matchMarks.map((mark) => (
        <Link key={mark} href={matchDecisionHref(transaction.id!)} className={`${classes.mark} ${classes[mark]}`}>
          {MATCH_MARK_LABELS[mark]}
        </Link>
      ))}
    </span>
  );
}
