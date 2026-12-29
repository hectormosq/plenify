import { expect, Page, test } from "@playwright/test";
import { restoreInventedData } from "./inventedData.js";
import { deleteTransactionsNeedingAttention } from "./summaryStates.js";

const STATEMENT = "Date,Description,Amount\n01/01/2026,Invented card bill,-10.00\n02/01/2026,Invented snack,-3.00";

const PATHS = { Main: /\/dashboard$/, Overview: /\/overview$/, Upload: /\/admin\/upload$/ };

async function openFromMenu(page: Page, name: keyof typeof PATHS) {
  await page.locator("header").getByRole("link", { name, exact: true }).click();
  await expect(page).toHaveURL(PATHS[name]);
}

const option = (page: Page, name: string) =>
  page.getByRole("group", { name: "In totals" }).getByRole("button", { name });

test("a marked Transaction leaves the totals and stays listed, and the mark can be removed", async ({ page }) => {
  await restoreInventedData(page);
  await deleteTransactionsNeedingAttention(page);
  await openFromMenu(page, "Main");
  const expenses = page.getByRole("tab", { name: /^Expenses/ });
  await expect(expenses).toContainText("680.50");
  await expect(page.getByText("Excluded", { exact: true })).toBeVisible();
  await expect(page.getByText("Transfer", { exact: true })).toBeVisible();

  await page.getByRole("link", { name: "Invented rent", exact: true }).click();
  await option(page, "Excluded").click();
  await expect(page.getByRole("status")).toHaveText("Marked Excluded.");
  await openFromMenu(page, "Main");
  await expect(expenses).toContainText("80.50");
  await expect(expenses).not.toContainText("680.50");

  await openFromMenu(page, "Overview");
  await expect(page.getByRole("row", { name: /^Home/ })).toHaveCount(0);

  await openFromMenu(page, "Main");
  await page.getByRole("link", { name: "Invented rent", exact: true }).click();
  await option(page, "Counts").click();
  await openFromMenu(page, "Overview");
  await expect(page.getByRole("row", { name: /^Home/ })).toContainText("600.00");

  await openFromMenu(page, "Main");
  await page.getByRole("link", { name: "Invented rent", exact: true }).click();
  await page.getByRole("link", { name: "Edit transaction" }).click();
  await option(page, "Transfer").click();
  await page.getByRole("button", { name: "Submit" }).click();
  await openFromMenu(page, "Main");
  await expect(expenses).toContainText("80.50");
  await expect(expenses).not.toContainText("680.50");
});

test("the mark chosen for an uploaded row is still there when the review is resumed", async ({ page }) => {
  await restoreInventedData(page);
  await openFromMenu(page, "Upload");
  await page.locator('main input[type="file"]').setInputFiles({ name: "invented.csv", mimeType: "text/csv", buffer: Buffer.from(STATEMENT) });
  await page.getByRole("cell", { name: "01/01/2026" }).click();
  for (const [column, field] of ["date", "description", "amount"].entries()) {
    await page.locator(`select[name="column-${column}"]`).selectOption(field);
  }
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await option(page, "Transfer").click();
  await page.getByRole("button", { name: "Save & Next" }).click();
  await expect(option(page, "Counts")).toHaveAttribute("aria-pressed", "true");

  await openFromMenu(page, "Main");
  await openFromMenu(page, "Upload");
  await page.getByRole("button", { name: "Resume" }).click();
  await page.getByRole("button", { name: "Previous" }).click();

  await expect(option(page, "Transfer")).toHaveAttribute("aria-pressed", "true");
});
