import { Content, createStore } from "tinybase";
import { createIndexedDbPersister, IndexedDbPersister } from "tinybase/persisters/persister-indexed-db";

export const waitForPendingSaves = (persister: IndexedDbPersister) =>
  new Promise<void>((resolve) => void persister.schedule(async () => void setTimeout(resolve)));

async function readStoredContent(dbName: string) {
  const stored = createStore();
  await createIndexedDbPersister(stored, dbName).load();
  return stored.getContent();
}

const serializedWithSortedTables = (content: Content) =>
  JSON.stringify(content.map((part) => Object.entries(part).sort(([a], [b]) => (a < b ? -1 : 1))));

async function saveAndConfirm(persister: IndexedDbPersister) {
  const expected = serializedWithSortedTables(persister.getStore().getContent());
  await persister.save();
  return serializedWithSortedTables(await readStoredContent(persister.getDbName())) === expected;
}

export async function changeDurably(
  persister: IndexedDbPersister,
  change: () => Promise<void>,
  notStoredMessage: string
) {
  const wasAutoLoading = persister.isAutoLoading();
  const wasAutoSaving = persister.isAutoSaving();
  persister.stopAutoLoad().stopAutoSave();
  await waitForPendingSaves(persister);
  const earlierContent = persister.getStore().getContent();
  try {
    await change();
    if (!(await saveAndConfirm(persister))) throw new Error(notStoredMessage);
  } catch (error) {
    persister.getStore().setContent(earlierContent);
    throw error;
  } finally {
    if (wasAutoSaving) await persister.startAutoSave();
    if (wasAutoLoading) await persister.startAutoLoad();
  }
}
