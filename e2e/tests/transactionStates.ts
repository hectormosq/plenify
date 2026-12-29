import { expect, Page } from "@playwright/test";
import {
  BANK_SOURCE,
  restoreInventedDataToPair,
  restoreInventedDataToRepay,
  restoreInventedDataWithCash,
} from "./inventedData.js";
import { deleteTransactionsNeedingAttention } from "./summaryStates.js";

interface State {
  name: string;
  open: (page: Page) => Promise<void>;
}

async function visit(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}

const needingAttention = (page: Page) => page.getByRole("region", { name: "Transactions needing attention" });

async function openList(page: Page) {
  await visit(page, "/transaction-list");
  await expect(needingAttention(page)).toBeVisible();
}

async function openAdd(page: Page) {
  await visit(page, "/admin/add");
  await expect(page.getByRole("heading", { name: "Add New Transaction" })).toBeVisible();
}

async function openEdit(page: Page) {
  await visit(page, "/admin/add/rent");
  await expect(page.getByRole("heading", { name: "Edit Transaction" })).toBeVisible();
}

async function openTransferEdit(page: Page) {
  await visit(page, "/admin/add/savings");
  await expect(page.getByRole("heading", { name: "Edit Transaction" })).toBeVisible();
}

export const fillPart = (page: Page, part: number, amount: string) =>
  page.getByRole("group", { name: `Part ${part}` }).getByRole("textbox").fill(amount);

export const excludePart = (page: Page, part: number) =>
  page.getByRole("group", { name: `Part ${part}` }).getByRole("checkbox", { name: "Excluded" }).check();

export async function categorizePart(page: Page, part: number, category: string) {
  await page.getByRole("group", { name: `Part ${part}` }).getByTestId("TagIcon").click();
  await page.getByRole("option", { name: category }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("option", { name: category })).toBeHidden();
}

async function startSplit(page: Page) {
  await visit(page, "/transaction/rent");
  await page.getByRole("button", { name: "Split", exact: true }).click();
}

const otherSide = (page: Page) => page.getByRole("region", { name: "Other side" });

export async function createOtherSide(page: Page) {
  await otherSide(page).getByRole("combobox", { name: "Account kept by hand" }).click();
  await page.getByRole("option", { name: "Invented cash" }).click();
  await page.getByRole("button", { name: "Create other side" }).click();
  await expect(page.getByRole("status")).toHaveText("Other side created in Invented cash.");
}

const reimbursements = (page: Page) => page.getByRole("region", { name: "Reimbursements" });

export async function searchExpenseToRepay(page: Page) {
  await visit(page, "/transaction/share");
  await reimbursements(page).getByRole("button", { name: "This repays…" }).click();
  await reimbursements(page).getByRole("textbox", { name: /Find the expense/ }).fill("shared");
  await expect(reimbursements(page).getByRole("button", { name: /^Invented shared/ })).toHaveCount(2);
}

export async function repayTheDinner(page: Page) {
  await reimbursements(page).getByRole("button", { name: /^Invented shared dinner/ }).click();
  await expect(page.getByRole("status")).toContainText("Linked");
}

export const possibleTransfer = (page: Page) => page.getByRole("region", { name: "Possible Transfer", exact: true });

export const openCategoryOptions = (page: Page) => page.getByTestId("TagIcon").click();

