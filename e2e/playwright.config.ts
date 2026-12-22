import { defineConfig } from "@playwright/test";

const CLIENT_PORT = 3002;
const SERVER_PORT = 3202;
const clientUrl = `http://localhost:${CLIENT_PORT}`;

const noRealBank = {
  REAL_BANK_USERS: "",
  ENABLE_BANKING_APP_ID: "",
  ENABLE_BANKING_PRIVATE_KEY_PATH: "",
  ENABLE_BANKING_PRIVATE_KEY_B64: "",
};
const dummySecrets = {
  BANK_API_KEY: "e2e-api-key",
  BANK_TOKEN_KEY: "e2e-token-key",
  NEXTAUTH_SECRET: "e2e-nextauth-secret",
  GOOGLE_CLIENT_ID: "",
  GOOGLE_CLIENT_SECRET: "",
};

export default defineConfig({
  testDir: "./tests",
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: true,
  workers: 2,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: clientUrl,
    locale: "en-GB",
    timezoneId: "UTC",
    contextOptions: { reducedMotion: "reduce" },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: [
    {
      name: "server",
      command: "npx tsx src/app.ts",
      cwd: "../server",
      port: SERVER_PORT,
      stdout: "pipe",
      env: { ...noRealBank, ...dummySecrets, PORT: String(SERVER_PORT), BANK_REDIRECT_URL: `${clientUrl}/bank/callback` },
    },
    {
      name: "client",
      command: `npx next dev --turbopack -p ${CLIENT_PORT}`,
      cwd: "../client",
      port: CLIENT_PORT,
      timeout: 120_000,
      env: {
        ...dummySecrets,
        BANK_ENABLED: "true",
        API_URL: `http://localhost:${SERVER_PORT}`,
        NEXTAUTH_URL: clientUrl,
        NEXT_DIST_DIR: ".next-e2e",
        NEXT_TELEMETRY_DISABLED: "1",
      },
    },
  ],
});
