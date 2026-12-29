/**
 * @jest-environment-options {"customExportConditions": ["node", "require"]}
 */
import "@testing-library/jest-dom";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { plenifyService } from "@app/services";
import { Tables } from "@app/services/plenify";
import { otherSideOf } from "@app/services/linkedTransactions";
import MatchesToReviewCount from "@app/components/transactions/MatchesToReviewCount";
import MatchesToReview from "./MatchesToReview";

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

jest.mock("@app/hooks/usePlenifyState", () => ({ usePlenifyState: () => ({ categories: {} }) }));

const transaction = (accountId: string, description: string, transactionType: string, cells = {}) => ({
  accountId,
  description,
  date: new Date(2026, 2, 10).getTime(),
  amount: 300,
  currency: "EUR",
  transactionType,
  ...cells,
});

const onChanged = jest.fn();

const entries = () => screen.queryAllByRole("region", { name: /^Possible Transfer:/ });

const candidatesIn = (entry: HTMLElement) => within(entry).queryAllByRole("listitem");

const press = (item: HTMLElement, name: string) => fireEvent.click(within(item).getByRole("button", { name }));

describe("possible Transfers in Matches to review", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    plenifyService.store.delTables();
    plenifyService.defaultCategoryId = "c_default";
    plenifyService.store.setTable(Tables.accounts, {
      main: { name: "Main account", kind: "Current", currency: "EUR" },
      card: { name: "Card", kind: "Card", currency: "EUR" },
      savings: { name: "Savings", kind: "Savings", currency: "EUR" },
    });
    plenifyService.store.setTable(Tables.transactions, {
      out: transaction("main", "Card payment", "EXPENSE"),
      card: transaction("card", "Card payment received", "INCOME"),
      savings: transaction("savings", "Incoming", "INCOME"),
    });
  });

  it("are listed apart from possible Matches, the closest first, and counted with them", () => {
    render(
      <>
        <MatchesToReviewCount />
        <MatchesToReview onChanged={onChanged} />
      </>
    );

    expect(screen.getByRole("link", { name: "1 match to review" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Matches to review (1)" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Possible Transfers (1)" })).toBeInTheDocument();
    expect(screen.queryByText("No matches to review.")).not.toBeInTheDocument();
    const [entry] = entries();
    expect(candidatesIn(entry!).map((item) => within(item).getByRole("link").textContent)).toEqual([
      "Card payment received",
      "Incoming",
    ]);
    expect(candidatesIn(entry!)[0]).toHaveTextContent("Card");
  });

  it("marks and links the two when accepted", () => {
    render(<MatchesToReview onChanged={onChanged} />);
    const [entry] = entries();

    press(candidatesIn(entry!)[0]!, "Mark both as Transfer");

    expect(otherSideOf(plenifyService, "out")).toBe("card");
    expect(within(entry!).getByRole("status")).toHaveTextContent("Marked both as Transfer and linked them.");
    expect(candidatesIn(entry!)).toEqual([]);
    expect(onChanged).toHaveBeenCalled();
  });

  it("drops only the pair said not to be a Transfer", () => {
    render(<MatchesToReview onChanged={onChanged} />);
    const [entry] = entries();

    press(candidatesIn(entry!)[0]!, "Not a Transfer");

    expect(candidatesIn(entry!).map((item) => within(item).getByRole("link").textContent)).toEqual(["Incoming"]);
    expect(within(entry!).getByRole("status")).toHaveTextContent("won't be offered again");
    expect(plenifyService.getTransaction("out")?.mark).toBeUndefined();
  });

  it("offers to link two sides that are already marked", () => {
    plenifyService.store.setCell(Tables.transactions, "out", "mark", "TRANSFER");
    plenifyService.store.setCell(Tables.transactions, "card", "mark", "TRANSFER");
    plenifyService.store.delRow(Tables.transactions, "savings");
    render(<MatchesToReview onChanged={onChanged} />);

    press(candidatesIn(entries()[0]!)[0]!, "Link the two");

    expect(within(entries()[0]!).getByRole("status")).toHaveTextContent("Linked them.");
  });

  it("says so on an entry whose only candidate was taken by another", () => {
    plenifyService.store.delRow(Tables.transactions, "savings");
    plenifyService.store.setRow(Tables.transactions, "again", transaction("main", "Second payment", "EXPENSE"));
    render(<MatchesToReview onChanged={onChanged} />);
    expect(entries()).toHaveLength(2);

    press(candidatesIn(screen.getByRole("region", { name: "Possible Transfer: Card payment" }))[0]!, "Mark both as Transfer");

    const second = screen.getByRole("region", { name: "Possible Transfer: Second payment" });
    expect(candidatesIn(second)).toEqual([]);
    expect(second).toHaveTextContent("No candidate is left for it.");
  });
});
