import { expect, Page, test } from "@playwright/test";
import { restoreInventedData } from "./inventedData.js";
import { deleteTransactionsNeedingAttention } from "./summaryStates.js";
import { categorizePart, excludePart, fillPart } from "./transactionStates.js";

const PATHS = { Main: /\/dashboard$/, Overview: /\/overview$/ };

async function openFromMenu(page: Page, name: keyof typeof PATHS) {
  await page.locator("header").getByRole("link", { name, exact: true }).click();
  await expect(page).toHaveURL(PATHS[name]);
}

test("only the counted parts of a split Transaction reach the totals, until the Split is undone", async ({ page }) => {
  await restoreInventedData(page);
  await deleteTransactionsNeedingAttention(page);
  await openFromMenu(page, "Main");
  const expenses = page.getByRole("tab", { name: /^Expenses/ });
  await expect(expenses).toContainText("680.50");

  await page.getByRole("link", { name: "Invented rent", exact: true }).click();
  await page.getByRole("button", { name: "Split", exact: true }).click();
  await fillPart(page, 1, "400");
  await fillPart(page, 2, "200");
  await categorizePart(page, 1, "Home");
  await excludePart(page, 2);
  await page.getByRole("button", { name: "Save split" }).click();
  await expect(page.getByRole("status")).toHaveText("Split into 2 parts.");

  await openFromMenu(page, "Main");
  await expect(expenses).toContainText("480.50");
  await expect(page.getByText(/^Split · .*400\.00 counts$/)).toBeVisible();

  await openFromMenu(page, "Overview");
  await expect(page.getByRole("row", { name: /^Home/ })).toContainText("400.00");
  await expect(page.getByRole("row", { name: /^Home/ })).not.toContainText("600.00");

  await openFromMenu(page, "Main");
  await page.getByRole("link", { name: "Invented rent", exact: true }).click();
  await page.getByRole("button", { name: "Undo split" }).click();
  await openFromMenu(page, "Main");
  await expect(expenses).toContainText("680.50");
});
