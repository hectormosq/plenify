import { expect, Page, test } from "@playwright/test";
import { restoreInventedDataToPair } from "./inventedData.js";
import { possibleTransfer } from "./transactionStates.js";

async function openMain(page: Page) {
  await page.locator("header").getByRole("link", { name: "Main", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

test("a suggested Transfer is rejected for one pair, accepted for another and undone", async ({ page }) => {
  await restoreInventedDataToPair(page);
  await openMain(page);
  const expenses = page.getByRole("tab", { name: /^Expenses/ });
  const income = page.getByRole("tab", { name: /^Income/ });
  await expect(expenses).toContainText("300.00");
  await expect(income).toContainText("600.00");

  await page.goto("/transaction-list?filter=matches-to-review");
  const entry = page.getByRole("region", { name: "Possible Transfer: Invented card settlement" });
  const candidate = (description: string) => entry.getByRole("listitem").filter({ hasText: description });
  await candidate("Invented shop refund").getByRole("button", { name: "Not a Transfer" }).click();
  await expect(entry.getByRole("listitem")).toHaveCount(1);
  await page.reload();
  await expect(candidate("Invented settlement received")).toBeVisible();
  await expect(candidate("Invented shop refund")).toHaveCount(0);

  await candidate("Invented settlement received").getByRole("button", { name: "Mark both as Transfer" }).click();
  await expect(entry.getByRole("status")).toHaveText("Marked both as Transfer and linked them.");

  await openMain(page);
  await expect(expenses).toContainText("0.00");
  await expect(expenses).not.toContainText("300.00");
  await expect(income).toContainText("300.00");

  await page.getByRole("link", { name: "Invented card settlement", exact: true }).first().click();
  const history = page.getByRole("region", { name: "History" });
  await history.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("status")).toHaveText("Transfer undone.");
  await expect(possibleTransfer(page).getByRole("listitem")).toHaveCount(1);

  await openMain(page);
  await expect(expenses).toContainText("300.00");
  await expect(income).toContainText("600.00");
});
