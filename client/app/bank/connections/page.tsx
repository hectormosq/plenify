"use client";

import { useCallback, useEffect, useState } from "react";
import dayjs from "dayjs";
import { useRouter } from "next/navigation";
import { Button, MenuItem, Select, TextField } from "@mui/material";
import { bankApi } from "../lib/api";
import { Institution, PublicConnection } from "../lib/types";
import { normalizeText } from "../lib/categorize";
import { useBankData } from "../lib/BankDataContext";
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
  const [connections, setConnections] = useState<PublicConnection[]>([]);
  const [institutions, setInstitutions] = useState<Institution[]>([]);
  const [provider, setProvider] = useState("");
  const [country, setCountry] = useState(DEFAULT_COUNTRY);
  const [filter, setFilter] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState<string>();
  const [confirmRemove, setConfirmRemove] = useState<string>();
  const [confirmClear, setConfirmClear] = useState(false);
  const [pastedUrl, setPastedUrl] = useState("");
  const router = useRouter();
  const { transactions, clearLocalData } = useBankData();

  const loadConnections = useCallback(() => {
    bankApi
      .connections()
      .then((d) => setConnections(d.connections))
      .catch((e) => setError(e.message));
  }, []);

  useEffect(loadConnections, [loadConnections]);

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

  const connect = async (institution: Institution) => {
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

  const remove = async (id: string) => {
    setBusy(id);
    try {
      await bankApi.removeConnection(id);
      setConfirmRemove(undefined);
      loadConnections();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not remove the connection");
    } finally {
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
        {connections.length === 0 ? (
          <p className={classes.muted}>No banks connected yet.</p>
        ) : (
          connections.map((c) => {
            const daysLeft = dayjs(c.validUntil).diff(dayjs(), "day");
            return (
              <div key={c.id} className={classes.connection}>
                <div>
                  <div className={classes.description}>{c.institution.name}</div>
                  {c.accounts.map((a) => (
                    <div key={a.id} className={classes.subtext}>
                      {a.name} {a.ibanMasked} · {a.currency}
                    </div>
                  ))}
                  <div className={daysLeft < 14 ? classes.negative : classes.subtext}>
                    {daysLeft < 0
                      ? "Consent expired — reconnect"
                      : `Consent valid until ${dayjs(c.validUntil).format("DD MMM YYYY")} (${daysLeft} days)`}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  {daysLeft < 14 && (
                    <Button size="small" variant="outlined" onClick={() => connect(c.institution)}>
                      Reconnect
                    </Button>
                  )}
                  {confirmRemove === c.id ? (
                    <>
                      <Button size="small" color="error" variant="contained" disabled={busy === c.id} onClick={() => remove(c.id)}>
                        Confirm remove
                      </Button>
                      <Button size="small" onClick={() => setConfirmRemove(undefined)}>
                        Cancel
                      </Button>
                    </>
                  ) : (
                    <Button size="small" color="error" onClick={() => setConfirmRemove(c.id)}>
                      Remove
                    </Button>
                  )}
                </div>
              </div>
            );
          })
        )}
        <p className={classes.subtext} style={{ marginTop: 8 }}>
          Removing a bank revokes its consent. Transactions already downloaded stay in this browser.
        </p>
      </div>

      <div className={classes.card}>
        <h2>Local bank data</h2>
        <p className={classes.subtext}>
          {transactions.length} bank transactions stored in this browser. Clearing them does not
          touch your manual/CSV data; the next Refresh downloads the history again for connected banks.
        </p>
        {confirmClear ? (
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <Button
              size="small"
              color="error"
              variant="contained"
              onClick={() => {
                clearLocalData();
                setConfirmClear(false);
              }}
            >
              Confirm clear
            </Button>
            <Button size="small" onClick={() => setConfirmClear(false)}>
              Cancel
            </Button>
          </div>
        ) : (
          <Button
            size="small"
            color="error"
            disabled={transactions.length === 0}
            onClick={() => setConfirmClear(true)}
            style={{ marginTop: 8 }}
          >
            Clear local bank data
          </Button>
        )}
      </div>

      <div className={classes.card}>
        <h2>Connect a bank</h2>
        {provider === "mock" && (
          <div className={classes.warning} style={{ marginBottom: 12 }}>
            Demo mode: the server is using the mock provider (BANK_PROVIDER=mock), so these banks and
            their transactions are fake. Switch to Enable Banking to see your real data.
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
