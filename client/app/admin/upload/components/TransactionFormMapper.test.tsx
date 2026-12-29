/**
 * @jest-environment-options {"customExportConditions": ["node", "require"]}
 */
import "@testing-library/jest-dom";
import { fireEvent, render, screen, within } from "@testing-library/react";
import TransactionFormMapper from "./TransactionFormMapper";
import { UploadFileConfigFormValues } from "../model/UploadFile";
import { computeDraftKey, loadDraft, saveDraft } from "../model/uploadDraft";
import { TransactionMark, TransactionType } from "@/app/models/transaction";
import * as fileImports from "@/app/services/fileImports";
import * as matcher from "@/app/services/matcher";
import * as coverage from "@/app/services/coverage";
import * as userEdits from "@/app/services/userEdits";
import { moveTransactionsToAccount } from "@/app/services/transactionsNeedingAttention";
import * as matchesToReview from "@/app/services/matchesToReview";
import * as reimbursements from "@/app/services/reimbursements";

const mockPush = jest.fn();
const mockService = {
  addTransaction: jest.fn(),
  updateTransaction: jest.fn(),
  moveTransactionToAccount: jest.fn(),
  deleteTransaction: jest.fn(),
  getTransaction: jest.fn(),
};

jest.mock("@/app/services", () => ({
  get plenifyService() {
    return mockService;
  },
}));

const ownAccounts = [
  { id: "acc-1", name: "Checking", kind: "Current", currency: "EUR", sample: false },
  { id: "acc-2", name: "My Bank", kind: "Current", currency: "EUR", sample: false },
  { id: "acc-usd", name: "Travel", kind: "Current", currency: "USD", sample: false },
];

jest.mock("@/app/services/accounts", () => ({
  accountsToOffer: (_service: unknown, currentAccountId?: string) => {
    const current = ownAccounts.find((account) => account.id === currentAccountId);
    return ownAccounts.filter((account) => !current || account.currency === current.currency);
  },
  accountName: (_service: unknown, accountId: string) =>
    ownAccounts.find((account) => account.id === accountId)?.name ?? "",
}));

jest.mock("@/app/services/reimbursements", () => ({
  lockedPartsOf: () => new Set(),
  removeReimbursementsOf: jest.fn(),
}));

jest.mock("@/app/services/fileImports", () => ({
  rowIdentities: (rows: unknown[]) => rows.map((_, index) => `row-${index}`),
  fileContentHash: () => "file-hash",
  rowsAlreadyUploaded: jest.fn(),
  startImport: jest.fn(),
  importExists: jest.fn(),
  recordFileRow: jest.fn(() => "record-1"),
  skipFileRow: jest.fn(),
  moveImportToAccount: jest.fn(),
  discardImport: jest.fn(),
  discardImportIfEmpty: jest.fn(),
}));

const mockFileImports = jest.mocked(fileImports);
const mockReimbursements = jest.mocked(reimbursements);

jest.mock("@/app/services/matcher", () => ({
  candidatesForFileRow: jest.fn(),
  joinRecord: jest.fn(),
}));

const mockMatcher = jest.mocked(matcher);

jest.mock("@/app/services/matchesToReview", () => ({
  markPossibleMatch: jest.fn(),
  clearPossibleMatch: jest.fn(),
}));

jest.mock("@/app/services/parts", () => ({
  partsByTransaction: () => ({}),
}));

jest.mock("@/app/services/coverage", () => ({
  flagPossibleGapOrDuplicate: jest.fn(),
}));

const mockCoverage = jest.mocked(coverage);

const mockMatchesToReview = jest.mocked(matchesToReview);

jest.mock("@/app/services/userEdits", () => ({
  editTransactionByUser: jest.fn(),
}));

const mockUserEdits = jest.mocked(userEdits);

jest.mock("@/app/services/transactionsNeedingAttention", () => ({
  moveTransactionsToAccount: jest.fn((_service: unknown, transactionIds: string[]) => transactionIds.length),
}));

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
}));

jest.mock("@/app/hooks/usePlenifyState", () => ({
  usePlenifyState: () => ({ categories: {} }),
}));

jest.mock("@/app/components/categories/CategorySelector", () => ({
  __esModule: true,
  default: ({ value, onChange }: { value: string[]; onChange: (tags: string[]) => void }) => (
    <button onClick={() => onChange([...value, "cat-added"])}>add category</button>
  ),
}));

