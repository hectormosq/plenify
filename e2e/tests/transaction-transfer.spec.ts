import { expect, Page, test } from "@playwright/test";
import { restoreInventedDataWithCash } from "./inventedData.js";
import { deleteTransactionsNeedingAttention } from "./summaryStates.js";
import { createOtherSide } from "./transactionStates.js";

async function openMain(page: Page) {
  await page.locator("header").getByRole("link", { name: "Main", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

test("a Transfer to an Account kept by hand is mirrored there, followed and deleted with it", async ({ page }) => {
  await restoreInventedDataWithCash(page);
  await deleteTransactionsNeedingAttention(page);
  await openMain(page);
  const expenses = page.getByRole("tab", { name: /^Expenses/ });
  const income = page.getByRole("tab", { name: /^Income/ });
  await expect(expenses).toContainText("680.50");
  await expect(income).toContainText("1,500.00");

  await page.getByRole("link", { name: "Invented rent", exact: true }).click();
  await page.getByRole("button", { name: "Transfer" }).click();
  await createOtherSide(page);

  await openMain(page);
  await expect(expenses).toContainText("80.50");
  await expect(income).toContainText("1,500.00");

  await page.getByRole("link", { name: "Invented rent", exact: true }).first().click();
  await page.getByRole("link", { name: "Edit transaction" }).click();
  await page.getByPlaceholder("EUR").fill("650");
  await page.getByRole("button", { name: "Submit" }).click();
  await expect(page).toHaveURL(/\/admin\/add\/rent$/);

  await openMain(page);
  await page.getByRole("link", { name: "Invented rent", exact: true }).first().click();
  const otherSide = page.getByRole("region", { name: "Other side" });
  await expect(otherSide).toContainText("650.00");

  await page.getByRole("link", { name: "Edit transaction" }).click();
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete both" }).click();
  await expect(page).toHaveURL(/\/overview$/);

  await openMain(page);
  await expect(page.getByRole("link", { name: "Invented rent", exact: true })).toHaveCount(0);
});
