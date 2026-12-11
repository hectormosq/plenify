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

export interface BankingConfig {
  realBankUsers: string[];
  /** Shared secret the Next.js proxy sends; requests without it are rejected. */
  apiKey?: string;
  tokenKey?: string;
  /** Where the bank sends the user back after login (the /bank/callback page). */
  redirectUrl: string;
  initialHistoryDays: number;
  enableBanking: {
    applicationId?: string;
    privateKeyPem?: string;
    baseUrl: string;
  };
}

export const parseRealBankUsers = (value: string | undefined): string[] =>
  (value ?? "")
    .split(",")
    .map((sub) => sub.trim())
    .filter(Boolean);

export function readPrivateKeyPem(env: Record<string, string | undefined>): string | undefined {
  if (env.ENABLE_BANKING_PRIVATE_KEY_B64) {
    return Buffer.from(env.ENABLE_BANKING_PRIVATE_KEY_B64.replace(/\s/g, ""), "base64").toString("utf8");
  }
  if (env.ENABLE_BANKING_PRIVATE_KEY_PATH) {
    const keyPath = path.resolve(process.cwd(), env.ENABLE_BANKING_PRIVATE_KEY_PATH);
    if (fs.existsSync(keyPath)) return fs.readFileSync(keyPath, "utf8");
    console.warn(`[bank] ENABLE_BANKING_PRIVATE_KEY_PATH points to ${keyPath}, which does not exist; the real provider is off`);
  }
  return undefined;
}

export function getBankingConfig(): BankingConfig {
  return {
    realBankUsers: parseRealBankUsers(process.env.REAL_BANK_USERS),
    apiKey: process.env.BANK_API_KEY,
    tokenKey: process.env.BANK_TOKEN_KEY,
    redirectUrl:
      process.env.BANK_REDIRECT_URL ?? "http://localhost:3000/bank/callback",
    initialHistoryDays: Number(process.env.BANK_INITIAL_HISTORY_DAYS ?? 90),
    enableBanking: {
      applicationId: process.env.ENABLE_BANKING_APP_ID,
      privateKeyPem: readPrivateKeyPem(process.env),
      baseUrl:
        process.env.ENABLE_BANKING_BASE_URL ?? "https://api.enablebanking.com",
    },
  };
}
