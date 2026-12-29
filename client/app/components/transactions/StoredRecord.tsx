import { useState } from "react";
import { Button } from "@mui/material";
import { descriptionText } from "@app/models/transaction";
import { isStoredDate, StoredTransaction, storedRecordHints, TRANSACTION_CELLS } from "@app/services/storedTransactions";
import classes from "./StoredRecord.module.scss";

const storedValueText = (cell: string, value: unknown) =>
  (cell === "date" || cell === "createdTs") && isStoredDate(value)
    ? `${value} (${new Date(value).toISOString()})`
    : JSON.stringify(value);

export default function StoredRecord({ transaction }: { transaction: StoredTransaction }) {
  const [copied, setCopied] = useState(false);
  const hints = storedRecordHints(transaction.cells);
  const cells = [
    ...TRANSACTION_CELLS,
    ...Object.keys(transaction.cells).filter((cell) => !TRANSACTION_CELLS.includes(cell)),
  ];
  const accountExpectedMissing = Boolean(transaction.cells.accountId);
  const json = JSON.stringify(
    {
      id: transaction.id,
      transaction: transaction.cells,
      categories: transaction.categories,
      parts: transaction.parts,
      sourceRecords: transaction.sourceRecords,
    },
    null,
    2
  );

  return (
    <div className={classes.record} aria-label={`Stored record of ${descriptionText(transaction.cells.description)}`}>
      {hints.length > 0 && (
        <ul className={classes.hints}>
          {hints.map((hint) => (
            <li key={hint}>{hint}</li>
          ))}
        </ul>
      )}
      <table>
        <tbody>
          <tr>
            <th>id</th>
            <td>{transaction.id}</td>
          </tr>
          {cells.map((cell) => {
            const value = transaction.cells[cell];
            const notSet = value === undefined && cell === "account" && accountExpectedMissing;
            return (
              <tr key={cell}>
                <th>{cell}</th>
                <td className={value === undefined && !notSet ? classes.missing : undefined}>
                  {notSet ? "not set (has an Account)" : value === undefined ? "missing" : storedValueText(cell, value)}
                </td>
              </tr>
            );
          })}
          <tr>
            <th>Categories</th>
            <td>{transaction.categories.join(" › ") || "none"}</td>
          </tr>
          {transaction.parts.length > 0 && (
            <tr>
              <th>Parts</th>
              <td>{JSON.stringify(transaction.parts)}</td>
            </tr>
          )}
          <tr>
            <th>Source records</th>
            <td>
              {transaction.sourceRecords.length
                ? JSON.stringify(transaction.sourceRecords)
                : "none: uploaded from a file or typed by hand"}
            </td>
          </tr>
        </tbody>
      </table>
      <Button
        size="small"
        onClick={() => navigator.clipboard.writeText(json).then(() => setCopied(true))}
      >
        {copied ? "Copied" : "Copy as JSON"}
      </Button>
    </div>
  );
}
