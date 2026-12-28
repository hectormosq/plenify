/**
 * @jest-environment node
 */
import { createActor, fromPromise, waitFor } from "xstate";
import { plenifyService } from "../services";
import { Tables } from "../services/plenify";
import { Transaction, TransactionType, UtilsType } from "../models/transaction";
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

it("removes the Changes of deleted Transactions when the app starts", async () => {
  globalThis.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ data: { categories: {} } }) });
  plenifyService.store.delTables();
  plenifyService.store.setTable(Tables.changes, {
    orphan: { transaction: "deleted", action: "dismiss", record: "r1", ts: 1 },
    recordOnly: { transaction: "", action: "dismiss", record: "r2", ts: 1 },
  });

  await loadedApp();

  expect(plenifyService.store.getRowIds(Tables.changes)).toEqual(["recordOnly"]);
});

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

    expect(actor.getSnapshot().context.failedOperation).toBe("updateTransaction");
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

    expect(actor.getSnapshot().context.failedOperation).toBeUndefined();
    expect(actor.getSnapshot().matches({ app: "loaded" })).toBe(true);
  });

  it("is forgotten when the user leaves after the Transaction is looked up again", async () => {
    const actor = await appAfterFailedUpdate();
    actor.send({ type: "GET_TRANSACTION", transactionId: "gone" });
    await waitFor(actor, (state) => state.matches({ app: { transaction: "loaded" } }));
    expect(actor.getSnapshot().context.failedOperation).toBe("updateTransaction");

    actor.send({ type: "EXIT_TRANSACTION" });

    expect(actor.getSnapshot().context.failedOperation).toBeUndefined();
  });

  it("is forgotten when a later update succeeds", async () => {
    const actor = await appAfterFailedUpdate();
    plenifyService.addTransaction(transaction);

    actor.send({ type: "UPDATE_TRANSACTION", changes: { id: "t1", amount: 5 } });
    await waitFor(actor, (state) => state.matches({ app: "loaded" }));

    expect(actor.getSnapshot().context.failedOperation).toBeUndefined();
  });
});

