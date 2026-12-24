import { useId } from "react";
import type { Row } from "tinybase";
import { Button } from "@mui/material";
import Amount from "@app/components/amount/Amount";
import { formatDate } from "@app/components/accounts/wording";
import { SOURCE_KIND_TEXT } from "@app/components/transactions/sourceKindText";
import { DEFAULT_CURRENCY } from "@app/models/currencies";
import { comesFromASource, sourceRecordKindOf } from "@app/models/sources";
import { descriptionText, isValidDate } from "@app/models/transaction";
import { plenifyService } from "@app/services";
import { standingAutomaticMatches } from "@app/services/matcher";
import { sourceNameOf } from "@app/services/skippedRecords";
import { localMidnight, recordDate } from "@app/services/sourceRecords";
import type { StoredSourceRecord } from "@app/services/storedTransactions";
import classes from "./SourceRecords.module.scss";

const dateText = (record: Row) => {
  const date = localMidnight(recordDate(record));
  return isValidDate(date) ? formatDate(date) : "No date";
};

function detachableIdsOf(transactionId: string, records: StoredSourceRecord[]) {
  const live = records.filter(({ cells }) => cells.dismissed !== true);
  if (live.length < 2) return new Set<string>();
  const joinedAutomatically = standingAutomaticMatches(plenifyService, transactionId).map((match) => match.record);
  const wouldStrandAutomaticMatch = (id: string) =>
    live.length === 2 && live.some((other) => other.id !== id && joinedAutomatically.includes(other.id));
  return new Set(
    live
      .filter(({ id, cells }) => comesFromASource(sourceRecordKindOf(cells)) && !wouldStrandAutomaticMatch(id))
      .map(({ id }) => id)
  );
}

function SourceRecord({ record, onDetach }: { record: Row; onDetach?: () => void }) {
  const originId = useId();
  const sourceName = record.source ? sourceNameOf(plenifyService, String(record.source)) : "";
  return (
    <li className={classes.record}>
      <div id={originId} className={classes.origin}>
        <strong>{SOURCE_KIND_TEXT[sourceRecordKindOf(record)]}</strong>
        {sourceName && <span className={classes.secondary}>{sourceName}</span>}
      </div>
      <div className={classes.movement}>
        <span>{dateText(record)}</span>
        <span className={classes.description}>{descriptionText(record.description)}</span>
        <span className={classes.amount}>
          {Number.isFinite(record.amount) ? (
            <Amount value={Number(record.amount)} currency={String(record.currency || DEFAULT_CURRENCY)} />
          ) : (
            "No amount"
          )}
        </span>
      </div>
      {record.counterparty && <div className={classes.secondary}>Counterparty: {String(record.counterparty)}</div>}
      {onDetach && (
        <Button
          className={classes.detach}
          variant="outlined"
          size="small"
          aria-describedby={originId}
          onClick={onDetach}
        >
          Detach
        </Button>
      )}
    </li>
  );
}

interface SourceRecordsProps {
  transactionId: string;
  records: StoredSourceRecord[];
  onDetach: (recordId: string) => void;
}

export default function SourceRecords({ transactionId, records, onDetach }: SourceRecordsProps) {
  const detachableIds = detachableIdsOf(transactionId, records);
  return (
    <section aria-labelledby="source-records">
      <h2 id="source-records">Source records</h2>
      {records.length ? (
        <ul className={classes.list}>
          {records.map(({ id, cells }) => (
            <SourceRecord key={id} record={cells} onDetach={detachableIds.has(id) ? () => onDetach(id) : undefined} />
          ))}
        </ul>
      ) : (
        <p className={classes.secondary}>No Source record is stored for this Transaction.</p>
      )}
    </section>
  );
}
