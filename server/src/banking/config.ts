import fs from "node:fs";
import path from "node:path";

/**
 * Loads `server/.env` (gitignored) once, without overriding variables that are
 * already set in the environment. Uses Node's built-in loader, no dotenv needed.
 */
const envPath = path.resolve(process.cwd(), ".env");
if (fs.existsSync(envPath)) {
  if (typeof process.loadEnvFile === "function") {
    process.loadEnvFile(envPath);
  } else {
    console.warn(
      `[bank] server/.env was not loaded: Node ${process.version} has no process.loadEnvFile (needs >=20.12). Set the variables in the environment instead.`
    );
  }
}

export type ProviderName = "enablebanking" | "mock";

export interface BankingConfig {
  provider: ProviderName;
  /** Shared secret the Next.js proxy sends; requests without it are rejected. */
  apiKey?: string;
  /** Seals connection tokens and signs the pending cookie. Rotating it revokes every token. */
  tokenKey?: string;
  /** Where the bank sends the user back after login (the /bank/callback page). */
  redirectUrl: string;
  initialHistoryDays: number;
  enableBanking: {
    applicationId?: string;
    privateKeyPath?: string;
    baseUrl: string;
  };
}

export function getBankingConfig(): BankingConfig {
  const provider = (process.env.BANK_PROVIDER ?? "mock") as ProviderName;
  return {
    provider,
    apiKey: process.env.BANK_API_KEY,
    tokenKey: process.env.BANK_TOKEN_KEY,
    redirectUrl:
      process.env.BANK_REDIRECT_URL ?? "http://localhost:3000/bank/callback",
    initialHistoryDays: Number(process.env.BANK_INITIAL_HISTORY_DAYS ?? 90),
    enableBanking: {
      applicationId: process.env.ENABLE_BANKING_APP_ID,
      privateKeyPath: process.env.ENABLE_BANKING_PRIVATE_KEY_PATH,
      baseUrl:
        process.env.ENABLE_BANKING_BASE_URL ?? "https://api.enablebanking.com",
    },
  };
}
