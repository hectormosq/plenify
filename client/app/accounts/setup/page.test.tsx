/**
 * @jest-environment-options {"customExportConditions": ["node", "require"]}
 */
import "@testing-library/jest-dom";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { plenifyService } from "@app/services";
import { Tables } from "@app/services/plenify";
import SetUpAccountsPage from "./page";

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

jest.mock("@app/hooks/usePlenifyState", () => ({ usePlenifyState: () => ({ storeReady: true }) }));

jest.mock("next/navigation", () => ({
  useRouter: () => ({ replace: jest.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

function storeLegacyTransaction(id: string, description: string, date?: string) {
  plenifyService.store.setRow(Tables.transactions, id, {
    account: "Savings",
    ...(date ? { date: new Date(date).getTime() } : {}),
    description,
    notes: "",
    amount: 1,
    currency: "EUR",
    transactionType: "INCOME",
    sample: false,
    createdTs: 1,
  });
}

describe("Set up your Accounts", () => {
  beforeEach(() => {
    plenifyService.store.delTables();
    storeLegacyTransaction("dated", "Interest earned", "2026-01-10T00:00:00");
    storeLegacyTransaction("undated-1", "Interest earned");
    storeLegacyTransaction("undated-2", "To Pocket");
  });

  it("shows only the Transactions without a valid date and deletes them after a confirmation", () => {
    render(<SetUpAccountsPage />);

    expect(screen.getByText("Showing 3 of 3")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Only Transactions without a valid date"));
    expect(screen.getByText("Showing 2 of 2")).toBeInTheDocument();
    expect(screen.getAllByText("No valid date")).toHaveLength(2);

    fireEvent.click(screen.getByRole("button", { name: "Delete 2 transactions" }));
    const dialog = screen.getByRole("dialog");
    expect(Object.keys(plenifyService.store.getTable(Tables.transactions))).toHaveLength(3);
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete 2 transactions" }));

    expect(Object.keys(plenifyService.store.getTable(Tables.transactions))).toEqual(["dated"]);
    expect(screen.getByText(/^1 transaction ·/)).toBeInTheDocument();
    expect(screen.queryByText("No valid date")).not.toBeInTheDocument();
  });

  it("keeps every Transaction when the deletion is cancelled", () => {
    render(<SetUpAccountsPage />);

    fireEvent.change(screen.getByLabelText("Search descriptions"), { target: { value: "pocket" } });
    expect(screen.getByText("Showing 1 of 1")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Delete 1 transaction" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));

    expect(Object.keys(plenifyService.store.getTable(Tables.transactions))).toHaveLength(3);
  });

  it("links each description to the Transaction's page", () => {
    render(<SetUpAccountsPage />);

    expect(screen.getByRole("link", { name: "To Pocket" })).toHaveAttribute("href", "/transaction/undated-2");
  });

  it("offers no bulk deletion while nothing is filtered", () => {
    render(<SetUpAccountsPage />);

    expect(screen.queryByRole("button", { name: /^Delete/ })).not.toBeInTheDocument();
  });
});
