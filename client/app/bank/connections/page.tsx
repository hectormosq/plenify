"use client";

import { useEffect, useState } from "react";
import dayjs from "dayjs";
import { Button, MenuItem, Select, TextField } from "@mui/material";
import { bankApi } from "../lib/api";
import { BankInstitution } from "../lib/wire";
import { normalizeText } from "../lib/categorize";
import { StoredConnectionToken, tokenStore } from "../lib/tokenStore";
import { plenifyService } from "@app/services";
import { BankSourceView, bankConnectionState, connectionAwaitsChoice, listBankSources, sourcesNotConnectedHere } from "@app/services/bankIngest";
import { listAccounts } from "@app/services/accounts";
import { pendingRenewal } from "../lib/renewal";
import ChooseAccounts from "../components/ChooseAccounts";
import AccountChoiceEditor, { isCompleteChoice } from "../components/AccountChoiceEditor";
import type { ReenabledBankSource } from "../lib/syncBanks";
import { DEMO_PROVIDER } from "../lib/controlPanelLinking";
import { usePlenifyState } from "@app/hooks/usePlenifyState";
import SkippedLink from "@app/sources/skipped/SkippedLink";
import CoveragePeriods from "@app/sources/CoveragePeriods";
import FileSources from "@app/sources/FileSources";
import classes from "../bank.module.scss";

// Countries the bank-data provider covers (EEA). The default comes from the
// gitignored env, so the repo doesn't reveal which banks the owner uses.
const COUNTRY_CODES = [
  "AT", "BE", "BG", "CY", "CZ", "DE", "DK", "EE", "ES", "FI", "FR", "GR", "HR", "HU", "IE",
  "IS", "IT", "LI", "LT", "LU", "LV", "MT", "NL", "NO", "PL", "PT", "RO", "SE", "SI", "SK",
];
const countryNames = new Intl.DisplayNames(["en"], { type: "region" });
const COUNTRIES = COUNTRY_CODES.map((code) => ({ code, label: countryNames.of(code) ?? code }))
  .sort((a, b) => a.label.localeCompare(b.label));
const DEFAULT_COUNTRY = process.env.NEXT_PUBLIC_BANK_COUNTRY ?? COUNTRIES[0].code;

