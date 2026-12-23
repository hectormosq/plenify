import { expect, Page } from "@playwright/test";
import { restoreInventedData } from "./inventedData.js";
import { newerDriveBackup, openSignedInProfile } from "./profileSession.js";

interface State {
  name: string;
  open: (page: Page) => Promise<void>;
}

const openScreen = async (page: Page, path: string) => {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
};

const UNSUMMABLE = ["Invented unknown", "Invented unpriced"];

const deleteTransactionsThatCannotBeAddedUp = async (page: Page) => {
  await openScreen(page, "/transaction-list");
  for (const description of UNSUMMABLE) {
    await page.getByRole("checkbox", { name: `Select ${description}` }).check();
  }
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("button", { name: `Delete ${UNSUMMABLE.length} transactions` }).click();
  await expect(page.getByRole("checkbox", { name: `Select ${UNSUMMABLE[0]}` })).toBeHidden();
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
      await deleteTransactionsThatCannotBeAddedUp(page);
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
      await openSignedInProfile(page, { lastUpdated: 1, dataVersion: "4" }, "Local Changes (Push Needed)");
      await page.getByRole("button", { name: "Pull from Cloud" }).click();
      await expect(page.getByText("Successfully pulled and restored")).toBeVisible();
    },
  },
];
