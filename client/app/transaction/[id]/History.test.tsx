/**
 * @jest-environment-options {"customExportConditions": ["node", "require"]}
 */
import "@testing-library/jest-dom";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { plenifyService } from "@app/services";
import { Tables } from "@app/services/plenify";
import { changesOf, detachRecord, joinRecord, matchNewRecord, releaseJoinedRecord } from "@app/services/matcher";
import { editTransactionByUser } from "@app/services/userEdits";
import { joinCandidate, markDifferentMovements, markPossibleMatch } from "@app/services/matchesToReview";
import { setTransactionsDate } from "@app/services/transactionsNeedingAttention";
import { TransactionType } from "@app/models/transaction";
import TransactionPage from "./page";

let mockTransactionId = "";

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
  usePlenifyState: () => ({ storeReady: true, categories: { food: { name: "Food", color: "#0f0" } } }),
}));

const march = (day: number) => new Date(2026, 2, day);
const shown = (day: number) => march(day).toLocaleDateString();

function addTransaction(id: string, source: "bank" | "file" | "manual" | "legacy", cells: { day?: number; notes?: string } = {}) {
  plenifyService.addTransaction({
    id,
    accountId: "main",
    date: march(cells.day ?? 10),
    description: `The ${id}`,
    notes: cells.notes,
    amount: 2.5,
    transactionType: TransactionType.EXPENSE,
    tags: ["food"],
  });
  addRecord(`record-${id}`, source, id, cells.day);
}

function addRecord(recordId: string, kind: string, transactionId = "", day = 10) {
  plenifyService.store.setRow(Tables.sourceRecords, recordId, {
    kind,
    ...(kind === "bank" || kind === "file" ? { source: kind } : {}),
    date: `2026-03-${day}`,
    amount: -2.5,
    currency: "EUR",
    description: `Row of ${recordId}`,
    transaction: transactionId,
  });
}

function join(joinedId: string, survivorId: string) {
  markPossibleMatch(plenifyService, joinedId);
  expect(joinCandidate(plenifyService, joinedId, survivorId)).toBe(true);
}

function openTransaction(id: string) {
  mockTransactionId = id;
  return render(<TransactionPage />);
}

const history = () => within(screen.getByRole("region", { name: "History" }));
const entries = () => history().getAllByRole("listitem");
const detail = (name: string) => screen.getAllByText(name, { selector: "dt" })[0].nextElementSibling;

