"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { plenifyService } from "@app/services";
import {
  AccountTarget,
  accountIdFor,
  AccountView,
  defaultAccountTarget,
  listAccounts,
} from "@app/services/bankIngest";
import { isCompleteTarget } from "@app/components/accounts/AccountPicker";

export function useAccountTarget(enabled: boolean, suggestedCurrency: string, currentAccountId?: string) {
  const [target, setTarget] = useState<AccountTarget | null>(null);
  const chosenAccountId = target?.action === "addTo" ? target.accountId : "";

  const accounts: AccountView[] = useMemo(
    () =>
      enabled
        ? listAccounts(plenifyService).filter(
            (account) => !account.sample || account.id === currentAccountId || account.id === chosenAccountId
          )
        : [],
    [enabled, currentAccountId, chosenAccountId]
  );

  useEffect(() => {
    if (!enabled) return;
    setTarget(
      currentAccountId
        ? { action: "addTo", accountId: currentAccountId }
        : defaultAccountTarget(
            listAccounts(plenifyService).filter((account) => !account.sample),
            suggestedCurrency
          )
    );
  }, [enabled, currentAccountId, suggestedCurrency]);

  const resolveAccountId = useCallback(() => {
    if (!isCompleteTarget(target)) return undefined;
    const accountId = accountIdFor(plenifyService, target);
    setTarget({ action: "addTo", accountId });
    return accountId;
  }, [target]);

  return { target, setTarget, accounts, resolveAccountId };
}