export const TRANSACTION_STATES: State[] = [
  { name: "list", open: openList },
  {
    name: "list with a focused search",
    open: async (page) => {
      await openList(page);
      await page.getByLabel("Search descriptions").first().fill("invented");
    },
  },
  {
    name: "needing attention with a selection and a stored record",
    open: async (page) => {
      await openList(page);
      await needingAttention(page).getByRole("checkbox", { name: "Select Invented undated" }).check();
      await needingAttention(page).getByRole("button", { name: "Stored record" }).first().click();
      await needingAttention(page).getByRole("textbox", { name: "Date" }).fill("2026-01-15");
    },
  },
  {
    name: "needing attention filter options",
    open: async (page) => {
      await openList(page);
      await needingAttention(page).getByRole("combobox", { name: "Problem" }).click();
      await expect(page.getByRole("listbox")).toBeVisible();
    },
  },
  {
    name: "delete selected dialog",
    open: async (page) => {
      await openList(page);
      await needingAttention(page).getByRole("checkbox", { name: /^Select all/ }).check();
      await needingAttention(page).getByRole("button", { name: "Delete" }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
    },
  },
  {
    name: "Transaction page with its stored record",
    open: async (page) => {
      await visit(page, "/transaction/rent");
      await expect(page.getByRole("heading", { name: "Invented rent" })).toBeVisible();
      await page.getByText("Stored record", { exact: true }).click();
      await expect(page.getByRole("button", { name: "Copy as JSON" })).toBeVisible();
    },
  },
  {
    name: "Transaction page with a Source record",
    open: async (page) => {
      await visit(page, "/transaction/waiting");
      await expect(page.getByText("From the bank")).toBeVisible();
    },
  },
  {
    name: "Transaction page without a date",
    open: async (page) => {
      await visit(page, "/transaction/noDate");
      await expect(page.getByText("No valid date")).toBeVisible();
    },
  },
  {
    name: "Transaction page of an Excluded transaction",
    open: async (page) => {
      await visit(page, "/transaction/cardPayment");
      await expect(page.getByRole("button", { name: "Excluded" })).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByRole("region", { name: "History" }).getByRole("listitem")).toHaveCount(1);
    },
  },
  {
    name: "edit a Transfer",
    open: async (page) => {
      await visit(page, "/admin/add/savings");
      await expect(page.getByRole("button", { name: "Transfer" })).toHaveAttribute("aria-pressed", "true");
    },
  },
  {
    name: "matches to review",
    open: async (page) => {
      await visit(page, "/transaction-list?filter=matches-to-review");
      await expect(page.getByRole("region", { name: "Kept as different movements" })).toBeVisible();
    },
  },
  {
    name: "one match decision above the list",
    open: async (page) => {
      await visit(page, "/transaction-list?match=rent");
      await expect(page.getByRole("region", { name: "Match decision: Invented rent" })).toBeVisible();
    },
  },
  {
    name: "skipped records",
    open: async (page) => {
      await visit(page, `/sources/skipped?source=${BANK_SOURCE}`);
      await expect(page.getByRole("button", { name: "Restore" })).toBeVisible();
    },
  },
  { name: "add", open: openAdd },
  {
    name: "add with validation errors",
    open: async (page) => {
      await openAdd(page);
      await page.getByRole("button", { name: "Submit" }).click();
      await expect(page.getByText("Field is Required").first()).toBeVisible();
    },
  },
  {
    name: "add with an unnamed new Account",
    open: async (page) => {
      await openAdd(page);
      await page.getByRole("combobox", { name: "Account" }).click();
      await page.getByRole("option", { name: "New Account…" }).click();
      await page.getByPlaceholder("EUR").fill("5");
      await page.getByRole("button", { name: "expense" }).click();
      await openCategoryOptions(page);
      await page.getByRole("option", { name: "Food" }).click();
      await page.keyboard.press("Escape");
      await page.locator('[name="description"]').fill("Invented");
      await page.getByRole("button", { name: "Submit" }).click();
      await expect(page.getByText("Name the new Account")).toBeVisible();
    },
  },
  {
    name: "add with the date picker open",
    open: async (page) => {
      await openAdd(page);
      await page.getByRole("button", { name: /^Choose date/ }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
    },
  },
  {
    name: "add with the Category options open",
    open: async (page) => {
      await openAdd(page);
      await openCategoryOptions(page);
      await expect(page.getByRole("option", { name: "Food" })).toBeVisible();
    },
  },
  { name: "edit", open: openEdit },
  {
    name: "edit delete dialog",
    open: async (page) => {
      await openEdit(page);
      await page.getByRole("button", { name: "Delete" }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
    },
  },
  {
    name: "Transaction page with its History",
    open: async (page) => {
      await visit(page, "/transaction/salary");
      const history = page.getByRole("region", { name: "History" });
      await expect(history.getByRole("listitem")).toHaveCount(3);
      await expect(history.getByRole("button", { name: "Undo" })).toBeVisible();
      await expect(history.getByRole("button", { name: "Restore this value" })).toHaveCount(1);
      await history.scrollIntoViewIfNeeded();
    },
  },
  {
    name: "Transaction page with records to detach",
    open: async (page) => {
      await visit(page, "/transaction/salary");
      await expect(page.getByRole("button", { name: "Detach" })).toHaveCount(2);
    },
  },
  {
    name: "Transaction page after detaching a record",
    open: async (page) => {
      await visit(page, "/transaction/salary");
      await page.getByRole("button", { name: "Detach" }).first().click();
      await expect(page.getByRole("status")).toContainText("is now a Transaction of its own");
    },
  },
  {
    name: "Transaction page after undoing different movements",
    open: async (page) => {
      await visit(page, "/transaction/apart");
      const undo = page.getByRole("region", { name: "History" }).getByRole("button", { name: "Undo" });
      if (await undo.isVisible()) await undo.click();
      await expect(page.getByRole("link", { name: "Possible match" })).toBeVisible();
    },
  },
  {
    name: "add with a split",
    open: async (page) => {
      await openAdd(page);
      await page.getByPlaceholder("EUR").fill("100");
      await page.getByRole("button", { name: "Split", exact: true }).click();
      await fillPart(page, 1, "60");
      await expect(page.getByRole("button", { name: "Submit" })).toBeDisabled();
    },
  },
  {
    name: "Transaction page splitting",
    open: async (page) => {
      await startSplit(page);
      await fillPart(page, 1, "400");
      await fillPart(page, 2, "150");
      await expect(page.getByRole("button", { name: "Save split" })).toBeDisabled();
    },
  },
  {
    name: "Transaction page of a split Transaction",
    open: async (page) => {
      await startSplit(page);
      await fillPart(page, 1, "400");
      await fillPart(page, 2, "200");
      await categorizePart(page, 1, "Home");
      await excludePart(page, 2);
      await page.getByRole("button", { name: "Save split" }).click();
      await expect(page.getByRole("button", { name: "Undo split" })).toBeVisible();
    },
  },
  {
    name: "list with a split Transaction",
    open: async (page) => {
      await openList(page);
      await expect(page.getByText(/^Split ·/)).toBeVisible();
    },
  },
  {
    name: "edit a split Transaction",
    open: async (page) => {
      await openEdit(page);
      await expect(page.getByRole("button", { name: "Undo split" })).toBeVisible();
    },
  },
  {
    name: "overview drill-down of a split",
    open: async (page) => {
      await deleteTransactionsNeedingAttention(page);
      await visit(page, "/overview");
      await page.getByRole("row", { name: /^Home/ }).getByText(/400[.,]00/).first().click();
      await expect(page.getByText(/^Split ·/)).toBeVisible();
    },
  },
  {
    name: "list linking a Transfer",
    open: async (page) => {
      await restoreInventedDataWithCash(page);
      await openList(page);
      const transfers = page.getByRole("region", { name: "Transfers without another side" });
      await transfers
        .getByRole("listitem")
        .filter({ hasText: "Invented move to savings" })
        .getByRole("button", { name: "Other side" })
        .click();
      await expect(transfers.getByRole("button", { name: "Create other side" })).toBeVisible();
    },
  },
  {
    name: "Transaction page of a Transfer without another side",
    open: async (page) => {
      await visit(page, "/transaction/savings");
      await expect(otherSide(page).getByRole("button", { name: "Link" })).toBeVisible();
    },
  },
  {
    name: "Transaction page after creating the other side",
    open: createOtherSide,
  },
  {
    name: "unlink a mirrored Transfer dialog",
    open: async (page) => {
      await otherSide(page).getByRole("button", { name: "Unlink" }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
    },
  },
  {
    name: "Transaction page of a mirror",
    open: async (page) => {
      await page.getByRole("button", { name: "Cancel" }).click();
      await otherSide(page).getByRole("link", { name: "Invented move to savings" }).click();
      await expect(page.getByRole("link", { name: "Delete transaction" })).toBeVisible();
    },
  },
  {
    name: "edit a mirror",
    open: async (page) => {
      await page.getByRole("link", { name: "Delete transaction" }).click();
      await expect(page.getByText(/as the other side of/)).toBeVisible();
    },
  },
  {
    name: "delete a mirrored Transfer dialog",
    open: async (page) => {
      await openTransferEdit(page);
      await page.getByRole("button", { name: "Delete" }).click();
      await expect(page.getByRole("button", { name: "Delete both" })).toBeVisible();
    },
  },
  {
    name: "Transaction page searching the expense to repay",
    open: async (page) => {
      await restoreInventedDataToRepay(page);
      await searchExpenseToRepay(page);
    },
  },
  {
    name: "Transaction page choosing the part to repay",
    open: async (page) => {
      await reimbursements(page).getByRole("button", { name: /^Invented shared taxi/ }).click();
      await expect(reimbursements(page).getByText("Which part does it repay?")).toBeVisible();
    },
  },
  {
    name: "Transaction page of a payment linked to an expense",
    open: async (page) => {
      await reimbursements(page).getByRole("button", { name: "Back" }).click();
      await repayTheDinner(page);
    },
  },
  {
    name: "Transaction page of an expense partly given back",
    open: async (page) => {
      await reimbursements(page).getByRole("link", { name: "Invented shared dinner" }).click();
      await expect(reimbursements(page).getByText(/given back/)).toBeVisible();
    },
  },
  {
    name: "Transaction page editing a Split with a linked part",
    open: async (page) => {
      await page.getByRole("button", { name: "Edit split" }).click();
      await expect(page.getByRole("group", { name: "Part 2" })).toContainText("Undo the reimbursement");
    },
  },
  {
    name: "edit a reimbursed Transaction",
    open: async (page) => {
      await visit(page, "/admin/add/share");
      await expect(page.getByText(/Undo the reimbursement/)).toBeVisible();
    },
  },
  {
    name: "matches to review with possible Transfers",
    open: async (page) => {
      await restoreInventedDataToPair(page);
      await visit(page, "/transaction-list?filter=matches-to-review");
      await expect(page.getByRole("button", { name: "Not a Transfer" })).toHaveCount(2);
    },
  },
  {
    name: "Transaction page with a possible Transfer",
    open: async (page) => {
      await visit(page, "/transaction/paidCard");
      await expect(possibleTransfer(page).getByRole("listitem")).toHaveCount(2);
    },
  },
  {
    name: "Transaction page after accepting a Transfer",
    open: async (page) => {
      await possibleTransfer(page)
        .getByRole("listitem")
        .filter({ hasText: "Invented settlement received" })
        .getByRole("button", { name: "Mark both as Transfer" })
        .click();
      await expect(page.getByRole("region", { name: "History" }).getByRole("button", { name: "Undo" })).toBeVisible();
    },
  },
];
