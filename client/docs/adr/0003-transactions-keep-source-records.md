# A Transaction keeps one Source record per Source instead of being overwritten by each import

The same money movement reaches Plenify from a bank sync, an uploaded file or the user's own hand. Each source's version is stored as a Source record, linked to one Transaction (at most one per Source, at least one in total), and the Transaction holds the resolved values the user sees. Re-importing is idempotent through a per-row identity (bank: Account + the bank's entry reference; file: Account + a hash of the row's date, amount, description and balance after, plus its occurrence that day), not through a hash of the whole file, which only records where an Import came from.

## Considered Options

- **Overwrite the existing Transaction on a match (today's upload)**: rejected because the other source's data is lost, a wrong match can't be undone, and the same file re-imported has no way to be recognised except by scanning amounts and dates again.
- **Provenance fields on the Transaction (bank ref, file ref)**: rejected because one Account has several Sources over time, so the number of fields is open-ended.
- **Identify file rows by the hash of the whole file**: rejected as the row identity because overlapping exports (Jan–Mar, then Feb–Apr) and exports carrying a generation timestamp produce different hashes for the same rows; kept only as the Import's fingerprint for a "file already uploaded" warning.
- **Source records with a per-row identity**: chosen.

## Consequences

Field precedence is explicit: fields the user edited after creation are never touched by a source; otherwise the bank's booking date beats a file's date, which beats a typed date; sources never set Categories, notes, kind, Excluded or Splits on an existing Transaction. A skipped row or deleted Transaction leaves its Source record Dismissed so the next sync or upload doesn't bring it back. A match against a Transaction typed by hand is final (its Manual record is dropped, keeping its Categories and notes); only records from bank and file can be detached again. Transactions recorded before this change get a Legacy record and match like file rows. Every match decision is logged locally, so automating the review later can be measured against what the user actually chose.
