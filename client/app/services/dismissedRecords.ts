import type PlenifyService from "./plenify";
import { Tables } from "./plenify";
import { writeChange } from "./changeHistory";

export const isDismissed = (service: PlenifyService, recordId: string) =>
  service.store.getCell(Tables.sourceRecords, recordId, "dismissed") === true;

export function dismissRecord(service: PlenifyService, recordId: string, now = Date.now()) {
  const transactionId = String(service.store.getCell(Tables.sourceRecords, recordId, "transaction") ?? "");
  service.store.setPartialRow(Tables.sourceRecords, recordId, { transaction: "", dismissed: true });
  writeChange(
    service,
    transactionId,
    "dismiss",
    { automatic: false, record: recordId, before: { transaction: transactionId }, after: { transaction: "" } },
    now
  );
}
