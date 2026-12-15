"use client";

import AccountChoiceEditor, { EditableChoice } from "@app/bank/components/AccountChoiceEditor";
import { AccountTarget, AccountView, DEFAULT_ACCOUNT_KIND } from "@app/services/bankIngest";

interface Props {
  value: AccountTarget;
  onChange: (target: AccountTarget) => void;
  accounts: AccountView[];
  suggestedName?: string;
  suggestedCurrency: string;
}

export default function AccountPicker({ value, onChange, accounts, suggestedName = "", suggestedCurrency }: Props) {
  return (
    <AccountChoiceEditor
      choice={value}
      onChange={(choice: EditableChoice) => onChange(choice as AccountTarget)}
      accounts={accounts}
      suggestedName={suggestedName}
      suggestedKind={DEFAULT_ACCOUNT_KIND}
      suggestedCurrency={suggestedCurrency}
      allowIgnore={false}
    />
  );
}

export const isCompleteTarget = (target: AccountTarget | null): target is AccountTarget =>
  !!target &&
  ((target.action === "create" && target.name.trim() !== "") || (target.action === "addTo" && target.accountId !== ""));
