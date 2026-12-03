# Bank connections are held by the browser as encrypted tokens, not stored on the server

A bank connection (the provider session id, its accounts, its owner and its expiry) is sealed by the server with AES-256-GCM under `BANK_TOKEN_KEY` and handed to the browser, which keeps it in IndexedDB and sends it back on every sync; the server decrypts it in memory, checks the owner against the caller, calls the provider and keeps nothing. The pending authorisation between "connect" and the callback lives in a signed, 30-minute cookie. So the deployed server has no database at all, which fits a local-first app whose Transactions already live only in the browser.

## Considered Options

- **JSON file on the server (the PoC)**: rejected because Vercel functions have a read-only filesystem apart from a per-instance, ephemeral `/tmp`.
- **External store (Upstash Redis, Neon Postgres), the usual server-side design**: rejected for now: one more service with quotas and inactivity archiving, and one place where every connection sits together. It is the only way to sync while the app is closed, but such a sync would also have to keep Transactions on the server.
- **Encrypted token held by the browser**: chosen.

## Consequences

- Sync only runs while the user has the app open; there is no background sync.
- A stolen token is useless without the server's key and the owner's own sign-in (the Google `sub`, or the Guest id from a signed cookie).
- Tokens expire with the bank consent, or after 7 days for Guests, and are left out of the Drive backup, so restoring a backup or clearing the browser means reconnecting. Each device connects on its own.
- Removing a connection also deletes the session at the provider. Rotating `BANK_TOKEN_KEY` revokes every token at once.
- Adding background sync later means moving to a server-side store and revisiting this decision.
