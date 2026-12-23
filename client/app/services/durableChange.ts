import { Content, createStore } from "tinybase";
import { createIndexedDbPersister, IndexedDbPersister } from "tinybase/persisters/persister-indexed-db";

const saveQueueEmptied = (persister: IndexedDbPersister) =>
  new Promise<void>((resolve) => void persister.schedule(async () => void setTimeout(resolve)));

async function readStoredContent(dbName: string) {
  const stored = createStore();
  await createIndexedDbPersister(stored, dbName).load();
  return stored.getContent();
}

const comparable = (content: Content) =>
  JSON.stringify(content.map((part) => Object.entries(part).sort(([a], [b]) => (a < b ? -1 : 1))));

async function saveAndConfirm(persister: IndexedDbPersister) {
  const expected = comparable(persister.getStore().getContent());
  await persister.save();
  return comparable(await readStoredContent(persister.getDbName())) === expected;
}

export async function changeDurably(
  persister: IndexedDbPersister,
  change: () => Promise<void>,
  notStoredMessage: string
) {
  const wasAutoLoading = persister.isAutoLoading();
  const wasAutoSaving = persister.isAutoSaving();
  persister.stopAutoLoad().stopAutoSave();
  let stored = false;
  try {
    await saveQueueEmptied(persister);
    await change();
    stored = await saveAndConfirm(persister);
    if (!stored) throw new Error(notStoredMessage);
  } finally {
    if (!stored) await persister.load();
    if (wasAutoSaving) await persister.startAutoSave();
    if (wasAutoLoading) await persister.startAutoLoad();
  }
}
