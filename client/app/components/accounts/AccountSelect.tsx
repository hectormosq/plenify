"use client";

import { useEffect, useRef } from "react";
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
      <select
        id={id}
        className={classes.field}
        aria-label="Account"
        value={selected}
        onChange={(event) => pick(event.target.value)}
      >
        {selected === "" && <option value="" disabled />}
        {accounts.map((account) => (
          <option key={account.id} value={account.id}>
            {account.name}
          </option>
        ))}
        {newAccountCurrency && <option value={NEW_ACCOUNT}>New Account…</option>}
      </select>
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
