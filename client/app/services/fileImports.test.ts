/**
 * @jest-environment node
 */
import PlenifyService, { Tables } from "./plenify";
import {
  discardImport,
  FileRow,
  fileContentHash,
  fileSourceFor,
  findFileSource,
  firstImportOfFile,
  listImports,
  moveImportToAccount,
  recordFileRow,
  rowIdentities,
  rowsAlreadyUploaded,
  skipFileRow,
  startImport,
} from "./fileImports";
import { mergeAccounts } from "./accounts";
import { listBankSources } from "./bankIngest";
import { SourceRecordKind } from "../models/sources";

jest.mock("tinybase/persisters/persister-indexed-db", () => ({
  createIndexedDbPersister: (store: unknown) => ({
    getStore: () => store,
    save: async () => undefined,
  }),
}));

function makeService() {
  const service = new PlenifyService();
  service.store.setRow(Tables.accounts, "a1", { name: "Main account", kind: "Current", currency: "EUR" });
  service.store.setRow(Tables.accounts, "a2", { name: "Savings", kind: "Savings", currency: "EUR" });
  return service;
}

const row = (day: number, month: number, amount: number, description: string): FileRow => ({
  date: new Date(2026, month - 1, day),
  amount,
  description,
});

const january = [row(5, 1, -2.5, "Coffee"), row(20, 1, 1200, "Salary")];
const february = [row(3, 2, -40, "Groceries"), row(18, 2, -9.99, "Streaming")];
const march = [row(2, 3, -60, "Fuel")];
const april = [row(7, 4, -15, "Cinema"), row(25, 4, 1200, "Salary")];

let transactionSeq = 0;

function upload(service: PlenifyService, accountId: string, rows: FileRow[], fileName = "export.csv", now = 1000) {
  const identities = rowIdentities(rows);
  const seen = rowsAlreadyUploaded(service, accountId, identities);
  const importId = startImport(
    service,
    { accountId, fileName, fileHash: fileContentHash(rows.map((r) => [r.description, String(r.amount)])), rows },
    now
  );
  const created: string[] = [];
  rows.forEach((fileRow, index) => {
    if (seen.has(index)) return;
    const transactionId = `t${++transactionSeq}`;
    service.store.setRow(Tables.transactions, transactionId, { accountId, description: fileRow.description });
    recordFileRow(service, importId, identities[index], fileRow, transactionId);
    created.push(fileRow.description);
  });
  return { importId, created };
}

describe("Row identity of an uploaded file", () => {
  it("is the same for the same row in another file, and differs when any of its values does", () => {
    const [coffee] = rowIdentities([row(5, 1, -2.5, "Coffee")]);

    expect(rowIdentities([row(1, 1, -1, "Other"), row(5, 1, -2.5, " Coffee ")])[1]).toBe(coffee);
    expect(rowIdentities([row(6, 1, -2.5, "Coffee")])[0]).not.toBe(coffee);
    expect(rowIdentities([row(5, 1, -2.4, "Coffee")])[0]).not.toBe(coffee);
    expect(rowIdentities([row(5, 1, -2.5, "Tea")])[0]).not.toBe(coffee);
    expect(rowIdentities([{ ...row(5, 1, -2.5, "Coffee"), balanceAfter: 100 }])[0]).not.toBe(coffee);
  });

  it("tells two identical rows on the same day apart by their occurrence", () => {
    const [first, second] = rowIdentities([row(5, 1, -2.5, "Coffee"), row(5, 1, -2.5, "Coffee")]);

    expect(first).not.toBe(second);
  });
});

