import { defineConfig } from "@playwright/test";
import base from "./playwright.config.js";

const OUTPUT = "../artifacts/shots";

export default defineConfig(base, {
  testDir: "./shots",
  timeout: 600_000,
  outputDir: `${OUTPUT}/differences`,
  snapshotPathTemplate: `${OUTPUT}/before/{arg}{ext}`,
  reporter: [["list"], ["html", { open: "never", outputFolder: `${OUTPUT}/report` }]],
  expect: { toHaveScreenshot: { stylePath: "./shots/hidden.css", animations: "disabled", caret: "hide", threshold: 0, maxDiffPixels: 0 } },
  use: { trace: "off", screenshot: "off" },
});
