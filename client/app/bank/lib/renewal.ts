const KEY = "plenify.bank.renewing";

export const pendingRenewal = {
  remember(connectionId: string | undefined) {
    if (connectionId) sessionStorage.setItem(KEY, connectionId);
    else sessionStorage.removeItem(KEY);
  },
  take(): string | undefined {
    const connectionId = sessionStorage.getItem(KEY) ?? undefined;
    sessionStorage.removeItem(KEY);
    return connectionId;
  },
};
