/**
 * @jest-environment-options {"customExportConditions": ["node", "require"]}
 */
import "@testing-library/jest-dom";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { plenifyService } from "@app/services";
import { Tables } from "@app/services/plenify";
import { recordLegacyTransactions } from "@app/services/sourceRecords";
import { matchNewRecord } from "@app/services/matcher";
import { markPossibleMatch, matchesToReview } from "@app/services/matchesToReview";
import { SourceKind, SourceRecordKind } from "@app/models/sources";
import MatchesToReview, { MatchDecision } from "./MatchesToReview";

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
  usePlenifyState: () => ({ categories: { c_food: { name: "Food", color: "#0f0" } } }),
}));

const day = (iso: string) => new Date(`${iso}T00:00:00`).getTime();

const transactionRow = (description: string, iso: string) => ({
  accountId: "a1",
  description,
  notes: "",
  amount: 2.5,
  currency: "EUR",
  transactionType: "EXPENSE",
  sample: false,
  date: day(iso),
  createdTs: 1,
});

function bankRecord(recordId: string, transaction = "") {
  plenifyService.store.setRow(Tables.sourceRecords, recordId, {
    kind: SourceRecordKind.BANK,
    source: "bank-source",
    entryReference: recordId,
    bookingDate: "2026-03-10",
    amount: -2.5,
    currency: "EUR",
    description: "CARD PAYMENT COFFEE CORNER",
    transaction,
    dismissed: false,
  });
}

function waitingForReview() {
  plenifyService.store.setRow(Tables.transactions, "waiting", transactionRow("CARD PAYMENT COFFEE CORNER", "2026-03-10"));
  bankRecord("bank-1", "waiting");
  markPossibleMatch(plenifyService, "waiting");
}

describe("Matches to review on the List page", () => {
  beforeEach(() => {
    plenifyService.store.delTables();
    plenifyService.defaultCategoryId = "c_default";
    plenifyService.store.setRow(Tables.accounts, "a1", { name: "Main account", kind: "Current", currency: "EUR" });
    plenifyService.store.setRow(Tables.sources, "bank-source", { sourceKind: SourceKind.BANK, account: "a1", status: "active" });
    plenifyService.store.setTable(Tables.transactions, {
      coffee: transactionRow("Coffee corner", "2026-03-10"),
      bakery: transactionRow("Bakery", "2026-03-11"),
    });
    plenifyService.store.setRow(Tables.transactionCategories, "coffee-food", { transaction: "coffee", category: "c_food" });
    recordLegacyTransactions(plenifyService);
  });

  it("shows each Possible match beside its candidates, most similar first, and joins the one picked", () => {
    waitingForReview();
    const onChanged = jest.fn();
    render(<MatchesToReview onChanged={onChanged} />);

    const card = screen.getByRole("region", { name: "Possible match: CARD PAYMENT COFFEE CORNER" });
    const candidates = within(card).getAllByRole("article");
    expect(candidates.map((candidate) => within(candidate).getByRole("heading").textContent)).toEqual([
      "Coffee corner",
      "Bakery",
    ]);
    expect(within(candidates[0]).getByText("Food")).toBeInTheDocument();

    fireEvent.click(within(candidates[1]).getByRole("button", { name: "Join this one" }));

    expect(plenifyService.getTransaction("waiting")).toBeUndefined();
    expect(matchesToReview(plenifyService)).toEqual([]);
    expect(within(card).getByText(/Joined "Bakery"/)).toBeInTheDocument();
    expect(onChanged).toHaveBeenCalled();
  });

  it("keeps different movements apart and can revert that decision", () => {
    waitingForReview();
    render(<MatchesToReview onChanged={jest.fn()} />);
    const card = screen.getByRole("region", { name: "Possible match: CARD PAYMENT COFFEE CORNER" });

    fireEvent.click(within(card).getByRole("button", { name: "Different movements" }));

    expect(matchesToReview(plenifyService)).toEqual([]);
    expect(within(card).queryAllByRole("article")).toHaveLength(0);
    fireEvent.click(within(card).getByRole("button", { name: "Undo" }));

    expect(matchesToReview(plenifyService)).toEqual(["waiting"]);
    expect(within(card).getAllByRole("article")).toHaveLength(2);
  });

  it("lists movements kept apart earlier, so the decision can be reverted after leaving", () => {
    waitingForReview();
    const { unmount } = render(<MatchesToReview onChanged={jest.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Different movements" }));
    unmount();

    render(<MatchesToReview onChanged={jest.fn()} />);

    expect(screen.getByText("Matches to review (0)")).toBeInTheDocument();
    const kept = screen.getByRole("region", { name: "Kept as different movements" });
    fireEvent.click(within(kept).getByRole("button", { name: "Undo" }));
    expect(matchesToReview(plenifyService)).toEqual(["waiting"]);
  });

  it("says when nothing waits for review", () => {
    render(<MatchesToReview onChanged={jest.fn()} />);

    expect(screen.getByText("No matches to review.")).toBeInTheDocument();
  });

  it("explains why a Transaction is a possible gap or duplicate", () => {
    plenifyService.store.setCell(Tables.transactions, "coffee", "possibleGapOrDuplicate", true);

    render(<MatchDecision transactionId="coffee" onChanged={jest.fn()} />);

    expect(screen.getByRole("heading", { name: "Coffee corner" })).toBeInTheDocument();
    expect(screen.getByText(/^Possible gap or duplicate: another Source covers this date/)).toBeInTheDocument();
  });

  it("undoes a Match made automatically", () => {
    plenifyService.store.delRow(Tables.transactions, "bakery");
    plenifyService.store.delRow(Tables.sourceRecords, "legacy:bakery");
    bankRecord("bank-2");
    matchNewRecord(plenifyService, "bank-2");
    render(<MatchDecision transactionId="coffee" onChanged={jest.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Undo match" }));

    expect(plenifyService.store.getCell(Tables.transactions, "coffee", "matchedAutomatically")).toBeUndefined();
    expect(plenifyService.store.getRowIds(Tables.transactions)).toHaveLength(2);
    expect(screen.getByText(/Match undone/)).toBeInTheDocument();
  });
});

describe("a marked Transaction among the Matches to review", () => {
  it("says its mark in words", () => {
    plenifyService.store.delTables();
    plenifyService.store.setRow(Tables.accounts, "a1", { name: "Main account", kind: "Current", currency: "EUR" });
    plenifyService.store.setRow(Tables.sources, "bank-source", { sourceKind: SourceKind.BANK, account: "a1", status: "active" });
    waitingForReview();
    plenifyService.store.setRow(Tables.transactions, "typed", {
      ...transactionRow("Coffee corner", "2026-03-10"),
      mark: "EXCLUDED",
    });
    recordLegacyTransactions(plenifyService);

    render(<MatchDecision transactionId="waiting" onChanged={jest.fn()} />);

    expect(screen.getByRole("article")).toHaveTextContent("Excluded");
  });
});
