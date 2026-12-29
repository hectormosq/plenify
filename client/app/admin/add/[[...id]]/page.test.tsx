/**
 * @jest-environment-options {"customExportConditions": ["node", "require"]}
 */
import "@testing-library/jest-dom";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { plenifyService } from "@app/services";
import { Tables } from "@app/services/plenify";
import { Transaction, TransactionMark, TransactionType } from "@app/models/transaction";
import { addManualTransaction } from "@app/services/sourceRecords";
import { createMirror } from "@app/services/linkedTransactions";
import { reimburse } from "@app/services/reimbursements";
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

const typePartAmount = (part: number, amount: string) =>
  fireEvent.change(within(screen.getByRole("group", { name: `Part ${part}` })).getByRole("textbox"), {
    target: { value: amount },
  });

describe("a Split in manual entry", () => {
  const submit = () => screen.getByRole("button", { name: "Submit" });
  const startSplit = () => fireEvent.click(screen.getByRole("button", { name: "Split" }));
  const museum = (over: Partial<Transaction> = {}): Transaction => ({
    id: "t1",
    accountId: "main",
    transactionType: TransactionType.EXPENSE,
    date: new Date(2026, 0, 10),
    description: "Museum",
    amount: 100,
    tags: ["c1"],
    ...over,
  });
  const storedParts = [
    { id: "a", amount: 60, categories: ["c1"], excluded: false },
    { id: "b", amount: 40, categories: ["c1"], excluded: true },
  ];

  beforeEach(() => {
    jest.clearAllMocks();
    plenifyService.store.delTables();
    plenifyService.store.setTable(Tables.accounts, { main: account("Main account", "EUR") });
    mockParams.id = ["t1"];
    mockState.currentTransaction = museum();
  });

  it("disables saving until nothing is left to assign, and saves the parts", async () => {
    render(<AdminPage />);
    startSplit();

    expect(screen.queryByText("Categories", { selector: "label[for=tags]" })).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/Left to assign: \D*100[.,]00/);
    typePartAmount(1, "33.33");
    typePartAmount(2, "33.33");
    expect(submit()).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Add part" }));
    typePartAmount(3, "33.34");
    expect(screen.getByRole("status")).toHaveTextContent(/Left to assign: \D*0[.,]00/);
    fireEvent.click(within(screen.getByRole("group", { name: "Part 3" })).getByRole("checkbox", { name: "Excluded" }));
    fireEvent.click(submit());

    await waitFor(() =>
      expect(mockState.updateTransaction).toHaveBeenCalledWith(
        expect.objectContaining({
          split: [
            expect.objectContaining({ amount: 33.33, excluded: false }),
            expect.objectContaining({ amount: 33.33, excluded: false }),
            expect.objectContaining({ amount: 33.34, excluded: true }),
          ],
        })
      )
    );
  });

  it("asks to adjust the parts when the amount of a split one changes", () => {
    mockState.currentTransaction = museum({ split: storedParts });
    render(<AdminPage />);

    fireEvent.change(screen.getAllByPlaceholderText("EUR")[0], { target: { value: "120" } });

    expect(submit()).toBeDisabled();
    typePartAmount(1, "80");
    expect(submit()).toBeEnabled();
  });

  it("undoes the Split, bringing back the Categories of the whole", async () => {
    mockState.currentTransaction = museum({ split: storedParts });
    render(<AdminPage />);

    fireEvent.click(screen.getByRole("button", { name: "Undo split" }));
    fireEvent.click(submit());

    await waitFor(() =>
      expect(mockState.updateTransaction).toHaveBeenCalledWith(expect.objectContaining({ split: [], tags: ["c1"] }))
    );
  });

  it("offers no Split on a marked Transaction, and no mark on a split one", () => {
    mockState.currentTransaction = museum({ mark: TransactionMark.EXCLUDED });
    const { unmount } = render(<AdminPage />);
    expect(screen.getByRole("button", { name: "Split" })).toBeDisabled();
    unmount();

    mockState.currentTransaction = museum({ split: storedParts });
    render(<AdminPage />);
    for (const button of within(screen.getByRole("group", { name: "In totals" })).getAllByRole("button")) {
      expect(button).toBeDisabled();
    }
  });

  it("offers no edit of the amount or type of one with a file record", () => {
    plenifyService.store.setTable(Tables.transactions, { t1: { amount: 100, transactionType: "EXPENSE" } });
    plenifyService.store.setTable(Tables.sourceRecords, { r1: { kind: "file", transaction: "t1" } });

    render(<AdminPage />);

    expect(screen.getByPlaceholderText("EUR")).toBeDisabled();
    expect(screen.getByRole("button", { name: "income" })).toBeDisabled();
    plenifyService.store.delTables();
  });
});

