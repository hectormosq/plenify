/**
 * @jest-environment node
 */
import { utils, write } from "xlsx";
import { parseStatementFile } from "./parseFile";

function workbookBuffer(sheets: Record<string, unknown[][]>): ArrayBuffer {
  const workbook = utils.book_new();
  for (const [name, data] of Object.entries(sheets)) {
    utils.book_append_sheet(workbook, utils.aoa_to_sheet(data), name);
  }
  return write(workbook, { type: "array", bookType: "xlsx" });
}

describe("parseStatementFile", () => {
  it("reads rows and the widest row length, dropping empty rows", () => {
    const parsed = parseStatementFile(
      workbookBuffer({
        Sheet1: [["Date", "Description", "Amount"], [], ["01/09/2026", "Shop", -10, "extra"]],
      })
    );

    expect(parsed?.rows).toEqual([
      ["Date", "Description", "Amount"],
      ["01/09/2026", "Shop", -10, "extra"],
    ]);
    expect(parsed?.maxLength).toBe(4);
  });

  it("uses the first sheet that has data, not the last", () => {
    const parsed = parseStatementFile(
      workbookBuffer({
        Empty: [],
        Movements: [["01/09/2026", "Shop", -10]],
        Summary: [["Total", -10]],
      })
    );

    expect(parsed?.rows).toEqual([["01/09/2026", "Shop", -10]]);
  });

  it("returns null when no sheet has data", () => {
    expect(parseStatementFile(workbookBuffer({ Empty: [] }))).toBeNull();
  });

  it("keeps accented letters and no-break spaces in a UTF-8 CSV without a BOM", () => {
    const text = "Date,Description,Amount\n01\u00a0sep\u00a02026,Café España,-10\n";
    const csv = new TextEncoder().encode(text);
    const parsed = parseStatementFile(csv.slice().buffer);

    expect(parsed?.rows[1]).toEqual(["01\u00a0sep\u00a02026", "Café España", "-10"]);
  });

  it("drops the BOM of a UTF-8 CSV", () => {
    const csv = new TextEncoder().encode("\ufeffDate,Description\n01/09/2026,Café\n");
    const parsed = parseStatementFile(csv.slice().buffer);

    expect(parsed?.rows).toEqual([
      ["Date", "Description"],
      ["01/09/2026", "Café"],
    ]);
  });

  it("reads an XLS workbook", () => {
    const workbook = utils.book_new();
    utils.book_append_sheet(workbook, utils.aoa_to_sheet([["Café España", -10]]), "Sheet1");
    const xls: ArrayBuffer = write(workbook, { type: "array", bookType: "xls" });

    expect(parseStatementFile(xls)?.rows).toEqual([["Café España", -10]]);
  });

  it("reads a Windows-1252 CSV", () => {
    const csv = Uint8Array.from([
      ...Array.from("Date,Description\n01/09/2026,Caf", (char) => char.charCodeAt(0)),
      0xe9,
      ...Array.from(" Espa", (char) => char.charCodeAt(0)),
      0xf1,
      0x61,
      0xa0,
      0x80,
      0x0a,
    ]);
    const parsed = parseStatementFile(csv.buffer);

    expect(parsed?.rows[1]).toEqual(["01/09/2026", "Café España\u00a0€"]);
  });

  it("reads CSV text", () => {
    const text = "Date,Description,Amount\n01/09/2026,Shop,-10\n";
    const csv = Uint8Array.from(text, (char) => char.charCodeAt(0));
    const parsed = parseStatementFile(csv.buffer);

    expect(parsed?.rows).toHaveLength(2);
    expect(parsed?.rows[1][1]).toBe("Shop");
  });
});
