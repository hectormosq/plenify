"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Badge, CircularProgress, Tooltip } from "@mui/material";
import SyncIcon from "@mui/icons-material/Sync";
import dayjs from "dayjs";
import relativeTime from "dayjs/plugin/relativeTime";
import { usePlenifyState } from "@app/hooks/usePlenifyState";
import { tokenStore } from "../lib/tokenStore";

dayjs.extend(relativeTime);

export default function BankSyncIndicator() {
  const { bankSyncing, bankSync } = usePlenifyState();
  const [connectionCount, setConnectionCount] = useState(0);

  useEffect(() => {
    tokenStore
      .list()
      .then((tokens) => setConnectionCount(tokens.length))
      .catch(() => setConnectionCount(0));
  }, [bankSync, bankSyncing]);

  if (!connectionCount && !bankSyncing) return null;

  const lastSyncAt = bankSync?.syncedAt;

  const noticeCount = (bankSync?.notices.length ?? 0) + (bankSync?.failure ? 1 : 0);
  const shortLabel = bankSyncing ? "Syncing…" : lastSyncAt ? dayjs(lastSyncAt).fromNow() : "Not synced";
  const label = bankSyncing || !lastSyncAt ? `Bank data: ${shortLabel}` : `Bank data synced ${shortLabel}`;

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
        <span>{shortLabel}</span>
      </Link>
    </Tooltip>
  );
}
