/**
 * @jest-environment-options {"customExportConditions": ["node", "require"]}
 */
import "@testing-library/jest-dom";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { plenifyService } from "@app/services";
import { Tables } from "@app/services/plenify";
import { changesOf } from "@app/services/matcher";
import { joinCandidate, markPossibleMatch } from "@app/services/matchesToReview";
import TransactionPage from "./page";

let mockTransactionId = "";
let mockStoreReady = true;

jest.mock("next/navigation", () => ({ useParams: () => ({ id: mockTransactionId }) }));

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

jest.mock("@app/hooks/usePlenifyState", () => ({
  usePlenifyState: () => ({ storeReady: mockStoreReady, categories: { food: { name: "Food", color: "#0f0" } } }),
}));

const coffeeDay = new Date(2026, 2, 10);

const coffee = {
  accountId: "main",
  date: coffeeDay.getTime(),
  description: "Coffee corner",
  notes: "With a friend",
  amount: 2.5,
  currency: "EUR",
  transactionType: "EXPENSE",
  sample: false,
  createdTs: 1,
};

function openTransaction(id: string) {
  mockTransactionId = id;
  return render(<TransactionPage />);
}

const detail = (name: string) => screen.getByText(name, { selector: "dt" }).nextElementSibling;

const sourceRecords = () => within(screen.getByRole("region", { name: "Source records" })).getAllByRole("listitem");

