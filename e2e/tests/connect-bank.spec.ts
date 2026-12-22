import { expect, test } from "@playwright/test";
import { connectDemoBank } from "./demoBank.js";

const PAID_ON_THE_FIRST_OF_EVERY_MONTH = "RECIBO ALQUILER PISO";

test("a Guest connects a Demo bank and sees its Transactions, also after a reload", async ({ page }) => {
  await connectDemoBank(page);
  const rent = page.getByText(PAID_ON_THE_FIRST_OF_EVERY_MONTH);
  await expect(rent).toHaveCount(1);

  await page.reload();
  await expect(rent).toHaveCount(1);

  await page.goto("/overview");
  await expect(page.getByRole("row", { name: /^Alquiler/ })).toBeVisible();

  await page.goto("/bank/connections");
  await expect(page.getByText("Demo Bank A", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove connection" })).toBeVisible();
});
