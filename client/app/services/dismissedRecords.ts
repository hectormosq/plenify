import type PlenifyService from "./plenify";
import { Tables } from "./plenify";
import { writeChange } from "./changeHistory";

export const isDismissed = (service: PlenifyService, recordId: string) =>
  service.store.getCell(Tables.sourceRecords, recordId, "dismissed") === true;

const transactionOfRecord = (service: PlenifyService, recordId: string) =>
  String(service.store.getCell(Tables.sourceRecords, recordId, "transaction") ?? "");

export function dismissRecord(
  service: PlenifyService,
  recordId: string,
  now = Date.now(),
  transactionId = transactionOfRecord(service, recordId)
) {
  service.store.setPartialRow(Tables.sourceRecords, recordId, { transaction: "", dismissed: true });
  writeChange(
    service,
    transactionId,
    "dismiss",
    { automatic: false, record: recordId, before: { transaction: transactionId }, after: { transaction: "" } },
    now
  );
}

export const writeRestoreChange = (service: PlenifyService, recordId: string, transactionId: string, now: number) =>
  writeChange(service, transactionId, "restore", { automatic: false, record: recordId, chosen: transactionId }, now);
