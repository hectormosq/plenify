export enum SourceRecordKind {
  BANK = "bank",
  FILE = "file",
  MANUAL = "manual",
  LEGACY = "legacy",
}

export enum SourceKind {
  BANK = "bank",
  FILE = "file",
}

export const sourceRecordKindOf = (record: { kind?: unknown }): SourceRecordKind =>
  Object.values<unknown>(SourceRecordKind).includes(record.kind)
    ? (record.kind as SourceRecordKind)
    : SourceRecordKind.BANK;

export const sourceKindOf = (source: { sourceKind?: unknown }): SourceKind =>
  source.sourceKind === SourceKind.FILE ? SourceKind.FILE : SourceKind.BANK;

export const comesFromASource = (kind: SourceRecordKind) =>
  kind === SourceRecordKind.BANK || kind === SourceRecordKind.FILE;
