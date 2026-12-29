import { expect, Page, test } from "@playwright/test";
import { restoreInventedDataToRepay } from "./inventedData.js";
import { repayTheDinner, searchExpenseToRepay } from "./transactionStates.js";

async function openMain(page: Page) {
  await page.locator("header").getByRole("link", { name: "Main", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

test("money given back cancels out the expense it repays, until the reimbursement is undone or a side deleted", async ({
  page,
}) => {
  await restoreInventedDataToRepay(page);
  const expenses = page.getByRole("tab", { name: /^Expenses/ });
  const income = page.getByRole("tab", { name: /^Income/ });
  const expectTotals = async (spent: string, earned: string) => {
    await openMain(page);
    await expect(expenses).toContainText(spent);
    await expect(income).toContainText(earned);
  };
  const openDinner = () => page.getByRole("link", { name: "Invented shared dinner", exact: true }).first().click();
  await expectTotals("130.00", "25.00");

  await searchExpenseToRepay(page);
  await repayTheDinner(page);
  await expectTotals("105.00", "0.00");

  await openDinner();
  await expect(page.getByRole("region", { name: "Reimbursements" })).toContainText(/25[.,]00.* of .*100[.,]00.* given back/);
  await page.getByRole("button", { name: "Undo reimbursement" }).click();
  await expect(page.getByRole("status")).toHaveText("Reimbursement undone.");
  await expectTotals("130.00", "25.00");

  await searchExpenseToRepay(page);
  await repayTheDinner(page);
  await page.getByRole("link", { name: "Edit transaction" }).click();
  await page.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("dialog")).toContainText("undone first");
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(page).toHaveURL(/\/overview$/);
  await expectTotals("130.00", "0.00");
});
