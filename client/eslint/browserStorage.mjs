const STORAGE_GLOBALS = new Set(["localStorage", "sessionStorage", "indexedDB"]);
const GLOBAL_OBJECTS = new Set(["window", "globalThis", "self"]);
const STORING_PERSISTERS = /^tinybase\/persisters\/persister-(indexed-db|browser|file|sqlite-wasm|pglite)\b/;

const nameOf = (node) => (node?.type === "Identifier" ? node.name : node?.type === "Literal" ? node.value : undefined);
const isGlobalObject = (node) => node?.type === "Identifier" && GLOBAL_OBJECTS.has(node.name);

const noBrowserStorage = {
  meta: {
    type: "problem",
    messages: {
      outsideRegistry:
        "Only {{registry}} may use browser storage: add the name there, so that Delete my data removes it too.",
    },
    schema: [{ type: "object", properties: { registry: { type: "string" } }, additionalProperties: false }],
  },
  create(context) {
    const [{ registry }] = context.options;
    const report = (node) => context.report({ node, messageId: "outsideRegistry", data: { registry } });
    const rejectPersister = (node) => {
      if (node.importKind !== "type" && STORING_PERSISTERS.test(String(node.source?.value ?? ""))) report(node);
    };

    const reportGlobalUses = (scope) => {
      const unresolved = scope.through.map((reference) => reference.identifier);
      const builtIn = scope.variables
        .filter((variable) => variable.defs.length === 0)
        .flatMap((variable) => variable.references.map((reference) => reference.identifier));
      for (const identifier of new Set([...unresolved, ...builtIn])) {
        if (STORAGE_GLOBALS.has(identifier.name)) report(identifier);
      }
    };

    return {
      Program(node) {
        reportGlobalUses(context.sourceCode.getScope(node));
      },
      MemberExpression(node) {
        if (isGlobalObject(node.object) && STORAGE_GLOBALS.has(nameOf(node.property))) report(node);
      },
      VariableDeclarator(node) {
        if (node.id.type !== "ObjectPattern" || !isGlobalObject(node.init)) return;
        for (const property of node.id.properties) {
          if (STORAGE_GLOBALS.has(nameOf(property.key))) report(property);
        }
      },
      ImportDeclaration: rejectPersister,
      ExportAllDeclaration: rejectPersister,
      ExportNamedDeclaration: rejectPersister,
      ImportExpression: rejectPersister,
    };
  },
};

export default function browserStorage({ registry }) {
  return [
    {
      files: ["**/*.{js,jsx,mjs,ts,tsx}"],
      ignores: [registry, "**/*.test.{js,jsx,ts,tsx}", "test/**"],
      plugins: { "plenify-storage": { rules: { "no-browser-storage": noBrowserStorage } } },
      rules: { "plenify-storage/no-browser-storage": ["error", { registry }] },
    },
  ];
}
