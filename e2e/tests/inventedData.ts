import { expect, Locator, Page } from "@playwright/test";
import { CURRENT_DATA_VERSION } from "./profileSession.js";

const ACCOUNT = "invented-account";
export const BANK_SOURCE = "invented-source";

const today = new Date();
today.setHours(12, 0, 0, 0);

const transaction = (description: string, amount: number, cells: Record<string, unknown> = {}) => ({
  accountId: ACCOUNT,
  description,
  notes: "",
  amount,
  currency: "EUR",
  transactionType: "EXPENSE",
  sample: false,
  date: today.getTime(),
  createdTs: 1,
  ...cells,
});

const bankRecord = (description: string, amount: number, transactionId: string, dismissed = false) => ({
  kind: "bank",
  source: BANK_SOURCE,
  entryReference: description,
  bookingDate: today.toISOString().slice(0, 10),
  amount: -amount,
  currency: "EUR",
  description,
  transaction: transactionId,
  dismissed,
});

const fileRecord = (description: string, amount: number, transactionId: string) => ({
  kind: "file",
  date: today.toISOString().slice(0, 10),
  amount: -amount,
  currency: "EUR",
  description,
  transaction: transactionId,
  dismissed: false,
});

const typedByHand = (transactionId: string) => ({ kind: "manual", transaction: transactionId });

const tables = {
  categories: {
    food: { name: "Food", color: "#43a047" },
    home: { name: "Home", color: "#795548" },
    pay: { name: "Pay", color: "#fdd835" },
  },
  accounts: {
    [ACCOUNT]: { name: "Invented account", kind: "Current", currency: "EUR", sample: false, createdTs: 1 },
  },
  sources: {
    [BANK_SOURCE]: { sourceKind: "bank", account: ACCOUNT, status: "active", ibanMasked: "**** 0000" },
  },
  transactions: {
    salary: transaction("Invented salary", 1500, { transactionType: "INCOME" }),
    rent: transaction("Invented rent", 600, { matchedAutomatically: true }),
    cardPayment: transaction("Invented card payment", 120, { mark: "EXCLUDED" }),
    savings: transaction("Invented move to savings", 200, { mark: "TRANSFER" }),
    market: transaction("Invented market", 42.5, { possibleGapOrDuplicate: true }),
    waiting: transaction("CARD PAYMENT COFFEE CORNER", 2.5, { possibleMatch: true }),
    coffee: transaction("Coffee corner", 2.5, { notes: "With a friend" }),
    apart: transaction("CARD PAYMENT BOOKSHOP", 12),
    book: transaction("Bookshop", 12),
    noDate: { ...transaction("Invented undated", 5), date: undefined },
    noAmount: { ...transaction("Invented unpriced", 0), amount: undefined },
    noDescription: transaction("", 9),
    badType: transaction("Invented unknown", 7, { transactionType: "OTHER" }),
  },
  transactionCategories: {
    salary: { transaction: "salary", category: "pay" },
    rent: { transaction: "rent", category: "home" },
    cardPayment: { transaction: "cardPayment", category: "home" },
    market: { transaction: "market", category: "food" },
    coffee: { transaction: "coffee", category: "food" },
  },
  sourceRecords: {
    waiting: bankRecord("CARD PAYMENT COFFEE CORNER", 2.5, "waiting"),
    coffee: typedByHand("coffee"),
    apart: bankRecord("CARD PAYMENT BOOKSHOP", 12, "apart"),
    salaryFromBank: bankRecord("TRANSFER INVENTED EMPLOYER", -1500, "salary"),
    salaryFromFile: fileRecord("Invented payroll", -1500, "salary"),
    book: typedByHand("book"),
    skipped: bankRecord("CARD PAYMENT SKIPPED KIOSK", 3.2, "", true),
  },
  differentMovements: {
    "apart|book": { record: "apart", transaction: "book", ts: 1 },
  },
  changes: {
    cardPaymentMark: {
      transaction: "cardPayment",
      action: "edit",
      actionId: "card-payment-mark",
      record: "",
      before: JSON.stringify({ mark: "" }),
      after: JSON.stringify({ mark: "EXCLUDED" }),
      ts: 6,
    },
    apart: {
      transaction: "apart",
      action: "differentMovements",
      automatic: false,
      record: "apart",
      candidates: JSON.stringify(["book"]),
      ts: 1,
    },
    payrollEdit: {
      transaction: "payroll",
      action: "edit",
      actionId: "payroll-edit",
      record: "",
      before: JSON.stringify({ notes: "" }),
      after: JSON.stringify({ notes: "Includes the bonus" }),
      ts: 2,
    },
    salaryJoin: {
      transaction: "salary",
      action: "match",
      actionId: "salary-join",
      record: "salaryFromFile",
      chosen: "salary",
      before: JSON.stringify({
        description: "TRANSFER INVENTED EMPLOYER",
        notes: "",
        tags: ["pay"],
        absorbed: {
          id: "payroll",
          row: transaction("Invented payroll", 1500, { transactionType: "INCOME", notes: "Includes the bonus" }),
          tags: ["pay"],
        },
      }),
      after: JSON.stringify({ description: "Invented salary", notes: "", tags: ["pay"] }),
      ts: 3,
    },
    salaryEdit: {
      transaction: "salary",
      action: "edit",
      actionId: "salary-edit",
      record: "",
      before: JSON.stringify({ amount: 1450, tags: ["food", "home"], accountId: "closed-account" }),
      after: JSON.stringify({ amount: 1500, tags: ["pay"], accountId: ACCOUNT }),
      ts: 4,
    },
    rentDate: {
      transaction: "rent",
      action: "edit",
      actionId: "several-dates",
      record: "",
      before: JSON.stringify({ date: "" }),
      after: JSON.stringify({ date: today.getTime() }),
      ts: 5,
    },
    marketDate: {
      transaction: "market",
      action: "edit",
      actionId: "several-dates",
      record: "",
      before: JSON.stringify({ date: "" }),
      after: JSON.stringify({ date: today.getTime() }),
      ts: 5,
    },
  },
};

