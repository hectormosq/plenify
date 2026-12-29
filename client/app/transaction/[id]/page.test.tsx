/**
 * @jest-environment-options {"customExportConditions": ["node", "require"]}
 */
import "@testing-library/jest-dom";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { plenifyService } from "@app/services";
import { Tables } from "@app/services/plenify";
import { changesOf, joinRecord, matchEarlierBankRecords, matchNewRecord } from "@app/services/matcher";
import { recordFileRow, rowIdentities, startImport } from "@app/services/fileImports";
import { editTransactionByUser } from "@app/services/userEdits";
import { joinCandidate, markPossibleMatch } from "@app/services/matchesToReview";
import { reimburse } from "@app/services/reimbursements";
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

const detail = (name: string) => screen.getAllByText(name, { selector: "dt" })[0].nextElementSibling;

const sourceRecords = () => within(screen.getByRole("region", { name: "Source records" })).getAllByRole("listitem");

describe("the page of a Transaction", () => {
  beforeEach(() => {
    mockStoreReady = true;
    plenifyService.store.delTables();
    plenifyService.store.delValues();
    plenifyService.defaultCategoryId = "c_default";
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
      expect(screen.getByRole("status")).toHaveTextContent("Detached. CARD PAYMENT COFFEE is now a Transaction of its own.");
      expect(within(screen.getByRole("status")).getByRole("link")).toHaveAttribute("href", "/transaction/waiting");
      expect(sourceRecords()).toHaveLength(1);
      expect(changesOf(plenifyService, "coffee").map((change) => change.action)).toEqual(["match", "detach"]);
      expect(changesOf(plenifyService, "waiting").map((change) => change.action)).toEqual(["detach"]);
    });

    it("keeps what the user edited after the match", () => {
      editTransactionByUser(plenifyService, { id: "coffee", description: "Coffee with Ana", notes: "Her treat" });
      openTransaction("coffee");

      fireEvent.click(within(sourceRecords()[1]).getByRole("button", { name: "Detach" }));

      expect(screen.getByRole("heading", { level: 1, name: "Coffee with Ana" })).toBeInTheDocument();
      expect(detail("Notes")).toHaveTextContent("Her treat");
    });
  });

  it("detaches a file row joined during an upload into a Transaction of its own", () => {
    plenifyService.store.setTable(Tables.sources, { bank: { sourceKind: "bank", account: "main" } });
    plenifyService.store.setTable(Tables.sourceRecords, {
      fromBank: { kind: "bank", source: "bank", bookingDate: "2026-03-10", amount: -2.5, description: "Coffee corner", transaction: "coffee" },
    });
    const row = { date: coffeeDay, amount: -2.5, description: "COFFEE ROW" };
    const importId = startImport(plenifyService, { accountId: "main", fileName: "march.csv", fileHash: "march", rows: [row] });
    const fileRecordId = recordFileRow(plenifyService, importId, rowIdentities([row])[0], row, "")!;
    joinRecord(plenifyService, fileRecordId, "coffee", { automatic: false, candidates: ["coffee"] });
    openTransaction("coffee");

    fireEvent.click(within(sourceRecords()[1]).getByRole("button", { name: "Detach" }));

    expect(within(screen.getByRole("status")).getByRole("link", { name: "COFFEE ROW" })).toBeInTheDocument();
    expect(plenifyService.store.getRowIds(Tables.transactions)).toHaveLength(2);
    expect(sourceRecords()).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Detach" })).not.toBeInTheDocument();
  });

  it("offers Detach only on the record an automatic match joined, not on the one that was there", () => {
    plenifyService.store.setTable(Tables.sources, {
      bank: { sourceKind: "bank", account: "main" },
      files: { sourceKind: "file", account: "main" },
    });
    plenifyService.store.setTable(Tables.sourceRecords, {
      fromFile: { kind: "file", source: "files", date: "2026-03-10", amount: -2.5, description: "Coffee corner", transaction: "coffee" },
      fromBank: { kind: "bank", source: "bank", bookingDate: "2026-03-10", amount: -2.5, description: "CARD PAYMENT", transaction: "" },
    });
    matchNewRecord(plenifyService, "fromBank");

    openTransaction("coffee");

    const [file, bank] = sourceRecords();
    expect(within(file).queryByRole("button", { name: "Detach" })).not.toBeInTheDocument();
    fireEvent.click(within(bank).getByRole("button", { name: "Detach" }));
    expect(screen.queryByRole("link", { name: "Matched automatically" })).not.toBeInTheDocument();
  });

  it("leaves a Legacy merge from before matching to Undo match", () => {
    plenifyService.store.setTable(Tables.sources, { bank: { sourceKind: "bank", account: "main" } });
    plenifyService.store.setTable(Tables.transactions, { coffee, fromBefore: coffee });
    plenifyService.store.setTable(Tables.sourceRecords, {
      fromBank: { kind: "bank", source: "bank", bookingDate: "2026-03-10", amount: -2.5, description: "Coffee corner", transaction: "coffee" },
      "legacy:fromBefore": { kind: "legacy", transaction: "fromBefore" },
    });
    expect(matchEarlierBankRecords(plenifyService)).toBe(1);

    openTransaction("coffee");

    expect(sourceRecords()).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Detach" })).not.toBeInTheDocument();
  });

  it.each(["bank", "file"])("offers no Detach on the only Source record, a %s one", (kind) => {
    plenifyService.store.setTable(Tables.sourceRecords, {
      only: { kind, transaction: "coffee" },
      skipped: { kind: "bank", transaction: "coffee", dismissed: true },
    });

    openTransaction("coffee");

    expect(screen.queryByRole("button", { name: "Detach" })).not.toBeInTheDocument();
  });

  it.each(["manual", "legacy"])("offers Detach on the bank record and not on the %s one beside it", (kind) => {
    plenifyService.store.setTable(Tables.sourceRecords, {
      own: { kind, transaction: "coffee" },
      fromBank: { kind: "bank", transaction: "coffee" },
    });

    openTransaction("coffee");

    const [own, fromBank] = sourceRecords();
    expect(within(own).queryByRole("button", { name: "Detach" })).not.toBeInTheDocument();
    expect(within(fromBank).getByRole("button", { name: "Detach" })).toHaveAccessibleDescription("From the bank");
  });

  it("leaves the store as it was", () => {
    const before = plenifyService.store.getJson();

    openTransaction("coffee");
    fireEvent.click(screen.getByText("Stored record"));

    expect(plenifyService.store.getJson()).toBe(before);
  });
});

