import Link from "next/link";
import { plenifyService } from "@/app/services";
import { matchesToReview } from "@/app/services/matchesToReview";
import { transactionsWithPossibleTransfer } from "@/app/services/transferSuggestions";
import { MATCHES_TO_REVIEW_HREF } from "./matchRoutes";
import classes from "./MatchMarks.module.scss";

export default function MatchesToReviewCount() {
  const count = matchesToReview(plenifyService).length + transactionsWithPossibleTransfer(plenifyService).length;
  if (!count) return null;
  return (
    <Link href={MATCHES_TO_REVIEW_HREF} className={`${classes.mark} ${classes.possibleMatch}`}>
      {count} {count === 1 ? "match" : "matches"} to review
    </Link>
  );
}
