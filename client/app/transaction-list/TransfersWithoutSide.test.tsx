/**
 * @jest-environment-options {"customExportConditions": ["node", "require"]}
 */
import "@testing-library/jest-dom";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { plenifyService } from "@app/services";
import { Tables } from "@app/services/plenify";
import TransfersWithoutSide from "./TransfersWithoutSide";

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

const transfer = (description: string, cells: Record<string, string | number> = {}) => ({
  accountId: "main",
  date: new Date(2026, 2, 10).getTime(),
  description,
  amount: 50,
  currency: "EUR",
  transactionType: "EXPENSE",
  mark: "TRANSFER",
  ...cells,
});

const section = () => screen.queryByRole("region", { name: "Transfers without another side" });
const onChanged = jest.fn();

describe("Transfers without another side in the list of Transactions", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    plenifyService.store.delTables();
    plenifyService.defaultCategoryId = "c_default";
    plenifyService.store.setTable(Tables.accounts, {
      main: { name: "Main account", kind: "Current", currency: "EUR" },
      cash: { name: "Cash", kind: "Cash", currency: "EUR" },
    });
    plenifyService.store.setTable(Tables.transactions, { withdrawal: transfer("Invented withdrawal") });
  });

  const openOtherSide = (description: string) => {
    const item = within(screen.getByRole("link", { name: description }).closest("li")!);
    fireEvent.click(item.getByRole("button", { name: "Other side" }));
    return item;
  };

  it("is not shown when every Transfer has its other side", () => {
    plenifyService.store.delCell(Tables.transactions, "withdrawal", "mark");

    render(<TransfersWithoutSide onChanged={onChanged} />);

    expect(section()).not.toBeInTheDocument();
  });

  it("creates the other side of one, which then leaves the list", () => {
    render(<TransfersWithoutSide onChanged={onChanged} />);
    expect(screen.getByRole("heading", { name: "1 Transfer without another side" })).toBeInTheDocument();

    const item = openOtherSide("Invented withdrawal");
    fireEvent.mouseDown(item.getByRole("combobox", { name: "Account kept by hand" }));
    fireEvent.click(screen.getByRole("option", { name: "Cash" }));
    fireEvent.click(item.getByRole("button", { name: "Create other side" }));

    expect(screen.queryByRole("link", { name: "Invented withdrawal" })).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Other side created in Cash.");
    expect(onChanged).toHaveBeenCalled();
  });

  it("links two of them, and both leave the list", () => {
    plenifyService.store.setRow(
      Tables.transactions,
      "deposit",
      transfer("Invented deposit", { accountId: "cash", transactionType: "INCOME" })
    );
    render(<TransfersWithoutSide onChanged={onChanged} />);

    const item = openOtherSide("Invented withdrawal");
    fireEvent.mouseDown(item.getByRole("combobox", { name: "Transaction on the other side" }));
    fireEvent.click(screen.getByRole("option", { name: /Cash · Invented deposit/ }));
    fireEvent.click(item.getByRole("button", { name: "Link" }));

    expect(screen.getByRole("heading", { name: "0 Transfers without another side" })).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});
