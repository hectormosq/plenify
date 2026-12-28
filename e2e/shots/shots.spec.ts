import { expect, Page, test } from "@playwright/test";
import { ACCOUNT_SCREENS } from "../tests/accountStates.js";
import { DESKTOP, MOBILE } from "../tests/appearance.js";
import { DATA_DELETION_STATES } from "../tests/dataDeletionStates.js";
import { connectDemoBank } from "../tests/demoBank.js";
import { restoreInventedData } from "../tests/inventedData.js";
import { SCREENS } from "../tests/screens.js";
import { SUMMARY_STATES } from "../tests/summaryStates.js";
import { TRANSACTION_STATES } from "../tests/transactionStates.js";
import { UPLOAD_PARSER_STATES, UPLOAD_REVIEW_STATES } from "../tests/uploadStates.js";

interface State {
  name: string;
  open: (page: Page) => Promise<void>;
}

interface Group {
  prepare?: (page: Page) => Promise<void>;
  states: State[];
}

const screens: State[] = SCREENS.map((path) => ({
  name: path,
  open: async (page) => {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
  },
}));

const GROUPS: Record<string, Group> = {
  "empty screens": { states: screens },
  "screens with a bank": { prepare: connectDemoBank, states: screens },
  ...Object.fromEntries(Object.entries(ACCOUNT_SCREENS).map(([name, states]) => [name, { states }])),
  "summary": { states: SUMMARY_STATES },
  "data deletion": { states: DATA_DELETION_STATES },
  "transactions": { prepare: restoreInventedData, states: TRANSACTION_STATES },
  "upload parser": { prepare: restoreInventedData, states: UPLOAD_PARSER_STATES },
  "upload review": { prepare: restoreInventedData, states: UPLOAD_REVIEW_STATES },
};

const noonToday = () => new Date(new Date().setUTCHours(12, 0, 0, 0));

const asFileName = (text: string) => text.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(colorScheme, () => {
    test.use({ colorScheme, viewport: DESKTOP });

    for (const [group, { prepare, states }] of Object.entries(GROUPS)) {
      test(group, async ({ page }) => {
        await page.clock.setFixedTime(noonToday());
        await prepare?.(page);
        for (const { name, open } of states) {
          await open(page);
          for (const [device, viewport] of Object.entries({ desktop: DESKTOP, mobile: MOBILE })) {
            await page.setViewportSize(viewport);
            await page.mouse.move(0, 0);
            await expect.soft(page).toHaveScreenshot([colorScheme, asFileName(group), `${asFileName(name)}-${device}.png`], {
              fullPage: true,
              mask: [page.locator('header a[href="/bank/connections"]')],
            });
          }
          await page.setViewportSize(DESKTOP);
        }
      });
    }
  });
}
