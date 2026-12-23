import { expect, Page } from "@playwright/test";

export async function openChooseAccounts(page: Page) {
  await page.goto("/bank/connections");
  await page.getByRole("button", { name: "Demo Bank A" }).click();
  await expect(page.getByRole("heading", { name: "Choose your accounts" })).toBeVisible();
}

export async function connectDemoBank(page: Page) {
  await openChooseAccounts(page);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.waitForURL("**/transaction-list");
}
