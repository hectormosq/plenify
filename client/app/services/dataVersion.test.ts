/**
 * @jest-environment node
 */
import { createHash } from "crypto";
import PlenifyService, { tablesSchema, valuesSchema } from "./plenify";
import { BackupVersionError, backupDataVersion, compareWithDataVersion, DATA_VERSION, UNVERSIONED } from "./dataVersion";

jest.mock("tinybase/persisters/persister-indexed-db", () => ({
  createIndexedDbPersister: (store: unknown) => ({
    getStore: () => store,
    save: async () => undefined,
  }),
}));

const schemaShapeOfEachDataVersion: Record<number, string> = {
  1: "706e1da67c95",
  2: "6f1836b17550",
  3: "5444aa5339df",
  4: "3de82d9ef94e",
  5: "570ce8856f9e",
  6: "781078582d95",
  7: "8738dc9191ed",
  8: "2d98d4348421",
  9: "87e404d5b687",
  10: "7cf568000b04",
};

const shapeOf = (schema: unknown) => createHash("sha256").update(JSON.stringify(schema)).digest("hex").slice(0, 12);

const tables = {
  transactions: {
    t1: {
      date: 1764547200000,
      accountId: "a1",
      description: "Groceries",
      notes: "",
      amount: 42.5,
      currency: "EUR",
      transactionType: "EXPENSE",
      createdTs: 1764547200000,
    },
  },
  categories: { c1: { name: "Food", color: "#ff0000" } },
  transactionCategories: { tc1: { transaction: "t1", category: "c1" } },
};

const backupWith = (values: object) => JSON.stringify([tables, values]);

async function serviceHolding(description: string) {
  const service = new PlenifyService();
  await service.importDb(
    backupWith({ dataVersion: DATA_VERSION }).replace("Groceries", description)
  );
  return service;
}

const storedDescription = (service: PlenifyService) => JSON.parse(service.exportDb())[0].transactions.t1.description;

describe("Data version", () => {
  it("is raised whenever the shape of the stored data changes", () => {
    const shape = shapeOf({ tablesSchema, valuesSchema });
    const versionsOfThisShape = Object.entries(schemaShapeOfEachDataVersion)
      .filter(([, recorded]) => recorded === shape)
      .map(([version]) => Number(version));

    expect({ shape, versionsOfThisShape }).toEqual({ shape, versionsOfThisShape: [DATA_VERSION] });
    expect(Math.max(...Object.keys(schemaShapeOfEachDataVersion).map(Number))).toBe(DATA_VERSION);
  });

  it("travels in every Backup", async () => {
    const [, values] = JSON.parse(new PlenifyService().exportDb());

    expect(values.dataVersion).toBe(DATA_VERSION);
  });

  it("counts a Backup without one as the oldest version", () => {
    expect(backupDataVersion(backupWith({}))).toBe(UNVERSIONED);
    expect(compareWithDataVersion(UNVERSIONED)).toBe("older");
  });

  it("reads the version a Backup was written with", () => {
    expect(backupDataVersion(backupWith({ dataVersion: DATA_VERSION + 1 }))).toBe(DATA_VERSION + 1);
    expect(compareWithDataVersion(DATA_VERSION)).toBe("same");
    expect(compareWithDataVersion(DATA_VERSION + 1)).toBe("newer");
  });

  it("rejects a Backup whose version is not a whole number", () => {
    expect(() => backupDataVersion(backupWith({ dataVersion: "1" }))).toThrow("Invalid backup file");
    expect(() => backupDataVersion(JSON.stringify({}))).toThrow("Invalid backup file");
  });
});

describe("Restoring a Backup of another data version", () => {
  it("restores a Backup of the same version", async () => {
    const service = await serviceHolding("Before");

    await service.importDb(backupWith({ dataVersion: DATA_VERSION }));

    expect(storedDescription(service)).toBe("Groceries");
  });

  it("refuses an older Backup the user has not confirmed and keeps the current data", async () => {
    const service = await serviceHolding("Before");

    await expect(service.importDb(backupWith({}))).rejects.toThrow(BackupVersionError);
    expect(storedDescription(service)).toBe("Before");
  });

  it("restores a confirmed older Backup as data of this version", async () => {
    const service = await serviceHolding("Before");

    await service.importDb(backupWith({ dataVersion: UNVERSIONED }), { olderVersionConfirmed: true });

    const [restoredTables, values] = JSON.parse(service.exportDb());
    expect(restoredTables.transactions.t1.description).toBe("Groceries");
    expect(values.dataVersion).toBe(DATA_VERSION);
  });

  it("refuses a newer Backup even when confirmed and keeps the current data", async () => {
    const service = await serviceHolding("Before");

    await expect(
      service.importDb(backupWith({ dataVersion: DATA_VERSION + 1 }), { olderVersionConfirmed: true })
    ).rejects.toThrow(BackupVersionError);
    expect(storedDescription(service)).toBe("Before");
  });
});
