/**
 * @jest-environment-options {"customExportConditions": ["node", "require"]}
 */
import "@testing-library/jest-dom";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { plenifyService } from "@app/services";
import { Tables } from "@app/services/plenify";
import NeedsAttention from "./NeedsAttention";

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

const row = (description: string, over: Record<string, unknown> = {}) => ({
  accountId: "savings",
  description,
  notes: "",
  amount: 1,
  currency: "EUR",
  transactionType: "INCOME",
  sample: false,
  createdTs: 1,
  ...over,
});

describe("Transactions needing attention on the List page", () => {
  beforeEach(() => {
    plenifyService.store.delTables();
    plenifyService.store.setTable(Tables.accounts, {
      savings: { name: "Savings", kind: "Savings", currency: "EUR", sample: false, createdTs: 1 },
    });
    plenifyService.store.setTable(Tables.transactions, {
      "interest-1": row("Interest earned"),
      "interest-2": row("Interest earned"),
      transfer: row("To Pocket"),
      fine: row("Coffee", { date: new Date("2026-01-10T00:00:00").getTime() }),
    });
  });

  it("deletes the selected Transactions after a confirmation", () => {
    const onChanged = jest.fn();
    render(<NeedsAttention onChanged={onChanged} />);

    expect(screen.getByText(/^3 transactions need attention/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Search descriptions"), { target: { value: "interest" } });
    fireEvent.click(screen.getByLabelText("Select all 2 transactions"));
    expect(screen.getByText("2 transactions selected")).toBeInTheDocument();

    fireEvent.click(within(screen.getByLabelText("Bulk actions")).getByRole("button", { name: "Delete" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete 2 transactions" }));

    expect(Object.keys(plenifyService.store.getTable(Tables.transactions)).sort()).toEqual(["fine", "transfer"]);
    expect(screen.getByText(/^1 transaction need attention/)).toBeInTheDocument();
    expect(onChanged).toHaveBeenCalled();
  });

  it("sets a date on the selected Transaction, which then leaves the list", () => {
    render(<NeedsAttention onChanged={jest.fn()} />);

    fireEvent.click(screen.getByLabelText("Select To Pocket"));
    fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2025-07-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Set date" }));

    expect(plenifyService.store.getCell(Tables.transactions, "transfer", "date")).toBe(
      new Date("2025-07-01T00:00:00").getTime()
    );
    expect(screen.queryByText("To Pocket")).not.toBeInTheDocument();
    expect(screen.getByText("0 transactions selected")).toBeInTheDocument();
  });

  it("shows a Transaction's stored record, marking the missing date", () => {
    render(<NeedsAttention onChanged={jest.fn()} />);

    fireEvent.click(within(screen.getByText("To Pocket").closest("tr")!).getByRole("button", { name: "Stored record" }));

    const record = screen.getByLabelText("Stored record of To Pocket");
    expect(within(record).getByText("transfer")).toBeInTheDocument();
    expect(within(record).getAllByText("missing").length).toBeGreaterThan(0);
    expect(within(record).getByText(/No date was stored/)).toBeInTheDocument();
  });

  it("links each description to the Transaction's page", () => {
    render(<NeedsAttention onChanged={jest.fn()} />);

    expect(screen.getByRole("link", { name: "To Pocket" })).toHaveAttribute("href", "/transaction/transfer");
  });

  it("shows nothing when no Transaction needs attention", () => {
    plenifyService.store.delTable(Tables.transactions);

    const { container } = render(<NeedsAttention onChanged={jest.fn()} />);

    expect(container).toBeEmptyDOMElement();
  });
});

describe("a marked Transaction needing attention", () => {
  it("says its mark in words", () => {
    plenifyService.store.delTables();
    plenifyService.store.setTable(Tables.transactions, { pocket: row("To Pocket", { mark: "TRANSFER" }) });

    render(<NeedsAttention onChanged={jest.fn()} />);

    expect(screen.getByRole("row", { name: /To Pocket/ })).toHaveTextContent("Transfer");
  });
});
