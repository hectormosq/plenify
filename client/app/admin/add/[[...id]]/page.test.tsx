/**
 * @jest-environment-options {"customExportConditions": ["node", "require"]}
 */
import "@testing-library/jest-dom";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { plenifyService } from "@app/services";
import { Tables } from "@app/services/plenify";
import { Transaction, TransactionMark, TransactionType } from "@app/models/transaction";
import AdminPage from "./page";

jest.mock("tinybase/persisters/persister-indexed-db", () => ({
  createIndexedDbPersister: (store: unknown) => ({
    getStore: () => store,
    save: async () => undefined,
  }),
}));

jest.mock("@app/services", () => {
  Object.assign(globalThis, { TextEncoder: jest.requireActual("util").TextEncoder });
  const PlenifyService = jest.requireActual("@app/services/plenify").default;
  return { plenifyService: new PlenifyService() };
});

const mockParams: { id?: string[] } = {};
jest.mock("next/navigation", () => ({
  useParams: () => mockParams,
  useRouter: () => ({ push: jest.fn() }),
}));

jest.mock("@app/hooks/useAccountSetupGate", () => ({ useAccountSetupGate: () => true }));

const mockState = {
  addTransaction: jest.fn(),
  updateTransaction: jest.fn(),
  deleteTransaction: jest.fn(),
  selectTransaction: jest.fn(),
  exitTransaction: jest.fn(),
  confirmDelete: jest.fn(),
  cancelDelete: jest.fn(),
  deleteConfirmation: false,
  categories: {},
  idle: false,
  loading: false,
  currentTransaction: undefined as Transaction | undefined,
};
jest.mock("@app/hooks/usePlenifyState", () => ({ usePlenifyState: () => mockState }));

jest.mock("@app/components/date/StyledDate", () => ({ __esModule: true, default: () => null }));
jest.mock("@app/components/categories/CategorySelector", () => ({ __esModule: true, default: () => null }));

const account = (name: string, currency: string) => ({ name, kind: "Current", currency, sample: false, createdTs: 1 });

const typeAmount = (currency: string, amount: string) =>
  fireEvent.change(screen.getByPlaceholderText(currency), { target: { value: amount } });

const pickAccount = (name: string) => {
  fireEvent.mouseDown(screen.getByRole("combobox", { name: "Account" }));
  fireEvent.click(screen.getByRole("option", { name }));
};

describe("the Amount field's currency in manual entry", () => {
  beforeEach(() => {
    plenifyService.store.delTables();
    delete mockParams.id;
    mockState.currentTransaction = undefined;
  });

  it("is the chosen Account's when adding a Transaction, before and after an amount is typed", () => {
    plenifyService.store.setTable(Tables.accounts, { travel: account("Travel", "USD") });
    render(<AdminPage />);

    typeAmount("USD", "9.99");

    expect(screen.getByDisplayValue("USD 9.99")).toBeInTheDocument();
  });

  it("follows the Account and keeps the typed amount", () => {
    plenifyService.store.setTable(Tables.accounts, {
      main: account("Main account", "EUR"),
      travel: account("Travel", "USD"),
    });
    render(<AdminPage />);
    typeAmount("EUR", "1234.5");

    pickAccount("Travel");
    expect(screen.getByDisplayValue("USD 1,234.50")).toBeInTheDocument();

    pickAccount("Main account");
    expect(screen.getByDisplayValue("EUR 1,234.50")).toBeInTheDocument();
  });

  it("is the new Account's when one is being created", () => {
    plenifyService.store.setTable(Tables.accounts, { travel: account("Travel", "USD") });
    render(<AdminPage />);
    typeAmount("USD", "9.99");

    pickAccount("New Account…");

    expect(screen.getByText("Current · EUR")).toBeInTheDocument();
    expect(screen.getByDisplayValue("EUR 9.99")).toBeInTheDocument();
  });

  it("is the Transaction's Account's when editing", () => {
    plenifyService.store.setTable(Tables.accounts, {
      main: account("Main account", "EUR"),
      travel: account("Travel", "USD"),
    });
    mockParams.id = ["t1"];
    mockState.currentTransaction = {
      id: "t1",
      accountId: "travel",
      transactionType: TransactionType.EXPENSE,
      date: new Date(2026, 0, 10),
      description: "Museum",
      amount: 9.99,
      tags: ["c1"],
    };
    render(<AdminPage />);

    expect(screen.getByDisplayValue("USD 9.99")).toBeInTheDocument();
  });
});

describe("the mark in manual entry", () => {
  const option = (name: string) => within(screen.getByRole("group", { name: "In totals" })).getByRole("button", { name });
  const submit = () => fireEvent.click(screen.getByRole("button", { name: "Submit" }));
  const marked = (mark?: TransactionMark): Transaction => ({
    id: "t1",
    accountId: "main",
    transactionType: TransactionType.EXPENSE,
    date: new Date(2026, 0, 10),
    description: "Museum",
    amount: 9.99,
    tags: ["c1"],
    mark,
  });

  beforeEach(() => {
    jest.clearAllMocks();
    plenifyService.store.delTables();
    plenifyService.store.setTable(Tables.accounts, { main: account("Main account", "EUR") });
    mockParams.id = ["t1"];
  });

  it.each([
    ["sets", undefined, "Transfer", "TRANSFER"],
    ["changes", TransactionMark.TRANSFER, "Excluded", "EXCLUDED"],
    ["removes", TransactionMark.EXCLUDED, "Counts", ""],
  ])("%s it when editing", async (_, stored, choice, saved) => {
    mockState.currentTransaction = marked(stored);
    render(<AdminPage />);

    fireEvent.click(option(choice));
    submit();

    await waitFor(() => expect(mockState.updateTransaction).toHaveBeenCalledWith(expect.objectContaining({ mark: saved })));
  });
});
