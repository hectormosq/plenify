# Backups carry a data version; a restore of another version warns, a newer one is refused, and nothing is converted

A Backup, whether downloaded as a file or kept in Google Drive, is the store's JSON as it is, and loading it into a store whose schema lacks some tables or cells drops them without a word. So the store records a Data version, one integer kept as `DATA_VERSION` in `client/app/services/dataVersion.ts` and stored in the store's Values, so it travels in every Backup. It is raised whenever `tablesSchema` or `valuesSchema` change; a test binds each version to a fingerprint of both schemas and fails when the schema changes without a new version. Version 1 is the shape after Imports and the file columns of Source records (#161); a Backup without a version counts as version 0, the oldest.

Restoring compares the Backup's version with the app's before anything is applied:

- **Same**: restored after the usual confirmation.
- **Older**: the user is warned that some data may be missing and must confirm; the service refuses an older Backup unless the restore says it was confirmed.
- **Newer**: refused, with no way to confirm: this app would drop the data it does not know, so the user is asked to update the app first.

Drive follows the same rule. Pulling is the user's action: a Backup of the same version is applied as before, another version opens the same warning. Nothing pulls in the background. Pushing (by hand or the automatic upload) records the version in the file's metadata and refuses to replace a Drive Backup of a newer version; the Profile page says why.

## Considered Options

- **Convert each older shape on restore**: rejected for now (YAGNI); the warning tells the user what may be missing, and a conversion can be added for a concrete shape when one is needed.
- **Let the user confirm a newer Backup anyway**: rejected because the loss is silent and certain, and updating the app first loses nothing.
- **A snapshot test of the schema**: rejected as the guard because updating a snapshot does not force raising the version; the fingerprint table needs a new entry under a new version.

## Consequences

- This supersedes the line of `docs/adr/0002-backup-merges-and-is-encrypted-with-a-server-derived-key.md` saying that a newer app migrates an older Backup: it warns instead.
- Every Backup made before this change, including ones already in the current shape, counts as older and asks for confirmation once.
- A device whose IndexedDB was written by a newer build still loads it silently; the data version guards Backups only.
