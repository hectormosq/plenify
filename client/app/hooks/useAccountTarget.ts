"use client";

import { useCallback, useEffect, useState } from "react";
import { plenifyService } from "@app/services";
import {
  AccountTarget,
  accountIdFor,
  accountsToOffer,
  AccountView,
  defaultAccountTarget,
  targetCurrency,
} from "@app/services/accounts";
import { isCompleteTarget } from "@app/components/accounts/AccountPicker";

export function useAccountTarget(enabled: boolean, suggestedCurrency: string, currentAccountId?: string) {
  const [target, setTarget] = useState<AccountTarget | null>(null);
  const [accounts, setAccounts] = useState<AccountView[]>([]);

  const refreshAccounts = useCallback(
    () => setAccounts(enabled ? accountsToOffer(plenifyService, currentAccountId) : []),
    [enabled, currentAccountId]
  );
  useEffect(refreshAccounts, [refreshAccounts]);

  useEffect(() => {
    if (!enabled) return;
    setTarget(
      currentAccountId
        ? { action: "addTo", accountId: currentAccountId }
        : defaultAccountTarget(accountsToOffer(plenifyService), suggestedCurrency)
    );
  }, [enabled, currentAccountId, suggestedCurrency]);

  const resolveAccountId = useCallback(() => {
    if (!isCompleteTarget(target)) return undefined;
    const accountId = accountIdFor(plenifyService, target);
    if (target.action === "create") refreshAccounts();
    setTarget({ action: "addTo", accountId });
    return accountId;
  }, [target, refreshAccounts]);

  return { target, setTarget, accounts, currency: targetCurrency(target, accounts), resolveAccountId };
}
