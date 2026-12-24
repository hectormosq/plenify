import type { Row } from "tinybase";
import Amount from "@app/components/amount/Amount";
import { formatDate } from "@app/components/accounts/wording";
import { SOURCE_KIND_TEXT } from "@app/components/transactions/sourceKindText";
import { DEFAULT_CURRENCY } from "@app/models/currencies";
import { sourceRecordKindOf } from "@app/models/sources";
import { descriptionText, isValidDate } from "@app/models/transaction";
import { plenifyService } from "@app/services";
import { sourceNameOf } from "@app/services/skippedRecords";
import { localMidnight, recordDate } from "@app/services/sourceRecords";
import type { StoredSourceRecord } from "@app/services/storedTransactions";
import classes from "./SourceRecords.module.scss";

const dateText = (record: Row) => {
  const date = localMidnight(recordDate(record));
  return isValidDate(date) ? formatDate(date) : "No date";
};

function SourceRecord({ record }: { record: Row }) {
  const sourceName = record.source ? sourceNameOf(plenifyService, String(record.source)) : "";
  return (
    <li className={classes.record}>
      <div className={classes.origin}>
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
    </li>
  );
}

export default function SourceRecords({ records }: { records: StoredSourceRecord[] }) {
  return (
    <section aria-labelledby="source-records">
      <h2 id="source-records">Source records</h2>
      {records.length ? (
        <ul className={classes.list}>
          {records.map(({ id, cells }) => (
            <SourceRecord key={id} record={cells} />
          ))}
        </ul>
      ) : (
        <p className={classes.secondary}>No Source record is stored for this Transaction.</p>
      )}
    </section>
  );
}
