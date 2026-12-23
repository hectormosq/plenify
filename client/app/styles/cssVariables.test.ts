/**
 * @jest-environment node
 */
import { readdirSync, readFileSync } from "fs";
import { join } from "path";
import theme from "./theme";

const APP = join(__dirname, "..");
const SOURCE = /(?<!\.test)\.(s?css|tsx?)$/;
const USE = /var\(\s*(--[\w-]+)/g;
const DEFINITION = /(--[\w-]+)["']?\s*:/g;

const sources = readdirSync(APP, { recursive: true, encoding: "utf8" })
  .filter((file) => SOURCE.test(file))
  .map((file) => readFileSync(join(APP, file), "utf8"));

const named = (pattern: RegExp) => [...new Set(sources.flatMap((text) => Array.from(text.matchAll(pattern), ([, name]) => name)))];

const publishedByTheTheme = theme.generateStyleSheets().flatMap((sheet) => JSON.stringify(sheet).match(/--pl-[\w-]+/g) ?? []);

describe("CSS variables of the app", () => {
  it("are all defined, by the theme or by the app, where they are used", () => {
    const defined = new Set([...publishedByTheTheme, ...named(DEFINITION)]);

    expect(named(USE).filter((name) => !defined.has(name))).toEqual([]);
  });

  it("are all used when the app defines them itself", () => {
    const used = new Set(named(USE));

    expect(named(DEFINITION).filter((name) => !used.has(name))).toEqual([]);
  });
});
