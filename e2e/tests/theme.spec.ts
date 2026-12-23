import { expect, Page, test } from "@playwright/test";
import { SCREENS } from "./screens.js";

const PAGE = { light: "rgb(243, 244, 246)", dark: "rgb(10, 10, 10)" };
const CARD = { light: "rgb(255, 255, 255)", dark: "rgb(26, 31, 37)" };
const DESKTOP = { width: 1280, height: 800 };
const MOBILE = { width: 390, height: 800 };

const drawerButton = (page: Page) => page.locator("header").getByLabel("Open navigation");

test("a bank page and a MUI menu follow the browser when its color scheme changes", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/bank/connections");
  const card = page.getByRole("heading", { name: "Connect a bank", includeHidden: true }).locator("..");
  await page.getByRole("button", { name: "Settings" }).click();
  const menu = page.locator("#settings-menu .MuiPaper-root");

  for (const colorScheme of ["light", "dark", "light"] as const) {
    await page.emulateMedia({ colorScheme });
    await expect(page.locator("body")).toHaveCSS("background-color", PAGE[colorScheme]);
    await expect(card).toHaveCSS("background-color", CARD[colorScheme]);
    await expect(menu).toHaveCSS("background-color", CARD[colorScheme]);
  }
});

for (const javaScriptEnabled of [false, true]) {
  test.describe(javaScriptEnabled ? "after hydration" : "in the server-rendered HTML", () => {
    test.use({ javaScriptEnabled });

    test("an SCSS module wins over a MUI style of equal specificity", async ({ page }) => {
      await page.setViewportSize(DESKTOP);
      await page.goto("/dashboard");
      if (javaScriptEnabled) await page.waitForLoadState("networkidle");
      await expect(drawerButton(page)).toBeAttached();
      await expect(drawerButton(page)).toHaveCSS("display", "none");
      await page.setViewportSize(MOBILE);
      await expect(drawerButton(page)).toBeVisible();
    });
  });
}

for (const colorScheme of ["light", "dark"] as const) {
  test(`no screen warns about hydration with the browser in ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    const warnings: string[] = [];
    page.on("console", (message) => {
      if (/hydrat|did(n't| not) match/i.test(message.text())) warnings.push(`${page.url()}: ${message.text()}`);
    });
    page.on("pageerror", (error) => {
      if (/hydrat/i.test(error.message)) warnings.push(`${page.url()}: ${error.message}`);
    });
    for (const screen of SCREENS) {
      await page.goto(screen);
      await page.waitForLoadState("networkidle");
    }
    expect(warnings).toEqual([]);
  });
}

test("a focused field shows it in the primary color", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/bank/connections");
  const country = page.getByRole("combobox").first();
  await country.focus();
  const border = country.locator("..").locator("fieldset");
  await expect(border).toHaveCSS("border-color", "rgb(50, 205, 50)");
});
