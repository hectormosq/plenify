import { sessionItem } from "@app/services/browserStorage";

const renewing = sessionItem("renewingBankConnection");

export const pendingRenewal = {
  remember(connectionId: string | undefined) {
    if (connectionId) renewing.write(connectionId);
    else renewing.remove();
  },
  take(): string | undefined {
    const connectionId = renewing.read() ?? undefined;
    renewing.remove();
    return connectionId;
  },
};
