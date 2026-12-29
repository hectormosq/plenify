export const DATA_VERSION = 10;

export const UNVERSIONED = 0;

export type DataVersionComparison = "same" | "older" | "newer";

export class BackupVersionError extends Error {
  constructor(
    readonly comparison: Exclude<DataVersionComparison, "same">,
    readonly backupVersion: number,
    message?: string
  ) {
    super(
      message ??
        (comparison === "newer"
          ? `This Backup comes from a newer version of Plenify (data version ${backupVersion}, this app uses ${DATA_VERSION}). Update the app before restoring it.`
          : `This Backup comes from an older version of Plenify (data version ${backupVersion}, this app uses ${DATA_VERSION}). Confirm the restore to apply it.`)
    );
    this.name = "BackupVersionError";
  }
}

export function dataVersionOfValues(values: unknown): number {
  if (typeof values !== "object" || values === null) {
    throw new Error("Invalid backup file: Expected TinyBase JSON format [Tables, Values].");
  }
  const version = (values as { dataVersion?: unknown }).dataVersion;
  if (version === undefined) return UNVERSIONED;
  if (typeof version !== "number" || !Number.isInteger(version) || version < UNVERSIONED) {
    throw new Error("Invalid backup file: its data version is not a whole number.");
  }
  return version;
}

export function backupDataVersion(json: string): number {
  const data: unknown = JSON.parse(json);
  if (!Array.isArray(data)) {
    throw new Error("Invalid backup file: Expected TinyBase JSON format [Tables, Values].");
  }
  return dataVersionOfValues(data[1] ?? {});
}

export function compareWithDataVersion(version: number): DataVersionComparison {
  if (version === DATA_VERSION) return "same";
  return version < DATA_VERSION ? "older" : "newer";
}

export function assertRestorable(version: number, olderVersionConfirmed: boolean) {
  const comparison = compareWithDataVersion(version);
  if (comparison === "newer" || (comparison === "older" && !olderVersionConfirmed)) {
    throw new BackupVersionError(comparison, version);
  }
}
