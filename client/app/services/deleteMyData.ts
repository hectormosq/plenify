import type PlenifyService from "./plenify";
import { revokeBankConnections } from "../bank/lib/syncBanks";
import { clearBrowserStorageBesidesStore } from "./browserStorage";
import { holdDataWrites } from "./dataWriters";
import { driveService } from "./driveService";
import { changeDurably } from "./durableChange";
import { tidyStoredData } from "./tidyStoredData";

export interface DeletionResult {
  unrevokedBanks: string[];
  cookiesKept: boolean;
}

export interface DeletionOptions {
  driveAccessToken?: string;
}

const NO_DEFAULT_CATEGORIES =
  "Plenify could not load the default Categories, so nothing was deleted. Check your connection and try again.";
const BACKUP_NOT_DELETED =
  "The Drive Backup could not be deleted, so nothing else was deleted. Try again, or untick it.";
const DELETION_NOT_STORED =
  "This browser could not store the deletion, so the data in it was kept, though its Bank connections were already revoked. Check the free space on this device and try again.";

async function orFailWith<T>(message: string, step: Promise<T>): Promise<T> {
  try {
    return await step;
  } catch (error) {
    console.error(error);
    throw new Error(message);
  }
}

const deleteBankCookies = () =>
  fetch("/api/browser-data", { method: "DELETE" }).then(
    (res) => res.ok,
    () => false
  );

export async function deleteMyData(
  service: PlenifyService,
  { driveAccessToken }: DeletionOptions = {}
): Promise<DeletionResult> {
  const releaseDataWrites = await holdDataWrites();
  try {
    await orFailWith(NO_DEFAULT_CATEGORIES, service.fetchCategories());
    if (driveAccessToken) await orFailWith(BACKUP_NOT_DELETED, driveService.deleteBackup(driveAccessToken));
    const unrevokedBanks = await revokeBankConnections();
    await changeDurably(
      service.persister,
      async () => {
        service.resetStoredData();
        tidyStoredData(service);
      },
      DELETION_NOT_STORED
    );
    await clearBrowserStorageBesidesStore();
    const cookiesKept = !(await deleteBankCookies());
    return { unrevokedBanks, cookiesKept };
  } catch (error) {
    releaseDataWrites();
    throw error;
  }
}