describe("the mark on the page of a Transaction", () => {
  beforeEach(() => {
    mockStoreReady = true;
    plenifyService.store.delTables();
    plenifyService.store.setTable(Tables.transactions, { coffee });
  });

  const option = (name: string) => within(screen.getByRole("group", { name: "In totals" })).getByRole("button", { name });
  const storedMark = () => plenifyService.store.getCell(Tables.transactions, "coffee", "mark");
  const history = () => within(screen.getByRole("region", { name: "History" }));

  it("is set and removed there, with a Change for each", () => {
    openTransaction("coffee");
    expect(option("Counts")).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(option("Excluded"));
    expect(storedMark()).toBe("EXCLUDED");
    expect(option("Excluded")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("status")).toHaveTextContent("Marked Excluded.");
    expect(history().getAllByRole("listitem")).toHaveLength(1);

    fireEvent.click(option("Counts"));
    expect(storedMark()).toBeUndefined();
    expect(screen.getByRole("status")).toHaveTextContent("Mark removed.");
    expect(history().getAllByRole("listitem")).toHaveLength(2);
  });

  it("goes back to an earlier value from the History", () => {
    openTransaction("coffee");
    fireEvent.click(option("Transfer"));

    expect(history().getByText("In totals").nextElementSibling).toHaveTextContent(/Counts.*Transfer/);
    fireEvent.click(history().getByRole("button", { name: "Restore this value" }));

    expect(storedMark()).toBeUndefined();
    expect(option("Counts")).toHaveAttribute("aria-pressed", "true");
  });
});

