# Bank sync (MVP) — Enable Banking setup

The `/bank` section pulls transactions automatically from your banks through
[Enable Banking](https://enablebanking.com) (free "restricted" mode: personal,
non-commercial use, only accounts you link yourself). It is fully separate from
the existing manual/CSV data.

Out of the box the server runs in **demo mode** (`BANK_PROVIDER=mock`) with fake
banks, so you can try the UI first. Follow the steps below to switch to your
real accounts.

## 1. Create the Enable Banking application

1. Sign up / log in at https://enablebanking.com and open the **Control Panel → Applications**.
2. **Register a new application**:
   - **Environment: Production** (restricted mode only exists in production; sandbox has only test banks).
   - **Private key**: choose *generate in the browser* and download the `.pem` file.
     Its file name is your **application ID** (a UUID) — keep both.
   - **Redirect URLs**: `http://localhost:3000/bank/callback`
     (if the form only accepts `https`, see *Troubleshooting* below).
   - Name, description, privacy/terms URLs, email: anything sensible for personal use.
3. **Link your own accounts** (this is what activates restricted mode): in the
   application page use *Link accounts*, choose your country and go through each of
   your banks' logins (some banks are listed under the country of their licence, not
   yours). After the first one, the app shows *Active* / *Restricted*.
   - If one of your banks is **not in the list**, stop here: decide whether to keep it
     on CSV import or try another provider behind the same adapter.
   - Accounts must be linked here **before** connecting the bank in Plenify: a session
     authorised earlier keeps an empty account list, so remove and reconnect it.

## 2. Configure Plenify

1. Save the key as `server/keys/enablebanking.pem` (the `server/keys/` folder and
   `*.pem` files are gitignored — never commit it).
2. Edit `server/.env` (gitignored, already created in demo mode):

   ```env
   BANK_PROVIDER=enablebanking
   ENABLE_BANKING_APP_ID=<your application id>
   ENABLE_BANKING_PRIVATE_KEY_PATH=./keys/enablebanking.pem
   BANK_REDIRECT_URL=http://localhost:3000/bank/callback
   BANK_INITIAL_HISTORY_DAYS=90
   BANK_API_KEY=<already set — keep it>
   ```

3. `client/.env.local` already has the matching `BANK_API_KEY`. Optionally lock the
   feature to your Google account:

   ```env
   BANK_ALLOWED_EMAILS=<your google email>
   ```

   Turn the `/bank` section on (it is hidden and returns 404 without this):

   ```env
   BANK_ENABLED=true
   ```

   Set the country preselected on the Connections page (ISO code, e.g. `FR`):

   ```env
   NEXT_PUBLIC_BANK_COUNTRY=<your country code>
   ```

4. Restart: `npm run dev:windows`. The server log should print `[bank] provider: enablebanking`.

## 3. Connect your banks in the app

1. Sign in with Google (avatar → sign in, or `/profile`).
2. Go to **http://localhost:3000/bank/connections**.
   - If you played with the demo banks: **Remove** them and **Clear local bank data** first.
3. Pick your bank → log in at the bank → you come back to `/bank/callback`, the
   history (last 90 days by default) downloads and you land on the transaction list.
   - **If the registered redirect URL is not localhost** (e.g.
     `https://plenify-client.vercel.app/bank/callback`), the bank sends you to that site
     instead (likely a 404). Copy its full address (it contains `?code=…&state=…`), paste
     it into **"Address after bank login"** on the Connections page and press
     **Finish connection** within a few minutes (the code is short-lived and single-use).
     `BANK_REDIRECT_URL` in `server/.env` must equal the registered URL exactly.
4. Repeat for each bank. Afterwards `/bank` refreshes itself when opened (at most
   every 6 hours) and the **Refresh** button fetches on demand.

Consents last up to 180 days; the Connections page shows the expiry and a
**Reconnect** button when fewer than 14 days are left.

## How it fits together

```
Browser /bank ──► Next.js /api/bank/* (checks Google session, adds BANK_API_KEY)
                    └─► Express /bank/* (signs RS256 JWT) ──► Enable Banking API
Browser stores transactions in its own IndexedDB "plenify-bank" (not the CSV store).
Server keeps only connection/session ids in server/data/bank-connections.json (gitignored).
```

## Troubleshooting

| Symptom | Fix |
|---|---|
| "Sign in with Google to use bank sync" | Sign in first; the proxy requires the NextAuth session. |
| "BANK_API_KEY is not configured" / 401 from server | `BANK_API_KEY` must be identical in `server/.env` and `client/.env.local`; restart both. |
| `REDIRECT_URI_NOT_ALLOWED` | The redirect URL in the app registration must match `BANK_REDIRECT_URL` exactly. If `http://localhost` isn't accepted, run the client with `next dev --experimental-https` and use `https://localhost:3000/bank/callback` in both places. |
| Server fails at start: "needs ENABLE_BANKING_APP_ID…" | Missing values in `server/.env`. |
| A bank returns errors / no history | Some banks only give 90 days without re-authentication; keep `BANK_INITIAL_HISTORY_DAYS=90`. |
| Want to go back to demo mode | `BANK_PROVIDER=mock` and restart. |