describe("the page of a Transaction", () => {
  beforeEach(() => {
    mockStoreReady = true;
    plenifyService.store.delTables();
    plenifyService.store.setTable(Tables.accounts, {
      main: { name: "Main account", kind: "Current", currency: "EUR", sample: false, createdTs: 1 },
    });
    plenifyService.store.setTable(Tables.transactions, { coffee });
    plenifyService.store.setTable(Tables.transactionCategories, {
      "coffee-food": { transaction: "coffee", category: "food" },
    });
  });

  it("shows the Transaction's details and a link to edit it", () => {
    openTransaction("coffee");

    expect(screen.getByRole("heading", { level: 1, name: "Coffee corner" })).toBeInTheDocument();
    expect(detail("Amount")).toHaveTextContent(/2[.,]50/);
    expect(detail("Date")).toHaveTextContent(coffeeDay.toLocaleDateString());
    expect(detail("Account")).toHaveTextContent("Main account");
    expect(detail("Categories")).toHaveTextContent("Food");
    expect(detail("Notes")).toHaveTextContent("With a friend");
    expect(detail("Type")).toHaveTextContent("Expense");
    expect(screen.getByRole("link", { name: "Edit transaction" })).toHaveAttribute("href", "/admin/add/coffee");
  });

  it("marks what a Transaction was stored without, also in its stored record", () => {
    plenifyService.store.setTable(Tables.transactions, { bare: { accountId: "main", createdTs: 1 } });

    const { container } = openTransaction("bare");

    expect(screen.getByRole("heading", { level: 1, name: "No description" })).toBeInTheDocument();
    expect(detail("Amount")).toHaveTextContent("No valid amount");
    expect(detail("Date")).toHaveTextContent("No valid date");
    expect(detail("Type")).toHaveTextContent("Unknown type");
    expect(container).not.toHaveTextContent(/NaN|Invalid Date/);

    fireEvent.click(screen.getByText("Stored record"));
    for (const cell of ["date", "amount", "description", "transactionType"]) {
      expect(screen.getByRole("row", { name: `${cell} missing` })).toBeVisible();
    }
  });

  it("marks a stored date beyond what a calendar can hold", () => {
    plenifyService.store.setCell(Tables.transactions, "coffee", "date", 1e20);

    const { container } = openTransaction("coffee");

    expect(detail("Date")).toHaveTextContent("No valid date");
    expect(container).not.toHaveTextContent("Invalid Date");
  });

  it("keeps the stored record collapsed until it is opened", () => {
    openTransaction("coffee");

    expect(screen.getByLabelText("Stored record of Coffee corner")).not.toBeVisible();
    fireEvent.click(screen.getByText("Stored record"));
    expect(screen.getByLabelText("Stored record of Coffee corner")).toBeVisible();
    expect(screen.getByRole("button", { name: "Copy as JSON" })).toBeVisible();
  });

  it("lists every Source record with its kind and its Source", () => {
    plenifyService.store.setTable(Tables.sources, {
      bank: { sourceKind: "bank", account: "main", ibanMasked: "**** 0000" },
      files: { sourceKind: "file", account: "main" },
    });
    plenifyService.store.setTable(Tables.sourceRecords, {
      fromBank: {
        kind: "bank",
        source: "bank",
        bookingDate: "2026-03-11",
        amount: -2.5,
        currency: "EUR",
        description: "CARD PAYMENT COFFEE",
        counterparty: "Coffee Corner Ltd",
        transaction: "coffee",
      },
      fromFile: { kind: "file", source: "files", date: "2026-03-10", amount: -2.5, description: "Coffee", transaction: "coffee" },
      other: { kind: "bank", source: "bank", description: "Another movement", transaction: "other" },
    });

    openTransaction("coffee");

    const [bank, file, ...rest] = sourceRecords();
    expect(rest).toEqual([]);
    expect(bank).toHaveTextContent("From the bank");
    expect(bank).toHaveTextContent("Main account **** 0000");
    expect(bank).toHaveTextContent(new Date(2026, 2, 11).toLocaleDateString());
    expect(bank).toHaveTextContent(/-.*2[.,]50/);
    expect(bank).toHaveTextContent("CARD PAYMENT COFFEE");
    expect(bank).toHaveTextContent("Coffee Corner Ltd");
    expect(file).toHaveTextContent("From an uploaded file");
    expect(file).toHaveTextContent("files uploaded into Main account");
  });

  it("shows a Manual record that holds no values of its own", () => {
    plenifyService.store.setTable(Tables.sourceRecords, { typed: { kind: "manual", transaction: "coffee" } });

    const { container } = openTransaction("coffee");

    expect(sourceRecords()[0]).toHaveTextContent("Typed by hand");
    expect(container).not.toHaveTextContent(/NaN|Invalid Date/);
  });

  it("links its Match marks to the match decision", () => {
    plenifyService.store.setCell(Tables.transactions, "coffee", "matchedAutomatically", true);

    openTransaction("coffee");

    expect(screen.getByRole("link", { name: "Matched automatically" })).toHaveAttribute(
      "href",
      "/transaction-list?match=coffee"
    );
  });

  it("opens a Transaction in no Account and says so", () => {
    plenifyService.store.setTable(Tables.transactions, { old: { ...coffee, accountId: undefined, account: "Old wallet" } } as never);

    openTransaction("old");

    expect(detail("Account")).toHaveTextContent("Old wallet (not in an Account)");
  });

  it("opens Sample data", () => {
    plenifyService.store.setCell(Tables.transactions, "coffee", "sample", true);

    openTransaction("coffee");

    expect(screen.getByRole("heading", { level: 1, name: "Coffee corner" })).toBeInTheDocument();
  });

  it("says a Transaction no longer exists, with a link to the list", () => {
    openTransaction("deleted");

    expect(screen.getByText("This Transaction no longer exists.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to the list" })).toHaveAttribute("href", "/transaction-list");
  });

  it("waits for the store before saying anything about the Transaction", () => {
    mockStoreReady = false;

    openTransaction("coffee");

    expect(screen.queryByText("Coffee corner")).not.toBeInTheDocument();
    expect(screen.queryByText("This Transaction no longer exists.")).not.toBeInTheDocument();
  });

  describe("after joining a candidate by hand in Matches to review", () => {
    beforeEach(() => {
      plenifyService.store.setTable(Tables.sources, {
        bank: { sourceKind: "bank", account: "main" },
        files: { sourceKind: "file", account: "main" },
      });
      plenifyService.store.setRow(Tables.transactions, "waiting", { ...coffee, description: "CARD PAYMENT COFFEE", notes: "" });
      plenifyService.store.setTable(Tables.sourceRecords, {
        fromFile: { kind: "file", source: "files", date: "2026-03-10", amount: -2.5, description: "Coffee corner", transaction: "coffee" },
        fromBank: {
          kind: "bank",
          source: "bank",
          bookingDate: "2026-03-10",
          amount: -2.5,
          currency: "EUR",
          description: "CARD PAYMENT COFFEE",
          transaction: "waiting",
        },
      });
      markPossibleMatch(plenifyService, "waiting");
      joinCandidate(plenifyService, "waiting", "coffee");
    });

    it("detaches the record, brings back the Transaction that was joined and links to it", () => {
      openTransaction("coffee");

      fireEvent.click(within(sourceRecords()[1]).getByRole("button", { name: "Detach" }));

      expect(plenifyService.store.getRowIds(Tables.transactions).sort()).toEqual(["coffee", "waiting"]);
      expect(screen.getByRole("status")).toHaveTextContent("Detached. CARD PAYMENT COFFEE is a Transaction of its own again.");
      expect(within(screen.getByRole("status")).getByRole("link")).toHaveAttribute("href", "/transaction/waiting");
      expect(sourceRecords()).toHaveLength(1);
      expect(changesOf(plenifyService, "coffee").map((change) => change.action)).toEqual(["match", "detach"]);
      expect(changesOf(plenifyService, "waiting").map((change) => change.action)).toEqual(["detach"]);
    });
  });

  it("leaves the store as it was", () => {
    const before = plenifyService.store.getJson();

    openTransaction("coffee");
    fireEvent.click(screen.getByText("Stored record"));

    expect(plenifyService.store.getJson()).toBe(before);
  });
});