describe("splitting on the page of a Transaction", () => {
  const typePartAmount = (part: number, amount: string) =>
    fireEvent.change(within(screen.getByRole("group", { name: `Part ${part}` })).getByRole("textbox"), {
      target: { value: amount },
    });
  const splitSection = () => screen.getByRole("region", { name: "Split" });
  const inSplit = (name: string) => within(splitSection()).getByRole("button", { name });
  const history = () => within(screen.getByRole("region", { name: "History" })).queryAllByRole("listitem");

  beforeEach(() => {
    mockStoreReady = true;
    plenifyService.store.delTables();
    plenifyService.store.delValues();
    plenifyService.defaultCategoryId = "c_default";
    plenifyService.store.setTable(Tables.accounts, {
      main: { name: "Main account", kind: "Current", currency: "EUR", sample: false, createdTs: 1 },
    });
    plenifyService.store.setTable(Tables.categories, { c_default: { name: "Uncategorized", color: "#999999" } });
    plenifyService.store.setTable(Tables.transactions, { coffee });
    plenifyService.store.setTable(Tables.transactionCategories, {
      "coffee-food": { transaction: "coffee", category: "food" },
    });
  });

  it("splits, edits the parts and undoes the Split, each with its Change", () => {
    openTransaction("coffee");

    fireEvent.click(inSplit("Split"));
    typePartAmount(1, "1.50");
    expect(inSplit("Save split")).toBeDisabled();
    typePartAmount(2, "1.00");
    fireEvent.click(within(screen.getByRole("group", { name: "Part 2" })).getByRole("checkbox", { name: "Excluded" }));
    fireEvent.click(inSplit("Save split"));

    expect(screen.getByRole("status")).toHaveTextContent("Split into 2 parts.");
    expect(splitSection()).toHaveTextContent(/1[.,]50\D*of\D*2[.,]50\D*counts/);
    expect(detail("Categories")).not.toHaveTextContent("Food");
    expect(history()).toHaveLength(1);
    for (const button of within(screen.getByRole("group", { name: "In totals" })).getAllByRole("button")) {
      expect(button).toBeDisabled();
    }

    fireEvent.click(inSplit("Edit split"));
    typePartAmount(1, "2.00");
    typePartAmount(2, "0.50");
    fireEvent.click(inSplit("Save split"));
    expect(history()).toHaveLength(2);

    fireEvent.click(inSplit("Undo split"));
    expect(screen.getByRole("status")).toHaveTextContent("Split undone.");
    expect(detail("Categories")).toHaveTextContent("Food");
    expect(history()).toHaveLength(3);
  });

  it("offers no Split on a marked Transaction", () => {
    plenifyService.store.setCell(Tables.transactions, "coffee", "mark", "TRANSFER");

    openTransaction("coffee");

    expect(inSplit("Split")).toBeDisabled();
  });
});

