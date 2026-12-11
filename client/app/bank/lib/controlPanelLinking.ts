import type { BankConnection } from "./wire";

export const DEMO_PROVIDER = "mock";

export const CONTROL_PANEL_LINKING_GUIDE =
  "https://github.com/hectormosq/plenify/blob/main/docs/bank-sync-setup.md#1-link-your-accounts-in-the-enable-banking-control-panel";

export const needsControlPanelLinking = (connection: Pick<BankConnection, "provider" | "accounts">) =>
  connection.provider !== DEMO_PROVIDER && connection.accounts.length === 0;
