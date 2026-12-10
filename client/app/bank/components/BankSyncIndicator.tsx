"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Badge, CircularProgress, Tooltip } from "@mui/material";
import SyncIcon from "@mui/icons-material/Sync";
import dayjs from "dayjs";
import relativeTime from "dayjs/plugin/relativeTime";
import { usePlenifyState } from "@app/hooks/usePlenifyState";
import { tokenStore } from "../lib/tokenStore";
import { lastBankSync } from "../lib/lastBankSync";

dayjs.extend(relativeTime);

export default function BankSyncIndicator() {
  const { bankSyncing, bankSync } = usePlenifyState();
  const [storedConnectionCount, setStoredConnectionCount] = useState(0);
  const [lastSyncAt, setLastSyncAt] = useState<number>();

  useEffect(() => {
    tokenStore
      .list()
      .then((tokens) => setStoredConnectionCount(tokens.length))
      .catch(() => setStoredConnectionCount(0));
    setLastSyncAt(bankSync?.syncedAt ?? lastBankSync.read());
  }, [bankSync]);

  const connectionCount = bankSync?.connectionCount ?? storedConnectionCount;
  if (!connectionCount && !bankSyncing) return null;

  const noticeCount = (bankSync?.notices.length ?? 0) + (bankSync?.failure ? 1 : 0);
  const label = bankSyncing
    ? "Syncing bank data…"
    : lastSyncAt
      ? `Bank data synced ${dayjs(lastSyncAt).fromNow()}`
      : "Bank data not synced yet";

  return (
    <Tooltip title={noticeCount ? `${label} · ${noticeCount} notice${noticeCount > 1 ? "s" : ""}` : label}>
      <Link
        href="/bank/connections"
        aria-label={label}
        style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, opacity: 0.85 }}
      >
        <Badge badgeContent={noticeCount} color="warning">
          {bankSyncing ? <CircularProgress size={18} color="inherit" /> : <SyncIcon fontSize="small" />}
        </Badge>
        <span>{bankSyncing ? "Syncing…" : lastSyncAt ? dayjs(lastSyncAt).fromNow() : "Not synced"}</span>
      </Link>
    </Tooltip>
  );
}