describe("a mirrored Transfer in manual entry", () => {
  const openStored = (id: string) => {
    mockParams.id = [id];
    mockState.currentTransaction = plenifyService.getTransaction(id);
    return render(<AdminPage />);
  };
  let origin = "";
  let mirror = "";

  beforeEach(() => {
    jest.clearAllMocks();
    plenifyService.store.delTables();
    plenifyService.defaultCategoryId = "c_default";
    plenifyService.store.setTable(Tables.accounts, {
      main: account("Main account", "EUR"),
      cash: account("Cash", "EUR"),
    });
    origin = addManualTransaction(plenifyService, {
      accountId: "main",
      date: new Date(2026, 2, 10),
      description: "Invented withdrawal",
      amount: 50,
      transactionType: TransactionType.EXPENSE,
      tags: ["food"],
      mark: TransactionMark.TRANSFER,
    });
    mirror = createMirror(plenifyService, origin, "cash")!;
    mockState.deleteConfirmation = false;
  });

  it("offers no form for the mirror, only its deletion", () => {
    openStored(mirror);

    expect(screen.getByText(/as the other side of/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Invented withdrawal" })).toHaveAttribute("href", `/transaction/${origin}`);
    expect(screen.queryByRole("button", { name: "Submit" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(mockState.deleteTransaction).toHaveBeenCalled();
  });

  it.each([
    ["Delete only this one", false],
    ["Delete both", true],
  ])("asks about the mirror when deleting the origin, and answers %s", (answer, withMirror) => {
    mockState.deleteConfirmation = true;
    openStored(origin);

    expect(screen.getByRole("dialog")).toHaveTextContent("in Cash as the other side of this Transfer");
    fireEvent.click(screen.getByRole("button", { name: answer }));

    expect(mockState.confirmDelete).toHaveBeenCalledWith(origin, withMirror);
  });

  it.each([
    ["Keep it", false],
    ["Delete it too", true],
  ])("asks about the mirror before saving an origin without its mark, and answers %s", async (answer, deleting) => {
    openStored(origin);

    fireEvent.click(screen.getByRole("button", { name: "Counts" }));
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    const keep = await screen.findByRole("button", { name: answer });
    expect(mockState.updateTransaction).not.toHaveBeenCalled();
    fireEvent.click(keep);

    const saved = expect.objectContaining({ id: origin, mark: "" });
    expect(mockState.updateTransaction.mock.calls).toEqual([deleting ? [saved, true] : [saved]]);
  });

  it("saves an origin that stays a Transfer without asking", async () => {
    openStored(origin);

    typeAmount("EUR", "70");
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));

    await waitFor(() => expect(mockState.updateTransaction).toHaveBeenCalled());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("a reimbursed Transaction in manual entry", () => {
  const edit = (id: string) => {
    mockParams.id = [id];
    mockState.currentTransaction = plenifyService.getTransaction(id);
    render(<AdminPage />);
  };
  const option = (group: string, name: string | RegExp) =>
    within(screen.getByRole("group", { name: group })).getByRole("button", { name });

  beforeEach(() => {
    plenifyService.store.delTables();
    plenifyService.defaultCategoryId = "c_default";
    plenifyService.store.setTable(Tables.accounts, { main: account("Main account", "EUR") });
    const add = (description: string, amount: number, transactionType: TransactionType) =>
      addManualTransaction(plenifyService, {
        accountId: "main",
        date: new Date(2026, 0, 10),
        description,
        amount,
        transactionType,
        tags: ["c1"],
      });
    const dinner = add("Dinner", 100, TransactionType.EXPENSE);
    const share = add("Share", 25, TransactionType.INCOME);
    reimburse(plenifyService, { transaction: share, part: "" }, { transaction: dinner, part: "" });
    mockState.deleteConfirmation = false;
  });

  const idOf = (description: string) =>
    plenifyService.store
      .getRowIds(Tables.transactions)
      .find((id) => plenifyService.getTransaction(id)!.description === description)!;

  it("can't change the mark, amount or type of the side excluded whole, and can't split it", () => {
    edit(idOf("Share"));

    expect(screen.getByPlaceholderText("EUR")).toBeDisabled();
    expect(option("In totals", "Excluded")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Split" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "expense" })).toBeDisabled();
    expect(screen.getByText(/Undo the reimbursement to change/)).toBeInTheDocument();
  });

  it("keeps the linked part and the whole Split", () => {
    edit(idOf("Dinner"));

    expect(within(screen.getByRole("group", { name: "Part 2" })).queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Undo split" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "expense" })).toBeDisabled();
  });

  it("says that deleting it undoes the reimbursement first", () => {
    mockState.deleteConfirmation = true;
    edit(idOf("Dinner"));

    expect(screen.getByRole("dialog")).toHaveTextContent("reimbursement is undone first");
  });
});
