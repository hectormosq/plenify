import type PlenifyService from "./plenify";
import { removeOrphanedChanges } from "./changeHistory";
import { reassignKnownLegacyAccounts } from "./legacyAccounts";
import { matchEarlierBankRecords } from "./matcher";
import { recordLegacyTransactions } from "./sourceRecords";

export function tidyStoredData(service: PlenifyService) {
  reassignKnownLegacyAccounts(service);
  recordLegacyTransactions(service);
  matchEarlierBankRecords(service);
  removeOrphanedChanges(service);
}
