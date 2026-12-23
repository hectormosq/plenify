"use client";

import { useMemo, useState } from "react";
import { Button } from "@mui/material";
import { plenifyService } from "@app/services";
import { AccountChoice, proposeAccounts } from "@app/services/bankIngest";
import { DEFAULT_ACCOUNT_KIND, listAccounts } from "@app/services/accounts";
import type { BankConnection } from "../lib/wire";
import AccountChoiceEditor, { EditableChoice, isCompleteChoice } from "./AccountChoiceEditor";
import classes from "../bank.module.scss";

interface Props {
  connection: BankConnection;
  onConfirm: (choices: AccountChoice[]) => void;
  busy?: boolean;
}

export default function ChooseAccounts({ connection, onConfirm, busy }: Props) {
  const proposals = useMemo(() => proposeAccounts(plenifyService, connection), [connection]);
  const accounts = useMemo(() => listAccounts(plenifyService), []);
  const [choices, setChoices] = useState<Record<string, EditableChoice>>(() =>
    Object.fromEntries(proposals.flatMap((p) => (p.choice ? [[p.bankAccount.id, p.choice]] : [])))
  );

  const confirm = () =>
    onConfirm(Object.entries(choices).map(([bankAccountId, choice]) => ({ bankAccountId, ...choice })));
  const everyChoiceComplete = Object.values(choices).every(isCompleteChoice);

  return (
    <div>
      <h2>Choose your accounts</h2>
      <p className={classes.subtext}>
        {connection.institution.name} returned these accounts. Each one becomes an Account unless you add it
        to an existing Account or ignore it.
      </p>
      {proposals.map(({ bankAccount, linked, ignored }) => (
        <div key={bankAccount.id} className={classes.connection}>
          <div className={classes.accountDetails}>
            <div className={classes.description}>
              {bankAccount.name} {bankAccount.ibanMasked}
            </div>
            {linked && <div className={classes.subtext}>Already linked to {linked.accountName}</div>}
            {ignored && <div className={classes.subtext}>Ignored; re-enable it from Bank connections</div>}
            {choices[bankAccount.id] && (
              <AccountChoiceEditor
                choice={choices[bankAccount.id]}
                onChange={(choice) => setChoices((current) => ({ ...current, [bankAccount.id]: choice }))}
                accounts={accounts}
                suggestedName={bankAccount.name}
                suggestedKind={bankAccount.kind ?? DEFAULT_ACCOUNT_KIND}
                allowIgnore
              />
            )}
          </div>
        </div>
      ))}
      <Button variant="contained" onClick={confirm} disabled={busy || !everyChoiceComplete} className={classes.confirmAccounts}>
        Continue
      </Button>
    </div>
  );
}
