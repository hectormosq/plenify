import { Page } from "@playwright/test";

const WCAG_AA_TEXT = 4.5;

export function unreadableChartTextShown(page: Page, screen: string) {
  return page.locator("main svg:not(.MuiSvgIcon-root) text").evaluateAll(
    (nodes, { screen, minimumRatio }) => {
      const channels = (color: string) => color.match(/[\d.]+/g)!.map(Number);
      const luminance = (color: string) => {
        const [red, green, blue] = channels(color)
          .slice(0, 3)
          .map((value) => value / 255)
          .map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
        return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
      };
      const isPainted = (color: string) => channels(color)[3] !== 0;
      const backgroundOf = (element: Element | null): string => {
        if (!element) return "rgb(255, 255, 255)";
        const { backgroundColor } = getComputedStyle(element);
        return isPainted(backgroundColor) ? backgroundColor : backgroundOf(element.parentElement);
      };
      return nodes
        .filter((node) => node.textContent?.trim())
        .flatMap((node) => {
          const { fill } = getComputedStyle(node);
          const background = backgroundOf(node);
          const [darker, lighter] = [luminance(fill), luminance(background)].sort((a, b) => a - b);
          return (lighter + 0.05) / (darker + 0.05) >= minimumRatio
            ? []
            : [`${screen} chart text "${node.textContent}" ${fill} on ${background}`];
        });
    },
    { screen, minimumRatio: WCAG_AA_TEXT },
  );
}
