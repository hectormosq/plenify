"use client";

import { ReactNode, useState } from "react";
import Link from "next/link";
import Button from "@app/components/buttons/Button";
import Amount from "@app/components/amount/Amount";
import { plenifyService } from "@app/services";
import { RestoredRecord, restoreRecord, skippedRecordsOf, skippedSourceName } from "@app/services/skippedRecords";
import { localMidnight } from "@app/services/sourceRecords";
import { MATCHES_TO_REVIEW_HREF } from "@app/components/transactions/matchRoutes";
import classes from "./SkippedRecords.module.scss";

const descriptionOf = (description: string) => description.trim() || "No description";

function outcomeText({ outcome }: RestoredRecord, description: string): ReactNode {
  if (outcome === "joined") return `Restored "${description}": it joined a Transaction it matches.`;
  if (outcome === "toReview") {
    return (
      <>
        Restored &quot;{description}&quot;: it waits in <Link href={MATCHES_TO_REVIEW_HREF}>Matches to review</Link>.
      </>
    );
  }
  return `Restored "${description}" as a new Transaction.`;
}

export default function SkippedRecords({ sourceId }: { sourceId: string }) {
  const [outcome, setOutcome] = useState<ReactNode>();
  const records = skippedRecordsOf(plenifyService, sourceId);

  const restore = (recordId: string, description: string) => {
    const restored = restoreRecord(plenifyService, recordId);
    setOutcome(restored ? outcomeText(restored, description) : `"${description}" couldn't be restored.`);
  };

  return (
    <section className={classes.section}>
      <h1>Skipped from {skippedSourceName(plenifyService, sourceId)}</h1>
      <p className={classes.muted}>
        Movements skipped in an upload or deleted, which no later Sync or upload brings back. Restore one to match it
        again.
      </p>
      {outcome && (
        <p role="status" className={classes.outcome}>
          {outcome}
        </p>
      )}
      {records.length === 0 ? (
        <p className={classes.muted}>Nothing was skipped or deleted from this Source.</p>
      ) : (
        <ul className={classes.list}>
          {records.map((record) => {
            const description = descriptionOf(record.description);
            return (
              <li key={record.recordId} aria-label={description} className={classes.record}>
                <span className={classes.date}>
                  {record.date ? localMidnight(record.date).toLocaleDateString() : "No date"}
                </span>
                <span className={classes.description}>{description}</span>
                <Amount value={record.amount} currency={record.currency} />
                <Button size="small" variant="outlined" onClick={() => restore(record.recordId, description)}>
                  Restore
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
