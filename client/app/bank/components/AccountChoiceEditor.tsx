"use client";

import { MenuItem, Select, TextField } from "@mui/material";
import { ACCOUNT_KINDS } from "@app/services/accounts";
import type { AccountChoiceTarget, IgnoreChoice } from "@app/services/bankIngest";
import type { AccountKind, AccountView } from "@app/services/accounts";
import { CURRENCY_CODES } from "@app/models/currencies";
import classes from "../bank.module.scss";

export type NewAccountChoice = { action: "create"; name: string; kind: AccountKind; currency: string };
export type EditableChoice = AccountChoiceTarget | IgnoreChoice | NewAccountChoice;

interface Props {
  choice: EditableChoice;
  onChange: (choice: EditableChoice) => void;
  accounts: AccountView[];
  suggestedName: string;
  suggestedKind: AccountKind;
  suggestedCurrency?: string;
  allowIgnore: boolean;
}

export default function AccountChoiceEditor({
  choice,
  onChange,
  accounts,
  suggestedName,
  suggestedKind,
  suggestedCurrency,
  allowIgnore,
}: Props) {
  const changeAction = (action: EditableChoice["action"]) => {
    if (action === "create")
      onChange({
        action,
        name: suggestedName,
        kind: suggestedKind,
        ...(suggestedCurrency ? { currency: suggestedCurrency } : {}),
      });
    else if (action === "addTo") onChange({ action, accountId: accounts[0]?.id ?? "" });
    else onChange({ action: "ignore" });
  };

  return (
    <div className={classes.accountChoice}>
      <Select
        size="small"
        value={choice.action}
        onChange={(e) => changeAction(e.target.value as EditableChoice["action"])}
        inputProps={{ "aria-label": "What to do with this account" }}
      >
        <MenuItem value="create">New Account</MenuItem>
        <MenuItem value="addTo" disabled={!accounts.length}>
          Add to an existing Account
        </MenuItem>
        {allowIgnore && <MenuItem value="ignore">Ignore</MenuItem>}
      </Select>
      {choice.action === "create" && (
        <>
          <TextField
            size="small"
            label="Account name"
            value={choice.name}
            onChange={(e) => onChange({ ...choice, name: e.target.value })}
          />
          <Select
            size="small"
            value={choice.kind}
            onChange={(e) => onChange({ ...choice, kind: e.target.value as AccountKind })}
            inputProps={{ "aria-label": "Account kind" }}
          >
            {ACCOUNT_KINDS.map((kind) => (
              <MenuItem key={kind} value={kind}>
                {kind}
              </MenuItem>
            ))}
          </Select>
          {"currency" in choice && (
            <Select
              size="small"
              value={choice.currency}
              onChange={(e) => onChange({ ...choice, currency: e.target.value })}
              inputProps={{ "aria-label": "Account currency" }}
            >
              {[...new Set([choice.currency, ...CURRENCY_CODES])].map((code) => (
                <MenuItem key={code} value={code}>
                  {code}
                </MenuItem>
              ))}
            </Select>
          )}
        </>
      )}
      {choice.action === "addTo" && (
        <Select
          size="small"
          value={choice.accountId}
          onChange={(e) => onChange({ action: "addTo", accountId: e.target.value })}
          inputProps={{ "aria-label": "Existing Account" }}
        >
          {accounts.map((account) => (
            <MenuItem key={account.id} value={account.id}>
              {account.name}
            </MenuItem>
          ))}
        </Select>
      )}
    </div>
  );
}

export const isCompleteChoice = (choice: EditableChoice) =>
  choice.action === "ignore" ||
  (choice.action === "create" && choice.name.trim() !== "") ||
  (choice.action === "addTo" && choice.accountId !== "");
