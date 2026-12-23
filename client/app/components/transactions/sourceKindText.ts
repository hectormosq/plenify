import { SourceRecordKind } from "@app/models/sources";

export const SOURCE_KIND_TEXT: Record<SourceRecordKind, string> = {
  [SourceRecordKind.BANK]: "From the bank",
  [SourceRecordKind.FILE]: "From an uploaded file",
  [SourceRecordKind.MANUAL]: "Typed by hand",
  [SourceRecordKind.LEGACY]: "Recorded before Sources",
};