const unassigned = (description: string, amount: number, cells: Record<string, unknown> = {}) => ({
  ...transaction(description, amount, cells),
  accountId: undefined,
  account: "Old wallet",
});

const tablesWithoutAccounts = {
  categories: tables.categories,
  transactionCategories: {},
  accounts: tables.accounts,
  transactions: {
    groceries: unassigned("Invented groceries", 24.5),
    refund: unassigned("Invented refund", 80, { transactionType: "INCOME" }),
    undated: { ...unassigned("Invented undated", 5), date: undefined },
  },
};

export const restoreInventedData = (page: Page) =>
  restore(page, tables, page.getByText("Invented salary"));

const CASH_ACCOUNT = "invented-cash";

const tablesWithCash = {
  ...tables,
  accounts: {
    ...tables.accounts,
    [CASH_ACCOUNT]: { name: "Invented cash", kind: "Cash", currency: "EUR", sample: false, createdTs: 2 },
  },
  transactions: {
    ...tables.transactions,
    deposit: transaction("Invented cash deposit", 200, {
      accountId: CASH_ACCOUNT,
      transactionType: "INCOME",
      mark: "TRANSFER",
    }),
  },
};

export const restoreInventedDataWithCash = (page: Page) =>
  restore(page, tablesWithCash, page.getByText("Invented salary"));

const tablesToRepay = {
  categories: tables.categories,
  accounts: tables.accounts,
  transactions: {
    dinner: transaction("Invented shared dinner", 100),
    ride: transaction("Invented shared taxi", 30),
    share: transaction("Invented share from a friend", 25, { transactionType: "INCOME" }),
  },
  transactionCategories: {
    dinner: { transaction: "dinner", category: "food" },
    ride: { transaction: "ride", category: "home" },
  },
  parts: {
    rideOut: { transaction: "ride", position: 0, amount: 20, categories: JSON.stringify(["home"]), excluded: false },
    rideBack: { transaction: "ride", position: 1, amount: 10, categories: JSON.stringify(["food"]), excluded: false },
  },
};

export const restoreInventedDataToRepay = (page: Page) =>
  restore(page, tablesToRepay, page.getByText("Invented shared dinner").first());

const CARD_ACCOUNT = "invented-card";

const tablesToPair = {
  categories: tables.categories,
  accounts: {
    ...tables.accounts,
    [CARD_ACCOUNT]: { name: "Invented card", kind: "Card", currency: "EUR", sample: false, createdTs: 2 },
  },
  transactionCategories: {},
  transactions: {
    paidCard: transaction("Invented card settlement", 300),
    cardPaid: transaction("Invented settlement received", 300, { accountId: CARD_ACCOUNT, transactionType: "INCOME" }),
    cardRefund: transaction("Invented shop refund", 300, { accountId: CARD_ACCOUNT, transactionType: "INCOME" }),
  },
};

export const restoreInventedDataToPair = (page: Page) =>
  restore(page, tablesToPair, page.getByText("Invented card settlement").first());

export const restoreTransactionsWithoutAccount = (page: Page) =>
  restore(page, tablesWithoutAccounts, page.getByRole("link", { name: "Set up your Accounts" }));

async function restore(page: Page, restoredTables: object, shownOnceRestored: Locator) {
  const backup = JSON.stringify([restoredTables, { dataVersion: CURRENT_DATA_VERSION }]);
  page.once("dialog", (dialog) => dialog.accept());
  await page.goto("/dashboard");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Settings" }).click();
  const fileChooser = page.waitForEvent("filechooser");
  await page.getByRole("menuitem", { name: "Import / Restore DB" }).click();
  await (await fileChooser).setFiles({ name: "invented.json", mimeType: "application/json", buffer: Buffer.from(backup) });
  const restored = page.waitForEvent("load");
  await page.getByRole("button", { name: "Restore", exact: true }).click();
  await restored;
  await expect(shownOnceRestored).toBeVisible();
}
