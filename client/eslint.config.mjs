import { existsSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { FlatCompat } from "@eslint/eslintrc";
import retiredStyling from "./eslint/retiredStyling.mjs";
import filesWithCommentsBeforeTheRule from "./eslint.comments-baseline.mjs";
import filesNotMigratedToTheTheme from "./eslint.styling-baseline.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const compat = new FlatCompat({
  baseDirectory: __dirname,
});

const TOOL_DIRECTIVES = /^[\s*]*(@jest-environment|eslint-|@ts-(expect-error|ignore|nocheck)|@license|@preserve|global\s)/;

const plenify = {
  rules: {
    "no-comments": {
      meta: {
        type: "suggestion",
        messages: {
          comment:
            "Express this through names instead of a comment; comments go stale. Tool directives (@jest-environment, eslint-*, @ts-expect-error, @license) are allowed.",
        },
        schema: [],
      },
      create(context) {
        return {
          Program() {
            for (const comment of context.sourceCode.getAllComments()) {
              if (comment.type === "Shebang" || TOOL_DIRECTIVES.test(comment.value)) continue;
              context.report({ loc: comment.loc, messageId: "comment" });
            }
          },
        };
      },
    },
  },
};

const deletedFiles = filesNotMigratedToTheTheme.filter((file) => !existsSync(join(__dirname, file)));
if (deletedFiles.length) {
  throw new Error(`These files are gone; remove them from eslint.styling-baseline.mjs: ${deletedFiles.join(", ")}`);
}

const eslintConfig = [
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    plugins: { plenify },
    rules: { "plenify/no-comments": "error" },
  },
  ...(filesWithCommentsBeforeTheRule.length
    ? [{ files: filesWithCommentsBeforeTheRule, rules: { "plenify/no-comments": "off" } }]
    : []),
  ...retiredStyling({ theme: "app/styles/theme.ts", baseline: filesNotMigratedToTheTheme }),
];

export default eslintConfig;
