/**
 * @jest-environment node
 */
import "fake-indexeddb/auto";
import { IDBDatabase, IDBFactory } from "fake-indexeddb";
import PlenifyService, { Tables } from "./plenify";
import { DATA_VERSION } from "./dataVersion";
import { restoreBackup } from "./legacyAccounts";
import { waitForPendingSaves } from "./durableChange";

const transaction = (description: string) => ({
  accountId: "a1",
  date: 1764547200000,
  description,
  notes: "",
  amount: 42.5,
  currency: "EUR",
  transactionType: "EXPENSE",
  createdTs: 1764547200000,
});

const backup = JSON.stringify([
  {
    transactions: { restored: transaction("Restored groceries") },
    categories: { c1: { name: "Food", color: "#ff0000" } },
    transactionCategories: { tc1: { transaction: "restored", category: "c1" } },
    accounts: { a1: { name: "Main account", kind: "Current", currency: "EUR" } },
  },
  { dataVersion: DATA_VERSION },
]);

const openServices: PlenifyService[] = [];

async function openApp() {
  const service = new PlenifyService();
  openServices.push(service);
  await service.setup();
  return service;
}

const closeApp = (service: PlenifyService) => service.persister.destroy();

async function openAppWithEarlierTransaction() {
  const service = await openApp();
  service.store.setRow(Tables.transactions, "earlier", transaction("Earlier rent"));
  await waitForPendingSaves(service.persister);
  return service;
}

const transactionIds = (service: PlenifyService) => service.store.getRowIds(Tables.transactions);

async function transactionIdsAfterReload(service: PlenifyService) {
  closeApp(service);
  return transactionIds(await openApp());
}

function rejectWrites() {
  const open = IDBFactory.prototype.open;
  jest.spyOn(IDBFactory.prototype, "open").mockImplementation(function (this: IDBFactory, name, version) {
    if (version !== undefined) throw new Error("QuotaExceededError");
    return open.call(this, name);
  });
}

function rejectReadsAndWrites() {
  jest.spyOn(IDBFactory.prototype, "open").mockImplementation(() => {
    throw new Error("Internal error opening backing store");
  });
}

function dropWritesOnceAccepted() {
  const latestTransaction = new WeakMap<IDBDatabase, { abort: () => void }>();
  const { transaction: begin, close } = IDBDatabase.prototype;
  jest.spyOn(IDBDatabase.prototype, "transaction").mockImplementation(function (this: IDBDatabase, ...args) {
    const started = begin.apply(this, args);
    latestTransaction.set(this, started);
    return started;
  });
  jest.spyOn(IDBDatabase.prototype, "close").mockImplementation(function (this: IDBDatabase) {
    latestTransaction.get(this)?.abort();
    close.call(this);
  });
}

describe("restoring a Backup over the data this device stores", () => {
  beforeEach(() => {
    globalThis.indexedDB = new IDBFactory();
    globalThis.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({ data: { categories: { c1: { name: "Food", color: "#ff0000" } }, defaultCategory: "c1" } }),
    })) as unknown as typeof fetch;
  });

  afterEach(() => {
    jest.restoreAllMocks();
    openServices.splice(0).forEach(closeApp);
  });

  it("has stored the Backup when it finishes, also while an automatic save is running", async () => {
    const service = await openAppWithEarlierTransaction();
    service.store.setRow(Tables.transactions, "justTyped", transaction("Just typed"));

    await restoreBackup(service, backup);

    expect(await transactionIdsAfterReload(service)).toEqual(["restored"]);
  });

  it("has stored the Backup when it starts while the stored data is being read again", async () => {
    const service = await openAppWithEarlierTransaction();
    void service.persister.load();

    await restoreBackup(service, backup);

    expect(transactionIds(service)).toEqual(["restored"]);
    expect(await transactionIdsAfterReload(service)).toEqual(["restored"]);
  });

  it("keeps saving later changes automatically", async () => {
    const service = await openAppWithEarlierTransaction();
    await restoreBackup(service, backup);

    service.store.setRow(Tables.transactions, "later", transaction("Later coffee"));
    await waitForPendingSaves(service.persister);

    expect(await transactionIdsAfterReload(service)).toEqual(["restored", "later"]);
  });

  it("fails and keeps the earlier data when the browser rejects the write", async () => {
    const service = await openAppWithEarlierTransaction();
    rejectWrites();

    await expect(restoreBackup(service, backup)).rejects.toThrow("could not store the Backup");

    expect(transactionIds(service)).toEqual(["earlier"]);
    jest.restoreAllMocks();
    expect(await transactionIdsAfterReload(service)).toEqual(["earlier"]);
  });

  it("fails and keeps the earlier data when the browser accepts the write and then drops it", async () => {
    const service = await openAppWithEarlierTransaction();
    dropWritesOnceAccepted();

    await expect(restoreBackup(service, backup)).rejects.toThrow("could not store the Backup");

    expect(transactionIds(service)).toEqual(["earlier"]);
  });

  it("keeps the earlier data when the browser can neither read nor write until later", async () => {
    const service = await openAppWithEarlierTransaction();
    rejectReadsAndWrites();

    await expect(restoreBackup(service, backup)).rejects.toThrow("could not store the Backup");

    jest.restoreAllMocks();
    expect(transactionIds(service)).toEqual(["earlier"]);
    service.store.setRow(Tables.transactions, "later", transaction("Later coffee"));
    await waitForPendingSaves(service.persister);
    expect(await transactionIdsAfterReload(service)).toEqual(["earlier", "later"]);
  });

  it("leaves the data and the automatic save as they were when the file is not a Backup", async () => {
    const service = await openAppWithEarlierTransaction();

    await expect(restoreBackup(service, JSON.stringify([{}, { dataVersion: DATA_VERSION }]))).rejects.toThrow();

    service.store.setRow(Tables.transactions, "later", transaction("Later coffee"));
    await waitForPendingSaves(service.persister);
    expect(await transactionIdsAfterReload(service)).toEqual(["earlier", "later"]);
  });
});
