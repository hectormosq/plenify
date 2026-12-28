/** @jest-environment node */
import * as typescriptParser from "@typescript-eslint/parser";
import { Linter } from "eslint";
import browserStorage from "./browserStorage.mjs";

const lint = (code: string, filename = "app/a.js") =>
  new Linter({ configType: "flat" })
    .verify(
      code,
      [
        { languageOptions: { globals: { window: "readonly", localStorage: "readonly" } } },
        ...browserStorage({ registry: "app/registry.js" }),
      ] as Linter.Config[],
      { filename }
    )
    .map(({ message }) => message);

const REGISTRY_ONLY = expect.stringContaining("app/registry.js");

describe("browser storage outside the registry", () => {
  it.each([
    ["localStorage", 'localStorage.setItem("invented", "1");'],
    ["sessionStorage", 'sessionStorage.getItem("invented");'],
    ["indexedDB", 'indexedDB.open("invented");'],
    ["window.localStorage", "window.localStorage.clear();"],
    ["globalThis.indexedDB", "const db = globalThis.indexedDB;"],
    ["self.sessionStorage", 'self["sessionStorage"].clear();'],
    ["a destructured window", "const { localStorage: kept } = window;"],
    ["TinyBase's IndexedDB persister", 'import { createIndexedDbPersister } from "tinybase/persisters/persister-indexed-db";'],
    ["TinyBase's browser persister", 'import { createLocalPersister } from "tinybase/persisters/persister-browser";'],
    ["a re-export of a persister", 'export * from "tinybase/persisters/persister-indexed-db";'],
    ["a dynamic import of one", 'const persisters = import("tinybase/persisters/persister-indexed-db");'],
    ["TinyBase's OPFS persister", 'import { createOpfsPersister } from "tinybase/persisters/persister-file";'],
  ])("rejects %s", (_, code) => {
    expect(lint(code)).toEqual([REGISTRY_ONLY]);
  });

  it.each([
    ["a property of the same name", "const a = options.localStorage; const b = { indexedDB: 1 };"],
    ["a local of the same name", "const read = (localStorage) => localStorage.getItem('a');"],
    ["other imports from TinyBase", 'import { createStore } from "tinybase";'],
  ])("accepts %s", (_, code) => {
    expect(lint(code)).toEqual([]);
  });

  it("accepts all of it in the registry", () => {
    const code = 'import "tinybase/persisters/persister-indexed-db"; indexedDB.open("a"); localStorage.clear();';
    expect(lint(code, "app/registry.js")).toEqual([]);
  });

  it("accepts it in tests", () => {
    expect(lint("localStorage.clear();", "app/a.test.js")).toEqual([]);
  });

  it("accepts a type-only import of a persister", () => {
    const tsLint = new Linter({ configType: "flat" }).verify(
      'import type { IndexedDbPersister } from "tinybase/persisters/persister-indexed-db";\nexport type Kept = IndexedDbPersister;',
      [
        { files: ["**/*.ts"], languageOptions: { parser: typescriptParser } },
        ...browserStorage({ registry: "app/registry.ts" }),
      ] as Linter.Config[],
      { filename: "app/a.ts" }
    );
    expect(tsLint).toEqual([]);
  });
});