jest.mock("./ReviewQueueSidebar", () => ({
  __esModule: true,
  default: ({ rows, onSelect }: { rows: { index: number }[]; onSelect: (index: number) => void }) => (
    <div>
      {rows.map((row) => (
        <button key={row.index} onClick={() => onSelect(row.index)}>
          jump to {row.index}
        </button>
      ))}
    </div>
  ),
}));

const fileRows = [
  ["Date", "Description", "Amount"],
  ["01/09/2026", "Shop A", "-10"],
  ["02/09/2026", "Shop B", "-20"],
  ["03/09/2026", "Salary", "300"],
];

const formValues: UploadFileConfigFormValues = {
  date: { fromIndex: 0 },
  dateFormat: "DDMMYYYY",
  description: { fromIndex: 1 },
  amount: { fromIndex: 2 },
  accountId: "acc-1",
  selectedRow: 1,
  calculatedTransactionType: true,
};

const fileSignature = { label: "Unlabeled import" };
const draftKey = computeDraftKey(fileSignature, fileRows);

const existingMatch = {
  id: "existing-1",
  accountId: "acc-1",
  transactionType: TransactionType.EXPENSE,
  date: new Date(2026, 8, 1),
  description: "Existing shop entry",
  notes: "old note",
  amount: 10,
  tags: ["cat-existing"],
  typedByHand: true,
};

function renderMapper(values: UploadFileConfigFormValues = formValues) {
  return render(
    <TransactionFormMapper
      fileRows={fileRows}
      formValues={values}
      maxLength={3}
      fileName="statement.csv"
      fileSignature={fileSignature}
    />
  );
}

function click(name: string | RegExp) {
  fireEvent.click(screen.getByRole("button", { name }));
}

function withMatches() {
  mockMatcher.candidatesForFileRow.mockReturnValue([existingMatch]);
}

