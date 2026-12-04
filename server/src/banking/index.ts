import { getBankingConfig } from "./config.js";
import { createBankRouter } from "./router.js";
import { BankProvider } from "./providers/BankProvider.js";
import { MockProvider } from "./providers/mock/MockProvider.js";
import { EnableBankingProvider } from "./providers/enableBanking/EnableBankingProvider.js";

function createProvider(): BankProvider {
  const config = getBankingConfig();
  if (config.provider === "enablebanking") {
    const { applicationId, privateKeyPath, baseUrl } = config.enableBanking;
    if (!applicationId || !privateKeyPath) {
      throw new Error(
        "BANK_PROVIDER=enablebanking needs ENABLE_BANKING_APP_ID and ENABLE_BANKING_PRIVATE_KEY_PATH"
      );
    }
    return new EnableBankingProvider(applicationId, privateKeyPath, baseUrl);
  }
  return new MockProvider();
}

/** Bank sync is only mounted when BANK_PROVIDER is set (server/.env), so deployments without it are unaffected. */
export const bankingEnabled = () => Boolean(process.env.BANK_PROVIDER);

export function bankRouter() {
  const config = getBankingConfig();
  const provider = createProvider();
  if (!config.apiKey) {
    console.warn("[bank] BANK_API_KEY is not set — /bank routes will reject every request");
  }
  if (!config.tokenKey) {
    console.warn("[bank] BANK_TOKEN_KEY is not set — /bank routes will answer 503");
  }
  console.log(`[bank] provider: ${provider.id}`);
  return createBankRouter({
    provider,
    apiKey: config.apiKey,
    tokenKey: config.tokenKey,
    redirectUrl: config.redirectUrl,
    initialHistoryDays: config.initialHistoryDays,
  });
}
