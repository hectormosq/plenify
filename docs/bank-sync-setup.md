# Bank sync — Enable Banking setup

Bank sync pulls Transactions from your banks through
[Enable Banking](https://enablebanking.com) (free "restricted" mode: personal,
non-commercial use, only accounts you link yourself).

The server picks the bank provider per signed-in user:

- an owner listed in `REAL_BANK_USERS` gets **Enable Banking**, when its credentials are set;
- everyone else, and everyone when the credentials are missing, gets the **mock**
  (Demo banks with Sample data).

So only the Production deployment talks to real banks. Preview deployments and
`localhost` run on the mock unless you deliberately set them up (see
[Testing the real provider on localhost](#testing-the-real-provider-on-localhost)).

```
Browser /bank ──► Next.js /api/bank/* (Google sub as owner, adds BANK_API_KEY and the PSU headers)
                    └─► Express /bank/* (picks the provider for the owner, signs RS256 JWT) ──► Enable Banking API
```

Each connection is an AES-256-GCM token sealed under `BANK_TOKEN_KEY`, kept by the
browser in IndexedDB `plenify-bank-tokens` (outside the Drive backup). The server
stores nothing (ADR `docs/adr/0001-bank-connections-held-by-the-browser.md`).

## 1. Link your accounts in the Enable Banking Control Panel

Do this **before** connecting a bank in Plenify: Enable Banking only shares the
accounts linked here, and a session authorised earlier keeps an empty account list.
Plenify then shows "returned no accounts"; link the accounts and connect again.

1. Sign up / log in at https://enablebanking.com and open **Control Panel → Applications**.
2. **Register a new application**:
   - **Environment: Production** (restricted mode only exists in production; sandbox has only test banks).
   - **Private key**: *generate in the browser* and download the `.pem` file. Its
     file name is your **application ID** (a UUID). Keep both; the key can't be downloaded again.
   - **Redirect URLs**: see [step 2](#2-register-the-redirect-urls).
   - Name, description, privacy/terms URLs, email: anything sensible for personal use.
3. **Link accounts**: in the application page use *Link accounts*, choose the
   country and go through each bank's login (some banks are listed under the country
   of their licence). After the first one the application shows *Active* / *Restricted*.
   - A bank missing from the list can't be synced; keep it on XLSX upload.
   - A new account at a bank already linked must be linked here too before it appears.

## 2. Register the redirect URLs

The bank sends the browser back to `BANK_REDIRECT_URL`, which must match a URL
registered in the application **exactly** (scheme, host, path, no trailing slash):

| Where | Registered URL | `BANK_REDIRECT_URL` |
|---|---|---|
| Production | `https://<client domain>/bank/callback` | same |
| localhost (optional, see below) | `http://localhost:3000/bank/callback` | same, in `server/.env` |

If the form refuses `http://localhost`, use `https://localhost:3000/bank/callback`
and run the client with `next dev --experimental-https`.

## 3. Configure Production on Vercel

Set the bank variables listed in [`configuration.md`](configuration.md) for
**Production only**: on the server `BANK_API_KEY`, `BANK_TOKEN_KEY`, `REAL_BANK_USERS`,
`ENABLE_BANKING_APP_ID`, `ENABLE_BANKING_PRIVATE_KEY_B64` and `BANK_REDIRECT_URL`; on the
client `BANK_API_KEY` (same value), `BANK_ENABLED`, `API_URL` and
`NEXT_PUBLIC_BANK_COUNTRY`. Preview may get its own `BANK_API_KEY` and `BANK_TOKEN_KEY`
([Preview deployments](#preview-deployments)), but never the Enable Banking key or
`REAL_BANK_USERS`. Then redeploy the server, then the client, and check the server log
for `[bank] real provider: enablebanking for 1 user(s)`.

### Preview deployments

Preview never gets the Enable Banking credentials or `REAL_BANK_USERS`, so everyone
there is on the mock. To try bank sync on a Preview, give Preview its **own**
`BANK_API_KEY` and `BANK_TOKEN_KEY` (different values from Production, so a Preview
token is useless in Production), plus `BANK_ENABLED=true` and `API_URL` on the
client. Each Preview deployment has its own URL, so point `API_URL` at the server's
stable branch alias (shown under *Domains* on the server's Preview deployment) for that
branch, using the branch-specific variable option. The mock sends the browser back to whatever origin started the connection,
so no redirect URL is needed.

## 4. Connect your bank on Production

1. Sign in with Google on the deployed app.
2. Open **Bank connections**, pick your bank. Under *Advanced* you can shorten the
   access duration; left empty it is the longest the bank allows.
3. Log in at the bank; you come back to `/bank/callback`, choose your accounts, and
   the history downloads (the last `BANK_INITIAL_HISTORY_DAYS` days).
4. The Transactions appear in the dashboard, the overview and the transaction list.

## Local development

`npm run dev:windows` runs on the mock unless `server/.env` carries the real
credentials and lists you in `REAL_BANK_USERS`. It needs `BANK_API_KEY` and
`BANK_TOKEN_KEY` in `server/.env`, and `BANK_ENABLED=true` with the same `BANK_API_KEY`
in `client/.env.local` ([`configuration.md`](configuration.md)).

### Testing the real provider on localhost

Optional, for debugging the real flow. It needs the second registered redirect URL
from [step 2](#2-register-the-redirect-urls) and local credentials:

```env
# server/.env (gitignored)
REAL_BANK_USERS=<your Google sub>
ENABLE_BANKING_APP_ID=<application id>
ENABLE_BANKING_PRIVATE_KEY_PATH=./keys/enablebanking.pem
BANK_REDIRECT_URL=http://localhost:3000/bank/callback
```

Save the key as `server/keys/enablebanking.pem` (`server/keys/` and `*.pem` are
gitignored). The server log prints `[bank] real provider: enablebanking for 1 user(s)`.
This uses the bank's daily request allowance and the data of your real profile at
`localhost:3000`; use `npm run dev:sandbox` for anything that doesn't need a real bank.

## Troubleshooting

| Symptom | Fix |
|---|---|
| "Sign in with Google to use bank sync" | Sign in first; the proxy requires the NextAuth session. |
| 401 "Unauthorized" from the server | `BANK_API_KEY` differs between client and server; set the same value and redeploy both. |
| 503 "BANK_TOKEN_KEY is not configured" | Set `BANK_TOKEN_KEY` on the server and redeploy. |
| `/bank/connections` shows 404, or `/profile` has no Bank connections card | `BANK_ENABLED=true` is missing on the client, or the deployment predates it. |
| You see Demo banks on Production | Your `sub` is not in `REAL_BANK_USERS`, or `ENABLE_BANKING_APP_ID` / `ENABLE_BANKING_PRIVATE_KEY_B64` is missing: the server log warns about the latter at start. |
| "Bank provider request failed" right away | Usually a malformed key: re-encode the `.pem` with `base64 -w0` and set it again. |
| `REDIRECT_URI_NOT_ALLOWED` | `BANK_REDIRECT_URL` must equal a URL registered in the application exactly. |
| "This connection can't be used here; connect the bank again" | The connection was made with the real bank, but the server now gives you the mock: your `sub` left `REAL_BANK_USERS`, or `ENABLE_BANKING_APP_ID` / the key went missing. Restore them and redeploy; connect again only if `BANK_TOKEN_KEY` was rotated. |
| "… returned no accounts" | Link the accounts in the Control Panel ([step 1](#1-link-your-accounts-in-the-enable-banking-control-panel)), then connect again. |
| "The bank allows no more requests today" | Banks limit fetches per account and day; the next Sync after the limit resets catches up. |
| "Only part of this account's history arrived" | Some banks only give 90 days without re-authentication; keep `BANK_INITIAL_HISTORY_DAYS` at 90 or lower. |
| A connection shows "Access expired" | Connect the bank again; access lasts at most what the bank allows. |