describe("the History of a Transaction", () => {
  beforeEach(() => {
    plenifyService.store.delTables();
    plenifyService.store.delValues();
    plenifyService.defaultCategoryId = "food";
    plenifyService.store.setTable(Tables.categories, {
      food: { name: "Food", color: "#0f0" },
      home: { name: "Home", color: "#00f" },
    });
    plenifyService.store.setTable(Tables.accounts, {
      main: { name: "Main account", kind: "Current", currency: "EUR" },
      travel: { name: "Travel", kind: "Current", currency: "USD" },
    });
    plenifyService.store.setTable(Tables.sources, {
      bank: { sourceKind: "bank", account: "main" },
      file: { sourceKind: "file", account: "main" },
    });
  });

  it("says that nothing changed yet, and opening it writes nothing", () => {
    addTransaction("coffee", "manual");
    const before = plenifyService.store.getJson();

    openTransaction("coffee");

    expect(history().getByText("Nothing has changed since it was recorded.")).toBeInTheDocument();
    expect(plenifyService.store.getJson()).toBe(before);
  });

  it("lists the user's edits newest first, only with the fields that changed", () => {
    addTransaction("coffee", "manual");
    editTransactionByUser(plenifyService, { id: "coffee", amount: 3, date: march(12) }, 1000);
    editTransactionByUser(plenifyService, { id: "coffee", tags: ["home"], accountId: "travel" }, 2000);

    openTransaction("coffee");

    const [newest, oldest, ...rest] = entries();
    expect(rest).toEqual([]);
    expect(newest).toHaveTextContent("Edited");
    expect(newest).toHaveTextContent("by you");
    expect(newest).toHaveTextContent(new Date(2000).toLocaleString());
    expect(newest).toHaveTextContent(/Categories\s*Food\s*→\s*Home/);
    expect(newest).toHaveTextContent(/Account\s*Main account\s*→\s*Travel/);
    expect(newest).not.toHaveTextContent("Amount");
    expect(oldest).toHaveTextContent(/2[.,]50.*→.*3[.,]00/);
    expect(oldest).toHaveTextContent(new RegExp(`${shown(10)}\\s*→\\s*${shown(12)}`));
  });

  it("says when an Account or a Category no longer exists, without offering to restore it", () => {
    addTransaction("coffee", "manual");
    editTransactionByUser(plenifyService, { id: "coffee", tags: ["home"], accountId: "travel" });
    plenifyService.store.delRow(Tables.accounts, "main");
    plenifyService.store.delRow(Tables.categories, "food");

    openTransaction("coffee");

    expect(entries()[0]).toHaveTextContent("A Category that no longer exists");
    expect(entries()[0]).toHaveTextContent("An Account that no longer exists");
    expect(history().queryByRole("button")).not.toBeInTheDocument();
  });

  it("restores one field as an ordinary edit, and stops offering it", () => {
    addTransaction("coffee", "manual");
    editTransactionByUser(plenifyService, { id: "coffee", description: "Wrong", notes: "Kept" });
    openTransaction("coffee");

    fireEvent.click(history().getByRole("button", { name: "Restore this value", description: /^Description/ }));

    expect(screen.getByRole("heading", { level: 1, name: "The coffee" })).toBeInTheDocument();
    expect(detail("Notes")).toHaveTextContent("Kept");
    expect(screen.getByRole("status")).toHaveTextContent("Restored: Description.");
    expect(changesOf(plenifyService, "coffee").pop()).toMatchObject({
      action: "edit",
      before: { description: "Wrong" },
      after: { description: "The coffee" },
    });
    expect(plenifyService.store.getCell(Tables.transactions, "coffee", "editedFields")).toContain("description");
    expect(history().queryByRole("button", { name: "Restore this value", description: /^Description The coffee/ })).toBeNull();
  });

  it("shows the join of a Transaction typed by hand above its edit, with no Undo even after another record joins", () => {
    addTransaction("coffee", "manual");
    editTransactionByUser(plenifyService, { id: "coffee", notes: "With Ana" }, 1000);
    addTransaction("card", "bank", { day: 11, notes: "Lost note" });
    editTransactionByUser(plenifyService, { id: "card", notes: "Other lost note" }, 500);
    join("card", "coffee");

    const { unmount } = openTransaction("coffee");

    const [match, edit, joinedEdit] = entries();
    expect(match).toHaveTextContent("Joined with The card");
    expect(match).toHaveTextContent("by you");
    expect(match).toHaveTextContent(new RegExp(`${shown(10)}\\s*→\\s*${shown(11)}`));
    expect(match).toHaveTextContent(/Description\s*The coffee\s*→\s*Row of record-card/);
    expect(match).toHaveTextContent("Its notes were not carried over: Other lost note");
    expect(edit).not.toHaveTextContent("From the joined Transaction");
    expect(joinedEdit).toHaveTextContent("From the joined Transaction");
    expect(within(joinedEdit).queryByRole("button")).not.toBeInTheDocument();
    expect(within(match).queryByRole("button")).not.toBeInTheDocument();
    unmount();

    addRecord("late", "file", "", 11);
    joinRecord(plenifyService, "late", "coffee", { automatic: false, candidates: ["coffee"] });
    openTransaction("coffee");

    expect(within(entries()[0]).getByRole("button", { name: "Undo" })).toBeInTheDocument();
    expect(within(entries()[1]).queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
  });

  it("offers no Undo on a Match with a Transaction typed by hand that was linked twice while uploading", () => {
    addTransaction("coffee", "manual");
    const byHand = { automatic: false, candidates: ["coffee"] };
    addRecord("row", "file");
    joinRecord(plenifyService, "row", "coffee", byHand);
    releaseJoinedRecord(plenifyService, "row");
    joinRecord(plenifyService, "row", "coffee", byHand);
    addRecord("card", "bank");
    joinRecord(plenifyService, "card", "coffee", byHand);

    openTransaction("coffee");

    expect(entries().map((entry) => within(entry).queryByRole("button", { name: "Undo" }) !== null)).toEqual([
      true,
      false,
      false,
      false,
    ]);
  });

  it("names a Transaction joined again as the joined one, not as deleted", () => {
    addTransaction("coffee", "file");
    addTransaction("card", "bank");
    join("card", "coffee");
    detachRecord(plenifyService, "record-card");
    join("card", "coffee");

    openTransaction("coffee");

    expect(history().getByText("Detached the joined Transaction as a Transaction of its own")).toBeInTheDocument();
    expect(screen.queryByText(/no longer exists/)).not.toBeInTheDocument();
  });

  it("restores a description that was blank", () => {
    addTransaction("coffee", "manual");
    plenifyService.store.setCell(Tables.transactions, "coffee", "description", "");
    editTransactionByUser(plenifyService, { id: "coffee", description: "Named" });

    openTransaction("coffee");

    expect(history().getByRole("button", { name: "Restore this value" })).toBeInTheDocument();
  });

  it("undoes a Match made by hand, says so and links both Transactions", () => {
    addTransaction("coffee", "file");
    addTransaction("card", "bank");
    join("card", "coffee");
    const { unmount } = openTransaction("coffee");

    fireEvent.click(history().getByRole("button", { name: "Undo" }));

    expect(screen.getByRole("status")).toHaveTextContent("Match undone. The card is now a Transaction of its own.");
    expect(entries()[0]).toHaveTextContent("Match undone: separated from The card");
    expect(within(entries()[0]).getByRole("link", { name: "The card" })).toHaveAttribute("href", "/transaction/card");
    expect(history().queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
    unmount();

    openTransaction("card");
    expect(entries()).toHaveLength(1);
    expect(within(entries()[0]).getByRole("link", { name: "The coffee" })).toHaveAttribute("href", "/transaction/coffee");
  });

  it("undoes the automatic Match it is on, not the last one", () => {
    addTransaction("coffee", "legacy");
    addRecord("card", "bank");
    addRecord("row", "file");
    matchNewRecord(plenifyService, "card", 1000);
    matchNewRecord(plenifyService, "row", 2000);
    openTransaction("coffee");
    const [, onCard] = entries();
    expect(onCard).toHaveTextContent("Matched automatically with a record from the bank");
    expect(onCard).toHaveTextContent("by the app");

    fireEvent.click(within(onCard).getByRole("button", { name: "Undo" }));

    expect(plenifyService.store.getCell(Tables.sourceRecords, "card", "transaction")).not.toBe("coffee");
    expect(plenifyService.store.getCell(Tables.sourceRecords, "row", "transaction")).toBe("coffee");
  });

  it("undoes different movements while it is in effect", () => {
    addTransaction("coffee", "manual");
    addTransaction("card", "bank");
    markPossibleMatch(plenifyService, "card");
    markDifferentMovements(plenifyService, "card");
    openTransaction("card");
    expect(entries()[0]).toHaveTextContent("Kept as a different movement from The coffee");
    expect(within(entries()[0]).getByRole("link", { name: "The coffee" })).toBeInTheDocument();

    fireEvent.click(history().getByRole("button", { name: "Undo" }));

    expect(screen.getByRole("status")).toHaveTextContent("No longer kept as different movements.");
    expect(entries()).toHaveLength(2);
    expect(history().queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Possible match" })).toBeInTheDocument();
  });

  it("links both sides of a detach stored without an action id, and drops the link once the other is deleted", () => {
    addTransaction("coffee", "file");
    addTransaction("card", "bank");
    join("card", "coffee");
    detachRecord(plenifyService, "record-card");
    for (const changeId of plenifyService.store.getRowIds(Tables.changes)) {
      plenifyService.store.delCell(Tables.changes, changeId, "actionId");
    }
    const first = openTransaction("coffee");
    expect(entries()[0]).toHaveTextContent("Detached The card as a Transaction of its own");
    expect(within(entries()[0]).getByRole("link")).toHaveAttribute("href", "/transaction/card");
    first.unmount();
    const second = openTransaction("card");
    expect(entries()[0]).toHaveTextContent("Detached from The coffee");
    expect(within(entries()[0]).getByRole("link")).toHaveAttribute("href", "/transaction/coffee");
    second.unmount();

    plenifyService.deleteTransaction("coffee");
    openTransaction("card");

    expect(entries()[0]).toHaveTextContent("Detached from a Transaction that no longer exists");
    expect(history().queryByRole("link")).not.toBeInTheDocument();
  });

  it("links an edit of several Transactions to the others", () => {
    addTransaction("coffee", "manual");
    addTransaction("tea", "manual");
    setTransactionsDate(plenifyService, ["coffee", "tea"], march(20));

    openTransaction("coffee");

    expect(entries()[0]).toHaveTextContent("Edited together with The tea");
    expect(within(entries()[0]).getByRole("link", { name: "The tea" })).toHaveAttribute("href", "/transaction/tea");
  });
});
