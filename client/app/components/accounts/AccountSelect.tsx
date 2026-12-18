"use client";

import { useEffect, useRef } from "react";
import { MenuItem, Select, TextField } from "@mui/material";
import { AccountTarget, AccountView, DEFAULT_ACCOUNT_KIND } from "@app/services/accounts";
import classes from "@app/bank/bank.module.scss";

const NEW_ACCOUNT = "new-account";

interface Props {
  value: AccountTarget;
  onChange: (target: AccountTarget) => void;
  accounts: AccountView[];
  newAccountCurrency?: string;
  error?: string;
}

export default function AccountSelect({ value, onChange, accounts, newAccountCurrency, error }: Props) {
  const nameRef = useRef<HTMLInputElement>(null);
  const creating = value.action === "create";
  const focusNameWhileCreating = () => {
    if (creating) nameRef.current?.focus();
  };

  useEffect(() => {
    if (creating) nameRef.current?.focus();
  }, [creating]);

  const pick = (selected: string) =>
    onChange(
      selected === NEW_ACCOUNT
        ? { action: "create", name: "", kind: DEFAULT_ACCOUNT_KIND, currency: newAccountCurrency! }
        : { action: "addTo", accountId: selected }
    );

  return (
    <div className={classes.filters}>
      <Select
        size="small"
        value={creating ? NEW_ACCOUNT : accounts.some((account) => account.id === value.accountId) ? value.accountId : ""}
        onChange={(event) => pick(event.target.value)}
        inputProps={{ "aria-label": "Account" }}
        MenuProps={{ disableRestoreFocus: true, slotProps: { transition: { onExited: focusNameWhileCreating } } }}
        sx={{ minWidth: 220 }}
      >
        {accounts.map((account, index) => (
          <MenuItem key={account.id} value={account.id} divider={!!newAccountCurrency && index === accounts.length - 1}>
            {account.name}
          </MenuItem>
        ))}
        {newAccountCurrency && <MenuItem value={NEW_ACCOUNT}>New Account…</MenuItem>}
      </Select>
      {value.action === "create" && (
        <TextField
          size="small"
          label="Account name"
          inputRef={nameRef}
          value={value.name}
          onChange={(event) => onChange({ ...value, name: event.target.value })}
          error={!!error}
          helperText={error || `${value.kind} · ${value.currency}`}
        />
      )}
    </div>
  );
}
