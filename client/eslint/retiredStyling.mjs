import { hasColorCode, hasColorName, hasLiteralColor } from "./literalColors.mjs";
import * as styleSheetParser from "./styleSheetParser.mjs";

const MUI_CLASS = /\.Mui[A-Z-]/;
const HOLDS_A_COLOR = /color|background|border|outline|shadow|^(?:fill|stroke|filter)$|^--/i;
const SASS_AT_RULE_WITH_VALUES = /^(?:include|return|each|if|else|mixin|function|use|forward)$/;
const PASSES_ITS_VALUE_ON = new Set([
  "ArrayExpression",
  "ArrowFunctionExpression",
  "ConditionalExpression",
  "JSXExpressionContainer",
  "LogicalExpression",
  "TemplateLiteral",
  "TSAsExpression",
]);

const importsStyled = ({ source, specifiers }) =>
  source.value.startsWith("@emotion/styled") ||
  /^@mui\/.*\/styled$/.test(source.value) ||
  (source.value.startsWith("@mui/") && specifiers.some(({ imported }) => imported?.name === "styled"));

const textIn = (node) => {
  if (node.type === "TemplateLiteral") return node.quasis.map(({ value }) => value.raw).join("${}");
  return typeof node.value === "string" ? node.value : "";
};

const selectsMuiClass = (key) =>
  MUI_CLASS.test(textIn(key)) ||
  (key.type === "TemplateLiteral" && key.expressions.some(({ object }) => /Classes$/.test(object?.name)));

const nameOfTarget = (node) => {
  let value = node;
  while (PASSES_ITS_VALUE_ON.has(value.parent.type)) value = value.parent;
  const holder = value.parent;
  if (holder.type === "Property" && holder.value === value) return holder.key.name ?? textIn(holder.key);
  if (holder.type === "AssignmentPattern") return holder.left.name ?? "";
  if (holder.type === "AssignmentExpression") return holder.left.property?.name ?? holder.left.name ?? "";
  if (holder.type === "JSXAttribute") return String(holder.name.name);
  if (holder.type === "VariableDeclarator") return holder.id.name ?? "";
  return "";
};

const asGlob = (file) => file.replace(/[[\]]/g, "\\$&");

const startOf = ({ source: { start } }) => ({ line: start.line, column: start.column - 1 });

const inStyleSheet = (styleSheet, report) => ({
  Program() {
    styleSheet.walk((node) => {
      const reportNode = (messageId) => report({ loc: startOf(node) }, messageId);
      if (node.type === "rule" && MUI_CLASS.test(node.selector)) reportNode("muiClass");
      if (node.type === "decl" && hasLiteralColor(node.value)) reportNode("literalColor");
      if (node.type === "atrule" && SASS_AT_RULE_WITH_VALUES.test(node.name) && hasLiteralColor(node.params)) reportNode("literalColor");
    });
  },
});

const inScript = (report) => {
  const reportLiteralColor = (node) => {
    const text = textIn(node);
    const target = nameOfTarget(node);
    if (target === "href") return;
    if (hasColorCode(text) || (HOLDS_A_COLOR.test(target) && hasColorName(text))) report({ node }, "literalColor");
  };
  return {
    ImportDeclaration(node) {
      if (importsStyled(node)) report({ node }, "styled");
    },
    Property({ key }) {
      if (selectsMuiClass(key)) report({ node: key }, "muiClass");
    },
    Literal: reportLiteralColor,
    TemplateLiteral: reportLiteralColor,
  };
};

const noRetiredStyling = {
  meta: {
    type: "problem",
    messages: {
      styled:
        "styled() is retired. Lay out with an SCSS module, and set how MUI components look in the theme ({{theme}}).",
      muiClass: "Don't override MUI's internal classes. Set how MUI components look in the theme ({{theme}}).",
      literalColor:
        "Only the theme ({{theme}}) holds literal colors. Ask for a role: var(--pl-…), or a palette role in MUI props.",
      stale: "This file no longer uses a retired styling method. Remove it from eslint.styling-baseline.mjs.",
    },
    schema: [
      {
        type: "object",
        properties: { theme: { type: "string" }, allowed: { type: "array", items: { type: "string" } } },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const [{ theme, allowed = [] }] = context.options;
    const { isInStylingBaseline } = context.settings;
    let usesRetiredStyling = false;
    const report = (where, messageId) => {
      if (allowed.includes(messageId)) return;
      usesRetiredStyling = true;
      if (!isInStylingBaseline) context.report({ ...where, messageId, data: { theme } });
    };
    const { styleSheet } = context.sourceCode.parserServices;
    return {
      ...(styleSheet ? inStyleSheet(styleSheet, report) : inScript(report)),
      "Program:exit"(node) {
        if (isInStylingBaseline && !usesRetiredStyling) context.report({ node, messageId: "stale" });
      },
    };
  },
};

export default function retiredStyling({ theme, baseline }) {
  const rule = (options) => ({ "plenify-styling/no-retired-styling": ["error", { theme, ...options }] });
  return [
    { files: ["**/*.{css,scss}"], languageOptions: { parser: styleSheetParser } },
    {
      files: ["**/*.{js,jsx,ts,tsx,css,scss}"],
      plugins: { "plenify-styling": { rules: { "no-retired-styling": noRetiredStyling } } },
      rules: rule(),
    },
    { files: ["**/*.test.{ts,tsx}"], rules: rule({ allowed: ["literalColor"] }) },
    { files: [theme], rules: rule({ allowed: ["literalColor", "muiClass"] }) },
    ...(baseline.length ? [{ files: baseline.map(asGlob), settings: { isInStylingBaseline: true } }] : []),
  ];
}
