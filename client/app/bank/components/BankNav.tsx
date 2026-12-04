"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Button, CircularProgress } from "@mui/material";
import RefreshIcon from "@mui/icons-material/Refresh";
import dayjs from "dayjs";
import relativeTime from "dayjs/plugin/relativeTime";
import { usePlenifyState } from "@app/hooks/usePlenifyState";
import classes from "../bank.module.scss";

dayjs.extend(relativeTime);

const LINKS = [
  { href: "/bank", label: "Transactions" },
  { href: "/bank/overview", label: "Overview" },
  { href: "/bank/connections", label: "Connections" },
];

export default function BankNav() {
  const pathname = usePathname();
  const { syncBanks, bankSyncing, bankSync, idle } = usePlenifyState();

  return (
    <div className={classes.navWrapper}>
      <nav className={classes.nav}>
        <span className={classes.badge}>Bank sync · beta</span>
        {LINKS.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            className={`${classes.navLink} ${pathname === l.href ? classes.navLinkActive : ""}`}
          >
            {l.label}
          </Link>
        ))}
        <span className={classes.spacer} />
        <span className={classes.muted}>
          {bankSync
            ? `Synced ${dayjs(bankSync.syncedAt).fromNow()} · ${bankSync.created} new`
            : "Not synced in this session"}
        </span>
        <Button
          variant="outlined"
          size="small"
          // Only waits for the app to load or a Sync in flight; the next press always fetches.
          disabled={!idle || bankSyncing}
          onClick={syncBanks}
          startIcon={bankSyncing ? <CircularProgress size={14} /> : <RefreshIcon />}
        >
          {bankSyncing ? "Syncing…" : "Refresh"}
        </Button>
      </nav>
      {bankSync?.failure && (
        <div className={classes.alert} role="alert">
          {bankSync.failure}
        </div>
      )}
      {bankSync && bankSync.errors.length > 0 && (
        <div className={classes.warning} role="status">
          {bankSync.errors.map((e, i) => (
            <div key={`${e.connectionId}-${e.accountId}-${i}`}>
              {e.message} (<Link href="/bank/connections">connections</Link>)
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
