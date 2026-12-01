// Jest config for the bank-sync MVP tests only (kept separate so the existing
// jest.config.ts stays untouched). Run: npx jest -c jest.banking.config.cjs
module.exports = {
  preset: "ts-jest",
  testEnvironment: "node",
  roots: ["<rootDir>/__test__/banking"],
  // Source files use Node16-style ".js" import suffixes that point to .ts files.
  moduleNameMapper: { "^(\\.{1,2}/.*)\\.js$": "$1" },
  transform: {
    "^.+\\.ts$": ["ts-jest", { tsconfig: { module: "commonjs", esModuleInterop: true, strict: true, target: "es2020", skipLibCheck: true } }],
  },
};