describe("A data operation that fails", () => {
  let reported: jest.SpyInstance;
  const failure = new Error("Storage failed");

  beforeEach(() => {
    reported = jest.spyOn(console, "error").mockImplementation(() => undefined);
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: { categories: { c1: { name: "Food", color: "#ff0000" } }, defaultCategory: "c1" } }),
    });
    plenifyService.store.delTables();
  });

  afterEach(() => {
    reported.mockRestore();
    jest.restoreAllMocks();
  });

  it("setup: shows the failure instead of loading, and ignores data events until a reload", async () => {
    jest.spyOn(plenifyService, "setup").mockRejectedValue(failure);

    const actor = createActor(machine, { input: {} }).start();
    await waitFor(actor, (state) => state.matches({ app: "setupFailed" }));
    actor.send({ type: "SET_ACTIVE_DATE", activeDate: "2026-01-10" });
    actor.send({ type: "DISMISS_FAILURE" });

    expect(actor.getSnapshot().matches({ app: "setupFailed" })).toBe(true);
    expect(actor.getSnapshot().context.failedOperation).toBe("setup");
    expect(actor.getSnapshot().status).toBe("active");
    expect(reported).toHaveBeenCalledWith(failure);
  });

  it("setActiveDates: leaves the app loaded, and is forgotten when another month is chosen", async () => {
    const activeDates = jest
      .fn()
      .mockRejectedValueOnce(failure)
      .mockImplementation(async ({ input }) => ({ activeFromDate: input.activeFromDate, activeToDate: input.activeToDate }));
    const actor = createActor(machine.provide({ actors: { setActiveDates: fromPromise(activeDates) } }), {
      input: {},
    }).start();
    await waitFor(actor, (state) => state.matches({ app: "loaded" }));
    expect(actor.getSnapshot().context.failedOperation).toBe("setActiveDates");
    expect(reported).toHaveBeenCalledWith(failure);

    actor.send({ type: "SET_ACTIVE_DATE", activeDate: "2026-01-10T00:00:00" });
    await waitFor(actor, (state) => state.matches({ app: "loaded" }));

    expect(actor.getSnapshot().context.failedOperation).toBeUndefined();
    expect(actor.getSnapshot().context.activeFromDate).toBeDefined();
  });

  it("getTransactions: leaves the app loaded without stale Transactions, and is forgotten when they load", async () => {
    plenifyService.addTransaction(transaction);
    const actor = await loadedApp();
    actor.send({ type: "SET_ACTIVE_DATE", activeDate: "2026-01-10T00:00:00" });
    await waitFor(actor, (state) => state.matches({ app: "loaded" }));
    expect(actor.getSnapshot().context.transactions?.[UtilsType.ALL]).toHaveLength(1);
    jest.spyOn(plenifyService, "getTransactionsByRangeDate").mockImplementationOnce(() => {
      throw failure;
    });

    actor.send({ type: "SET_ACTIVE_DATE", activeDate: "2026-02-10T00:00:00" });
    await waitFor(actor, (state) => state.matches({ app: "loaded" }));
    expect(actor.getSnapshot().context.failedOperation).toBe("getTransactions");
    expect(actor.getSnapshot().context.transactions).toBeUndefined();
    expect(reported).toHaveBeenCalledTimes(1);
    expect(reported).toHaveBeenCalledWith(failure);

    actor.send({ type: "SET_ACTIVE_DATE", activeDate: "2026-01-10T00:00:00" });
    await waitFor(actor, (state) => state.matches({ app: "loaded" }));

    expect(actor.getSnapshot().context.failedOperation).toBeUndefined();
    expect(actor.getSnapshot().context.transactions?.[UtilsType.ALL]).toHaveLength(1);
  });

  it("getCategories: leaves the app loaded and accepting new Transactions", async () => {
    jest.spyOn(plenifyService, "getCategories").mockImplementation(() => {
      throw failure;
    });

    const actor = createActor(machine, { input: {} }).start();
    await waitFor(actor, (state) => state.matches({ app: "loaded" }) && state.context.failedOperation === "getCategories");
    expect(reported).toHaveBeenCalledWith(failure);

    actor.send({ type: "ADD_TRANSACTION", transaction });
    await waitFor(actor, (state) => state.matches({ app: "loaded" }));

    expect(plenifyService.store.getRowIds(Tables.transactions)).toEqual(["t1"]);
  });

  it("getTransaction: leaves the Transaction open without one, and is forgotten when the user leaves", async () => {
    const actor = await loadedApp();
    jest.spyOn(plenifyService, "getTransaction").mockImplementation(() => {
      throw failure;
    });

    actor.send({ type: "GET_TRANSACTION", transactionId: "t1" });
    await waitFor(actor, (state) => state.matches({ app: { transaction: "loaded" } }));
    expect(actor.getSnapshot().context.failedOperation).toBe("getTransaction");
    expect(actor.getSnapshot().context.currentTransaction).toBeUndefined();
    expect(reported).toHaveBeenCalledWith(failure);

    actor.send({ type: "EXIT_TRANSACTION" });

    expect(actor.getSnapshot().matches({ app: "loaded" })).toBe(true);
    expect(actor.getSnapshot().context.failedOperation).toBeUndefined();
  });

  it("addTransaction: returns to the open form, saves nothing, and is forgotten when a later add succeeds", async () => {
    const actor = await loadedApp();
    actor.send({ type: "GET_TRANSACTION", transactionId: "" });
    await waitFor(actor, (state) => state.matches({ app: { transaction: "loaded" } }));
    const add = jest.spyOn(plenifyService, "addTransaction").mockImplementationOnce(() => {
      throw failure;
    });

    actor.send({ type: "ADD_TRANSACTION", transaction });
    await waitFor(actor, (state) => state.matches({ app: { transaction: "loaded" } }));
    expect(actor.getSnapshot().context.failedOperation).toBe("addTransaction");
    expect(plenifyService.store.getRowIds(Tables.transactions)).toEqual([]);
    expect(reported).toHaveBeenCalledWith(failure);

    add.mockRestore();
    actor.send({ type: "ADD_TRANSACTION", transaction });
    await waitFor(actor, (state) => state.matches({ app: "loaded" }));

    expect(actor.getSnapshot().context.failedOperation).toBeUndefined();
    expect(plenifyService.store.getRowIds(Tables.transactions)).toEqual(["t1"]);
  });

  it("deleteTransaction: keeps the Transaction, survives the user leaving, and can be dismissed", async () => {
    plenifyService.addTransaction(transaction);
    const actor = await loadedApp();
    jest.spyOn(plenifyService, "deleteTransaction").mockImplementation(() => {
      throw failure;
    });

    actor.send({ type: "GET_TRANSACTION", transactionId: "t1" });
    await waitFor(actor, (state) => state.matches({ app: { transaction: "loaded" } }));
    actor.send({ type: "DELETE_TRANSACTION" });
    actor.send({ type: "CONFIRM_DELETE", transactionId: "t1" });
    actor.send({ type: "EXIT_TRANSACTION" });
    await waitFor(actor, (state) => state.matches({ app: "loaded" }));
    expect(actor.getSnapshot().context.failedOperation).toBe("deleteTransaction");
    expect(plenifyService.store.getRowIds(Tables.transactions)).toEqual(["t1"]);
    expect(reported).toHaveBeenCalledWith(failure);

    actor.send({ type: "DISMISS_FAILURE" });

    expect(actor.getSnapshot().context.failedOperation).toBeUndefined();
  });

  it("reset: reloads what is left and keeps accepting new Transactions", async () => {
    const actor = await loadedApp();
    jest.spyOn(plenifyService, "reset").mockRejectedValue(failure);

    actor.send({ type: "RESET" });
    await waitFor(actor, (state) => state.matches({ app: "loaded" }));
    expect(actor.getSnapshot().context.failedOperation).toBe("reset");
    expect(reported).toHaveBeenCalledWith(failure);

    actor.send({ type: "ADD_TRANSACTION", transaction });
    await waitFor(actor, (state) => state.matches({ app: "loaded" }));

    expect(plenifyService.store.getRowIds(Tables.transactions)).toEqual(["t1"]);
  });

  it("resetCategories: keeps the Categories when the server can't be reached, and is forgotten on the next reset", async () => {
    const actor = await loadedApp();
    (globalThis.fetch as jest.Mock).mockRejectedValueOnce(failure);

    actor.send({ type: "RESET_CATEGORIES" });
    await waitFor(actor, (state) => state.matches({ app: "loaded" }));
    expect(actor.getSnapshot().context.failedOperation).toBe("resetCategories");
    expect(Object.keys(actor.getSnapshot().context.categories ?? {})).toEqual(["c1"]);
    expect(plenifyService.store.getRowIds(Tables.categories)).toEqual(["c1"]);
    expect(reported).toHaveBeenCalledWith(failure);

    actor.send({ type: "RESET_CATEGORIES" });
    await waitFor(actor, (state) => state.matches({ app: "loaded" }));

    expect(actor.getSnapshot().context.failedOperation).toBeUndefined();
  });
});
