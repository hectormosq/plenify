"use client";

import { useEffect, useRef } from "react";
import { InputBase, MenuItem, Select } from "@mui/material";
import { AccountTarget, AccountView, DEFAULT_ACCOUNT_KIND } from "@app/services/accounts";
import classes from "./AccountSelect.module.scss";

const NEW_ACCOUNT = "new-account";

interface Props {
  value: AccountTarget;
  onChange: (target: AccountTarget) => void;
  accounts: AccountView[];
  newAccountCurrency?: string;
  error?: string;
  id?: string;
}

export default function AccountSelect({ value, onChange, accounts, newAccountCurrency, error, id }: Props) {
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

  const selected = creating
    ? NEW_ACCOUNT
    : accounts.some((account) => account.id === value.accountId)
      ? value.accountId
      : "";

  return (
    <div className={classes.accountSelect}>
      <Select
        id={id}
        value={selected}
        onChange={(event) => pick(event.target.value)}
        input={<InputBase className={classes.selectBox} />}
        classes={{ select: classes.selectValue, icon: classes.selectIcon }}
        inputProps={{ "aria-label": "Account" }}
        MenuProps={{ disableRestoreFocus: true, slotProps: { transition: { onExited: focusNameWhileCreating } } }}
      >
        {accounts.map((account, index) => (
          <MenuItem key={account.id} value={account.id} divider={!!newAccountCurrency && index === accounts.length - 1}>
            {account.name}
          </MenuItem>
        ))}
        {newAccountCurrency && <MenuItem value={NEW_ACCOUNT}>New Account…</MenuItem>}
      </Select>
      {value.action === "create" && (
        <>
          <input
            ref={nameRef}
            className={classes.field}
            aria-label="Account name"
            placeholder="Account name"
            aria-invalid={!!error}
            value={value.name}
            onChange={(event) => onChange({ ...value, name: event.target.value })}
          />
          {error ? (
            <span className={classes.error}>{error}</span>
          ) : (
            <span className={classes.hint}>
              {value.kind} · {value.currency}
            </span>
          )}
        </>
      )}
    </div>
  );
}
