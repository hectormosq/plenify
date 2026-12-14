# Configuration

Every environment variable Plenify reads, where it goes, and where its value comes from.
Bank sync's own setup (Enable Banking application, linked accounts, redirect URLs) is in
[`bank-sync-setup.md`](bank-sync-setup.md); this page only lists its variables.

Plenify runs as two apps, each its own Vercel project:

| App | Folder | Local file (gitignored) | Vercel project |
|---|---|---|---|
| client (Next.js) | `client/` | `client/.env.local` | the client project |
| server (Express) | `server/` | `server/.env` | the API project |

A variable only takes effect in the app that reads it: setting a server variable on the
client project does nothing.

## Client

| Variable | Required | Value and where it comes from | Sensitive |
|---|---|---|---|
| `GOOGLE_CLIENT_ID` | yes | Google Cloud → the project's OAuth **Web application** client ([Google sign-in](#google-sign-in)) | |
| `GOOGLE_CLIENT_SECRET` | yes | the same client's secret | yes |
| `NEXTAUTH_SECRET` | on Vercel | a random string (see [Generating secrets](#generating-secrets)); without it every `/api/auth/*` route answers "There is a problem with the server configuration" | yes |
| `NEXTAUTH_URL` | yes | the client's own origin: `http://localhost:3000` locally, `https://<client domain>` on Vercel | |
| `API_URL` | on Vercel | the server's URL (the API project's domain, `https://…`, no trailing slash); both `/api/v1/*` and the bank proxy call it. Defaults to `http://localhost:3200` | |
| `BANK_ENABLED` | for bank sync | `true`; anything else hides `/bank/connections`, its link on `/profile`, and the bank API (404) | |
| `BANK_API_KEY` | for bank sync | the same value as the server's `BANK_API_KEY`; also signs the Guest cookie that names a visitor who isn't signed in, which lasts 7 days from their last bank request; changing it starts every Guest afresh | yes |
| `NEXT_PUBLIC_BANK_COUNTRY` | no | two-letter country code preselected on Bank connections; read at build time | |

## Server

| Variable | Required | Value and where it comes from | Sensitive |
|---|---|---|---|
| `BANK_API_KEY` | for bank sync | a random string, the same on the client; without it the bank routes are not mounted | yes |
| `BANK_TOKEN_KEY` | for bank sync | a random string, different from `BANK_API_KEY`; seals the connection tokens kept by the browser, so changing it revokes every Bank connection | yes |
| `BANK_REDIRECT_URL` | for the real bank | `https://<client domain>/bank/callback`, exactly as registered in Enable Banking | |
| `REAL_BANK_USERS` | for the real bank | Google `sub` of each user who gets the real bank, comma-separated ([finding it](#finding-your-google-sub)); everyone else gets the mock | |
| `ENABLE_BANKING_APP_ID` | for the real bank | the Enable Banking application ID (also the name of its downloaded `.pem`) | |
| `ENABLE_BANKING_PRIVATE_KEY_B64` | for the real bank, on Vercel | the application's `.pem`, base64 on one line ([how](#encoding-the-private-key)) | yes |
| `ENABLE_BANKING_PRIVATE_KEY_PATH` | for the real bank, locally | path to the `.pem`, e.g. `./keys/enablebanking.pem` (`server/keys/` is gitignored) | |
| `BANK_INITIAL_HISTORY_DAYS` | no | days of history on a first Sync; default `90` | |
| `ENABLE_BANKING_BASE_URL` | no | default `https://api.enablebanking.com` | |

If `REAL_BANK_USERS` is set but `ENABLE_BANKING_APP_ID` or the key is missing, the server
logs `[bank] REAL_BANK_USERS is set but ENABLE_BANKING_APP_ID or the private key is missing`
and everyone gets the mock. With everything in place it logs
`[bank] real provider: enablebanking for 1 user(s); everyone else: mock`.

## Set by the scripts

`npm run dev:sandbox` (`scripts/dev-sandbox.mjs`) overrides `API_URL`, `NEXTAUTH_URL`,
`BANK_ENABLED`, `BANK_REDIRECT_URL` and `REAL_BANK_USERS` (empty, so everyone gets the mock),
and sets `BANK_SANDBOX_OWNER`, `NEXT_DIST_DIR`, `PORT` and `DEV_LOG_NAME`. Don't set those
four yourself.

## Environments

| | Local (`dev:windows`) | Sandbox (`dev:sandbox`) | Vercel Preview | Vercel Production |
|---|---|---|---|---|
| Google and NextAuth | `.env` files | `.env` files | client project | client project |
| `API_URL` | default | set by the script | the server's branch alias | the server's Production domain |
| Bank sync | mock, unless `server/.env` lists you in `REAL_BANK_USERS` with the real-bank variables | always mock | mock; needs its own `BANK_API_KEY` / `BANK_TOKEN_KEY` (see [Preview deployments](bank-sync-setup.md#preview-deployments)) | real bank for `REAL_BANK_USERS` |

On Vercel: *Settings → Environment Variables → Add*, tick only the environment it is for,
and mark the Sensitive ones *Sensitive* (their values can't be read back, so keep the
originals in a password manager). With the Vercel CLI (after `vercel link` in `client/` or
`server/`), take values from a prompt or a file, never from `echo`:
`vercel env add BANK_API_KEY production --sensitive`, or
`vercel env add ENABLE_BANKING_PRIVATE_KEY_B64 production --sensitive < key.b64`.
Env changes apply only to new deployments: **redeploy** the project afterwards, the server
before the client.

## Google sign-in

One Google Cloud project serves every environment.

1. **APIs & Services → Library**: enable **Google Drive API** (the backup uses the `drive.file` scope).
2. **OAuth consent screen**: External; scopes `openid`, `userinfo.email`, `userinfo.profile`,
   `drive.file`; while it stays in *Testing*, add every user who signs in as a test user.
3. **Clients → Create client → Web application**:
   - Authorized JavaScript origins: `https://<client domain>`, `http://localhost:3000`, `http://localhost:3001`
   - Authorized redirect URIs: the same origins followed by `/api/auth/callback/google`
4. Copy the client ID and secret into `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

With `drive.file` an OAuth client only sees the files it created: a new client starts a new
backup file and can't read the old one.

## Recipes

### Generating secrets

In a terminal of your own, not through an agent or a shared log:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

### Encoding the private key

From the repository root:

```bash
base64 -w0 server/keys/enablebanking.pem > key.b64
```

In Windows `cmd`/Cmder write the output to `"%TEMP%\key.b64"`, then `clip < "%TEMP%\key.b64"`
copies it. Delete the file once the value is saved.

### Finding your Google `sub`

Sign in to the deployed app, open `https://<client domain>/api/auth/session` and copy
`accessToken`, then open `https://oauth2.googleapis.com/tokeninfo?access_token=<accessToken>`:
the `sub` field is the value. It is the same in every Google Cloud project. Don't paste the
access token anywhere else; it is a credential.
