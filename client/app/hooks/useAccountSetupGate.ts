"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { plenifyService } from "@app/services";
import { hasTransactionsWithoutAccount } from "@app/services/legacyAccounts";
import { usePlenifyState } from "./usePlenifyState";

export const ACCOUNT_SETUP_PATH = "/accounts/setup";

export function useAccountSetupGate() {
  const router = useRouter();
  const pathname = usePathname();
  const { storeReady } = usePlenifyState();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!storeReady) return;
    if (hasTransactionsWithoutAccount(plenifyService)) {
      router.replace(`${ACCOUNT_SETUP_PATH}?next=${encodeURIComponent(pathname)}`);
      return;
    }
    setReady(true);
  }, [storeReady, router, pathname]);

  return ready;
}
