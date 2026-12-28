/**
 * @jest-environment-options {"customExportConditions": ["node", "require"]}
 */
import "@testing-library/jest-dom";
import { Actor, createActor, SnapshotFrom, waitFor as waitForMachine } from "xstate";
import { LocalizationProvider } from "@mui/x-date-pickers/LocalizationProvider";
import { AdapterDayjs } from "@mui/x-date-pickers/AdapterDayjs";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { plenifyService } from "@app/services";
import { Tables } from "@app/services/plenify";
import { TransactionType } from "@app/models/transaction";
import { machine } from "@app/machines";
import { PlenifyContext } from "@app/context";
import AdminPage from "./page";

jest.mock("tinybase/persisters/persister-indexed-db", () => ({
  createIndexedDbPersister: (store: unknown) => ({
    getStore: () => store,
    save: async () => undefined,
    startAutoLoad: async () => undefined,
    startAutoSave: async () => undefined,
  }),
}));

jest.mock("@app/services", () => {
  Object.assign(globalThis, {
    TextEncoder: jest.requireActual("util").TextEncoder,
    fetch: async () => ({
      ok: true,
      json: async () => ({ data: { categories: { c1: { name: "Food", color: "#ff0000" } }, defaultCategory: "c1" } }),
    }),
  });
  const PlenifyService = jest.requireActual("@app/services/plenify").default;
  return { plenifyService: new PlenifyService() };
});

jest.mock("@app/bank/lib/syncBanks", () => ({
  syncBanks: async () => ({ syncedAt: 1, created: 0, notices: [] }),
  removeBankConnection: jest.fn(),
}));

jest.mock("next/navigation", () => {
  const router = { push: jest.fn(), replace: jest.fn() };
  return { useRouter: () => router, useParams: () => ({ id: ["t1"] }), usePathname: () => "/admin/add/t1" };
});

type MachineState = SnapshotFrom<typeof machine>;

let actor: Actor<typeof machine>;

async function settle(reached: (state: MachineState) => boolean) {
  await act(async () => {
    await waitForMachine(actor, reached);
  });
}

const loaded = (state: MachineState) => state.matches({ app: "loaded" });
const transactionOpen = (state: MachineState) => state.matches({ app: { transaction: "loaded" } });
const failedTo = (operation: string) => (state: MachineState) => state.context.failedOperation === operation;

async function renderPage() {
  actor = createActor(machine, { input: {} }).start();
  render(
    <PlenifyContext.Provider value={actor}>
      <LocalizationProvider dateAdapter={AdapterDayjs}>
        <AdminPage />
      </LocalizationProvider>
    </PlenifyContext.Provider>
  );
  await settle(loaded);
  await settle(transactionOpen);
}

async function openTransaction() {
  await renderPage();
  expect(screen.getByDisplayValue("Groceries")).toBeInTheDocument();
}

async function saveAndSettle() {
  fireEvent.click(screen.getByRole("button", { name: "Submit" }));
  await settle((state) => loaded(state) && failedTo("updateTransaction")(state));
  await settle(transactionOpen);
}

describe("Saving a Transaction that can't be updated", () => {
  let reported: jest.SpyInstance;

  beforeEach(() => {
    reported = jest.spyOn(console, "error").mockImplementation(() => undefined);
    plenifyService.store.delTables();
    plenifyService.store.setRow(Tables.accounts, "a1", {
      name: "Main",
      kind: "Current",
      currency: "EUR",
      sample: false,
      createdTs: 1,
    });
    plenifyService.addTransaction({
      id: "t1",
      accountId: "a1",
      transactionType: TransactionType.EXPENSE,
      date: new Date("2026-01-10T00:00:00"),
      description: "Groceries",
      amount: 10,
      tags: ["c1"],
    });
  });

  afterEach(() => {
    reported.mockRestore();
    jest.restoreAllMocks();
  });

  it("says it no longer exists, with a way back to the list, when it was deleted elsewhere", async () => {
    await openTransaction();
    plenifyService.deleteTransaction("t1");

    await saveAndSettle();

    const message = screen.getByRole("alert");
    expect(message).toHaveTextContent("This Transaction no longer exists, so your changes weren't saved.");
    expect(message).not.toHaveTextContent("t1");
    expect(screen.getByRole("link", { name: "Back to the list" })).toHaveAttribute("href", "/transaction-list");
    expect(plenifyService.store.hasRow(Tables.transactions, "t1")).toBe(false);
  });

  it("says the changes weren't saved when the Transaction still exists", async () => {
    await openTransaction();
    jest.spyOn(plenifyService, "updateTransaction").mockImplementation(() => {
      throw new Error("Storage failed");
    });
    fireEvent.change(screen.getByDisplayValue("Groceries"), { target: { value: "Weekly groceries" } });

    await saveAndSettle();

    expect(screen.getByRole("alert")).toHaveTextContent("Your changes couldn't be saved. Try again.");
    expect(screen.getByDisplayValue("Groceries")).toBeInTheDocument();
  });
});

describe("Opening a Transaction that can't be read", () => {
  let reported: jest.SpyInstance;

  beforeEach(() => {
    reported = jest.spyOn(console, "error").mockImplementation(() => undefined);
    plenifyService.store.delTables();
  });

  afterEach(() => {
    reported.mockRestore();
    jest.restoreAllMocks();
  });

  it("says it couldn't be opened, with a way back to the list", async () => {
    jest.spyOn(plenifyService, "getTransaction").mockImplementation(() => {
      throw new Error("Storage failed");
    });

    await renderPage();

    expect(failedTo("getTransaction")(actor.getSnapshot())).toBe(true);
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't open this Transaction.");
    expect(screen.getByRole("link", { name: "Back to the list" })).toHaveAttribute("href", "/transaction-list");
    expect(screen.queryByText("Transaction not Found")).not.toBeInTheDocument();
  });
});
