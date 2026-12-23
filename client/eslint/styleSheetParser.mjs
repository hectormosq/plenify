import scss from "postcss-scss";

export const meta = { name: "plenify-style-sheet-parser", version: "1.0.0" };

export function parseForESLint(code, { filePath }) {
  const lines = code.split(/\r\n|\n/);
  return {
    ast: {
      type: "Program",
      sourceType: "module",
      body: [],
      tokens: [],
      comments: [],
      range: [0, code.length],
      loc: { start: { line: 1, column: 0 }, end: { line: lines.length, column: lines.at(-1).length } },
    },
    services: { styleSheet: scss.parse(code, { from: filePath }) },
  };
}
