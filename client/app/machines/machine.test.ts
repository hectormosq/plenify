/**
 * @jest-environment node
 */
import { createActor, waitFor } from "xstate";
import { plenifyService } from "../services";
import { Tables } from "../services/plenify";
import { Transaction, TransactionType } from "../models/transaction";
import { machine } from "./machine";

jest.mock("tinybase/persisters/persister-indexed-db", () => ({
  createIndexedDbPersister: (store: unknown) => ({
    getStore: () => store,
    save: async () => undefined,
    startAutoLoad: async () => undefined,
    startAutoSave: async () => undefined,
  }),
}));

jest.mock("../bank/lib/syncBanks", () => ({
  syncBanks: async () => ({ syncedAt: 1, created: 0, notices: [] }),
  removeBankConnection: jest.fn(),
}));

const transaction: Transaction = {
  id: "t1",
  accountId: "a1",
  transactionType: TransactionType.EXPENSE,
  date: new Date("2026-01-10T00:00:00"),
  description: "Groceries",
  amount: 10,
  tags: ["c1"],
};

async function loadedApp() {
  const actor = createActor(machine, { input: {} }).start();
  await waitFor(actor, (state) => state.matches({ app: "loaded" }));
  return actor;
}

async function appAfterFailedUpdate() {
  const actor = await loadedApp();
  actor.send({ type: "UPDATE_TRANSACTION", changes: { id: "gone", amount: 5 } });
  await waitFor(actor, (state) => state.matches({ app: "loaded" }));
  return actor;
}

describe("A Transaction update that fails", () => {
  let reported: jest.SpyInstance;

  beforeEach(() => {
    reported = jest.spyOn(console, "error").mockImplementation(() => undefined);
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: { categories: { c1: { name: "Food", color: "#ff0000" } }, defaultCategory: "c1" } }),
    });
    plenifyService.store.delTables();
  });

  afterEach(() => reported.mockRestore());

  it("is recorded and reported, and creates nothing", async () => {
    const actor = await appAfterFailedUpdate();

    expect(actor.getSnapshot().context.updateFailed).toBe(true);
    expect(reported).toHaveBeenCalledWith(new Error("Transaction gone doesn't exist"));
    expect(plenifyService.store.getRowIds(Tables.transactions)).toEqual([]);
  });

  it("leaves the app accepting new Transactions", async () => {
    const actor = await appAfterFailedUpdate();

    actor.send({ type: "ADD_TRANSACTION", transaction });
    await waitFor(actor, (state) => state.matches({ app: "loaded" }));

    expect(plenifyService.store.getRowIds(Tables.transactions)).toEqual(["t1"]);
  });

  it("is forgotten when the user leaves the Transaction", async () => {
    const actor = await appAfterFailedUpdate();

    actor.send({ type: "EXIT_TRANSACTION" });

    expect(actor.getSnapshot().context.updateFailed).toBe(false);
    expect(actor.getSnapshot().matches({ app: "loaded" })).toBe(true);
  });

  it("is forgotten when the user leaves after the Transaction is looked up again", async () => {
    const actor = await appAfterFailedUpdate();
    actor.send({ type: "GET_TRANSACTION", transactionId: "gone" });
    await waitFor(actor, (state) => state.matches({ app: { transaction: "loaded" } }));
    expect(actor.getSnapshot().context.updateFailed).toBe(true);

    actor.send({ type: "EXIT_TRANSACTION" });

    expect(actor.getSnapshot().context.updateFailed).toBe(false);
  });

  it("is forgotten when a later update succeeds", async () => {
    const actor = await appAfterFailedUpdate();
    plenifyService.addTransaction(transaction);

    actor.send({ type: "UPDATE_TRANSACTION", changes: { id: "t1", amount: 5 } });
    await waitFor(actor, (state) => state.matches({ app: "loaded" }));

    expect(actor.getSnapshot().context.updateFailed).toBe(false);
  });
});
