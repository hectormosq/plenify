"use client";

import { useEffect, useState } from "react";
import dayjs from "dayjs";
import { useRouter } from "next/navigation";
import { Button, MenuItem, Select, TextField } from "@mui/material";
import { bankApi } from "../lib/api";
import { BankInstitution } from "../lib/wire";
import { normalizeText } from "../lib/categorize";
import { StoredConnectionToken, tokenStore } from "../lib/tokenStore";
import { plenifyService } from "@app/services";
import {
  BankSourceView,
  connectionAwaitsChoice,
  listAccounts,
  listBankSources,
} from "@app/services/bankIngest";
import ChooseAccounts from "../components/ChooseAccounts";
import AccountChoiceEditor, { isCompleteChoice } from "../components/AccountChoiceEditor";
import type { ReenabledBankSource } from "../lib/syncBanks";
import { usePlenifyState } from "@app/hooks/usePlenifyState";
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
  const [tokens, setTokens] = useState<StoredConnectionToken[]>([]);
  const [sources, setSources] = useState<BankSourceView[]>([]);
  const [institutions, setInstitutions] = useState<BankInstitution[]>([]);
  const [provider, setProvider] = useState("");
  const [country, setCountry] = useState(DEFAULT_COUNTRY);
  const [filter, setFilter] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState<string>();
  const [pastedUrl, setPastedUrl] = useState("");
  const router = useRouter();
  const { idle, bankSync, bankAccountsChosen, bankSourceReenabled } = usePlenifyState();
  const [choosingFor, setChoosingFor] = useState<string>();
  const [reenabling, setReenabling] = useState<ReenabledBankSource>();

  useEffect(() => {
    tokenStore
      .list()
      .then(setTokens)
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

  const connect = async (institution: BankInstitution) => {
    setBusy(institution.name);
    setError(undefined);
    try {
      const { url } = await bankApi.startConnection(institution);
      window.location.assign(url); // bank login (or the mock callback)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not start the connection");
      setBusy(undefined);
    }
  };

  /** Accepts the full callback address and hands its ?code&state to /bank/callback. */
  const finishFromPastedUrl = () => {
    setError(undefined);
    try {
      const params = new URL(pastedUrl.trim()).searchParams;
      if (!params.get("code") && !params.get("error")) {
        setError("That address has no ?code=… — copy the full address from the page you landed on.");
        return;
      }
      const forward = new URLSearchParams();
      ["code", "state", "error", "error_description"].forEach((k) => {
        const v = params.get(k);
        if (v) forward.set(k, v);
      });
      router.push(`/bank/callback?${forward}`);
    } catch {
      setError("That doesn't look like a full address (it should start with https://).");
    }
  };

  const q = normalizeText(filter);
  const visible = institutions.filter((i) => !q || normalizeText(i.name).includes(q));

  return (
    <div>
      <h1>Bank connections</h1>
      {error && <div className={classes.alert}>{error}</div>}

      <div className={classes.card}>
        <h2>Connected banks</h2>
        {tokens.length === 0 ? (
          <p className={classes.muted}>No banks connected on this device yet.</p>
        ) : (
          tokens.map((t) => {
            const daysLeft = dayjs(t.validUntil).diff(dayjs(), "day");
            return (
              <div key={t.connectionId} className={classes.connection}>
                <div>
                  <div className={classes.description}>{t.institution}</div>
                  {sources
                    .filter((s) => s.connectionId === t.connectionId)
                    .map((s) => (
                      <div key={s.id} className={classes.subtext}>
                        {s.status === "ignored" ? `${s.name} ${s.ibanMasked} · Ignored` : `${s.accountName} ${s.ibanMasked}`}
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
                  <div className={daysLeft < 7 ? classes.negative : classes.subtext}>
                    {daysLeft < 0
                      ? "Access expired"
                      : `Access valid until ${dayjs(t.validUntil).format("DD MMM YYYY")} (${daysLeft} days)`}
                  </div>
                </div>
              </div>
            );
          })
        )}
        <p className={classes.subtext} style={{ marginTop: 8 }}>
          Bank Transactions appear in the dashboard, the overview and the transaction list, and
          travel in the Drive backup. The connection itself stays on this device.
        </p>
      </div>

      <div className={classes.card}>
        <h2>Connect a bank</h2>
        {provider === "mock" && (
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
        {provider !== "mock" && (
          <div className={classes.warning} style={{ marginBottom: 12 }}>
            <div>
              After the bank login you may land on another site (e.g. the deployed Plenify
              showing &quot;404&quot;). Copy that page&apos;s full address and paste it here within a few
              minutes to finish the connection:
            </div>
            <div className={classes.filters} style={{ marginTop: 8, marginBottom: 0 }}>
              <TextField
                size="small"
                label="Address after bank login"
                value={pastedUrl}
                onChange={(e) => setPastedUrl(e.target.value)}
                style={{ flex: 1, minWidth: 260 }}
              />
              <Button variant="outlined" size="small" onClick={finishFromPastedUrl} disabled={!pastedUrl}>
                Finish connection
              </Button>
            </div>
          </div>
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