describe("the other side on the page of a Transaction", () => {
  const withdrawal = { ...coffee, description: "Invented withdrawal", amount: 50, mark: "TRANSFER" };

  const stored = (id: string) => plenifyService.getTransaction(id);
  const transactionIds = () => plenifyService.store.getRowIds(Tables.transactions);
  const otherSide = () => within(screen.getByRole("region", { name: "Other side" }));
  const choose = (label: string, option: RegExp | string) => {
    fireEvent.mouseDown(otherSide().getByRole("combobox", { name: label }));
    fireEvent.click(screen.getByRole("option", { name: option }));
  };
  const createInCash = () => {
    choose("Account kept by hand", "Cash");
    fireEvent.click(otherSide().getByRole("button", { name: "Create other side" }));
  };
  const mirrorId = () => transactionIds().find((id) => id !== "withdrawal")!;

  beforeEach(() => {
    plenifyService.store.delTables();
    plenifyService.store.delValues();
    plenifyService.defaultCategoryId = "c_default";
    plenifyService.store.setTable(Tables.accounts, {
      main: { name: "Main account", kind: "Current", currency: "EUR" },
      cash: { name: "Cash", kind: "Cash", currency: "EUR" },
      card: { name: "Card", kind: "Card", currency: "EUR" },
    });
    plenifyService.store.setTable(Tables.sources, {
      main: { sourceKind: "bank", account: "main" },
      card: { sourceKind: "file", account: "card" },
    });
    plenifyService.store.setTable(Tables.transactions, { withdrawal });
  });

  it("is offered only for a Transfer", () => {
    plenifyService.store.delCell(Tables.transactions, "withdrawal", "mark");
    openTransaction("withdrawal");

    expect(screen.queryByRole("region", { name: "Other side" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Transfer" }));

    expect(screen.getByRole("region", { name: "Other side" })).toBeInTheDocument();
  });

  it("is created in an Account kept by hand and opens from here", () => {
    openTransaction("withdrawal");
    fireEvent.mouseDown(otherSide().getByRole("combobox", { name: "Account kept by hand" }));
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["Cash"]);
    fireEvent.click(screen.getByRole("option", { name: "Cash" }));
    fireEvent.click(otherSide().getByRole("button", { name: "Create other side" }));

    expect(screen.getByRole("status")).toHaveTextContent("Other side created in Cash.");
    expect(otherSide().getByRole("link", { name: "Invented withdrawal" })).toHaveAttribute(
      "href",
      `/transaction/${mirrorId()}`
    );
    expect(otherSide().getByText(/Plenify created it/)).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "History" })).toHaveTextContent("Created the other side");
  });

  it("is linked from the Transactions that can be it", () => {
    plenifyService.store.setRow(Tables.transactions, "payment", {
      ...coffee,
      accountId: "card",
      description: "Payment received",
      amount: 50,
      transactionType: "INCOME",
    });
    openTransaction("withdrawal");

    choose("Transaction on the other side", /Card · Payment received/);
    fireEvent.click(otherSide().getByRole("button", { name: "Link" }));

    expect(stored("payment")?.mark).toBe("TRANSFER");
    expect(otherSide().getByRole("link", { name: "Payment received" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "History" })).toHaveTextContent("Linked to Payment received");

    fireEvent.click(otherSide().getByRole("button", { name: "Unlink" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(otherSide().getByRole("button", { name: "Link" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "History" })).toHaveTextContent("Unlinked from Payment received");
  });

  it("offers no edit on the mirror's own page", () => {
    openTransaction("withdrawal");
    createInCash();
    cleanup();

    openTransaction(mirrorId());

    for (const name of ["Counts", "Excluded", "Transfer", "Split"]) {
      expect(screen.getByRole("button", { name })).toBeDisabled();
    }
    expect(screen.queryByRole("link", { name: "Edit transaction" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Delete transaction" })).toBeInTheDocument();
    expect(otherSide().getByRole("link", { name: "Invented withdrawal" })).toHaveAttribute("href", "/transaction/withdrawal");
  });

  it.each([
    ["Keep it", 2],
    ["Delete it too", 1],
  ])("asks about the mirror when unlinking, and answers %s", (answer, left) => {
    openTransaction("withdrawal");
    createInCash();

    fireEvent.click(otherSide().getByRole("button", { name: "Unlink" }));
    fireEvent.click(screen.getByRole("button", { name: answer }));

    expect(transactionIds()).toHaveLength(left);
    expect(plenifyService.store.getRowIds(Tables.links)).toEqual([]);
  });

  it.each([
    ["Keep it", 2],
    ["Delete it too", 1],
  ])("asks about the mirror when the mark is removed, and answers %s", (answer, left) => {
    openTransaction("withdrawal");
    createInCash();

    fireEvent.click(screen.getByRole("button", { name: "Counts" }));
    expect(stored("withdrawal")?.mark).toBe("TRANSFER");
    fireEvent.click(screen.getByRole("button", { name: answer }));

    expect(stored("withdrawal")?.mark).toBeUndefined();
    expect(transactionIds()).toHaveLength(left);
  });
});

describe("reimbursements on the page of a Transaction", () => {
  const section = () => within(screen.getByRole("region", { name: "Reimbursements" }));
  const open = (id: string) => {
    cleanup();
    return openTransaction(id);
  };
  const start = () => fireEvent.click(section().getByRole("button", { name: /^This repays/ }));
  const choose = (description: string) =>
    fireEvent.click(section().getByRole("button", { name: new RegExp(`${description}`) }));

  beforeEach(() => {
    plenifyService.store.delTables();
    plenifyService.store.delValues();
    plenifyService.defaultCategoryId = "c_default";
    plenifyService.store.setTable(Tables.accounts, {
      main: { name: "Main account", kind: "Current", currency: "EUR", sample: false, createdTs: 1 },
    });
    const base = { ...coffee, notes: "" };
    plenifyService.store.setTable(Tables.transactions, {
      dinner: { ...base, description: "Invented dinner", amount: 100 },
      taxi: { ...base, description: "Invented taxi", amount: 30 },
      share: { ...base, description: "Invented share", amount: 25, transactionType: "INCOME" },
    });
    plenifyService.store.setTable(Tables.transactionCategories, {
      "dinner-food": { transaction: "dinner", category: "food" },
    });
  });

  it("finds the expense, links it and says on both pages how to open and undo it", () => {
    openTransaction("share");
    start();
    fireEvent.change(section().getByRole("textbox", { name: /Find the expense/ }), { target: { value: "dinner" } });
    expect(section().queryByRole("button", { name: /Invented taxi/ })).not.toBeInTheDocument();
    choose("Invented dinner");

    expect(screen.getByRole("status")).toHaveTextContent("Linked");
    expect(section().getByRole("link", { name: "Invented dinner" })).toHaveAttribute("href", "/transaction/dinner");
    expect(section().queryByRole("button", { name: /^This repays/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Excluded" })).toBeDisabled();
    expect(screen.getByText(/Undo the reimbursement to change/)).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "History" })).toHaveTextContent("Repays Invented dinner");

    open("dinner");

    expect(section().getByText(/given back/)).toHaveTextContent(/25[.,]00.* of .*100[.,]00.* given back/);
    expect(section().getByRole("link", { name: "Invented share" })).toHaveAttribute("href", "/transaction/share");
    expect(screen.getByRole("region", { name: "History" })).toHaveTextContent("Repaid by Invented share");
  });

  it("asks which part only when there are several to choose from", () => {
    editTransactionByUser(plenifyService, {
      id: "dinner",
      split: [
        { id: "a", amount: 60, categories: ["food"], excluded: false },
        { id: "b", amount: 40, categories: ["food"], excluded: false },
      ],
    });
    openTransaction("share");
    start();
    choose("Invented dinner");

    expect(section().getByText("Which part does it repay?")).toBeInTheDocument();
    fireEvent.click(section().getByRole("button", { name: /40[.,]00/ }));

    expect(plenifyService.getTransaction("dinner")!.split!.map((part) => part.amount)).toEqual([60, 15, 25]);
  });

  it("keeps a linked part out of the Split editor and offers no undo of the Split", () => {
    reimburse(plenifyService, { transaction: "share", part: "" }, { transaction: "dinner", part: "" });
    openTransaction("dinner");

    expect(screen.getByRole("button", { name: "Undo split" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Edit split" }));

    expect(within(screen.getByRole("group", { name: "Part 1" })).getByRole("textbox")).toBeEnabled();
    const linked = within(screen.getByRole("group", { name: "Part 2" }));
    expect(linked.queryByRole("textbox")).not.toBeInTheDocument();
    expect(linked.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(linked.getByRole("button", { name: "Remove part 2" })).toBeDisabled();
    expect(linked.getByText(/Undo the reimbursement to change/)).toBeInTheDocument();
  });

  it.each([
    ["beside the link", () => section().getByRole("button", { name: "Undo reimbursement" })],
    ["in the History", () => within(screen.getByRole("region", { name: "History" })).getByRole("button", { name: "Undo" })],
  ])("undoes it %s", (_, button) => {
    reimburse(plenifyService, { transaction: "share", part: "" }, { transaction: "dinner", part: "" });
    openTransaction("dinner");

    fireEvent.click(button());

    expect(screen.getByRole("status")).toHaveTextContent("Reimbursement undone.");
    expect(screen.queryByRole("region", { name: "Reimbursements" })).not.toBeInTheDocument();
    expect(plenifyService.getTransaction("dinner")!.split).toBeUndefined();
  });
});

describe("a possible Transfer on the page of a Transaction", () => {
  const received = { ...coffee, accountId: "card", description: "Payment received", transactionType: "INCOME", notes: "" };

  beforeEach(() => {
    mockStoreReady = true;
    plenifyService.store.delTables();
    plenifyService.store.delValues();
    plenifyService.defaultCategoryId = "c_default";
    plenifyService.store.setTable(Tables.accounts, {
      main: { name: "Main account", kind: "Current", currency: "EUR", sample: false, createdTs: 1 },
      card: { name: "Card", kind: "Card", currency: "EUR", sample: false, createdTs: 1 },
    });
    plenifyService.store.setTable(Tables.transactions, { coffee, received });
  });

  const possible = () => screen.queryByRole("region", { name: "Possible Transfer" });
  const history = () => within(screen.getByRole("region", { name: "History" }));

  it.each([
    ["coffee", "Payment received"],
    ["received", "Coffee corner"],
  ])("is offered on both sides, from %s", (id, other) => {
    openTransaction(id);

    expect(within(possible()!).getByRole("link", { name: other })).toBeInTheDocument();
  });

  it("is accepted there and undone from the History", () => {
    openTransaction("coffee");

    fireEvent.click(within(possible()!).getByRole("button", { name: "Mark both as Transfer" }));

    expect(possible()).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Marked both as Transfer and linked them.");
    expect(history().getByRole("listitem")).toHaveTextContent("Linked to Payment received, as suggested");

    fireEvent.click(history().getByRole("button", { name: "Undo" }));

    expect(screen.getByRole("status")).toHaveTextContent("Transfer undone.");
    expect(plenifyService.getTransaction("coffee")?.mark).toBeUndefined();
    expect(plenifyService.getTransaction("received")?.mark).toBeUndefined();
    expect(history().queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
    expect(possible()).toBeInTheDocument();
  });

  it("is gone once said not to be one", () => {
    openTransaction("received");

    fireEvent.click(within(possible()!).getByRole("button", { name: "Not a Transfer" }));

    expect(possible()).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("won't be offered again");
    expect(history().getByRole("listitem")).toHaveTextContent("Not a Transfer with Coffee corner");
  });
});
