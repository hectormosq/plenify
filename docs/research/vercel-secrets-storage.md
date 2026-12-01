# Where the server can keep bank secrets and connection state on Vercel

Research for [#100](https://github.com/hectormosq/plenify/issues/100) (child of map #91). Sources were read on 2026-12-01. The decision is for the grilling ticket #101. This note only sets out the options.

## Context (from branch `bank-sync-mvp`)

- `server/src/banking/config.ts` reads `ENABLE_BANKING_APP_ID`, `ENABLE_BANKING_PRIVATE_KEY_PATH` (a **file path** to the `.pem`), `BANK_API_KEY`, `BANK_REDIRECT_URL` and `BANK_DATA_DIR`.
- `providers/enableBanking/jwt.ts` signs an RS256 JWT with `crypto.createSign(...).sign(privateKeyPem)`, so it needs the PEM text.
- `connectionStore.ts` keeps `{ connections[], pending[] }` in one JSON file, `data/bank-connections.json`. Each connect/remove/addPending/takePending call rewrites the whole file. Pending auth states have a 30-minute TTL that the code enforces itself.
- `server/vercel.json` rewrites every path to `/api`, so the Express app runs as one Vercel Function.

The data is a few connection records (session id, account list, expiry) plus short-lived `state` values. That is a few KB at most, written a few times a day.

## 1. The PEM private key in Vercel environment variables

**Facts:**

- **Size:** a deployment can use a total of 64 KB of environment variables. This covers names and values combined, for Node.js and some other runtimes, so no single variable can exceed 64 KB either. The Edge runtime has a 5 KB limit per variable. The Express server uses Node, so the Edge limit does not apply. An RSA-2048 PEM is about 1.7 KB, well within the limit. [Vercel: Environment variable size](https://vercel.com/docs/environment-variables#environment-variable-size), [Vercel: Limits](https://vercel.com/docs/limits#environment-variables)
- **Secret type:** each variable is either **Config** (stays readable) or **Secret** (write-only after saving). Secret is the default for Production, Preview and custom environments in the CLI. Development defaults to Config, but Secrets are now allowed in Development too, which reverses the earlier "Sensitive" rule. During builds, Secret values of 32 characters or more are redacted from build logs. A Secret's value can't be read back. To rotate one, you set a new value. An optional team policy can require Production Secrets to use a different value from the other environments. [Vercel: Config and Secret environment variables](https://vercel.com/docs/environment-variables/sensitive-environment-variables)
- **Per environment:** each variable targets Production, Preview, Development or a custom environment. Preview values can also target one Git branch, and a branch value overrides the general Preview value. [Vercel: Environments](https://vercel.com/docs/environment-variables#environments)
- **Changes need a redeploy:** "Any change you make to environment variables are not applied to previous deployments, they only apply to new deployments." [Vercel: Environment variables](https://vercel.com/docs/environment-variables)
- **Setting the value from a file:** `vercel env add NAME --environment production < file` uses the file's content as the value. `vercel env update` also accepts stdin with `--yes`. The docs warn that `echo value | vercel env add` leaves the value in shell history. [Vercel CLI: env](https://vercel.com/docs/cli/env)
- **Local development:** `vercel env pull [file]` writes the Development variables to `.env.local`, or to a file you name, and merges them into an existing file. Secret values can't be downloaded: the CLI keeps the real value already in your local file, or writes a placeholder. You can also use `vercel env run -- <cmd>`, which injects the variables without writing a file. [Vercel CLI: env](https://vercel.com/docs/cli/env)

**Newline handling: not verified.** The Vercel docs I read never say how multi-line values are stored or returned (dashboard textarea, CLI stdin, or the `.env` format that `vercel env pull` writes). Note that `vercel env pull` cannot export a Secret anyway. Two options are robust either way:

1. **Base64 the PEM** into one line (for example `ENABLE_BANKING_PRIVATE_KEY_B64`) and decode it with `Buffer.from(v, "base64").toString("utf8")`. This has no newline ambiguity in the dashboard, the CLI or `.env` files.
2. Store the raw PEM and normalise it with `value.replace(/\\n/g, "\n")` before signing. This is the common workaround, but it relies on behaviour I could not confirm.

In both cases the code must change. `config.ts` today reads a **path** (`ENABLE_BANKING_PRIVATE_KEY_PATH`), and on Vercel there is no `.pem` file to read. A key file bundled with the function would be readable at runtime ([Vercel: Reading files in a function](https://vercel.com/docs/functions/runtimes#reading-files-in-a-function)), but that would mean committing or deploying the secret as a file, so it is ruled out. Keep the path option for local development and add a key-in-env option for Vercel.

`ENABLE_BANKING_APP_ID` isn't secret, so it can be a Config variable. `BANK_API_KEY` and the PEM should be Secrets in Production. For Preview, see section 4.

## 2. Can the function just write its JSON file?

No. "Vercel functions have a read-only filesystem with writable `/tmp` scratch space up to 500 MB. Files in `/tmp` belong to a single function instance. Other instances can't read them, and they don't persist after the instance stops." Vercel's own example is SQLite, which can't persist data this way. [Vercel: Runtimes, File system support](https://vercel.com/docs/functions/runtimes#file-system-support)

So pointing `BANK_DATA_DIR=/tmp` would *run*, but it would lose connections at random. The worst case is a `state` saved by one instance and then looked up by another during the callback. That breaks the bank login flow even within the 30-minute window.

## 3. Persistent stores for a few KB of key-value state

| Option | Free tier (as of 2026-12-01) | Fits our writes? | Notes |
|---|---|---|---|
| **Redis via Marketplace (Upstash)** | 1 database, 250 MB, 500K commands/month, 10 GB bandwidth; PAYG $0.20 per 100K commands ([Upstash pricing](https://upstash.com/pricing/redis)) | Yes. Many writes are fine. Native `EXPIRE` maps directly to pending-auth TTL (*standard Redis; not re-verified on Upstash's compat page*) | Vercel KV is gone; existing stores moved to Upstash in Dec 2024, and Vercel now points to Marketplace Redis integrations that inject credentials as env vars ([Vercel: Redis](https://vercel.com/docs/redis)). Free DBs are **archived after ≥30 days of inactivity** (warning emails first, no data loss, restore from console) ([Upstash FAQ](https://upstash.com/docs/redis/help/faq)). Upstash's terms (Apr 2025) give a stricter "1 week no requests" inactivity definition for free resources; the sources don't reconcile this. |
| **Postgres via Marketplace (Neon)** | 100 projects, 1 GB storage/project, 100 CU-hours/project, 5 GB transfer; compute suspends after 5 min idle, cold start "a few hundred milliseconds"; free projects are not paused for inactivity ([Neon pricing](https://neon.com/pricing)) | Yes | A full SQL database for two tables is more than we need. TTL has to be done in queries (`WHERE created_at > now() - interval '30 min'`) or by a cleanup job. It needs a schema and migrations. Useful only if the v2 roadmap needs relational server data anyway. |
| **Vercel Blob** | Hobby: 1 GB storage, 10K simple ops, 2K advanced ops (each upload/put counts as one), 10 GB transfer; going over blocks Blob for 30 days, with no charge ([Vercel Blob pricing](https://vercel.com/docs/vercel-blob/usage-and-pricing)) | Only just | You would rewrite the whole JSON blob on every change, as the current code does, which uses up advanced ops. There's no atomic read-modify-write, so two concurrent requests can lose an update. Reads go through a CDN cache, so read-after-write consistency for an overwritten blob is **not verified**. It has no TTL for single keys (blob TTL is billed per 60 days). |
| **Edge Config (now named "Global Config")** | Hobby: 1 store, 1 MB, 100K reads, **100 writes/month** included; writes take "up to 10 seconds" to propagate ([Vercel: Global Config limits](https://vercel.com/docs/global-config/global-config-limits)) | **No** | Vercel says: "avoid using Global Configs for frequently updated data or data that needs to be accessed immediately after updating." A `state` written at login and read back seconds later in the callback is exactly that case. |
| `/tmp` | 500 MB | **No** | Ephemeral, per instance (section 2). |

Other things that hold for all options:

- **Separate data per environment:** Marketplace resources are scoped to the environments of the project connection (Production, Preview, Development, custom) ([Vercel: Integration environment variables](https://vercel.com/docs/environment-variables#integration-environment-variables)). Upstash's free tier has only one database, so Production and Preview would share it. To keep them apart, prefix keys with `VERCEL_ENV`, or keep Preview on the mock provider (section 4).
- **The Vercel Hobby plan** lists only Blob under Storage. Redis and Postgres come through Marketplace providers, which bill separately ([Vercel: Hobby plan](https://vercel.com/docs/plans/hobby)). The Hobby plan includes 1M function invocations/month, which is far more than this use needs.
- **Sensitivity of the stored data:** the store holds Enable Banking session ids, which give read access to the linked accounts until the consent expires. Treat the store's credentials as secrets. At-rest encryption at each provider was **not researched**.

## 4. Preview deployments and the registered redirect URL

**Enable Banking side:**

- The application has `redirect_urls`, a "List of allowed redirect urls", and `POST /auth` takes a `redirect_url`. The error `REDIRECT_URI_NOT_ALLOWED` ("Redirect URI not allowed") exists. [Enable Banking API reference](https://enablebanking.com/docs/api/reference/)
- **Not documented / not verified:** whether matching is exact or by prefix, whether wildcards work, whether `http://localhost` or `http` URLs are accepted in production, how many URLs can be registered, and whether you can edit them after registration without re-review ([Enable Banking Control Panel](https://enablebanking.com/docs/api/control-panel/) doesn't say). A third-party guide (Actual Budget) says Enable Banking only accepts `https://` redirects. That is not a primary source. Our own setup doc already plans for localhost being refused.

**Vercel side:**

- Each commit gets a unique URL `<project>-<hash>-<scope>.vercel.app`, which can't be registered in advance. Each branch also gets a **stable** URL, `<project>-git-<branch>-<scope>.vercel.app`, which "won't change if you push new commits to the branch". Production has its own stable URL. [Vercel: Generated URLs](https://vercel.com/docs/deployments/generated-urls)
- Branch URLs longer than 63 characters per DNS label are truncated, so check the real URL before you register it (same source).
- Custom preview domains (Preview Deployment Suffix) need Pro or Enterprise (same source).
- Preview deployments may sit behind Vercel Authentication (Deployment Protection). A redirect from the bank to a protected preview would land on Vercel's login page for anyone who isn't a team member. This is **not verified against the current project settings**.

**What this means:** wildcard or per-commit preview redirects to Enable Banking can't work. The practical options are:

1. **Real bank sync in Production only.** Preview and Development use `BANK_PROVIDER=mock`, which is a per-environment env var, so Preview needs no PEM at all. This is the simplest option and shrinks the attack surface.
2. Also register **one stable branch URL** (for example a long-lived `staging` branch) if a real end-to-end test outside Production is ever needed. Set `BANK_REDIRECT_URL` for that branch only, using a branch-scoped Preview variable.
3. Keep the existing **"paste the address after bank login"** fallback (in `docs/bank-sync-setup.md`) for local development when localhost is refused.

Note: the client and the server are separate Vercel projects, so the client's Preview build has to point at a matching server deployment. How the client proxy finds the server URL per environment is outside this ticket.

## Recommendation (input for #101, not a decision)

- **Secrets:** use Vercel **Secret** env vars in Production. Base64-encode the PEM into one variable and decode it in `config.ts`. Keep the file-path option for local dev. Don't give Preview the real key.
- **State:** use **Upstash Redis from the Vercel Marketplace**, free tier. It matches the data (small key-value records), and native key expiry replaces the hand-written pending TTL. Write volume is no problem. Keep `ConnectionStore`'s interface and swap in a Redis implementation, so the JSON file stays for local dev and tests. Watch the inactivity archival: if the owner doesn't sync for a month, the DB is archived (restorable, but manual). A cheap scheduled ping would avoid that, but it's not needed for an MVP.
- **Fallback:** **Neon Postgres**, if #91 needs other server-side relational data (for example per-user records for Demo users or a future public launch). Don't use Edge/Global Config or `/tmp`. Use Blob only if a Marketplace integration is unwanted, and accept the lost-update risk.
- **Preview:** use the mock provider in Preview. Only Production is registered with Enable Banking.

**What would change this:** if Enable Banking allows wildcard redirects, real Preview testing becomes cheap. If Upstash's 1-week inactivity term is enforced as deletion (not archival), Neon becomes safer for an app used rarely. If the v2 roadmap moves users' financial data server-side, Postgres becomes the natural single store.

## Not verified

- How Vercel stores multi-line values, and whether `\n` round-trips through the dashboard, the CLI and `vercel env pull`.
- Enable Banking redirect matching rules, `http`/localhost acceptance, the redirect URL count limit, and editing redirect URLs after activation.
- Upstash `EXPIRE` support (assumed from Redis compatibility, not re-read), and how Upstash's FAQ (archive after 30 days) fits with its Terms (inactive after 1 week).
- Read-after-overwrite consistency of Vercel Blob.
- Whether this project has Deployment Protection turned on for Preview.
- At-rest encryption guarantees at Upstash, Neon and Blob.
