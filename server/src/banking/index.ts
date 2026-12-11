import { getBankingConfig } from "./config.js";
import { createBankRouter } from "./router.js";
import { BankProvider } from "./providers/BankProvider.js";
import { MockProvider } from "./providers/mock/MockProvider.js";
import { EnableBankingProvider } from "./providers/enableBanking/EnableBankingProvider.js";

function createRealProvider(): BankProvider | undefined {
  const { applicationId, privateKeyPem, baseUrl } = getBankingConfig().enableBanking;
  if (!applicationId || !privateKeyPem) return undefined;
  return new EnableBankingProvider(applicationId, privateKeyPem, baseUrl);
}

export const bankingEnabled = () => Boolean(process.env.BANK_API_KEY);

export function bankRouter() {
  const config = getBankingConfig();
  const realProvider = createRealProvider();
  if (!config.tokenKey) {
    console.warn("[bank] BANK_TOKEN_KEY is not set — /bank routes will answer 503");
  }
  if (config.realBankUsers.length && !realProvider) {
    console.warn(
      "[bank] REAL_BANK_USERS is set but ENABLE_BANKING_APP_ID or the private key is missing — everyone gets the mock"
    );
  }
  console.log(
    `[bank] real provider: ${realProvider ? `enablebanking for ${config.realBankUsers.length} user(s)` : "off"}; everyone else: mock`
  );
  return createBankRouter({
    mockProvider: new MockProvider(),
    realProvider,
    realBankUsers: config.realBankUsers,
    apiKey: config.apiKey,
    tokenKey: config.tokenKey,
    redirectUrl: config.redirectUrl,
    initialHistoryDays: config.initialHistoryDays,
  });
}
