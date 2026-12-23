import { readFile } from "node:fs/promises";
import { expect, Page, test } from "@playwright/test";
import { MOBILE, PAGE } from "./appearance.js";
import { connectDemoBank } from "./demoBank.js";

type Choice = "System" | "Light" | "Dark";

const expectPageIn = (page: Page, colorScheme: "light" | "dark") =>
  expect(page.locator("body")).toHaveCSS("background-color", PAGE[colorScheme]);

const openSettings = (page: Page) => page.getByRole("button", { name: "Settings" }).click();
const inSettings = (page: Page, choice: Choice) => page.getByRole("menuitemradio", { name: choice });
const inDrawer = (page: Page, choice: Choice) =>
  page.getByRole("group", { name: "Color scheme" }).getByRole("button", { name: choice });

async function pickInSettings(page: Page, choice: Choice) {
  await openSettings(page);
  await inSettings(page, choice).click();
  await expect(page.getByRole("menu")).toBeHidden();
}

test.beforeEach(({ page }) => page.emulateMedia({ colorScheme: "light" }));

test("Dark picked with the browser in light applies at once and stays after a reload", async ({ page }) => {
  await page.goto("/dashboard");
  await openSettings(page);
  await expect(inSettings(page, "System")).toBeChecked();
  await inSettings(page, "Dark").click();
  await expectPageIn(page, "dark");

  await page.reload();
  await expectPageIn(page, "dark");
  await openSettings(page);
  await expect(inSettings(page, "Dark")).toBeChecked();
  await expect(inSettings(page, "System")).not.toBeChecked();
});

test("a picked Color scheme ignores the browser until System is picked again", async ({ page }) => {
  await page.goto("/dashboard");
  await pickInSettings(page, "Light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expectPageIn(page, "light");

  await pickInSettings(page, "System");
  await expectPageIn(page, "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expectPageIn(page, "light");
});

for (const { choice, browser } of [
  { choice: "Dark", browser: "light" },
  { choice: "Light", browser: "dark" },
] as const) {
  test(`${choice} is on the page before the app's scripts run, with the browser in ${browser}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: browser });
    await page.goto("/dashboard");
    await pickInSettings(page, choice);

    await page.route("**/*", (route) => (route.request().resourceType() === "script" ? route.abort() : route.continue()));
    await page.reload();
    const picked = choice === "Dark" ? "dark" : "light";
    await expectPageIn(page, picked);
    await expect(page.locator("html")).toHaveCSS("color-scheme", picked);
  });
}

test("the gear menu offers the Color scheme to the keyboard", async ({ page }) => {
  await page.goto("/dashboard");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Settings" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem", { name: "Backup / Download DB" })).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(inSettings(page, "Dark")).toBeFocused();
  await expect(inSettings(page, "Dark")).toHaveAccessibleDescription("Color scheme");
  await page.keyboard.press("Enter");
  await expectPageIn(page, "dark");
});

test("the mobile drawer offers the Color scheme and stays open while picking", async ({ page }) => {
  await page.setViewportSize(MOBILE);
  await page.goto("/dashboard");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Open navigation" }).click();
  await expect(inDrawer(page, "System")).toHaveAttribute("aria-pressed", "true");

  await inDrawer(page, "Dark").focus();
  await page.keyboard.press("Enter");
  await expectPageIn(page, "dark");
  await expect(inDrawer(page, "Dark")).toHaveAttribute("aria-pressed", "true");
  await expect(inDrawer(page, "System")).toHaveAttribute("aria-pressed", "false");

  await inDrawer(page, "Dark").click();
  await expect(inDrawer(page, "Dark")).toHaveAttribute("aria-pressed", "true");
  await expectPageIn(page, "dark");
});

test("a downloaded Backup is the same whatever the Color scheme, and restoring it keeps the one picked", async ({ page }) => {
  const downloadBackup = async () => {
    await openSettings(page);
    const download = page.waitForEvent("download");
    await page.getByRole("menuitem", { name: "Backup / Download DB" }).click();
    return readFile(await (await download).path(), "utf8");
  };
  const messages: string[] = [];
  page.on("dialog", (dialog) => {
    messages.push(dialog.message());
    return dialog.accept();
  });
  await connectDemoBank(page);
  await page.goto("/dashboard");
  await page.waitForLoadState("networkidle");
  const withSystem = await downloadBackup();
  await pickInSettings(page, "Dark");
  const withDark = await downloadBackup();
  expect(withDark).toBe(withSystem);

  await pickInSettings(page, "Light");
  await openSettings(page);
  const fileChooser = page.waitForEvent("filechooser");
  await page.getByRole("menuitem", { name: "Import / Restore DB" }).click();
  await (await fileChooser).setFiles({ name: "backup.json", mimeType: "application/json", buffer: Buffer.from(withDark) });
  await page.getByRole("button", { name: "Restore", exact: true }).click();
  await expect.poll(() => messages).toEqual(["Database restored successfully!"]);
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.emulateMedia({ colorScheme: "dark" });
  await expectPageIn(page, "light");
});

test("a Category takes the shade of the Color scheme without a reload", async ({ page }) => {
  await page.goto("/admin/categories");
  const category = page.locator(".MuiChip-root", { hasText: "Supermercado" });
  await expect(category).toHaveCSS("color", "rgb(56, 134, 59)");
  await expect(category).toHaveCSS("border-top-color", "rgb(56, 134, 59)");

  await page.emulateMedia({ colorScheme: "dark" });
  await expect(category).toHaveCSS("color", "rgb(67, 160, 71)");
  await expect(category).toHaveCSS("border-top-color", "rgb(67, 160, 71)");
});