describe("Uploading files into an Account", () => {
  it("creates at most one file Source per Account, pointing to it, kept out of the bank Sources", () => {
    const service = makeService();

    const sourceId = fileSourceFor(service, "a1");

    expect(fileSourceFor(service, "a1")).toBe(sourceId);
    expect(fileSourceFor(service, "a2")).not.toBe(sourceId);
    expect(service.store.getRow(Tables.sources, sourceId)).toEqual(expect.objectContaining({ account: "a1", sourceKind: "file" }));
    expect(listBankSources(service)).toEqual([]);
  });

  it("records an Import with its file name, file hash, date range and time, and a File record per row", () => {
    const service = makeService();

    const { importId } = upload(service, "a1", [...january, ...february], "jan-feb.csv", 5000);

    expect(listImports(service, "a1")).toEqual([
      expect.objectContaining({
        id: importId,
        fileName: "jan-feb.csv",
        fromDate: "2026-01-05",
        toDate: "2026-02-18",
        createdTs: 5000,
      }),
    ]);
    const records = Object.values(service.store.getTable(Tables.sourceRecords));
    expect(records).toHaveLength(4);
    expect(records[0]).toEqual(
      expect.objectContaining({
        kind: SourceRecordKind.FILE,
        source: findFileSource(service, "a1"),
        import: importId,
        date: "2026-01-05",
        amount: -2.5,
        description: "Coffee",
        transaction: "t" + (transactionSeq - 3),
      })
    );
  });

  it("creates nothing when the same file is uploaded again, and finds its first upload by the file hash", () => {
    const service = makeService();
    const rows = [...january, ...february, ...march];
    upload(service, "a1", rows, "q1.csv", 1000);

    const again = upload(service, "a1", rows, "q1.csv", 2000);

    expect(again.created).toEqual([]);
    const fileHash = fileContentHash(rows.map((r) => [r.description, String(r.amount)]));
    expect(firstImportOfFile(service, "a1", fileHash)?.createdTs).toBe(1000);
    expect(firstImportOfFile(service, "a2", fileHash)).toBeUndefined();
  });

  it("creates only the rows not seen before from an overlapping export", () => {
    const service = makeService();
    upload(service, "a1", [...january, ...february, ...march]);

    const { created } = upload(service, "a1", [...february, ...march, ...april]);

    expect(created).toEqual(["Cinema", "Salary"]);
  });

  it("keeps two identical rows on the same day as two, and creates neither again on re-upload", () => {
    const service = makeService();
    const twoCoffees = [row(5, 1, -2.5, "Coffee"), row(5, 1, -2.5, "Coffee")];

    expect(upload(service, "a1", twoCoffees).created).toEqual(["Coffee", "Coffee"]);
    expect(upload(service, "a1", twoCoffees).created).toEqual([]);
  });

  it("treats rows seen in another Account as new", () => {
    const service = makeService();
    upload(service, "a1", january);

    expect(upload(service, "a2", january).created).toEqual(["Coffee", "Salary"]);
  });

  it("does not count the rows of the Import being reviewed as seen before", () => {
    const service = makeService();
    const { importId } = upload(service, "a1", january);

    expect(rowsAlreadyUploaded(service, "a1", rowIdentities(january), importId)).toEqual(new Set());
    expect(rowsAlreadyUploaded(service, "a1", rowIdentities(january))).toEqual(new Set([0, 1]));
  });

  it("doesn't offer a skipped row again when the same file is uploaded again", () => {
    const service = makeService();
    const importId = startImport(service, { accountId: "a1", fileName: "export.csv", fileHash: "h", rows: january });

    skipFileRow(service, importId, rowIdentities(january)[0], january[0]);

    expect(upload(service, "a1", january).created).toEqual(["Salary"]);
  });

  it("keeps a skipped row as a Dismissed File record that belongs to no Transaction", () => {
    const service = makeService();
    const { importId } = upload(service, "a1", january);
    const coffee = Object.values(service.store.getTable(Tables.sourceRecords))[0];
    service.store.delRow(Tables.transactions, String(coffee.transaction));

    skipFileRow(service, importId, rowIdentities(january)[0], january[0]);

    expect(Object.values(service.store.getTable(Tables.sourceRecords))).toContainEqual(
      expect.objectContaining({ kind: SourceRecordKind.FILE, description: "Coffee", amount: -2.5, transaction: "", dismissed: true })
    );
  });

  it("brings a row skipped in the review back once it is saved in the same review", () => {
    const service = makeService();
    const importId = startImport(service, { accountId: "a1", fileName: "export.csv", fileHash: "h", rows: january });
    const identity = rowIdentities(january)[0];
    skipFileRow(service, importId, identity, january[0]);
    service.store.setRow(Tables.transactions, "t-coffee", { accountId: "a1", description: "Coffee" });

    recordFileRow(service, importId, identity, january[0], "t-coffee");

    expect(Object.values(service.store.getTable(Tables.sourceRecords))).toEqual([
      expect.objectContaining({ transaction: "t-coffee", dismissed: false }),
    ]);
  });

  it("keeps a row seen once its Transaction is deleted, so it does not come back", () => {
    const service = makeService();
    upload(service, "a1", january);
    const coffee = Object.values(service.store.getTable(Tables.sourceRecords))[0];

    service.deleteTransaction(String(coffee.transaction));

    expect(upload(service, "a1", january).created).toEqual([]);
  });

  it("moves an Import and its records to another Account's file Source", () => {
    const service = makeService();
    const { importId } = upload(service, "a1", january);

    moveImportToAccount(service, importId, "a2");

    expect(listImports(service, "a1")).toEqual([]);
    expect(listImports(service, "a2").map((view) => view.id)).toEqual([importId]);
    expect(upload(service, "a2", january).created).toEqual([]);
  });

  it("removes an Import with its records when it is discarded", () => {
    const service = makeService();
    const { importId } = upload(service, "a1", january);

    discardImport(service, importId);

    expect(listImports(service, "a1")).toEqual([]);
    expect(service.store.getTable(Tables.sourceRecords)).toEqual({});
  });

  it("keeps one file Source when two Accounts are merged, with the Imports and rows of both", () => {
    const service = makeService();
    upload(service, "a1", january);
    upload(service, "a2", february);

    mergeAccounts(service, "a1", "a2");

    const fileSources = Object.values(service.store.getTable(Tables.sources)).filter((s) => s.sourceKind === "file");
    expect(fileSources).toEqual([expect.objectContaining({ account: "a2" })]);
    expect(listImports(service, "a2")).toHaveLength(2);
    expect(upload(service, "a2", [...january, ...february]).created).toEqual([]);
  });

  it("round-trips Imports and File records through the Backup", async () => {
    const service = makeService();
    upload(service, "a1", january);
    service.store.setRow(Tables.categories, "c1", { name: "Food", color: "#ff0000" });
    service.store.setRow(Tables.transactionCategories, "tc1", { transaction: "t1", category: "c1" });

    const restored = new PlenifyService();
    await restored.importDb(service.exportDb());

    expect(restored.store.getTable(Tables.imports)).toEqual(service.store.getTable(Tables.imports));
    expect(restored.store.getTable(Tables.sourceRecords)).toEqual(service.store.getTable(Tables.sourceRecords));
    expect(restored.store.getTable(Tables.sources)).toEqual(service.store.getTable(Tables.sources));
  });
});
