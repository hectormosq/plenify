import { expect, Page, test } from "@playwright/test";
import axe from "axe-core";
import { ACCOUNT_SCREENS } from "./accountStates.js";
import { unreadableChartTextShown } from "./chartText.js";
import knownPairs from "./contrast-baseline.json" with { type: "json" };
import { connectDemoBank } from "./demoBank.js";
import { restoreInventedData } from "./inventedData.js";
import { SCREENS } from "./screens.js";
import { SUMMARY_STATES } from "./summaryStates.js";
import { TRANSACTION_STATES } from "./transactionStates.js";
import { UPLOAD_PARSER_STATES, UPLOAD_REVIEW_STATES } from "./uploadStates.js";

declare global {
  interface Window {
    axe: typeof axe;
  }
}

interface ContrastData {
  fgColor: string;
  bgColor: string;
}

async function unreadablePairsShown(page: Page, screen: string) {
  await page.mouse.move(0, 0);
  await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== "running"));
  await page.evaluate(axe.source);
  const { violations } = await page.evaluate(
    (context) => window.axe.run(context, { runOnly: ["color-contrast"], resultTypes: ["violations"] }),
    { exclude: [["nextjs-portal"]] },
  );
  return violations
    .flatMap(({ nodes }) => nodes)
    .map((node) => {
      const { fgColor, bgColor } = node.any[0].data as ContrastData;
      return { pair: `${screen} ${fgColor} on ${bgColor}`, element: node.html.slice(0, 160) };
    });
}

async function unreadablePairsOn(page: Page, screen: string) {
  await page.goto(screen);
  await page.waitForLoadState("networkidle");
  return unreadablePairsShown(page, screen);
}

async function expectStatesToRead(page: Page, states: { name: string; open: (page: Page) => Promise<void> }[]) {
  const unreadable: string[] = [];
  for (const { name, open } of states) {
    await open(page);
    for (const { pair, element } of await unreadablePairsShown(page, name)) unreadable.push(`${pair}: ${element}`);
    unreadable.push(...(await unreadableChartTextShown(page, name)));
  }
  expect(unreadable, "text too close to its background").toEqual([]);
}

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`${colorScheme} color scheme`, () => {
    test.use({ colorScheme });

    for (const [screen, states] of Object.entries(ACCOUNT_SCREENS)) {
      test(`${screen} reads with data in it`, async ({ page }) => {
        await expectStatesToRead(page, states);
      });
    }

    test("the dashboard, Overview and Profile read with and without data", async ({ page }) => {
      test.slow();
      await expectStatesToRead(page, SUMMARY_STATES);
    });

    test("every screen reads, apart from the pairs waiting for the color theme (#174)", async ({ page }) => {
      await connectDemoBank(page);
      const found = new Map<string, string>();
      for (const screen of SCREENS) {
        for (const { pair, element } of await unreadablePairsOn(page, screen)) found.set(pair, element);
      }
      const known: string[] = knownPairs[colorScheme];
      const added = [...found].filter(([pair]) => !known.includes(pair)).map(([pair, element]) => `${pair}: ${element}`);
      expect(added, "text too close to its background").toEqual([]);
      const fixed = known.filter((pair) => !found.has(pair));
      expect(fixed, "readable now: remove them from contrast-baseline.json").toEqual([]);
    });

    for (const [screens, states] of [
      ["Transaction screens", TRANSACTION_STATES],
      ["Upload file and parser steps", UPLOAD_PARSER_STATES],
      ["Upload review step", UPLOAD_REVIEW_STATES],
    ] as const) {
      test(`the ${screens} read with data in them`, async ({ page }) => {
        test.slow();
        await restoreInventedData(page);
        await expectStatesToRead(page, states);
      });
    }
  });
}
