# The Drive backup is merged, not overwritten, and encrypted with a key the server derives per user

The Backup in Google Drive is the only bridge between a user's devices (browser data is per domain, so Production and localhost hold separate copies). It now stores the TinyBase mergeable content, and every device merges it into its own store (per-cell last-writer-wins, deletions propagate) instead of replacing one side with the other; Production reads and writes, localhost only reads unless its upload switch is on. The file is encrypted in the browser with AES-GCM under a per-user key the server derives from a `BACKUP_KEY` secret and the user's Google `sub`, so nobody has a passphrase to remember.

## Considered Options

- **Overwrite with a timestamp lock (the previous design)**: rejected because bank Sync on Production and edits elsewhere both change data, and either push or pull lost one side.
- **Passphrase-derived key (`encryptionService`)**: rejected: a forgotten passphrase loses the Backup, and every new device must ask for it.
- **No encryption**: rejected now that the Backup holds real bank movements.
- **Server-derived key**: chosen. It protects the file on its own (shared by mistake, read by another app, leaked by Google), not a taken-over Google account, which can sign in and get the key; that is left to Google's two-step verification.

## Consequences

- `BACKUP_KEY` is a Sensitive, Production-only Vercel secret that can't be read back, so it is also kept in the owner's password manager and in localhost's `.env.local`; losing every copy makes every Backup unreadable. The Backup records its key version so the secret can be rotated.
- Localhost and Production must share one Google Cloud project, since the `drive.file` scope only sees files the same app created.
- The Backup records its schema version: an older app neither merges nor uploads a newer Backup and asks to be updated; a newer app migrates an older one.
- "Delete my data" without deleting the Backup detaches the device from it, or the deletions would merge into Drive; "Restore from Drive" reattaches it.
- Old plain-JSON backups are imported once as the starting state.