export default function BankConnectionsPage() {
  const [storedConnections, setStoredConnections] = useState<StoredConnectionToken[]>();
  const [sources, setSources] = useState<BankSourceView[]>([]);
  const [institutions, setInstitutions] = useState<BankInstitution[]>([]);
  const [provider, setProvider] = useState("");
  const [country, setCountry] = useState(DEFAULT_COUNTRY);
  const [filter, setFilter] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState<string>();
  const [consentDays, setConsentDays] = useState("");
  const { idle, bankSync, bankSyncing, bankAccountsChosen, bankSourceReenabled, bankConnectionRemoved } =
    usePlenifyState();
  const [confirmingRemovalOf, setConfirmingRemovalOf] = useState<string>();
  const [choosingFor, setChoosingFor] = useState<string>();
  const [reenabling, setReenabling] = useState<ReenabledBankSource>();

  useEffect(() => {
    tokenStore
      .list()
      .then(setStoredConnections)
      .catch((e) => setError(e instanceof Error ? e.message : "Could not read this device's connections"));
    if (idle) setSources(listBankSources(plenifyService));
  }, [idle, bankSync]);

  useEffect(() => {
    let cancelled = false;
    setInstitutions([]);
    bankApi
      .institutions(country)
      .then((d) => {
        if (cancelled) return; // a newer country was picked meanwhile
        setInstitutions(d.institutions);
        setProvider(d.provider);
      })
      .catch((e) => {
        if (!cancelled) setError(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, [country]);

  const connect = async (institution: Pick<BankInstitution, "name" | "country">, renewingConnectionId?: string) => {
    setBusy(institution.name);
    setError(undefined);
    try {
      const { url } = await bankApi.startConnection(institution, consentDays ? Number(consentDays) : undefined);
      pendingRenewal.remember(renewingConnectionId);
      window.location.assign(url); // bank login (or the mock callback)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not start the connection");
      setBusy(undefined);
    }
  };

  const q = normalizeText(filter);
  const visible = institutions.filter((i) => !q || normalizeText(i.name).includes(q));
  const institutionToRenew = (name: string) => institutions.find((i) => i.name === name);
  const notConnectedHere =
    idle && storedConnections
      ? sourcesNotConnectedHere(
          plenifyService,
          storedConnections.map((t) => t.connectionId)
        )
      : [];
  const sourceLabel = (s: BankSourceView) =>
    s.status === "ignored"
      ? `${s.name} ${s.ibanMasked} · Ignored`
      : s.status === "unreported"
        ? `${s.accountName} ${s.ibanMasked} · No longer reported by the bank`
        : s.status === "disconnected"
          ? `${s.accountName} ${s.ibanMasked} · Disconnected`
          : `${s.accountName} ${s.ibanMasked}`;
  const allDisconnected = (group: { sources: BankSourceView[] }) =>
    group.sources.every((s) => s.status === "disconnected");

  return (
    <div>
      <h1>Bank connections</h1>
      {error && <div className={classes.alert}>{error}</div>}

      <div className={classes.card}>
        <h2>Connected banks</h2>
        {storedConnections?.length === 0 && notConnectedHere.length === 0 ? (
          <p className={classes.muted}>No banks connected on this device yet.</p>
        ) : (
          storedConnections?.map((t) => {
            const daysLeft = dayjs(t.validUntil).diff(dayjs(), "day");
            const state = bankConnectionState(t);
            const institution = t.connection?.institution ?? { name: t.institution, country };
            return (
              <div key={t.connectionId} className={classes.connection}>
                <div>
                  <div className={classes.description}>{t.institution}</div>
                  {sources
                    .filter((s) => s.connectionId === t.connectionId)
                    .map((s) => (
                      <div key={s.id} className={classes.subtext}>
                        {sourceLabel(s)}
                        <SkippedLink sourceId={s.id} />
                        <CoveragePeriods sourceId={s.id} />
                        {s.status === "ignored" && reenabling?.sourceId !== s.id && (
                          <Button
                            size="small"
                            disabled={!idle}
                            onClick={() =>
                              setReenabling({ sourceId: s.id, choice: { action: "create", name: s.name, kind: s.kind } })
                            }
                          >
                            Re-enable
                          </Button>
                        )}
                        {reenabling?.sourceId === s.id && (
                          <div>
                            <AccountChoiceEditor
                              choice={reenabling.choice}
                              onChange={(choice) =>
                                choice.action !== "ignore" && setReenabling({ sourceId: s.id, choice })
                              }
                              accounts={listAccounts(plenifyService)}
                              suggestedName={s.name}
                              suggestedKind={s.kind}
                              allowIgnore={false}
                            />
                            <Button
                              size="small"
                              variant="contained"
                              disabled={!idle || !isCompleteChoice(reenabling.choice)}
                              onClick={() => {
                                bankSourceReenabled(reenabling);
                                setReenabling(undefined);
                              }}
                            >
                              Re-enable and sync
                            </Button>
                            <Button size="small" onClick={() => setReenabling(undefined)}>
                              Cancel
                            </Button>
                          </div>
                        )}
                      </div>
                    ))}
                  {t.connection &&
                    (choosingFor === t.connectionId || (idle && connectionAwaitsChoice(plenifyService, t.connection))) && (
                    <div className={classes.warning}>
                      {choosingFor === t.connectionId ? (
                        <ChooseAccounts
                          connection={t.connection}
                          busy={!idle}
                          onConfirm={(choices) => {
                            bankAccountsChosen({ connection: t.connection!, choices });
                            setChoosingFor(undefined);
                          }}
                        />
                      ) : (
                        <>
                          Some accounts of this connection are waiting for you to choose them.{" "}
                          <Button size="small" onClick={() => setChoosingFor(t.connectionId)}>
                            Choose your accounts
                          </Button>
                        </>
                      )}
                    </div>
                  )}
                  <div className={state === "connected" ? classes.subtext : classes.negative}>
                    {state === "needsRenewal"
                      ? "Needs renewal: this connection is not synced until you renew it"
                      : `${state === "expiringSoon" ? "Expiring soon: access" : "Access"} valid until ${dayjs(t.validUntil).format("DD MMM YYYY")} (${daysLeft} days)`}
                    {state !== "connected" && (
                      <Button size="small" disabled={!!busy} onClick={() => connect(institution, t.connectionId)}>
                        {busy === institution.name ? "Redirecting…" : "Renew"}
                      </Button>
                    )}
                  </div>
                  {confirmingRemovalOf === t.connectionId ? (
                    <div className={classes.warning}>
                      Remove the connection to {t.institution}? Its Accounts and Transactions stay, but they are no
                      longer synced.{" "}
                      <Button
                        size="small"
                        color="error"
                        disabled={!idle || bankSyncing}
                        onClick={() => {
                          bankConnectionRemoved(t.connectionId);
                          setConfirmingRemovalOf(undefined);
                        }}
                      >
                        Remove
                      </Button>
                      <Button size="small" onClick={() => setConfirmingRemovalOf(undefined)}>
                        Cancel
                      </Button>
                    </div>
                  ) : (
                    <Button
                      size="small"
                      color="error"
                      disabled={!idle || bankSyncing}
                      onClick={() => setConfirmingRemovalOf(t.connectionId)}
                    >
                      Remove connection
                    </Button>
                  )}
                </div>
              </div>
            );
          })
        )}
        {notConnectedHere.map((group) => (
          <div key={group.institution} className={classes.connection}>
            <div>
              <div className={classes.description}>{group.institution}</div>
              {group.sources.map((s) => (
                <div key={s.id} className={classes.subtext}>
                  {sourceLabel(s)}
                  <SkippedLink sourceId={s.id} />
                  <CoveragePeriods sourceId={s.id} />
                </div>
              ))}
              <div className={classes.subtext}>
                {allDisconnected(group)
                  ? "Disconnected: its Accounts and Transactions stay here, but they are not synced."
                  : "Not connected on this device: its Transactions are here, but they are not synced."}
                {institutionToRenew(group.institution) && (
                  <Button
                    size="small"
                    disabled={!!busy}
                    onClick={() => connect(institutionToRenew(group.institution)!)}
                  >
                    {busy === group.institution ? "Redirecting…" : allDisconnected(group) ? "Connect again" : "Renew"}
                  </Button>
                )}
              </div>
            </div>
          </div>
        ))}
        <p className={classes.subtext} style={{ marginTop: 8 }}>
          Bank Transactions appear in the dashboard, the overview and the transaction list, and
          travel in the Drive backup. The connection itself stays on this device.
        </p>
      </div>

      {idle && <FileSources />}

      <div className={classes.card}>
        <h2>Connect a bank</h2>
        {provider === DEMO_PROVIDER && (
          <div className={classes.warning} style={{ marginBottom: 12 }}>
            Demo banks: these banks are simulated and only produce Sample data, never real
            accounts.
          </div>
        )}
        <div className={classes.filters}>
          <Select size="small" value={country} onChange={(e) => setCountry(e.target.value)}>
            {COUNTRIES.map((c) => (
              <MenuItem key={c.code} value={c.code}>
                {c.label}
              </MenuItem>
            ))}
          </Select>
          <TextField size="small" label="Find your bank" value={filter} onChange={(e) => setFilter(e.target.value)} />
        </div>
        {provider !== DEMO_PROVIDER && (
          <details style={{ marginBottom: 12 }}>
            <summary className={classes.subtext}>Advanced</summary>
            <div className={classes.filters} style={{ marginTop: 8, marginBottom: 0 }}>
              <TextField
                size="small"
                type="number"
                label="Access duration (days)"
                placeholder="Bank's maximum"
                value={consentDays}
                onChange={(e) => setConsentDays(e.target.value)}
                slotProps={{ htmlInput: { min: 1, step: 1 } }}
                helperText="Leave empty for the longest the bank allows; a longer value is capped at it."
              />
            </div>
          </details>
        )}
        <div className={classes.institutionGrid}>
          {visible.map((i) => (
            <button
              key={`${i.country}-${i.name}`}
              className={classes.institution}
              disabled={!!busy}
              onClick={() => connect(i)}
            >
              {i.logo && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={i.logo} alt="" />
              )}
              <span>{busy === i.name ? "Redirecting…" : i.name}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
