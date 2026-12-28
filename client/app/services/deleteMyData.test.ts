/**
 * @jest-environment node
 */
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import type PlenifyService from "./plenify";
import { Tables, tablesSchema, valuesSchema } from "./plenify";
import { installBrowserLocks, installBrowserStorage } from "../../test/browserStorage";
import { DATABASES, LOCAL_STORAGE_KEYS, LOCAL_STORAGE_PREFIXES, SESSION_STORAGE_KEYS } from "./browserStorage";
import type { BankConnection } from "../bank/lib/wire";

async function loadPage() {
  jest.resetModules();
  const [plenify, durableChange, deletion, tidy, ingest, sync, tokens, legacy, drive] = await Promise.all([
    import("./plenify"),
    import("./durableChange"),
    import("./deleteMyData"),
    import("./tidyStoredData"),
    import("./bankIngest"),
    import("../bank/lib/syncBanks"),
    import("../bank/lib/tokenStore"),
    import("./legacyAccounts"),
    import("./driveService"),
  ]);
  return {
    PlenifyService: plenify.default,
    ...durableChange,
    ...deletion,
    ...tidy,
    ...ingest,
    ...sync,
    ...tokens,
    ...legacy,
    ...drive,
  };
}

let page: Awaited<ReturnType<typeof loadPage>>;

const DEFAULT_CATEGORIES = { c1: { name: "Uncategorized", color: "#999999" } };

type Cell = { type: string; default?: unknown };

const otherThanDefault = ({ type, default: initial }: Cell) =>
  type === "number" ? Number(initial ?? 0) + 7 : type === "boolean" ? !initial : `invented ${String(initial ?? "")}`;

const filled = (schema: Record<string, Cell>) =>
  Object.fromEntries(Object.entries(schema).map(([name, cell]) => [name, otherThanDefault(cell)]));

const openServices: PlenifyService[] = [];

async function openApp() {
  const service = new page.PlenifyService();
  openServices.push(service);
  await service.setup();
  page.tidyStoredData(service);
  await page.waitForPendingSaves(service.persister);
  return service;
}

async function contentAfterReload(service: PlenifyService) {
  service.persister.destroy();
  return (await openApp()).store.getContent();
}

async function freshInstall() {
  const service = await openApp();
  const content = service.store.getContent();
  service.persister.destroy();
  globalThis.indexedDB = new IDBFactory();
  return content;
}

const json = (body: unknown, status = 200) => Response.json(body as object, { status });

const BANK_ENTRY = {
  externalId: "movement-1",
  accountId: "bank-account",
  bookingDate: "2026-03-02",
  amount: -12.5,
  currency: "EUR",
  description: "Invented bakery",
  status: "booked",
};

interface Answers {
  categories?: () => Response;
  driveFiles?: string[];
  driveDelete?: () => Response;
  revoke?: (token: string) => Response;
  sync?: () => Response | Promise<Response>;
}

let requests: string[] = [];

function serveApp({
  categories = () => json({ data: { categories: DEFAULT_CATEGORIES, defaultCategory: "c1" } }),
  driveFiles = [],
  driveDelete = () => new Response(null, { status: 204 }),
  revoke = () => json({ data: { revoked: true } }),
  sync = () =>
    json({
      data: {
        syncedAt: "2026-03-03T00:00:00Z",
        accounts: [{ connectionId: "c-real", accountId: "bank-account", transactions: [BANK_ENTRY], complete: true }],
        errors: [],
      },
    }),
}: Answers = {}) {
  requests = [];
  globalThis.fetch = jest.fn(async (input: string, init: RequestInit = {}) => {
    const url = String(input);
    const method = init.method ?? "GET";
    requests.push(`${method} ${url.split("?")[0]}`);
    if (url === "/api/v1/categories") return categories();
    if (url.startsWith("https://www.googleapis.com/")) {
      return method === "DELETE" ? driveDelete() : json({ files: driveFiles.map((id) => ({ id })) });
    }
    if (url === "/api/bank/connections") return revoke(JSON.parse(String(init.body)).token);
    if (url === "/api/bank/sync") return sync();
    if (url === "/api/browser-data") return new Response(null, { status: 204 });
    throw new Error(`Unexpected request: ${method} ${url}`);
  }) as unknown as typeof fetch;
}

