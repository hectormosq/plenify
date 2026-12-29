import { expect, Page } from "@playwright/test";
import { restoreInventedData } from "./inventedData.js";
import { CURRENT_DATA_VERSION, newerDriveBackup, openSignedInProfile } from "./profileSession.js";

interface State {
  name: string;
  open: (page: Page) => Promise<void>;
}

const openScreen = async (page: Page, path: string) => {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
};

const NEEDING_ATTENTION_WITHOUT_A_TOTAL = ["Invented unknown", "Invented unpriced"];

export const deleteTransactionsNeedingAttention = async (page: Page) => {
  await openScreen(page, "/transaction-list");
  for (const description of NEEDING_ATTENTION_WITHOUT_A_TOTAL) {
    await page.getByRole("checkbox", { name: `Select ${description}` }).check();
  }
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("button", { name: `Delete ${NEEDING_ATTENTION_WITHOUT_A_TOTAL.length} transactions` }).click();
  await expect(page.getByRole("checkbox", { name: `Select ${NEEDING_ATTENTION_WITHOUT_A_TOTAL[0]}` })).toBeHidden();
};

export const SUMMARY_STATES: State[] = [
  {
    name: "dashboard without data",
    open: async (page) => {
      await openScreen(page, "/dashboard");
      await expect(page.getByText("No data to display")).toBeVisible();
    },
  },
  {
    name: "overview without data",
    open: async (page) => {
      await openScreen(page, "/overview");
      await expect(page.getByRole("table")).toBeVisible();
    },
  },
  {
    name: "dashboard with data",
    open: async (page) => {
      await restoreInventedData(page);
      await deleteTransactionsNeedingAttention(page);
      await openScreen(page, "/dashboard");
    },
  },
  {
    name: "dashboard incomes",
    open: async (page) => {
      await page.getByRole("tab", { name: /Incomes/ }).click();
      await expect(page.getByRole("tab", { name: /Incomes/ })).toHaveAttribute("aria-selected", "true");
    },
  },
  {
    name: "overview with a month of a Category expanded",
    open: async (page) => {
      await openScreen(page, "/overview");
      const food = page.getByRole("row", { name: /^Food/ });
      await food.getByRole("cell").filter({ hasText: /\d/ }).first().locator("span").click();
      await expect(page.getByRole("table").getByText("Invented market")).toBeVisible();
    },
  },
  {
    name: "Profile with a newer Drive Backup",
    open: async (page) => {
      await openSignedInProfile(page, newerDriveBackup, "Cloud Newer (Pull Needed)");
      await expect(page.getByText("comes from a newer version of Plenify")).toBeVisible();
    },
  },
  {
    name: "Profile with a push refused",
    open: async (page) => {
      await page.getByRole("button", { name: "Push to Cloud" }).click();
      await expect(page.getByText("Pull from cloud first")).toBeVisible();
    },
  },
  {
    name: "Profile after a pull",
    open: async (page) => {
      await openSignedInProfile(page, { lastUpdated: 1, dataVersion: CURRENT_DATA_VERSION }, "Local Changes (Push Needed)");
      await page.getByRole("button", { name: "Pull from Cloud" }).click();
      await expect(page.getByText("Successfully pulled and restored")).toBeVisible();
    },
  },
];
