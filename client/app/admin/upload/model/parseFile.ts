import { read, utils, WorkBook } from "xlsx";

export type ParsedFile = {
  rows: string[][];
  maxLength: number;
};

const ZIP_SIGNATURE = [0x50, 0x4b, 0x03, 0x04];
const OLE_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0];
const UTF16_LE_BOM = [0xff, 0xfe];
const UTF16_BE_BOM = [0xfe, 0xff];
const SIGNATURES_READ_AS_BYTES = [ZIP_SIGNATURE, OLE_SIGNATURE, UTF16_LE_BOM, UTF16_BE_BOM];

function startsWith(bytes: Uint8Array, signature: number[]): boolean {
  return signature.every((byte, index) => bytes[index] === byte);
}

function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

function readWorkbook(buffer: ArrayBuffer): WorkBook {
  const bytes = new Uint8Array(buffer);
  if (SIGNATURES_READ_AS_BYTES.some((signature) => startsWith(bytes, signature))) {
    return read(buffer, { raw: true, cellDates: true });
  }
  return read(decodeText(bytes), { type: "string", raw: true });
}

export function parseStatementFile(buffer: ArrayBuffer): ParsedFile | null {
  const workbook = readWorkbook(buffer);
  for (const sheetName of workbook.SheetNames) {
    const rawData: string[][] = utils.sheet_to_json(workbook.Sheets[sheetName], {
      header: 1,
    });
    const rows = rawData.filter((row) => row.length > 0);
    if (rows.length > 0) {
      return { rows, maxLength: Math.max(...rows.map((row) => row.length)) };
    }
  }
  return null;
}
