/** @jest-environment node */
import { Linter } from "eslint";
import retiredStyling from "./retiredStyling.mjs";

const THEME = "app/styles/theme.ts";

const JSX: Linter.Config = { files: ["**/*.jsx"], languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } } };

const lint = (filename: string, code: string, baseline: string[] = []) =>
  new Linter({ configType: "flat" })
    .verify(code, [JSX, ...retiredStyling({ theme: THEME, baseline })] as Linter.Config[], { filename })
    .map(({ message }) => message);

const STYLED = expect.stringContaining("SCSS module");
const MUI_CLASS = expect.stringContaining("MUI's internal classes");
const COLOR = expect.stringContaining("var(--pl-");

describe("styled()", () => {
  it.each([
    ["Emotion", 'import styled from "@emotion/styled";'],
    ["MUI", 'import { Card, styled } from "@mui/material";'],
    ["MUI under another name", 'import { styled as make } from "@mui/material/styles";'],
  ])("rejects the one from %s", (_, code) => {
    expect(lint("app/Card.js", code)).toEqual([STYLED]);
  });

  it("accepts other imports from MUI", () => {
    expect(lint("app/Card.js", 'import { Card } from "@mui/material";')).toEqual([]);
  });
});

describe("MUI's internal classes", () => {
  it.each([
    [":global in an SCSS module", "app/a.module.scss", ".card {\n  // note\n  :global(.MuiCard-root) { margin: 0; }\n}"],
    ["a :global block", "app/a.module.scss", ":global {\n  .Mui-selected { margin: 0; }\n}"],
    ["a CSS module", "app/a.module.css", ":global(.MuiCard-root) { margin: 0; }"],
    ["a selector in sx", "app/a.js", 'const sx = { "& .MuiTab-root": { minWidth: 0 } };'],
    ["a computed selector", "app/a.js", "const sx = { [`&.Mui-selected`]: { minWidth: 0 } };"],
    ["MUI's class constants", "app/a.js", "const sx = { [`& .${tabClasses.root}`]: { minWidth: 0 } };"],
  ])("rejects an override through %s", (_, filename, code) => {
    expect(lint(filename, code)).toEqual([MUI_CLASS]);
  });

  it("accepts other classes, and looking a MUI class up", () => {
    expect(lint("app/a.module.scss", ".card :global(.dark) { margin: 0; }")).toEqual([]);
    expect(lint("app/a.js", 'document.querySelector(".MuiCard-root");')).toEqual([]);
  });
});

describe("literal colors", () => {
  it.each([
    ["a hex value", ".a { color: #1a1f25; }"],
    ["a color function", ".a { box-shadow: 0 1px 2px rgba(0, 0, 0, 0.1); }"],
    ["a modern color function", ".a { color: oklch(0.7 0.1 200); }"],
    ["a name", ".a { border: 1px solid red; }"],
    ["a name inside color-mix", ".a { color: color-mix(in srgb, var(--pl-card), white 5%); }"],
    ["a CSS variable", ":root { --text: #171717; }"],
    ["a Sass variable", "$text: #171717;"],
    ["a Sass map", "$colors: (text: #171717);"],
    ["a mixin argument", ".a { @include outline(#171717); }"],
    ["a var() fallback", ".a { color: var(--pl-text, #171717); }"],
  ])("rejects %s in a style sheet", (_, code) => {
    expect(lint("app/a.module.scss", code)).toEqual([COLOR]);
  });

  it.each([
    ["a role", ".a { color: var(--pl-text); }"],
    ["keywords that take no color of their own", ".a { color: currentColor; background: transparent; }"],
    ["Sass interpolation", ".a { width: calc(100% - #{$add}); }"],
    ["an id selector", "#fade { margin: 0; }"],
    ["a fragment in a URL", '.a { mask: url(icons.svg#fade); background: url("icons.svg#fade"); }'],
    ["names that contain a color's", ".a { white-space: nowrap; animation: fade-red 1s; color: var(--red); margin: $red; }"],
    ["comments", ".a {\n  // was #fff\n  margin: 0; /* red */\n}"],
  ])("accepts %s in a style sheet", (_, code) => {
    expect(lint("app/a.module.scss", code)).toEqual([]);
  });

  it.each([
    ["a hex value", 'const text = "#ddd6cb";'],
    ["a color function", 'const shadow = "0 8px 24px rgb(1, 4, 9)";'],
    ["a template", "const border = `1px solid #30363d`;"],
    ["a name in a style", 'const sx = { color: "white" };'],
    ["a name in a conditional style", 'const sx = { borderColor: failed ? "red" : undefined };'],
    ["a name in a computed style", "const row = { backgroundColor: `color-mix(in srgb, var(--pl-card), white ${depth}%)` };"],
    ["a name in a CSS variable", 'const style = { "--accent": "red" };'],
    ["a name in a filter", 'const sx = { filter: "drop-shadow(0 0 2px black)" };'],
    ["a name as a default", 'const Icon = ({ color = "red" }) => color;'],
    ["a name assigned to an element", 'icon.style.color = "red";'],
    ["a name in a prop", 'const icon = <Icon color="white" />;'],
    ["a name in a prop expression", 'const icon = <Icon stroke={"black"} />;'],
  ])("rejects %s in TypeScript", (_, code) => {
    expect(lint("app/a.jsx", code)).toEqual([COLOR]);
  });

  it.each([
    ["a palette role", 'const sx = { color: "error.main", bgcolor: "grey.500" };'],
    ["a color computed at run time", "const sx = { color: `rgba(${red}, ${green}, ${blue}, 1)` };"],
    ["a name that is not a color", 'const category = { keywords: "orange", name: "red" };'],
    ["a fragment in a link", 'const link = <a href="#add">Add</a>;'],
    ["a fragment in a path", 'router.push("/transactions#add");'],
    ["a reference to an SVG gradient", 'const icon = <path fill="url(#fade)" />;'],
    ["a prop whose name contains fill", 'const user = <User profile="Orange" />;'],
  ])("accepts %s in TypeScript", (_, code) => {
    expect(lint("app/a.jsx", code)).toEqual([]);
  });

  it("accepts them in the theme and in the Categories of a test", () => {
    const code = 'const category = { color: "#ff0000" };';
    expect(lint(THEME, code)).toEqual([]);
    expect(lint("app/a.test.ts", code)).toEqual([]);
  });
});

describe("the baseline", () => {
  const RETIRED = ":global(.MuiCard-root) { color: red; }";
  const STALE = expect.stringContaining("eslint.styling-baseline.mjs");

  it.each(["app/a.module.scss", "app/add/[[...id]]/page.module.scss"])("exempts %s, which is on it", (filename) => {
    expect(lint(filename, RETIRED, [filename])).toEqual([]);
    expect(lint(filename, RETIRED, ["app/other.module.scss"])).toEqual([MUI_CLASS, COLOR]);
  });

  it("reports a file on it that no longer breaks any rule", () => {
    expect(lint("app/a.module.scss", ".a { margin: 0; }", ["app/a.module.scss"])).toEqual([STALE]);
    expect(lint("app/a.jsx", "const a = 1;", ["app/a.jsx"])).toEqual([STALE]);
  });
});
