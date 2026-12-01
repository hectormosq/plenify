"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Button, CircularProgress } from "@mui/material";
import RefreshIcon from "@mui/icons-material/Refresh";
import dayjs from "dayjs";
import relativeTime from "dayjs/plugin/relativeTime";
import { useBankData } from "../lib/BankDataContext";
import classes from "../bank.module.scss";

dayjs.extend(relativeTime);

const LINKS = [
  { href: "/bank", label: "Transactions" },
  { href: "/bank/overview", label: "Overview" },
  { href: "/bank/connections", label: "Connections" },
];

export default function BankNav() {
  const pathname = usePathname();
  const { sync, syncing, lastSyncAt, ready, requestError, syncErrors, lastResult } = useBankData();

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
          {lastSyncAt ? `Synced ${dayjs(lastSyncAt).fromNow()}` : "Never synced"}
          {lastResult && ` · ${lastResult.added} new, ${lastResult.updated} updated`}
        </span>
        <Button
          variant="outlined"
          size="small"
          disabled={!ready || syncing}
          onClick={sync}
          startIcon={syncing ? <CircularProgress size={14} /> : <RefreshIcon />}
        >
          {syncing ? "Syncing…" : "Refresh"}
        </Button>
      </nav>
      {requestError && (
        <div className={classes.alert} role="alert">
          {requestError.message}
          {requestError.status === 401 && (
            <>
              {" "}
              — <Link href="/profile">sign in on the profile page</Link>.
            </>
          )}
        </div>
      )}
      {syncErrors.length > 0 && (
        <div className={classes.warning} role="status">
          {syncErrors.map((e) => (
            <div key={e.accountId}>
              {e.message} (<Link href="/bank/connections">connections</Link>)
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
