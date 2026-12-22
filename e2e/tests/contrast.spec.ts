import { expect, Page, test } from "@playwright/test";
import axe from "axe-core";
import knownPairs from "./contrast-baseline.json" with { type: "json" };
import { connectDemoBank } from "./demoBank.js";

const SCREENS = [
  "/dashboard",
  "/overview",
  "/transaction-list",
  "/admin/add",
  "/admin/upload",
  "/admin/accounts",
  "/admin/categories",
  "/bank/connections",
  "/sources/skipped",
  "/profile",
];

const CATEGORY_CHIPS = ".MuiChip-root";

declare global {
  interface Window {
    axe: typeof axe;
  }
}

interface ContrastData {
  fgColor: string;
  bgColor: string;
}

async function unreadablePairsOn(page: Page, screen: string) {
  await page.mouse.move(0, 0);
  await page.goto(screen);
  await page.waitForLoadState("networkidle");
  await page.evaluate(axe.source);
  const { violations } = await page.evaluate(
    (context) => window.axe.run(context, { runOnly: ["color-contrast"], resultTypes: ["violations"] }),
    { exclude: [["nextjs-portal"], [CATEGORY_CHIPS]] },
  );
  return violations
    .flatMap(({ nodes }) => nodes)
    .map((node) => {
      const { fgColor, bgColor } = node.any[0].data as ContrastData;
      return { pair: `${screen} ${fgColor} on ${bgColor}`, element: node.html.slice(0, 160) };
    });
}

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`${colorScheme} color scheme`, () => {
    test.use({ colorScheme });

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
  });
}