const connection = (id: string, provider: string, validUntil = "2099-01-01T00:00:00Z"): BankConnection => ({
  id,
  provider,
  institution: { name: `Bank of ${id}`, country: "ZZ" },
  accounts: [
    { id: "bank-account", connectionId: id, name: "Main account", currency: "EUR", institution: `Bank of ${id}` },
  ],
  validUntil,
  createdAt: "2026-01-01T00:00:00Z",
});

const connect = (id: string, provider = "enablebanking", validUntil?: string) =>
  page.saveConnectionToken({ token: `token-${id}`, connection: connection(id, provider, validUntil) });

const transactionDescriptions = (service: PlenifyService) =>
  Object.values(service.store.getTable(Tables.transactions)).map((row) => row.description);

async function appWithATransaction() {
  const service = await openApp();
  service.store.setRow(Tables.transactions, "rent", { description: "Invented rent", amount: 600 });
  await page.waitForPendingSaves(service.persister);
  return service;
}

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
};

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  installBrowserStorage();
  installBrowserLocks();
  serveApp();
  page = await loadPage();
});

afterEach(() => {
  openServices.splice(0).forEach((service) => service.persister.destroy());
  jest.restoreAllMocks();
});

describe("Deleting my data", () => {
  it("leaves every table and value of the schemas as a fresh install does", async () => {
    const fresh = await freshInstall();
    const service = await openApp();
    for (const [table, cells] of Object.entries(tablesSchema)) {
      service.store.setRow(table, "invented", filled(cells));
    }
    for (const [value, cell] of Object.entries(valuesSchema)) {
      service.store.setValue(value, otherThanDefault(cell));
    }
    await page.waitForPendingSaves(service.persister);
    expect(service.store.getRowIds(Tables.changes)).toEqual(["invented"]);

    await page.deleteMyData(service);

    expect(await contentAfterReload(service)).toEqual(fresh);
  });

  it("leaves nothing under any registered name outside the store", async () => {
    const service = await appWithATransaction();
    const keys = [
      ...Object.values(LOCAL_STORAGE_KEYS),
      ...Object.values(LOCAL_STORAGE_PREFIXES).flatMap((prefix) => [`${prefix}first`, `${prefix}second`]),
    ];
    keys.forEach((key) => localStorage.setItem(key, "invented"));
    Object.values(SESSION_STORAGE_KEYS).forEach((key) => sessionStorage.setItem(key, "invented"));
    await connect("c-real");

    await page.deleteMyData(service);

    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect((await indexedDB.databases()).map(({ name }) => name)).toEqual([DATABASES.store]);
  });

  it("revokes every Bank connection before it clears the cookies", async () => {
    const service = await appWithATransaction();
    await connect("c-real");
    await connect("c-demo", "mock");

    const result = await page.deleteMyData(service);

    expect(requests.filter((request) => !request.includes("categories"))).toEqual([
      "DELETE /api/bank/connections",
      "DELETE /api/bank/connections",
      "DELETE /api/browser-data",
    ]);
    expect(result).toEqual({ unrevokedBanks: [], cookiesKept: false, storageKept: false });
  });

  it.each([
    ["the call fails", () => json({ error: "down" }, 502)],
    ["the server says it did not revoke", () => json({ data: { revoked: false } })],
  ])("deletes everything and names the real, unexpired connections when %s", async (_when, revoke) => {
    const service = await appWithATransaction();
    await connect("c-real");
    await connect("c-demo", "mock");
    await connect("c-old", "enablebanking", "2020-01-01T00:00:00Z");
    serveApp({ revoke });

    const result = await page.deleteMyData(service);

    expect(result.unrevokedBanks).toEqual(["Bank of c-real"]);
    expect(transactionDescriptions(service)).toEqual([]);
    expect(await page.tokenStore.list()).toEqual([]);
  });

  it("leaves the Drive Backup alone without a Drive access token", async () => {
    const service = await appWithATransaction();
    serveApp({ driveFiles: ["backup-1"] });

    await page.deleteMyData(service);

    expect(requests.filter((request) => request.includes("googleapis"))).toEqual([]);
  });

  it("deletes every Drive Backup file first when asked to", async () => {
    const service = await appWithATransaction();
    await connect("c-real");
    serveApp({ driveFiles: ["backup-1", "backup-2"] });

    await page.deleteMyData(service, { driveAccessToken: "invented-access" });

    expect(requests.filter((request) => !request.includes("categories")).slice(0, 4)).toEqual([
      "GET https://www.googleapis.com/drive/v3/files",
      "DELETE https://www.googleapis.com/drive/v3/files/backup-1",
      "DELETE https://www.googleapis.com/drive/v3/files/backup-2",
      "DELETE /api/bank/connections",
    ]);
  });

  it.each<[string, Answers, RegExp]>([
    ["the default Categories can't be fetched", { categories: () => json({}, 500) }, /nothing was deleted/],
    [
      "the Drive Backup can't be deleted",
      { driveFiles: ["backup-1"], driveDelete: () => json({}, 401) },
      /Drive Backup could not be deleted/,
    ],
  ])("touches nothing when %s", async (_when, answers, message) => {
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    const service = await appWithATransaction();
    await connect("c-real");
    serveApp(answers);

    await expect(page.deleteMyData(service, { driveAccessToken: "invented-access" })).rejects.toThrow(message);

    expect(transactionDescriptions(service)).toEqual(["Invented rent"]);
    expect(await page.tokenStore.list()).toHaveLength(1);
    expect(requests).not.toContain("DELETE /api/bank/connections");
    expect(requests).not.toContain("DELETE /api/browser-data");
  });

  it("keeps the data and lets it be written again when the browser can't store the deletion", async () => {
    const service = await appWithATransaction();
    const open = IDBFactory.prototype.open;
    jest.spyOn(IDBFactory.prototype, "open").mockImplementation(function (this: IDBFactory, name, version) {
      if (name === DATABASES.store && version !== undefined) throw new Error("QuotaExceededError");
      return open.call(this, name, version);
    });

    await expect(page.deleteMyData(service)).rejects.toThrow(/could not store the deletion/);

    expect(transactionDescriptions(service)).toEqual(["Invented rent"]);
    await expect(page.syncBanks(service)).resolves.toMatchObject({ created: 0 });
  });

  it("creates the Transactions of a bank again on the Sync after a new connection", async () => {
    const service = await openApp();
    const connectAndSync = async (app: PlenifyService) => {
      await connect("c-real");
      page.applyAccountChoices(app, connection("c-real", "enablebanking"), [
        { bankAccountId: "bank-account", action: "create", name: "Main account", kind: "Current" },
      ]);
      await page.syncBanks(app);
    };
    await connectAndSync(service);
    expect(transactionDescriptions(service)).toEqual(["Invented bakery"]);

    await page.deleteMyData(service);
    service.persister.destroy();
    installBrowserLocks();
    page = await loadPage();
    const reloaded = await openApp();
    await connectAndSync(reloaded);

    expect(transactionDescriptions(reloaded)).toEqual(["Invented bakery"]);
  });

  it("waits for a Sync under way, so what it brings is deleted too", async () => {
    const service = await openApp();
    await connect("c-real");
    page.applyAccountChoices(service, connection("c-real", "enablebanking"), [
      { bankAccountId: "bank-account", action: "create", name: "Main account", kind: "Current" },
    ]);
    const bankAnswer = deferred<Response>();
    const askedBank = deferred<void>();
    serveApp({
      sync: () => {
        askedBank.resolve();
        return bankAnswer.promise;
      },
    });
    const syncing = page.syncBanks(service);
    await askedBank.promise;

    const deleting = page.deleteMyData(service);
    bankAnswer.resolve(
      json({
        data: {
          syncedAt: "2026-03-03T00:00:00Z",
          accounts: [{ connectionId: "c-real", accountId: "bank-account", transactions: [BANK_ENTRY], complete: true }],
          errors: [],
        },
      })
    );
    await expect(syncing).resolves.toMatchObject({ created: 1 });
    await deleting;

    expect(transactionDescriptions(service)).toEqual([]);
    expect(localStorage.getItem(LOCAL_STORAGE_KEYS.lastBankSync)).toBeNull();
  });

  it("refuses a Sync, a connection removal and a Restore started once it is under way or done", async () => {
    const service = await appWithATransaction();
    await connect("c-real");

    const deleting = page.deleteMyData(service);
    const heldWhileDeleting = page.syncBanks(service);
    await expect(heldWhileDeleting).rejects.toThrow(/being deleted/);
    await deleting;

    await expect(page.syncBanks(service)).rejects.toThrow(/being deleted/);
    await expect(page.removeBankConnection(service, "c-real")).rejects.toThrow(/being deleted/);
    await expect(page.restoreBackup(service, "[{}, {}]")).rejects.toThrow(/being deleted/);
    await expect(page.driveService.uploadBackup("invented-access", null)).rejects.toThrow(/being deleted/);
  });

  it("tells the caller of a connection removal whether the bank revoked it", async () => {
    const service = await openApp();
    await connect("c-real");
    await connect("c-other");

    await expect(page.removeBankConnection(service, "c-real")).resolves.toEqual({ revoked: true });
    serveApp({ revoke: () => json({ data: { revoked: false } }) });
    await expect(page.removeBankConnection(service, "c-other")).resolves.toEqual({ revoked: false });
  });

  it("waits for a Sync under way in another tab, and holds the ones it starts", async () => {
    const service = await openApp();
    await connect("c-real");
    page.applyAccountChoices(service, connection("c-real", "enablebanking"), [
      { bankAccountId: "bank-account", action: "create", name: "Main account", kind: "Current" },
    ]);
    await page.waitForPendingSaves(service.persister);
    const thisTab = page;
    page = await loadPage();
    const otherTab = page;
    const otherService = await openApp();
    const bankAnswer = deferred<Response>();
    const askedBank = deferred<void>();
    serveApp({
      sync: () => {
        askedBank.resolve();
        return bankAnswer.promise;
      },
    });
    const syncing = otherTab.syncBanks(otherService);
    await askedBank.promise;

    let deleted = false;
    const deleting = thisTab.deleteMyData(service).then(() => (deleted = true));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(deleted).toBe(false);
    let syncedAfterwards = false;
    void otherTab.syncBanks(otherService).then(() => (syncedAfterwards = true));
    bankAnswer.resolve(
      json({
        data: {
          syncedAt: "2026-03-03T00:00:00Z",
          accounts: [{ connectionId: "c-real", accountId: "bank-account", transactions: [BANK_ENTRY], complete: true }],
          errors: [],
        },
      })
    );
    await syncing;
    await deleting;
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(syncedAfterwards).toBe(false);
    expect(transactionDescriptions(service)).toEqual([]);
    expect(await thisTab.tokenStore.list()).toEqual([]);
  });

  it("still finishes, and says so, when something outside the store can't be removed", async () => {
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    const service = await appWithATransaction();
    jest.spyOn(IDBFactory.prototype, "deleteDatabase").mockImplementation(() => {
      throw new Error("Internal error");
    });

    const result = await page.deleteMyData(service);

    expect(result).toEqual({ unrevokedBanks: [], cookiesKept: false, storageKept: true });
    expect(transactionDescriptions(service)).toEqual([]);
  });

  it("says the Drive Backup is already gone when the browser then can't store the deletion", async () => {
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    const service = await appWithATransaction();
    serveApp({ driveFiles: ["backup-1"] });
    const open = IDBFactory.prototype.open;
    jest.spyOn(IDBFactory.prototype, "open").mockImplementation(function (this: IDBFactory, name, version) {
      if (name === DATABASES.store && version !== undefined) throw new Error("QuotaExceededError");
      return open.call(this, name, version);
    });

    await expect(page.deleteMyData(service, { driveAccessToken: "invented-access" })).rejects.toThrow(
      /Drive Backup was already deleted/
    );
  });
});
