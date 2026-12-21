/**
 * @jest-environment-options {"customExportConditions": ["node", "require"]}
 */
import "@testing-library/jest-dom";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { plenifyService } from "@app/services";
import { Tables } from "@app/services/plenify";
import { recordLegacyTransactions } from "@app/services/sourceRecords";
import { SourceKind, SourceRecordKind } from "@app/models/sources";
import SkippedRecords from "./SkippedRecords";
import SkippedLink from "./SkippedLink";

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

const day = (iso: string) => new Date(`${iso}T00:00:00`).getTime();

function storedTransaction(id: string, description: string) {
  plenifyService.store.setRow(Tables.transactions, id, {
    accountId: "a1",
    description,
    amount: 2.5,
    currency: "EUR",
    transactionType: "EXPENSE",
    date: day("2026-03-10"),
  });
  recordLegacyTransactions(plenifyService);
}

function skippedBankRecord(recordId: string, description = "CARD PAYMENT COFFEE CORNER") {
  plenifyService.store.setRow(Tables.sourceRecords, recordId, {
    kind: SourceRecordKind.BANK,
    source: "bank-source",
    entryReference: recordId,
    bookingDate: "2026-03-10",
    amount: -2.5,
    currency: "EUR",
    description,
    transaction: "",
    dismissed: true,
  });
}

const restore = (description: string) =>
  fireEvent.click(within(screen.getByRole("listitem", { name: description })).getByRole("button", { name: "Restore" }));

describe("the Skipped list of a Source", () => {
  beforeEach(() => {
    plenifyService.store.delTables();
    plenifyService.store.setTable(Tables.categories, { c_default: { name: "Uncategorized", color: "#999" } });
    plenifyService.defaultCategoryId = "c_default";
    plenifyService.store.setRow(Tables.accounts, "a1", { name: "Main account", kind: "Current", currency: "EUR" });
    plenifyService.store.setRow(Tables.sources, "bank-source", {
      sourceKind: SourceKind.BANK,
      account: "a1",
      status: "active",
      ibanMasked: "****1234",
    });
    plenifyService.store.setRow(Tables.sources, "file-source:a1", { sourceKind: SourceKind.FILE, account: "a1" });
  });

  it("names the Source and shows each skipped movement with its date and amount", () => {
    skippedBankRecord("bank-1");

    render(<SkippedRecords sourceId="bank-source" />);

    screen.getByRole("heading", { name: "Skipped from Main account ****1234" });
    const item = screen.getByRole("listitem", { name: "CARD PAYMENT COFFEE CORNER" });
    within(item).getByText(new Date(day("2026-03-10")).toLocaleDateString());
    within(item).getByText(/2[.,]50/);
  });

  it("names a file Source by the Account its files were uploaded into", () => {
    render(<SkippedRecords sourceId="file-source:a1" />);

    screen.getByRole("heading", { name: "Skipped from files uploaded into Main account" });
    screen.getByText("Nothing was skipped or deleted from this Source.");
  });

  it("joins the only Transaction a restored movement matches", () => {
    storedTransaction("t1", "Coffee corner");
    skippedBankRecord("bank-1");
    render(<SkippedRecords sourceId="bank-source" />);

    restore("CARD PAYMENT COFFEE CORNER");

    screen.getByText('Restored "CARD PAYMENT COFFEE CORNER": it joined a Transaction it matches.');
    expect(screen.queryByRole("listitem", { name: "CARD PAYMENT COFFEE CORNER" })).not.toBeInTheDocument();
  });

  it("points to Matches to review when a restored movement could be one of several", () => {
    storedTransaction("t1", "Coffee corner");
    storedTransaction("t2", "Coffee corner");
    skippedBankRecord("bank-1");
    render(<SkippedRecords sourceId="bank-source" />);

    restore("CARD PAYMENT COFFEE CORNER");

    screen.getByText(/it waits in/);
    expect(screen.getByRole("link", { name: "Matches to review" })).toHaveAttribute(
      "href",
      "/transaction-list?filter=matches-to-review"
    );
  });

  it("adds a restored movement as a new Transaction when nothing matches", () => {
    skippedBankRecord("bank-1");
    render(<SkippedRecords sourceId="bank-source" />);

    restore("CARD PAYMENT COFFEE CORNER");

    screen.getByText('Restored "CARD PAYMENT COFFEE CORNER" as a new Transaction.');
    expect(plenifyService.store.getRowIds(Tables.transactions)).toHaveLength(1);
  });

  it("links to a Source's Skipped list with its count, and only when something was skipped", () => {
    const { rerender } = render(<SkippedLink sourceId="bank-source" />);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();

    skippedBankRecord("bank-1");
    skippedBankRecord("bank-2", "BOOKSHOP");
    rerender(<SkippedLink sourceId="bank-source" key="again" />);

    expect(screen.getByRole("link", { name: "Skipped (2)" })).toHaveAttribute(
      "href",
      "/sources/skipped?source=bank-source"
    );
  });
});
