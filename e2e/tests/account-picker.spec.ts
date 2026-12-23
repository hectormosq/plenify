import { expect, Page, test } from "@playwright/test";
import { openSetUpAccounts } from "./accountStates.js";
import { DESKTOP, MOBILE } from "./appearance.js";
import { openChooseAccounts } from "./demoBank.js";

const CLEAR_SPACE = 6;

const spaceAboveEachAccountNameLabel = (page: Page) =>
  page.locator("main label", { hasText: "Account name" }).evaluateAll((labels) =>
    labels.map((label) => {
      const field = label.parentElement!;
      const box = label.getBoundingClientRect();
      const walker = document.createTreeWalker(document.querySelector("main")!, NodeFilter.SHOW_TEXT);
      const rects: DOMRect[] = [];
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const range = document.createRange();
        range.selectNodeContents(node);
        if (!field.contains(node)) rects.push(...Array.from(range.getClientRects()));
      }
      for (const control of Array.from(document.querySelectorAll("main .MuiInputBase-root, main button"))) {
        if (!field.contains(control)) rects.push(control.getBoundingClientRect());
      }
      const above = rects.filter(
        (rect) => rect.width && rect.top < box.top && rect.left < box.right && rect.right > box.left,
      );
      return box.top - Math.max(...above.map((rect) => rect.bottom));
    }),
  );

for (const [screen, open] of [
  ["Set up your Accounts", openSetUpAccounts],
  ["Choose your accounts", openChooseAccounts],
] as const) {
  test(`on ${screen} the Account name label stands clear of the line above`, async ({ page }) => {
    await open(page);
    for (const viewport of [DESKTOP, MOBILE]) {
      await page.setViewportSize(viewport);
      const spaces = await spaceAboveEachAccountNameLabel(page);
      expect(spaces.length).toBeGreaterThan(0);
      for (const space of spaces) expect(space, `${viewport.width}px wide`).toBeGreaterThanOrEqual(CLEAR_SPACE);
    }
  });
}
