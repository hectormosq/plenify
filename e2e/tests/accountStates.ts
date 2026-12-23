import { expect, Page } from "@playwright/test";
import { restoreInventedData, restoreTransactionsWithoutAccount } from "./inventedData.js";

interface State {
  name: string;
  open: (page: Page) => Promise<void>;
}

export async function openSetUpAccounts(page: Page) {
  await restoreTransactionsWithoutAccount(page);
  await page.goto("/accounts/setup");
  await expect(page.getByRole("textbox", { name: "Account name" })).toBeVisible();
}

export async function openChooseAccounts(page: Page) {
  await page.goto("/bank/connections");
  await page.getByRole("button", { name: "Demo Bank A" }).click();
  await expect(page.getByRole("heading", { name: "Choose your accounts" })).toBeVisible();
}

async function chooseForFirstAccount(page: Page, action: string) {
  await page.getByRole("combobox", { name: "What to do with this account" }).first().click();
  await page.getByRole("option", { name: action }).click();
}

const SET_UP_ACCOUNTS_STATES: State[] = [
  { name: "set up with a new Account", open: openSetUpAccounts },
  {
    name: "set up adding to an existing Account",
    open: async (page) => {
      await page.getByRole("combobox", { name: "What to do with this account" }).click();
      await page.getByRole("option", { name: "Add to an existing Account" }).click();
      await expect(page.getByRole("combobox", { name: "Existing Account" })).toBeVisible();
    },
  },
  {
    name: "set up with a focused search and its delete button",
    open: async (page) => {
      await page.getByRole("textbox", { name: "Search descriptions" }).fill("invented");
      await expect(page.getByRole("button", { name: "Delete 3 transactions" })).toBeVisible();
    },
  },
  {
    name: "set up delete dialog",
    open: async (page) => {
      await page.getByRole("button", { name: "Delete 3 transactions" }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
    },
  },
];

const CHOOSE_ACCOUNTS_STATES: State[] = [
  { name: "choose accounts", open: openChooseAccounts },
  {
    name: "choose accounts with the actions open",
    open: async (page) => {
      await page.getByRole("combobox", { name: "What to do with this account" }).first().click();
      await expect(page.getByRole("listbox")).toBeVisible();
      await page.keyboard.press("Escape");
    },
  },
  {
    name: "choose accounts ignoring one",
    open: (page) => chooseForFirstAccount(page, "Ignore"),
  },
  {
    name: "connections re-enabling the ignored account",
    open: async (page) => {
      await page.getByRole("button", { name: "Continue" }).click();
      await page.waitForURL("**/transaction-list");
      await page.goto("/bank/connections");
      await page.getByRole("button", { name: "Re-enable" }).click();
      await expect(page.getByRole("button", { name: "Re-enable and sync" })).toBeVisible();
    },
  },
];

const ACCOUNTS_STATES: State[] = [
  {
    name: "accounts",
    open: async (page) => {
      await restoreInventedData(page);
      await page.goto("/admin/accounts");
      await expect(page.getByRole("textbox", { name: "Name of Invented account" })).toBeVisible();
    },
  },
  {
    name: "accounts merge dialog",
    open: async (page) => {
      await page.getByRole("button", { name: "Merge into…" }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
    },
  },
];

export const ACCOUNT_SCREENS = {
  "Accounts": ACCOUNTS_STATES,
  "Set up your Accounts": SET_UP_ACCOUNTS_STATES,
  "Choose your accounts": CHOOSE_ACCOUNTS_STATES,
};