describe("TransactionFormMapper", () => {
  beforeEach(() => {
    window.localStorage.clear();
    jest.clearAllMocks();
    let created = 0;
    mockMatcher.candidatesForFileRow.mockReturnValue([]);
    mockFileImports.recordFileRow.mockReturnValue("record-1");
    mockService.moveTransactionToAccount.mockReturnValue(true);
    mockFileImports.rowsAlreadyUploaded.mockReturnValue(new Set());
    mockFileImports.startImport.mockReturnValue("import-1");
    mockFileImports.importExists.mockReturnValue(true);
    mockService.addTransaction.mockImplementation(() => {
      created += 1;
      return { [`new-${created}`]: {} };
    });
  });

  it("saves a new transaction and advances to the next row", () => {
    renderMapper();
    screen.getByText(/Row 1 of 3/);

    fireEvent.change(screen.getByPlaceholderText("Add notes..."), {
      target: { value: "my note" },
    });
    click("add category");
    click("Save & Next");

    expect(mockService.addTransaction).toHaveBeenCalledTimes(1);
    expect(mockService.addTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        description: "Shop A",
        amount: 10,
        transactionType: TransactionType.EXPENSE,
        notes: "my note",
        tags: ["cat-added"],
      })
    );
    screen.getByText(/Row 2 of 3/);

    const draft = loadDraft(draftKey);
    expect(draft?.currentIndex).toBe(1);
    expect(draft?.rowStates[0]).toEqual({
      skip: false,
      tags: ["cat-added"],
      notes: "my note",
      transactionId: "new-1",
      linked: false,
    });
  });

  it("updates in place when a saved row is edited after Previous", () => {
    renderMapper();
    click("Save & Next");
    click("Previous");
    screen.getByText(/Row 1 of 3/);

    fireEvent.change(screen.getByPlaceholderText("Add notes..."), {
      target: { value: "edited" },
    });
    click("Save & Next");

    expect(mockService.addTransaction).toHaveBeenCalledTimes(1);
    expect(mockService.updateTransaction).toHaveBeenCalledWith(
      expect.objectContaining({ id: "new-1", notes: "edited", description: "Shop A" })
    );
  });

  it("deletes the created transaction when a saved row is skipped", () => {
    renderMapper();
    click("Save & Next");
    click("Previous");

    click("Remove & skip");

    expect(mockService.deleteTransaction).toHaveBeenCalledWith("new-1");
    const state = loadDraft(draftKey)?.rowStates[0];
    expect(state?.skip).toBe(true);
    expect(state?.transactionId).toBeUndefined();
    screen.getByText(/Row 2 of 3/);
  });

  it("undoes the reimbursement of a skipped row before remembering its mark", () => {
    renderMapper();
    click("Save & Next");
    click("Previous");
    mockService.getTransaction.mockReturnValue({ mark: TransactionMark.EXCLUDED });
    mockReimbursements.removeReimbursementsOf.mockImplementationOnce(() => mockService.getTransaction.mockReturnValue({}));

    click("Remove & skip");
    click("Previous");
    click("Save & Next");

    expect(mockReimbursements.removeReimbursementsOf).toHaveBeenCalledWith(mockService, new Set(["new-1"]), expect.any(Number));
    expect(mockService.addTransaction.mock.calls[1][0]).not.toHaveProperty("mark");
  });

  it("saves a skipped row when it is reopened and saved", () => {
    renderMapper();
    click("Skip");
    expect(mockService.addTransaction).not.toHaveBeenCalled();

    click("Previous");
    screen.getByText("Skipped");
    click("Save & Next");

    expect(mockService.addTransaction).toHaveBeenCalledTimes(1);
    expect(loadDraft(draftKey)?.rowStates[0]).toEqual(
      expect.objectContaining({ skip: false, transactionId: "new-1" })
    );
  });

  it("saves nothing when a row with possible matches is skipped", () => {
    withMatches();
    renderMapper();

    click("Skip");

    expect(mockService.addTransaction).not.toHaveBeenCalled();
    expect(mockService.updateTransaction).not.toHaveBeenCalled();
    expect(mockService.deleteTransaction).not.toHaveBeenCalled();
    expect(loadDraft(draftKey)?.rowStates[0]?.skip).toBe(true);
  });

  it("saves a row with possible matches as its own transaction marked Possible match, without asking", () => {
    withMatches();
    renderMapper();

    expect(screen.queryByText(/Possible Matches/)).toBeNull();
    expect(screen.queryByRole("button", { name: "This is the same transaction" })).toBeNull();
    screen.getByText(/marked Possible match/);
    click("Save & Next");

    expect(mockService.addTransaction).toHaveBeenCalledWith(expect.objectContaining({ description: "Shop A" }));
    expect(mockFileImports.recordFileRow).toHaveBeenCalledWith(mockService, "import-1", "row-0", expect.anything(), "new-1");
    expect(mockMatchesToReview.markPossibleMatch).toHaveBeenCalledWith(mockService, "new-1");
    expect(mockMatcher.joinRecord).not.toHaveBeenCalled();
  });

  it("doesn't mark a row without candidates", () => {
    renderMapper();

    click("Save & Next");

    expect(mockMatchesToReview.markPossibleMatch).not.toHaveBeenCalled();
  });

  it("clears the Possible match of a saved row whose candidates are gone when it is saved again", () => {
    withMatches();
    renderMapper();
    click("Save & Next");
    mockMatcher.candidatesForFileRow.mockReturnValue([]);
    click("Previous");

    click("Save & Next");

    expect(mockMatchesToReview.clearPossibleMatch).toHaveBeenCalledWith(mockService, "new-1");
  });

  it("checks a saved row against the periods other Sources cover", () => {
    renderMapper();

    click("Save & Next");

    expect(mockCoverage.flagPossibleGapOrDuplicate).toHaveBeenCalledWith(mockService, "new-1");
  });

  it("records in the Import how many of the file's rows were already seen", () => {
    mockFileImports.rowsAlreadyUploaded.mockReturnValue(new Set([0, 1]));
    renderMapper();

    click("Save & Next");

    expect(mockFileImports.startImport).toHaveBeenCalledWith(
      mockService,
      expect.objectContaining({ alreadySeenCount: 2 })
    );
  });

  it("looks for candidates in the Account of the upload, for the row's own record", () => {
    renderMapper();

    expect(mockMatcher.candidatesForFileRow).toHaveBeenCalledWith(
      mockService,
      "acc-1",
      expect.objectContaining({ description: "Shop A", amount: -10 }),
      "row-0"
    );
  });

  it("joins the only candidate on its own when it wasn't typed by hand, as automatic", () => {
    mockMatcher.candidatesForFileRow.mockReturnValue([{ ...existingMatch, typedByHand: false }]);
    renderMapper();

    screen.getByText(/Joins "Existing shop entry" on its own/);
    click("Save & Next");

    expect(mockService.addTransaction).not.toHaveBeenCalled();
    expect(mockMatchesToReview.markPossibleMatch).not.toHaveBeenCalled();
    expect(mockMatcher.joinRecord).toHaveBeenCalledWith(mockService, "record-1", "existing-1", {
      automatic: true,
      candidates: ["existing-1"],
      secondsToDecide: 0,
    });
    expect(mockUserEdits.editTransactionByUser).toHaveBeenCalledWith(mockService, {
      id: "existing-1",
      tags: ["cat-existing"],
      notes: "old note",
    });
    expect(loadDraft(draftKey)?.rowStates[0]).toEqual(
      expect.objectContaining({ transactionId: "existing-1", linked: true, skip: false })
    );
  });

  it("leaves a transaction joined on its own untouched when the row is skipped", () => {
    mockMatcher.candidatesForFileRow.mockReturnValue([{ ...existingMatch, typedByHand: false }]);
    renderMapper();

    click("Skip");

    expect(mockService.addTransaction).not.toHaveBeenCalled();
    expect(mockService.updateTransaction).not.toHaveBeenCalled();
    expect(mockService.deleteTransaction).not.toHaveBeenCalled();
    expect(mockMatcher.joinRecord).not.toHaveBeenCalled();
  });

  function chooseAccount(accountId: string) {
    fireEvent.change(screen.getByLabelText("Account"), { target: { value: accountId } });
  }

  const offeredAccounts = () =>
    Array.from((screen.getByLabelText("Account") as HTMLSelectElement).options, (option) => option.text);

  it("offers only Accounts in the currency of the upload's Account", () => {
    renderMapper();
    expect(offeredAccounts()).toEqual(["Checking", "My Bank"]);
  });

  it("offers every Account to a draft started without one, then only those in the chosen one's currency", () => {
    renderMapper({ ...formValues, accountId: undefined });
    expect(offeredAccounts()).toEqual(["Choose an Account", "Checking", "My Bank", "Travel"]);

    chooseAccount("acc-usd");
    expect(offeredAccounts()).toEqual(["Travel"]);
  });

  it("moves transactions already saved to the chosen Account, changing only the Account", () => {
    renderMapper();
    click("Save & Next");

    chooseAccount("acc-2");

    expect(mockService.moveTransactionToAccount).toHaveBeenCalledTimes(1);
    expect(mockService.moveTransactionToAccount).toHaveBeenCalledWith("new-1", "acc-2");
    expect(mockService.updateTransaction).not.toHaveBeenCalled();
    screen.getByText("Moved 1 already-saved transaction to the chosen Account");
    expect(loadDraft(draftKey)?.formValues.accountId).toBe("acc-2");
  });

  it("moves a linked transaction to the chosen Account as an edit by the user", () => {
    mockMatcher.candidatesForFileRow.mockReturnValue([{ ...existingMatch, typedByHand: false }]);
    renderMapper();
    click("Save & Next");
    mockService.updateTransaction.mockClear();

    chooseAccount("acc-2");

    expect(moveTransactionsToAccount).toHaveBeenLastCalledWith(mockService, ["existing-1"], "acc-2");
    expect(mockService.moveTransactionToAccount).not.toHaveBeenCalled();
    expect(mockService.updateTransaction).not.toHaveBeenCalled();
  });

  it("shows the error and keeps the previous Account when moving saved transactions fails", () => {
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
    renderMapper();
    click("Save & Next");
    mockService.moveTransactionToAccount.mockImplementationOnce(() => {
      throw new Error("store unavailable");
    });

    chooseAccount("acc-2");
    screen.getByText("Could not move saved transactions to that Account: store unavailable");
    expect((screen.getByLabelText("Account") as HTMLSelectElement).value).toBe("acc-1");

    chooseAccount("acc-2");
    expect(mockService.moveTransactionToAccount).toHaveBeenCalledTimes(2);
    expect(loadDraft(draftKey)?.formValues.accountId).toBe("acc-2");
    consoleError.mockRestore();
  });

  it("keeps unsaved notes and categories while the Account is changed", () => {
    renderMapper();
    fireEvent.change(screen.getByPlaceholderText("Add notes..."), {
      target: { value: "unsaved note" },
    });
    click("add category");

    chooseAccount("acc-2");

    expect(
      (screen.getByPlaceholderText("Add notes...") as HTMLInputElement).value
    ).toBe("unsaved note");
    click("Save & Next");
    expect(mockService.addTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        accountId: "acc-2",
        notes: "unsaved note",
        tags: ["cat-added"],
      })
    );
  });

  it("asks for an Account before saving a draft started without one", () => {
    renderMapper({ ...formValues, accountId: undefined });

    click("Save & Next");
    expect(mockService.addTransaction).not.toHaveBeenCalled();
    screen.getByText("Choose the Account for this import before saving");

    chooseAccount("acc-1");
    click("Save & Next");
    expect(mockService.addTransaction).toHaveBeenCalledWith(expect.objectContaining({ accountId: "acc-1" }));
  });

  it("never saves a row whose date doesn't fit the chosen Date format, and can still skip it", () => {
    renderMapper({ ...formValues, dateFormat: "YYYYMMDD" });

    click("Save & Next");
    expect(mockService.addTransaction).not.toHaveBeenCalled();
    screen.getByText(/date doesn't match the chosen Date format/);

    click("Skip");
    screen.getByText(/Row 2 of 3/);
  });

  it("resumes a saved draft at its row with its decisions", () => {
    saveDraft({
      draftKey,
      label: fileSignature.label,
      createdAt: 1,
      fileName: "statement.csv",
      rows: fileRows,
      maxLength: 3,
      formValues,
      currentIndex: 1,
      rowStates: {
        0: { skip: false, tags: ["cat-a"], notes: "kept", transactionId: "saved-1", linked: false },
      },
    });
    renderMapper();
    screen.getByText(/Row 2 of 3/);

    click("Previous");
    expect(
      (screen.getByPlaceholderText("Add notes...") as HTMLInputElement).value
    ).toBe("kept");
    click("Save & Next");

    expect(mockService.updateTransaction).toHaveBeenCalledWith(
      expect.objectContaining({ id: "saved-1", tags: ["cat-a"], notes: "kept" })
    );
    expect(mockService.addTransaction).not.toHaveBeenCalled();
  });

  it("jumps to a row picked in the sidebar", () => {
    renderMapper();
    click("jump to 2");
    screen.getByText(/Row 3 of 3/);
  });

  it("offers to finish after the last row when nothing is pending", () => {
    renderMapper();
    click("Save & Next");
    click("Save & Next");
    click("Save & Next");

    screen.getByText("All 3 transactions are reviewed.");
    expect(mockService.addTransaction).toHaveBeenCalledTimes(3);
    expect(loadDraft(draftKey)).not.toBeNull();
    expect(mockPush).not.toHaveBeenCalled();

    click("Finish");
    expect(loadDraft(draftKey)).toBeNull();
    expect(mockPush).toHaveBeenCalledWith("/overview");
  });

  it("goes to the first pending row instead of finishing when rows were jumped over", () => {
    renderMapper();
    click("jump to 2");
    click("Save & Next");

    screen.getByText(/Row 1 of 3/);
    screen.getByText("2 transactions still pending");
    screen.getByText(/1 of 3 reviewed/);
    expect(loadDraft(draftKey)?.currentIndex).toBe(0);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("warns about pending rows before finishing from the menu", () => {
    renderMapper();
    click("Save & Next");
    click("Import actions");
    fireEvent.click(screen.getByRole("menuitem", { name: "Finish import" }));

    screen.getByText(
      "2 transactions of 3 have not been reviewed. If you finish now, they will not be imported."
    );
    click("Finish");

    expect(loadDraft(draftKey)).toBeNull();
    expect(mockPush).toHaveBeenCalledWith("/overview");
  });

  it("can leave with pending rows and keep the draft for later", () => {
    renderMapper();
    click("Save & Next");
    click("Import actions");
    fireEvent.click(screen.getByRole("menuitem", { name: "Finish import" }));
    click("Leave and resume later");

    expect(loadDraft(draftKey)?.currentIndex).toBe(1);
    expect(mockPush).toHaveBeenCalledWith("/overview");
  });

  it("mentions unsaved edits on the open row in the finish dialog", () => {
    renderMapper();
    fireEvent.change(screen.getByPlaceholderText("Add notes..."), {
      target: { value: "not saved" },
    });
    click("Import actions");
    fireEvent.click(screen.getByRole("menuitem", { name: "Finish import" }));

    screen.getByText("The open transaction has changes that are not saved yet.");
  });

  it("discard clears the draft and keeps saved transactions by default", () => {
    renderMapper();
    click("Save & Next");
    click("Import actions");
    fireEvent.click(screen.getByRole("menuitem", { name: "Discard import…" }));
    click("Discard");

    expect(loadDraft(draftKey)).toBeNull();
    expect(mockService.deleteTransaction).not.toHaveBeenCalled();
    expect(mockPush).toHaveBeenCalledWith("/overview");
  });

  it("discard can also remove what the import created, but never linked transactions", () => {
    mockMatcher.candidatesForFileRow.mockImplementation((_service, _accountId, row) =>
      row.description === "Shop A" ? [{ ...existingMatch, typedByHand: false }] : []
    );
    renderMapper();
    click("Save & Next");
    click("Save & Next");

    click("Import actions");
    fireEvent.click(screen.getByRole("menuitem", { name: "Discard import…" }));
    fireEvent.click(
      screen.getByRole("checkbox", { name: "Also remove the 1 transaction this import created" })
    );
    click("Discard");

    expect(mockService.deleteTransaction).toHaveBeenCalledTimes(1);
    expect(mockService.deleteTransaction).toHaveBeenCalledWith("new-1");
    expect(loadDraft(draftKey)).toBeNull();
  });

  it("warns once when progress cannot be stored, and still saves transactions", () => {
    const setItem = jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    renderMapper();
    screen.getByText(/Progress could not be saved in this browser/);

    click("Save & Next");
    setItem.mockRestore();

    expect(mockService.addTransaction).toHaveBeenCalledTimes(1);
    screen.getByText(/Row 2 of 3/);
    expect(loadDraft(draftKey)).toBeNull();
  });

  it("stays on the row and reports when saving fails", () => {
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
    mockService.addTransaction.mockImplementation(() => {
      throw new Error("boom");
    });
    renderMapper();
    click("Save & Next");

    screen.getByText(/Row 1 of 3/);
    screen.getByText("Could not save this transaction: boom");
    expect(loadDraft(draftKey)?.rowStates[0]).toBeUndefined();
    consoleError.mockRestore();
  });

  it("records each saved row in one Import of the file, started on the first save", () => {
    renderMapper();
    expect(mockFileImports.startImport).not.toHaveBeenCalled();

    click("Save & Next");
    click("Save & Next");

    expect(mockFileImports.startImport).toHaveBeenCalledTimes(1);
    expect(mockFileImports.startImport).toHaveBeenCalledWith(
      mockService,
      expect.objectContaining({ accountId: "acc-1", fileName: "statement.csv", fileHash: "file-hash" })
    );
    expect(mockFileImports.recordFileRow).toHaveBeenCalledWith(
      mockService,
      "import-1",
      "row-0",
      expect.objectContaining({ amount: -10, description: "Shop A" }),
      "new-1"
    );
    expect(mockFileImports.recordFileRow).toHaveBeenCalledWith(
      mockService,
      "import-1",
      "row-1",
      expect.objectContaining({ amount: -20, description: "Shop B" }),
      "new-2"
    );
    expect(loadDraft(draftKey)?.importId).toBe("import-1");
  });

  it("keeps the row's record Dismissed when a saved row is skipped", () => {
    renderMapper();
    click("Save & Next");
    click("Previous");

    click("Remove & skip");

    expect(mockFileImports.skipFileRow).toHaveBeenCalledWith(
      mockService,
      "import-1",
      "row-0",
      expect.objectContaining({ amount: -10, description: "Shop A" })
    );
  });

  it("starts the Import to keep a row Dismissed when it is skipped before anything is saved", () => {
    renderMapper();

    click("Skip");

    expect(mockFileImports.startImport).toHaveBeenCalledTimes(1);
    expect(mockFileImports.skipFileRow).toHaveBeenCalledWith(
      mockService,
      "import-1",
      "row-0",
      expect.objectContaining({ description: "Shop A" })
    );
  });

  it("keeps no Dismissed record for a row already uploaded before", () => {
    mockFileImports.rowsAlreadyUploaded.mockReturnValue(new Set([1]));
    renderMapper();
    click("jump to 1");

    click("Skip");

    expect(mockFileImports.skipFileRow).not.toHaveBeenCalled();
  });

  it("opens on the first row not uploaded before and passes over those that were", () => {
    mockFileImports.rowsAlreadyUploaded.mockReturnValue(new Set([0, 2]));
    renderMapper();
    screen.getByText(/Row 2 of 3/);

    click("Save & Next");

    expect(mockService.addTransaction).toHaveBeenCalledTimes(1);
    expect(mockService.addTransaction).toHaveBeenCalledWith(expect.objectContaining({ description: "Shop B" }));
    screen.getByText("Finish import?");
  });

  it("never saves a row that was already uploaded", () => {
    mockFileImports.rowsAlreadyUploaded.mockReturnValue(new Set([1]));
    renderMapper();
    click("jump to 1");
    screen.getByText(/already uploaded into this Account, so it isn't saved again/);

    expect(screen.getByRole("button", { name: "Save & Next" }).hasAttribute("disabled")).toBe(true);
    click("Skip");

    expect(mockService.addTransaction).not.toHaveBeenCalled();
    screen.getByText(/Row 3 of 3/);
  });

  it("says nothing new when every row was already uploaded", () => {
    mockFileImports.rowsAlreadyUploaded.mockReturnValue(new Set([0, 1, 2]));
    renderMapper();

    screen.getByText("Nothing new: every row in this file was already uploaded into this Account.");
    screen.getByText(/3 of 3 reviewed/);
    expect(screen.queryByRole("button", { name: "Save & Next" })).toBeNull();

    click("Finish import");

    screen.getByText("Finish import?");
  });

  it("moves the Import along when the Account is changed", () => {
    renderMapper();
    click("Save & Next");

    fireEvent.change(screen.getByLabelText("Account"), { target: { value: "acc-2" } });

    expect(mockFileImports.moveImportToAccount).toHaveBeenCalledWith(mockService, "import-1", "acc-2", 0);
  });

  it("removes the Import with its records when the import is discarded with what it created", () => {
    renderMapper();
    click("Save & Next");
    click("Import actions");
    fireEvent.click(screen.getByRole("menuitem", { name: "Discard import…" }));
    fireEvent.click(
      screen.getByRole("checkbox", { name: "Also remove the 1 transaction this import created" })
    );
    click("Discard");

    expect(mockFileImports.discardImport).toHaveBeenCalledWith(mockService, "import-1");
  });
});

describe("the mark while reviewing an upload", () => {
  const pressed = () =>
    within(screen.getByRole("group", { name: "In totals" })).getByRole("button", { pressed: true });

  beforeEach(() => {
    window.localStorage.clear();
    jest.clearAllMocks();
    mockMatcher.candidatesForFileRow.mockReturnValue([]);
    mockFileImports.rowsAlreadyUploaded.mockReturnValue(new Set());
    mockFileImports.startImport.mockReturnValue("import-1");
    mockFileImports.importExists.mockReturnValue(true);
    mockService.addTransaction.mockReturnValue({ "new-1": {} });
    mockService.getTransaction.mockReturnValue(undefined);
  });

  it("saves a row with the mark chosen for it", () => {
    renderMapper();
    expect(pressed()).toHaveTextContent("Counts");

    click("Excluded");
    expect(pressed()).toHaveTextContent("Excluded");
    click("Save & Next");

    expect(mockService.addTransaction).toHaveBeenCalledWith(
      expect.objectContaining({ mark: TransactionMark.EXCLUDED })
    );
    expect(pressed()).toHaveTextContent("Counts");
  });

  it("adds no mark to a row left counting", () => {
    renderMapper();

    click("Save & Next");

    expect(mockService.addTransaction.mock.calls[0][0]).not.toHaveProperty("mark");
    expect(mockUserEdits.editTransactionByUser).not.toHaveBeenCalled();
  });

  it("shows the mark of a saved row and changes it as a user edit", () => {
    renderMapper();
    click("Transfer");
    click("Save & Next");
    mockService.getTransaction.mockReturnValue({ ...existingMatch, id: "new-1", mark: TransactionMark.TRANSFER });
    click("Previous");
    expect(pressed()).toHaveTextContent("Transfer");

    click("Counts");
    click("Save & Next");

    expect(mockUserEdits.editTransactionByUser).toHaveBeenCalledWith(mockService, { id: "new-1", mark: "" });
    expect(mockService.updateTransaction.mock.calls[0][0]).not.toHaveProperty("mark");
  });

  it("keeps the mark of a saved row that is removed and saved again", () => {
    renderMapper();
    click("Transfer");
    click("Save & Next");
    mockService.getTransaction.mockReturnValue({ ...existingMatch, id: "new-1", mark: TransactionMark.TRANSFER });
    click("Previous");

    click("Remove & skip");
    mockService.getTransaction.mockReturnValue(undefined);
    click("Previous");
    expect(pressed()).toHaveTextContent("Transfer");
    click("Save & Next");

    expect(mockService.addTransaction).toHaveBeenLastCalledWith(
      expect.objectContaining({ mark: TransactionMark.TRANSFER })
    );
  });

  it("leaves the mark of the Transaction a row joins as it is", () => {
    const marked = { ...existingMatch, typedByHand: false, mark: TransactionMark.EXCLUDED };
    mockMatcher.candidatesForFileRow.mockReturnValue([marked]);
    mockService.getTransaction.mockReturnValue(marked);
    renderMapper();
    expect(pressed()).toHaveTextContent("Excluded");

    click("Save & Next");

    expect(mockUserEdits.editTransactionByUser).toHaveBeenCalledWith(
      mockService,
      expect.objectContaining({ id: "existing-1", mark: undefined })
    );
  });
});

describe("a Split while reviewing an upload", () => {
  const typePartAmount = (part: number, amount: string) =>
    fireEvent.change(within(screen.getByRole("group", { name: `Part ${part}` })).getByRole("textbox"), {
      target: { value: amount },
    });
  const save = () => screen.getByRole("button", { name: "Save & Next" });
  const splitOf = (first: string, second: string) => {
    click("Split");
    typePartAmount(1, first);
    typePartAmount(2, second);
  };

  beforeEach(() => {
    window.localStorage.clear();
    jest.clearAllMocks();
    mockMatcher.candidatesForFileRow.mockReturnValue([]);
    mockFileImports.rowsAlreadyUploaded.mockReturnValue(new Set());
    mockFileImports.startImport.mockReturnValue("import-1");
    mockFileImports.importExists.mockReturnValue(true);
    mockService.addTransaction.mockReturnValue({ "new-1": {} });
    mockService.getTransaction.mockReset();
  });

  it("saves the parts without asking for a Category of the whole, once nothing is left", () => {
    renderMapper();
    splitOf("6", "3");

    screen.getByText("Chosen on each part");
    expect(screen.getAllByRole("button", { name: "add category" })).toHaveLength(2);
    expect(save()).toBeDisabled();
    typePartAmount(2, "4");
    click("Save & Next");

    expect(mockService.addTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        tags: [],
        split: [expect.objectContaining({ amount: 6 }), expect.objectContaining({ amount: 4 })],
      })
    );
    expect(loadDraft(draftKey)?.rowStates[0]?.split).toBeUndefined();
  });

  it("shows the stored Split when a saved row is reopened after leaving the review", () => {
    mockService.getTransaction.mockReturnValue({
      split: [
        { id: "a", amount: 6, categories: [], excluded: false },
        { id: "b", amount: 4, categories: [], excluded: true },
      ],
    });
    const first = renderMapper();
    click("Save & Next");
    first.unmount();
    renderMapper();

    click("Previous");

    expect(within(screen.getByRole("group", { name: "Part 2" })).getByRole("textbox")).toHaveValue("EUR 4.00");
  });

  it("keeps the Split of a skipped row through leaving and resuming", () => {
    const first = renderMapper();
    splitOf("6", "4");
    click("Skip");
    first.unmount();
    renderMapper();

    click("Previous");

    expect(within(screen.getByRole("group", { name: "Part 1" })).getByRole("textbox")).toHaveValue("EUR 6.00");
  });

  it("does not carry the parts of a joined Transaction to a row that is skipped instead", () => {
    const joined = {
      ...existingMatch,
      typedByHand: false,
      split: [
        { id: "a", amount: 6, categories: [], excluded: false },
        { id: "b", amount: 4, categories: [], excluded: false },
      ],
    };
    mockMatcher.candidatesForFileRow.mockReturnValue([joined]);
    mockService.getTransaction.mockReturnValue(joined);
    renderMapper();
    typePartAmount(1, "7");
    typePartAmount(2, "3");

    click("Skip");
    mockMatcher.candidatesForFileRow.mockReturnValue([]);
    mockService.getTransaction.mockReturnValue(undefined);
    click("Previous");
    click("Save & Next");

    expect(mockService.addTransaction.mock.calls[0][0]).not.toHaveProperty("split");
  });

  it("opens a draft saved before there were Splits", () => {
    saveDraft({
      draftKey,
      label: "Unlabeled import",
      createdAt: 1,
      fileName: "statement.csv",
      rows: fileRows,
      maxLength: 3,
      formValues,
      currentIndex: 1,
      rowStates: { 0: { skip: true, tags: [], notes: "" } },
    });

    renderMapper();

    screen.getByText(/Row 2 of 3/);
    expect(screen.getByRole("button", { name: "Split" })).toBeEnabled();
  });
});
