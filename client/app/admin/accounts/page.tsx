"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  MenuItem,
  Select,
  TextField,
  Typography,
} from "@mui/material";
import { plenifyService } from "@app/services";
import {
  ACCOUNT_KINDS,
  AccountKind,
  AccountSummary,
  AccountsOfBank,
  groupAccountsByBank,
  mergeAccounts,
  mergeTargets,
  renameAccount,
  setAccountKind,
} from "@app/services/accounts";
import { LegacyAccountGroup, listLegacyAccountGroups } from "@app/services/legacyAccounts";
import { findFileSource } from "@app/services/fileImports";
import SkippedLink from "@app/sources/skipped/SkippedLink";
import { ACCOUNT_SETUP_PATH } from "@app/hooks/useAccountSetupGate";
import { usePlenifyState } from "@app/hooks/usePlenifyState";
import Loader from "@app/components/loader";
import { dateRange, plural } from "@app/components/accounts/wording";
import classes from "./accounts.module.scss";

const ACCOUNTS_PATH = "/admin/accounts";

function AccountName({ account, onSaved }: { account: AccountSummary; onSaved: () => void }) {
  const [name, setName] = useState(account.name);

  const save = () => {
    if (!name.trim() || name.trim() === account.name) {
      setName(account.name);
      return;
    }
    renameAccount(plenifyService, account.id, name);
    onSaved();
  };

  return (
    <TextField
      size="small"
      value={name}
      onChange={(e) => setName(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") setName(account.name);
      }}
      inputProps={{ "aria-label": `Name of ${account.name}` }}
    />
  );
}

function MergeDialog({
  account,
  onClose,
  onMerged,
}: {
  account: AccountSummary;
  onClose: () => void;
  onMerged: () => void;
}) {
  const [targets] = useState(() => mergeTargets(plenifyService, account.id));
  const [intoId, setIntoId] = useState(targets[0]?.id ?? "");
  const into = targets.find((target) => target.id === intoId);

  const merge = () => {
    if (mergeAccounts(plenifyService, account.id, intoId)) onMerged();
  };

  return (
    <Dialog open onClose={onClose}>
      <DialogTitle>Merge {account.name}</DialogTitle>
      <DialogContent>
        {targets.length ? (
          <>
            <DialogContentText>Merge into</DialogContentText>
            <Select
              size="small"
              fullWidth
              value={intoId}
              onChange={(e) => setIntoId(e.target.value)}
              inputProps={{ "aria-label": "Account to merge into" }}
            >
              {targets.map((target) => (
                <MenuItem key={target.id} value={target.id}>
                  {target.name}
                </MenuItem>
              ))}
            </Select>
            {into && (
              <DialogContentText className={classes.mergeWarning}>
                {plural(account.transactionCount, "transaction")} and every Source of {account.name} will move to{" "}
                {into.name}, and {account.name} will be deleted. This can&apos;t be undone.
              </DialogContentText>
            )}
          </>
        ) : (
          <DialogContentText>
            No other {account.sample ? "Sample data " : ""}Account in {account.currency} to merge {account.name} into.
          </DialogContentText>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button color="error" onClick={merge} disabled={!into}>
          Merge
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function AccountRow({
  account,
  onChanged,
  onMerge,
}: {
  account: AccountSummary;
  onChanged: () => void;
  onMerge: () => void;
}) {
  const fileSourceId = findFileSource(plenifyService, account.id);
  return (
    <li className={classes.row}>
      <AccountName key={account.name} account={account} onSaved={onChanged} />
      <Select
        size="small"
        value={account.kind}
        onChange={(e) => {
          setAccountKind(plenifyService, account.id, e.target.value as AccountKind);
          onChanged();
        }}
        inputProps={{ "aria-label": `Kind of ${account.name}` }}
      >
        {ACCOUNT_KINDS.map((kind) => (
          <MenuItem key={kind} value={kind}>
            {kind}
          </MenuItem>
        ))}
      </Select>
      <span className={classes.currency}>{account.currency}</span>
      <span className={classes.count}>{plural(account.transactionCount, "transaction")}</span>
      {account.sample && <Chip size="small" variant="outlined" color="warning" label="Sample data" />}
      {fileSourceId && <SkippedLink sourceId={fileSourceId} />}
      <Button size="small" className={classes.merge} onClick={onMerge}>
        Merge into…
      </Button>
    </li>
  );
}

function NotInAnAccountYet({ groups }: { groups: LegacyAccountGroup[] }) {
  return (
    <section className={classes.group} aria-label="Not in an Account yet">
      <Typography variant="h6">Not in an Account yet</Typography>
      <ul>
        {groups.map((group) => (
          <li key={group.value} className={classes.legacyRow}>
            <span>{group.name}</span>
            <span className={classes.muted}>
              {[plural(group.count, "transaction"), ...dateRange(group)].join(" · ")}
            </span>
          </li>
        ))}
      </ul>
      <Link className={classes.link} href={`${ACCOUNT_SETUP_PATH}?next=${ACCOUNTS_PATH}`}>
        Set up your Accounts
      </Link>
    </section>
  );
}

export default function AccountsPage() {
  const { storeReady } = usePlenifyState();
  const [groups, setGroups] = useState<AccountsOfBank[] | null>(null);
  const [legacyGroups, setLegacyGroups] = useState<LegacyAccountGroup[]>([]);
  const [merging, setMerging] = useState<AccountSummary | null>(null);

  const refresh = () => {
    setGroups(groupAccountsByBank(plenifyService));
    setLegacyGroups(listLegacyAccountGroups(plenifyService));
  };

  useEffect(() => {
    if (storeReady) refresh();
  }, [storeReady]);

  if (!groups) return <Loader />;

  const anyBank = groups.some((group) => group.bank !== undefined);

  return (
    <Box className={classes.page}>
      <Typography variant="h5" className={classes.title}>
        Accounts
      </Typography>
      {!groups.length && <p className={classes.muted}>No Accounts yet.</p>}
      {groups.map((group) => (
        <section key={group.bank ?? ""} className={classes.group} aria-label={group.bank ?? "Other Accounts"}>
          {anyBank && <Typography variant="h6">{group.bank ?? "Other Accounts"}</Typography>}
          <ul>
            {group.accounts.map((account) => (
              <AccountRow key={account.id} account={account} onChanged={refresh} onMerge={() => setMerging(account)} />
            ))}
          </ul>
        </section>
      ))}
      {legacyGroups.length > 0 && <NotInAnAccountYet groups={legacyGroups} />}
      {merging && (
        <MergeDialog
          account={merging}
          onClose={() => setMerging(null)}
          onMerged={() => {
            setMerging(null);
            refresh();
          }}
        />
      )}
    </Box>
  );
}
