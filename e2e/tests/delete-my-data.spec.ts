import { expect, Page, test } from "@playwright/test";
import { MOBILE } from "./appearance.js";
import { confirmTheDeletion, openDeleteMyData } from "./dataDeletionStates.js";
import { connectDemoBank } from "./demoBank.js";

const PAID_ON_THE_FIRST_OF_EVERY_MONTH = "RECIBO ALQUILER PISO";

const cookieNames = async (page: Page) => (await page.context().cookies()).map(({ name }) => name);

const keptOutsideTheStore = (page: Page) =>
  page.evaluate(async () => ({
    localStorage: Object.keys(localStorage),
    sessionStorage: Object.keys(sessionStorage),
    databases: (await indexedDB.databases()).map(({ name }) => name),
  }));

test("a Guest deletes everything from Profile and can start over", async ({ page }) => {
  await connectDemoBank(page);
  const rent = page.getByText(PAID_ON_THE_FIRST_OF_EVERY_MONTH);
  await expect(rent).toHaveCount(1);
  expect(await cookieNames(page)).toContain("plenify_guest");
  await page.context().addCookies([{ name: "plenify_bank_pending", value: "invented", url: page.url() }]);

  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("menuitem", { name: "Profile" }).click();
  await openDeleteMyData(page);
  await expect(page.getByRole("checkbox", { name: /Drive Backup/ })).toHaveCount(0);
  const revocation = page.waitForResponse(
    (response) => response.url().endsWith("/api/bank/connections") && response.request().method() === "DELETE",
  );
  await confirmTheDeletion(page);

  expect(await (await revocation).json()).toEqual({ data: { revoked: true } });
  await expect(page.getByRole("dialog").getByRole("alert")).toHaveCount(0);
  expect((await cookieNames(page)).filter((name) => name.startsWith("plenify"))).toEqual([]);
  expect(await keptOutsideTheStore(page)).toEqual({ localStorage: [], sessionStorage: [], databases: ["plenify"] });

  const reload = page.waitForEvent("load");
  await page.getByRole("button", { name: "Close" }).click();
  await reload;

  await page.goto("/transaction-list");
  await page.waitForLoadState("networkidle");
  await expect(rent).toHaveCount(0);

  await connectDemoBank(page);
  await expect(rent).toHaveCount(1);
});

test("a Guest reaches Delete my data through the mobile menu", async ({ page }) => {
  await page.setViewportSize(MOBILE);
  await page.goto("/dashboard");
  await page.waitForLoadState("networkidle");

  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("link", { name: "Profile" }).click();

  await openDeleteMyData(page);
});
