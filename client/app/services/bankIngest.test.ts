/**
 * @jest-environment node
 */
import PlenifyService from "./plenify";
import { DATA_VERSION } from "./dataVersion";
import { AccountChoice, applyAccountChoices, applySync, bankConnectionState, buildSyncRequest, disconnectSources, listBankSources, proposeAccounts, reenableSource, restoreSourcesAndBuildSyncRequest, sourcesNotConnectedHere } from "./bankIngest";
import { createAccount, listAccounts, mergeAccounts } from "./accounts";
import type { BankConnection, BankSyncResponse, BankEntry } from "../bank/lib/wire";
import { TransactionType } from "../models/transaction";
import { recordLegacyTransactions } from "./sourceRecords";
import { matchesToReview } from "./matchesToReview";

jest.mock("tinybase/persisters/persister-indexed-db", () => ({
  createIndexedDbPersister: (store: unknown) => ({
    getStore: () => store,
    save: async () => undefined,
    startAutoLoad: async () => undefined,
    startAutoSave: async () => undefined,
  }),
}));

const NOW = new Date(2026, 10, 21, 10).getTime();

const connection: BankConnection = {
  id: "conn-1",
  provider: "mock",
  institution: { name: "Demo Bank A", country: "XX" },
  validUntil: "2027-05-20T00:00:00Z",
  createdAt: "2026-11-21T10:00:00Z",
  accounts: [
    {
      id: "acc-1",
      connectionId: "conn-1",
      matchKey: "hash-1",
      name: "Demo Bank A · Cuenta corriente",
      ibanMasked: "•••• 0001",
      currency: "EUR",
      institution: "Demo Bank A",
      kind: "Current",
    },
  ],
};

const savings = {
  id: "acc-2",
  connectionId: "conn-1",
  matchKey: "hash-2",
  name: "Demo Bank A · Vault",
  currency: "EUR",
  institution: "Demo Bank A",
  kind: "Savings" as const,
};

const defaultChoices = (service: PlenifyService, c: BankConnection): AccountChoice[] =>
  proposeAccounts(service, c).flatMap((p) => (p.choice ? [p.choice] : []));

function applyDefaultChoices(service: PlenifyService, c: BankConnection, now: number) {
  applyAccountChoices(service, c, defaultChoices(service, c), now);
}

const tx = (over: Partial<BankEntry> = {}): BankEntry => ({
  externalId: "e1",
  accountId: "acc-1",
  bookingDate: "2026-11-10",
  amount: -42.5,
  currency: "EUR",
  description: "COMPRA SUPERMERCADO EL PUENTE",
  counterparty: "Supermercado El Puente",
  status: "booked",
  ...over,
});

const response = (transactions: BankEntry[], complete = true): BankSyncResponse => ({
  syncedAt: new Date(NOW).toISOString(),
  accounts: [{ connectionId: "conn-1", accountId: "acc-1", transactions, complete }],
  errors: [],
});

function makeService() {
  const service = new PlenifyService();
  service.store.setTable("categories", {
    c_default: { name: "Otros", color: "#999" },
    c_super: { name: "Supermercado", color: "#0f0" },
    c_work: { name: "Trabajo", color: "#fff" },
  });
  service.defaultCategoryId = "c_default";
  return service;
}

const tables = (service: PlenifyService) => JSON.parse(service.exportDb())[0];
const accountIdNamed = (service: PlenifyService, name: string) =>
  listAccounts(service).find((account) => account.name === name)?.id;
const accountNameOf = (service: PlenifyService) => (transaction: { accountId?: string }) =>
  listAccounts(service).find((account) => account.id === transaction.accountId)?.name;
const novemberTransactions = (service: PlenifyService) =>
  service.getTransactionsByRangeDate("2026-11-01T00:00:00", "2026-11-30T23:59:59").ALL;

describe("Choose your accounts", () => {
  it("proposes each returned account as a new Account with the bank's name and kind", () => {
    const service = makeService();

    expect(proposeAccounts(service, { ...connection, accounts: [...connection.accounts, savings] })).toEqual([
      expect.objectContaining({
        bankAccount: expect.objectContaining({ id: "acc-1" }),
        choice: { bankAccountId: "acc-1", action: "create", name: "Demo Bank A · Cuenta corriente", kind: "Current" },
      }),
      expect.objectContaining({
        bankAccount: expect.objectContaining({ id: "acc-2" }),
        choice: { bankAccountId: "acc-2", action: "create", name: "Demo Bank A · Vault", kind: "Savings" },
      }),
    ]);
  });

  it("creates one Account and one Source per account chosen as new, with the chosen name and kind", () => {
    const service = makeService();

    applyAccountChoices(
      service,
      connection,
      [{ bankAccountId: "acc-1", action: "create", name: "Everyday", kind: "Card" }],
      NOW
    );

    expect(Object.values(tables(service).accounts)).toEqual([
      expect.objectContaining({ name: "Everyday", kind: "Card", currency: "EUR", createdTs: NOW }),
    ]);
  });

  it("adds a returned account to an existing Account as a new Source", () => {
    const service = makeService();
    applyDefaultChoices(service, connection, NOW);
    const [accountId] = Object.keys(tables(service).accounts);
    const replacement: BankConnection = {
      ...connection,
      id: "conn-2",
      accounts: [{ ...savings, id: "acc-replacement", matchKey: "hash-replacement", connectionId: "conn-2" }],
    };

    applyAccountChoices(service, replacement, [{ bankAccountId: "acc-replacement", action: "addTo", accountId }], NOW);
    applySync(
      service,
      {
        ...response([]),
        accounts: [{ connectionId: "conn-2", accountId: "acc-replacement", transactions: [tx({ accountId: "acc-replacement" })], complete: true }],
      },
      NOW
    );

    expect(Object.keys(tables(service).accounts)).toEqual([accountId]);
    expect(Object.values(tables(service).sources)).toEqual([
      expect.objectContaining({ account: accountId, bankAccountId: "acc-1" }),
      expect.objectContaining({ account: accountId, bankAccountId: "acc-replacement", status: "active" }),
    ]);
    expect(novemberTransactions(service)).toEqual([expect.objectContaining({ accountId })]);
  });

  it("an ignored account is recorded as an ignored Source: no Account, not requested and no rows", () => {
    const service = makeService();
    const twoAccounts = { ...connection, accounts: [...connection.accounts, savings] };

    applyAccountChoices(
      service,
      twoAccounts,
      [
        { bankAccountId: "acc-1", action: "create", name: "Everyday", kind: "Current" },
        { bankAccountId: "acc-2", action: "ignore" },
      ],
      NOW
    );
    applySync(
      service,
      {
        ...response([tx()]),
        accounts: [
          { connectionId: "conn-1", accountId: "acc-1", transactions: [tx()], complete: true },
          { connectionId: "conn-1", accountId: "acc-2", transactions: [tx({ externalId: "s1", accountId: "acc-2" })], complete: true },
        ],
      },
      NOW
    );

    expect(Object.values(tables(service).accounts)).toEqual([expect.objectContaining({ name: "Everyday" })]);
    expect(Object.values(tables(service).sources)).toEqual([
      expect.objectContaining({ bankAccountId: "acc-1", status: "active" }),
      expect.objectContaining({ bankAccountId: "acc-2", status: "ignored", account: "" }),
    ]);
    expect(buildSyncRequest(service, [{ connectionId: "conn-1", token: "t" }]).connections[0].accounts).toEqual([
      { id: "acc-1", since: "2026-11-10" },
    ]);
    expect(novemberTransactions(service)).toEqual([
      expect.objectContaining({ accountId: accountIdNamed(service, "Everyday") }),
    ]);
    const ignoredProposal = proposeAccounts(service, twoAccounts)[1];
    expect(ignoredProposal.ignored).toBe(true);
    expect(ignoredProposal.choice).toBeUndefined();
  });

  it("re-enabling an ignored account gives it an Account and makes the next Sync fetch it", () => {
    const service = makeService();
    applyAccountChoices(service, connection, [{ bankAccountId: "acc-1", action: "ignore" }], NOW);
    const [ignored] = listBankSources(service);
    expect(ignored).toEqual(expect.objectContaining({ status: "ignored", bankAccountId: "acc-1" }));

    reenableSource(service, ignored.id, { action: "create", name: "Pocket", kind: "Savings" }, NOW);

    expect(Object.values(tables(service).accounts)).toEqual([
      expect.objectContaining({ name: "Pocket", kind: "Savings", currency: "EUR" }),
    ]);
    expect(buildSyncRequest(service, [{ connectionId: "conn-1", token: "t" }]).connections[0].accounts).toEqual([
      { id: "acc-1" },
    ]);
    applySync(service, response([tx()]), NOW);
    expect(novemberTransactions(service)).toEqual([
      expect.objectContaining({ accountId: accountIdNamed(service, "Pocket") }),
    ]);
  });

  it("re-enabling an ignored account can add it to an existing Account", () => {
    const service = makeService();
    applyAccountChoices(
      service,
      { ...connection, accounts: [...connection.accounts, savings] },
      [
        { bankAccountId: "acc-1", action: "create", name: "Everyday", kind: "Current" },
        { bankAccountId: "acc-2", action: "ignore" },
      ],
      NOW
    );
    const [accountId] = Object.keys(tables(service).accounts);
    const ignored = listBankSources(service).find((s) => s.status === "ignored")!;
    expect(ignored.kind).toBe("Savings");

    reenableSource(service, ignored.id, { action: "addTo", accountId }, NOW);

    expect(Object.keys(tables(service).accounts)).toEqual([accountId]);
    expect(listBankSources(service)).toEqual([
      expect.objectContaining({ bankAccountId: "acc-1", status: "active", accountName: "Everyday" }),
      expect.objectContaining({ bankAccountId: "acc-2", status: "active", accountName: "Everyday" }),
    ]);
  });

  it("lists the Accounts a returned account can be added to", () => {
    const service = makeService();
    applyDefaultChoices(service, connection, NOW);
    const [accountId] = Object.keys(tables(service).accounts);

    expect(listAccounts(service)).toEqual([
      {
        id: accountId,
        name: "Demo Bank A · Cuenta corriente",
        kind: "Current",
        currency: "EUR",
        sample: true,
        createdTs: NOW,
      },
    ]);
  });

  it("an account whose match key equals an existing Source is linked to its Account and only shown", () => {
    const service = makeService();
    applyDefaultChoices(service, connection, NOW);
    const [accountId] = Object.keys(tables(service).accounts);
    const reconnected: BankConnection = {
      ...connection,
      id: "conn-2",
      accounts: [{ ...connection.accounts[0], id: "acc-new-session", connectionId: "conn-2" }],
    };

    const [proposal] = proposeAccounts(service, reconnected);
    expect(proposal).toEqual(
      expect.objectContaining({ linked: { accountId, accountName: "Demo Bank A · Cuenta corriente" } })
    );
    expect(proposal.choice).toBeUndefined();

    applyAccountChoices(service, reconnected, [], NOW);

    expect(Object.keys(tables(service).accounts)).toEqual([accountId]);
    expect(Object.values(tables(service).sources)).toEqual([
      expect.objectContaining({ account: accountId, bankAccountId: "acc-new-session", connectionId: "conn-2", status: "active" }),
    ]);
    expect(buildSyncRequest(service, [{ connectionId: "conn-2", token: "t" }]).connections[0].accounts).toEqual([
      { id: "acc-new-session" },
    ]);
  });

  it("an account already linked by its stable id keeps its Source and cursor", () => {
    const service = makeService();
    applyDefaultChoices(service, connection, NOW);
    applySync(service, response([tx({ bookingDate: "2026-11-18" })]), NOW);

    expect(proposeAccounts(service, connection)[0].choice).toBeUndefined();
    applyAccountChoices(service, connection, [{ bankAccountId: "acc-1", action: "ignore" }], NOW);

    expect(Object.keys(tables(service).sources)).toHaveLength(1);
    expect(buildSyncRequest(service, [{ connectionId: "conn-1", token: "t" }]).connections[0].accounts).toEqual([
      { id: "acc-1", since: "2026-11-18" },
    ]);
  });

  it("creates one Account and one Source per returned account with the defaults", () => {
    const service = makeService();

    applyDefaultChoices(service, connection, NOW);

    const { accounts, sources } = tables(service);
    expect(Object.values(accounts)).toEqual([
      expect.objectContaining({ name: "Demo Bank A · Cuenta corriente", kind: "Current", currency: "EUR" }),
    ]);
    const [accountId] = Object.keys(accounts);
    expect(Object.values(sources)).toEqual([
      expect.objectContaining({
        account: accountId,
        bankAccountId: "acc-1",
        matchKey: "hash-1",
        connectionId: "conn-1",
        institution: "Demo Bank A",
        ibanMasked: "•••• 0001",
        status: "active",
      }),
    ]);
  });
});

describe("applySync", () => {
  function connected() {
    const service = makeService();
    applyDefaultChoices(service, connection, NOW);
    return service;
  }

  it("creates a Transaction per booked row: direction from the sign, Account name, category suggestion", () => {
    const service = connected();

    applySync(
      service,
      response([
        tx(),
        tx({ externalId: "e2", amount: 2100, description: "NOMINA EMPRESA DEMO SL", bookingDate: "2026-11-28" }),
        tx({ externalId: "e3", amount: -9.99, description: "SOMETHING UNKNOWN", counterparty: undefined, bookingDate: "2026-11-15" }),
        tx({ externalId: "e4", status: "pending", bookingDate: "2026-11-20" }),
      ]),
      NOW
    );

    const byDescription = Object.fromEntries(novemberTransactions(service).map((t) => [t.description, t]));
    expect(Object.keys(byDescription).sort()).toEqual([
      "COMPRA SUPERMERCADO EL PUENTE",
      "NOMINA EMPRESA DEMO SL",
      "SOMETHING UNKNOWN",
    ]);
    expect(byDescription["COMPRA SUPERMERCADO EL PUENTE"]).toMatchObject({
      transactionType: TransactionType.EXPENSE,
      amount: 42.5,
      accountId: accountIdNamed(service, "Demo Bank A · Cuenta corriente"),
      tags: ["c_super"],
    });
    expect(Object.values(tables(service).transactions).some((t) => "account" in (t as object))).toBe(false);
    expect(byDescription["COMPRA SUPERMERCADO EL PUENTE"].date).toEqual(new Date(2026, 10, 10));
    expect(byDescription["NOMINA EMPRESA DEMO SL"]).toMatchObject({
      transactionType: TransactionType.INCOME,
      amount: 2100,
      tags: ["c_work"],
    });
    expect(byDescription["SOMETHING UNKNOWN"].tags).toEqual(["c_default"]);

    const [accountId] = Object.keys(tables(service).accounts);
    const rows = Object.values(tables(service).transactions) as { accountId?: string }[];
    expect(rows.every((r) => r.accountId === accountId)).toBe(true);
  });

  it("syncs into the Account a merge moved its Source to", () => {
    const service = connected();
    const bankAccountId = accountIdNamed(service, "Demo Bank A · Cuenta corriente")!;
    const intoId = createAccount(service, { name: "Everyday", kind: "Current", currency: "EUR" }, true);

    mergeAccounts(service, bankAccountId, intoId);
    applySync(service, response([tx()]), NOW);

    expect(novemberTransactions(service).map(accountNameOf(service))).toEqual(["Everyday"]);
  });

  it("writes one Source record per row, linked to its Transaction", () => {
    const service = connected();

    applySync(service, response([tx()]), NOW);

    const { sources, sourceRecords, transactions } = tables(service);
    const [sourceId] = Object.keys(sources);
    const [transactionId] = Object.keys(transactions);
    expect(Object.values(sourceRecords)).toEqual([
      expect.objectContaining({
        source: sourceId,
        entryReference: "e1",
        bookingDate: "2026-11-10",
        amount: -42.5,
        currency: "EUR",
        description: "COMPRA SUPERMERCADO EL PUENTE",
        counterparty: "Supermercado El Puente",
        transaction: transactionId,
        dismissed: false,
      }),
    ]);
  });
});

describe("Sync matches the Transactions an Account already has", () => {
  function connectedWithUploadedMonth(transactions: { id: string; date: Date }[]) {
    const service = makeService();
    applyDefaultChoices(service, connection, NOW);
    const accountId = accountIdNamed(service, "Demo Bank A · Cuenta corriente")!;
    for (const { id, date } of transactions) {
      service.addTransaction({
        id,
        accountId,
        sample: true,
        date,
        description: "Supermercado",
        amount: 42.5,
        transactionType: TransactionType.EXPENSE,
        tags: ["c_super"],
      });
    }
    recordLegacyTransactions(service);
    return service;
  }

  it("joins an uploaded movement instead of creating it twice", () => {
    const service = connectedWithUploadedMonth([{ id: "uploaded", date: new Date(2026, 10, 11) }]);

    expect(applySync(service, response([tx()]), NOW)).toEqual({ created: 0, joined: 1, toReview: 0 });

    expect(novemberTransactions(service).map((t) => [t.id, t.description])).toEqual([
      ["uploaded", "COMPRA SUPERMERCADO EL PUENTE"],
    ]);
  });

  it("keeps a movement with several candidates as its own Transaction marked Possible match, once", () => {
    const service = connectedWithUploadedMonth([
      { id: "uploaded-1", date: new Date(2026, 10, 10) },
      { id: "uploaded-2", date: new Date(2026, 10, 11) },
    ]);

    expect(applySync(service, response([tx()]), NOW)).toEqual({ created: 0, joined: 0, toReview: 1 });
    expect(applySync(service, response([tx()]), NOW)).toEqual({ created: 0, joined: 0, toReview: 0 });

    const waiting = novemberTransactions(service).filter((t) => !t.id?.startsWith("uploaded"));
    expect(waiting).toEqual([
      expect.objectContaining({ description: "COMPRA SUPERMERCADO EL PUENTE", matchMarks: ["possibleMatch"] }),
    ]);
    expect(matchesToReview(service)).toEqual([waiting[0].id]);
  });
});

describe("Sync idempotency and user edits", () => {
  function connected() {
    const service = makeService();
    applyDefaultChoices(service, connection, NOW);
    return service;
  }

  it("re-applying the same Sync creates no duplicates", () => {
    const service = connected();
    const rows = [tx(), tx({ externalId: "e2", bookingDate: "2026-11-12" })];

    applySync(service, response(rows), NOW);
    applySync(service, response(rows), NOW);

    expect(novemberTransactions(service)).toHaveLength(2);
    expect(Object.keys(tables(service).sourceRecords)).toHaveLength(2);
  });

  it("overlapping Syncs only add the rows not seen before", () => {
    const service = connected();

    applySync(service, response([tx({ externalId: "e1" }), tx({ externalId: "e2", bookingDate: "2026-11-12" })]), NOW);
    applySync(
      service,
      response([tx({ externalId: "e2", bookingDate: "2026-11-12" }), tx({ externalId: "e3", bookingDate: "2026-11-14" })]),
      NOW
    );

    expect(novemberTransactions(service)).toHaveLength(3);
  });

  it("the same entry reference in another account is a different row", () => {
    const service = makeService();
    applyDefaultChoices(
      service,
      { ...connection, accounts: [...connection.accounts, { ...connection.accounts[0], id: "acc-2", matchKey: "hash-2", name: "Savings" }] },
      NOW
    );

    applySync(
      service,
      {
        ...response([tx()]),
        accounts: [
          { connectionId: "conn-1", accountId: "acc-1", transactions: [tx()], complete: true },
          { connectionId: "conn-1", accountId: "acc-2", transactions: [tx({ accountId: "acc-2" })], complete: true },
        ],
      },
      NOW
    );

    expect(novemberTransactions(service).map(accountNameOf(service)).sort()).toEqual([
      "Demo Bank A · Cuenta corriente",
      "Savings",
    ]);
  });

  it("a user's edits to a bank Transaction survive the next Sync", () => {
    const service = connected();
    applySync(service, response([tx()]), NOW);
    const [created] = novemberTransactions(service);

    service.updateTransaction({ ...created, id: created.id!, tags: ["c_work"], notes: "shared with Ana", description: "Weekly shop" });
    applySync(service, response([tx({ description: "COMPRA SUPERMERCADO EL PUENTE 2" })]), NOW);

    const [after] = novemberTransactions(service);
    expect(after).toMatchObject({ id: created.id, description: "Weekly shop", tags: ["c_work"] });
    expect(service.getTransaction(created.id!)?.notes).toBe("shared with Ana");
    const [accountId] = Object.keys(tables(service).accounts);
    expect(tables(service).transactions[created.id!].accountId).toBe(accountId);
    expect(Object.values(tables(service).sourceRecords)).toEqual([
      expect.objectContaining({ description: "COMPRA SUPERMERCADO EL PUENTE 2", transaction: created.id }),
    ]);
  });
});

describe("Sync cursor and request", () => {
  it("asks for every active account of a stored token, with no cursor before the first Sync", () => {
    const service = makeService();
    applyDefaultChoices(service, connection, NOW);

    expect(buildSyncRequest(service, [{ connectionId: "conn-1", token: "tok-1" }])).toEqual({
      connections: [{ token: "tok-1", accounts: [{ id: "acc-1" }] }],
    });
  });

  it("leaves out tokens whose connection has no Sources here", () => {
    const service = makeService();
    expect(buildSyncRequest(service, [{ connectionId: "unknown", token: "tok-x" }])).toEqual({ connections: [] });
  });

  it("the cursor advances to the latest booking date, but only on a complete response", () => {
    const service = makeService();
    applyDefaultChoices(service, connection, NOW);

    applySync(service, response([tx({ bookingDate: "2026-11-10" }), tx({ externalId: "e2", bookingDate: "2026-11-18" })]), NOW);
    expect(buildSyncRequest(service, [{ connectionId: "conn-1", token: "t" }]).connections[0].accounts).toEqual([
      { id: "acc-1", since: "2026-11-18" },
    ]);

    applySync(service, response([tx({ externalId: "e3", bookingDate: "2026-11-20" })], false), NOW);
    expect(buildSyncRequest(service, [{ connectionId: "conn-1", token: "t" }]).connections[0].accounts).toEqual([
      { id: "acc-1", since: "2026-11-18" },
    ]);
    expect(novemberTransactions(service)).toHaveLength(3);
  });

  it("keeps what arrived for every account when one of them comes back incomplete", () => {
    const service = makeService();
    applyDefaultChoices(service, { ...connection, accounts: [...connection.accounts, savings] }, NOW);

    applySync(
      service,
      {
        syncedAt: new Date(NOW).toISOString(),
        accounts: [
          { connectionId: "conn-1", accountId: "acc-1", transactions: [tx({ bookingDate: "2026-11-12" })], complete: true },
          {
            connectionId: "conn-1",
            accountId: "acc-2",
            transactions: [tx({ externalId: "s1", accountId: "acc-2", bookingDate: "2026-11-14" })],
            complete: false,
          },
        ],
        errors: [{ connectionId: "conn-1", accountId: "acc-2", kind: "rate_limited", message: "Too many requests" }],
      },
      NOW
    );

    expect(novemberTransactions(service).map(accountNameOf(service)).sort()).toEqual([
      "Demo Bank A · Cuenta corriente",
      "Demo Bank A · Vault",
    ]);
    expect(buildSyncRequest(service, [{ connectionId: "conn-1", token: "t" }]).connections[0].accounts).toEqual([
      { id: "acc-1", since: "2026-11-12" },
      { id: "acc-2" },
    ]);
  });

  it("pending rows neither create Transactions nor move the cursor", () => {
    const service = makeService();
    applyDefaultChoices(service, connection, NOW);

    applySync(service, response([tx({ status: "pending", bookingDate: "2026-11-25" })]), NOW);

    expect(novemberTransactions(service)).toHaveLength(0);
    expect(buildSyncRequest(service, [{ connectionId: "conn-1", token: "t" }]).connections[0].accounts).toEqual([
      { id: "acc-1" },
    ]);
  });
});

describe("Preparing a Sync from the stored connections", () => {
  it("a stored connection with accounts nobody chose for waits for the choice instead of creating Accounts", () => {
    const service = makeService();
    const twoAccounts = { ...connection, accounts: [...connection.accounts, savings] };
    applyAccountChoices(service, twoAccounts, [{ bankAccountId: "acc-1", action: "create", name: "Everyday", kind: "Current" }], NOW);

    const { request, connectionIdsAwaitingChoice } = restoreSourcesAndBuildSyncRequest(
      service,
      [{ connectionId: "conn-1", token: "tok-1", connection: twoAccounts }],
      NOW
    );

    expect(request).toEqual({ connections: [{ token: "tok-1", accounts: [{ id: "acc-1" }] }] });
    expect(connectionIdsAwaitingChoice).toEqual(["conn-1"]);
    expect(Object.values(tables(service).accounts)).toEqual([expect.objectContaining({ name: "Everyday" })]);
  });

  it("re-links a stored connection's accounts to Sources restored from a backup by match key", () => {
    const service = makeService();
    applyDefaultChoices(service, connection, NOW);
    const restoredFromAnotherSession: BankConnection = {
      ...connection,
      id: "conn-2",
      accounts: [{ ...connection.accounts[0], id: "acc-other", connectionId: "conn-2" }],
    };

    const { request, connectionIdsAwaitingChoice } = restoreSourcesAndBuildSyncRequest(
      service,
      [{ connectionId: "conn-2", token: "tok-2", connection: restoredFromAnotherSession }],
      NOW
    );

    expect(request).toEqual({ connections: [{ token: "tok-2", accounts: [{ id: "acc-other" }] }] });
    expect(connectionIdsAwaitingChoice).toEqual([]);
    expect(Object.keys(tables(service).accounts)).toHaveLength(1);
  });

  it("keeps the existing Account and cursor of a connection that still has them", () => {
    const service = makeService();
    applyDefaultChoices(service, connection, NOW);
    applySync(service, response([tx({ bookingDate: "2026-11-18" })]), NOW);

    const { request } = restoreSourcesAndBuildSyncRequest(service, [{ connectionId: "conn-1", token: "tok-1", connection }], NOW);

    expect(request.connections[0].accounts).toEqual([{ id: "acc-1", since: "2026-11-18" }]);
    expect(Object.keys(tables(service).accounts)).toHaveLength(1);
  });

  it("leaves the store untouched when every Source is already there", () => {
    const service = makeService();
    applyDefaultChoices(service, connection, NOW);
    const before = service.exportDb();
    const later = jest.spyOn(Date, "now").mockReturnValue(NOW + 60_000);

    restoreSourcesAndBuildSyncRequest(service, [{ connectionId: "conn-1", token: "tok-1", connection }], NOW + 60_000);

    later.mockRestore();
    expect(service.exportDb()).toEqual(before);
  });

  it("a superseded connection sharing a match key leaves the Source with the newer connection", () => {
    const service = makeService();
    applyDefaultChoices(service, connection, NOW);
    const newer: BankConnection = {
      ...connection,
      id: "conn-2",
      accounts: [{ ...connection.accounts[0], id: "acc-new-session", connectionId: "conn-2" }],
    };
    applyAccountChoices(service, newer, [], NOW);
    const stored = [
      { connectionId: "conn-1", token: "tok-1", connection },
      { connectionId: "conn-2", token: "tok-2", connection: newer },
    ];
    const before = service.exportDb();

    const result = restoreSourcesAndBuildSyncRequest(service, stored, NOW);

    expect(service.exportDb()).toEqual(before);
    expect(result).toEqual({
      request: { connections: [{ token: "tok-2", accounts: [{ id: "acc-new-session" }] }] },
      connectionIdsWithoutAccounts: [],
      connectionIdsAwaitingChoice: [],
      connectionIdsNeedingRenewal: [],
      connectionIdsExpiringSoon: [],
    });
  });

  it("a stored connection whose accounts are all ignored is neither requested nor reported", () => {
    const service = makeService();
    applyAccountChoices(service, connection, [{ bankAccountId: "acc-1", action: "ignore" }], NOW);

    const result = restoreSourcesAndBuildSyncRequest(service, [{ connectionId: "conn-1", token: "tok-1", connection }], NOW);

    expect(result).toEqual({
      request: { connections: [] },
      connectionIdsWithoutAccounts: [],
      connectionIdsAwaitingChoice: [],
      connectionIdsNeedingRenewal: [],
      connectionIdsExpiringSoon: [],
    });
  });

  it("names the stored connections that have no accounts on this device", () => {
    const service = makeService();

    const { request, connectionIdsWithoutAccounts } = restoreSourcesAndBuildSyncRequest(service, [{ connectionId: "conn-old", token: "tok-old" }], NOW);

    expect(request).toEqual({ connections: [] });
    expect(connectionIdsWithoutAccounts).toEqual(["conn-old"]);
  });
});

describe("Sample data", () => {
  const realConnection: BankConnection = { ...connection, provider: "enablebanking" };
  const sampleFlags = (service: PlenifyService) => ({
    accounts: Object.values(tables(service).accounts ?? {}).map((a) => (a as { sample: boolean }).sample),
    transactions: Object.values(tables(service).transactions ?? {}).map((t) => (t as { sample: boolean }).sample),
  });

  it("marks the Accounts and Transactions a Demo bank creates", () => {
    const service = makeService();
    applyDefaultChoices(service, connection, NOW);
    applySync(service, response([tx(), tx({ externalId: "e2", amount: 300 })]), NOW);

    expect(sampleFlags(service)).toEqual({ accounts: [true], transactions: [true, true] });
  });

  it("never marks what a real bank creates", () => {
    const service = makeService();
    applyDefaultChoices(service, realConnection, NOW);
    applySync(service, response([tx()]), NOW);

    expect(sampleFlags(service)).toEqual({ accounts: [false], transactions: [false] });
  });

  it("a Demo bank account added to an existing Account marks its Transactions, not the Account", () => {
    const service = makeService();
    applyDefaultChoices(service, realConnection, NOW);
    const [accountId] = Object.keys(tables(service).accounts);
    const demoConnection: BankConnection = {
      ...connection,
      id: "conn-demo",
      accounts: [{ ...savings, connectionId: "conn-demo" }],
    };
    applyAccountChoices(service, demoConnection, [{ bankAccountId: savings.id, action: "addTo", accountId }], NOW);
    applySync(
      service,
      { ...response([]), accounts: [{ connectionId: "conn-demo", accountId: savings.id, transactions: [tx({ accountId: savings.id })], complete: true }] },
      NOW
    );

    expect(sampleFlags(service)).toEqual({ accounts: [false], transactions: [true] });
  });

  it("re-enabling an ignored Demo bank account creates a marked Account", () => {
    const service = makeService();
    applyAccountChoices(service, connection, [{ bankAccountId: "acc-1", action: "ignore" }], NOW);
    const [source] = listBankSources(service);
    reenableSource(service, source.id, { action: "create", name: "Demo", kind: "Current" }, NOW);

    expect(sampleFlags(service).accounts).toEqual([true]);
  });

  it("stays on a Transaction after the user edits it, and travels in the backup", async () => {
    const service = makeService();
    applyDefaultChoices(service, connection, NOW);
    applySync(service, response([tx()]), NOW);
    const [created] = novemberTransactions(service);
    service.updateTransaction({ ...created, id: created.id!, tags: ["c_work"], description: "Weekly shop", amount: 50 });

    const restored = makeService();
    await restored.importDb(service.exportDb());

    expect(sampleFlags(restored)).toEqual({ accounts: [true], transactions: [true] });
  });
});

describe("Drive backup", () => {
  it("carries the Accounts, Sources, Source records and bank Transactions", async () => {
    const service = makeService();
    applyDefaultChoices(service, connection, NOW);
    applySync(service, response([tx()]), NOW);

    const restored = makeService();
    await restored.importDb(service.exportDb());

    expect(tables(restored)).toEqual(tables(service));
    expect(novemberTransactions(restored)).toEqual([
      expect.objectContaining({
        description: "COMPRA SUPERMERCADO EL PUENTE",
        accountId: accountIdNamed(restored, "Demo Bank A · Cuenta corriente"),
      }),
    ]);
    applySync(restored, response([tx()]), NOW);
    expect(novemberTransactions(restored)).toHaveLength(1);
  });
});

describe("Renew", () => {
  const withSavings: BankConnection = { ...connection, accounts: [...connection.accounts, savings] };

  it("an account the renewed connection no longer reports keeps its Account and data, is marked and is not requested", () => {
    const service = makeService();
    applyDefaultChoices(service, withSavings, NOW);
    applySync(service, response([tx()]), NOW);
    const renewedWithoutCurrent: BankConnection = { ...withSavings, accounts: [savings] };

    applyAccountChoices(service, renewedWithoutCurrent, [], NOW);

    const current = listBankSources(service).find((s) => s.bankAccountId === "acc-1");
    expect(current).toEqual(expect.objectContaining({ status: "unreported", accountName: "Demo Bank A · Cuenta corriente" }));
    expect(Object.keys(tables(service).accounts)).toHaveLength(2);
    expect(Object.values(tables(service).transactions)).toHaveLength(1);
    expect(buildSyncRequest(service, [{ connectionId: "conn-1", token: "tok-1" }])).toEqual({
      connections: [{ token: "tok-1", accounts: [{ id: "acc-2" }] }],
    });
  });

  it("renewing a connection with the same account ids keeps every Account, cursor and Transaction, with no duplicates", () => {
    const service = makeService();
    applyDefaultChoices(service, connection, NOW);
    applySync(service, response([tx({ bookingDate: "2026-11-18" })]), NOW);
    const renewed: BankConnection = { ...connection, validUntil: "2027-11-20T00:00:00Z" };

    applyAccountChoices(service, renewed, defaultChoices(service, renewed), NOW);
    applySync(service, response([tx({ bookingDate: "2026-11-18" })]), NOW);

    expect(proposeAccounts(service, renewed)[0].linked).toBeDefined();
    expect(Object.keys(tables(service).accounts)).toHaveLength(1);
    expect(Object.values(tables(service).transactions)).toHaveLength(1);
    expect(buildSyncRequest(service, [{ connectionId: "conn-1", token: "tok-1" }]).connections[0].accounts).toEqual([
      { id: "acc-1", since: "2026-11-18" },
    ]);
  });

  it("after restoring a backup into an empty browser, a renewal re-attaches to the restored Accounts by match key", async () => {
    const original = makeService();
    applyDefaultChoices(original, connection, NOW);
    applySync(original, response([tx({ bookingDate: "2026-11-18" })]), NOW);
    const restored = makeService();
    await restored.importDb(original.exportDb());
    const renewedInThisBrowser: BankConnection = {
      ...connection,
      id: "conn-here",
      accounts: [{ ...connection.accounts[0], id: "acc-here", connectionId: "conn-here" }],
    };

    applyAccountChoices(restored, renewedInThisBrowser, defaultChoices(restored, renewedInThisBrowser), NOW);

    expect(Object.keys(tables(restored).accounts)).toHaveLength(1);
    expect(buildSyncRequest(restored, [{ connectionId: "conn-here", token: "tok-here" }])).toEqual({
      connections: [{ token: "tok-here", accounts: [{ id: "acc-here", since: "2026-11-18" }] }],
    });
  });

  it("without the previous token, an account the renewal no longer reports joins the renewed connection as no longer reported", () => {
    const service = makeService();
    applyDefaultChoices(service, withSavings, NOW);
    const renewedWithoutSavings: BankConnection = {
      ...connection,
      id: "conn-here",
      accounts: [{ ...connection.accounts[0], id: "acc-here", connectionId: "conn-here" }],
    };

    applyAccountChoices(service, renewedWithoutSavings, [], NOW);

    expect(listBankSources(service).map((s) => [s.bankAccountId, s.connectionId, s.status])).toEqual([
      ["acc-here", "conn-here", "active"],
      ["acc-2", "conn-here", "unreported"],
    ]);
    expect(sourcesNotConnectedHere(service, ["conn-here"])).toEqual([]);
  });

  it("a new account at renewal is proposed for a choice while the known ones stay linked", () => {
    const service = makeService();
    applyDefaultChoices(service, connection, NOW);

    const proposals = proposeAccounts(service, withSavings);

    expect(proposals.map((p) => [p.bankAccount.id, !!p.linked, !!p.choice])).toEqual([
      ["acc-1", true, false],
      ["acc-2", false, true],
    ]);
  });

  it("an account reported again after a renewal is fetched again under its Account", () => {
    const service = makeService();
    applyDefaultChoices(service, withSavings, NOW);
    applyAccountChoices(service, { ...withSavings, accounts: [savings] }, [], NOW);

    applyAccountChoices(service, withSavings, [], NOW);

    expect(listBankSources(service).map((s) => s.status)).toEqual(["active", "active"]);
    expect(proposeAccounts(service, withSavings).every((p) => p.linked)).toBe(true);
  });
});

describe("Bank connection states", () => {
  const DAY = 86_400_000;
  const until = (ms: number) => new Date(NOW + ms).toISOString();

  it("is expiring soon within 7 days of expiry and needs renewal once expired or refused by the bank", () => {
    expect(bankConnectionState({ validUntil: until(8 * DAY) }, NOW)).toBe("connected");
    expect(bankConnectionState({ validUntil: until(6 * DAY) }, NOW)).toBe("expiringSoon");
    expect(bankConnectionState({ validUntil: until(-1) }, NOW)).toBe("needsRenewal");
    expect(bankConnectionState({ validUntil: until(90 * DAY), needsRenewal: true }, NOW)).toBe("needsRenewal");
  });

  it("stops fetching a connection that needs renewal and names it, and names the ones expiring soon", () => {
    const service = makeService();
    applyDefaultChoices(service, connection, NOW);
    const other: BankConnection = {
      ...connection,
      id: "conn-2",
      institution: { name: "Demo Bank B", country: "XX" },
      accounts: [{ ...connection.accounts[0], id: "acc-b", matchKey: "hash-b", connectionId: "conn-2", institution: "Demo Bank B" }],
    };
    applyDefaultChoices(service, other, NOW);

    const result = restoreSourcesAndBuildSyncRequest(
      service,
      [
        { connectionId: "conn-1", token: "tok-1", connection, validUntil: until(-DAY) },
        { connectionId: "conn-2", token: "tok-2", connection: other, validUntil: until(3 * DAY) },
      ],
      NOW
    );

    expect(result.request).toEqual({ connections: [{ token: "tok-2", accounts: [{ id: "acc-b" }] }] });
    expect(result.connectionIdsNeedingRenewal).toEqual(["conn-1"]);
    expect(result.connectionIdsExpiringSoon).toEqual(["conn-2"]);
  });

  it("groups by bank the Sources whose connection is not on this device, leaving ignored ones out", () => {
    const service = makeService();
    applyAccountChoices(
      service,
      { ...connection, accounts: [...connection.accounts, savings] },
      [
        { bankAccountId: "acc-1", action: "create", name: "Everyday", kind: "Current" },
        { bankAccountId: "acc-2", action: "ignore" },
      ],
      NOW
    );

    expect(sourcesNotConnectedHere(service, [])).toEqual([
      { institution: "Demo Bank A", sources: [expect.objectContaining({ bankAccountId: "acc-1", accountName: "Everyday" })] },
    ]);
    expect(sourcesNotConnectedHere(service, ["conn-1"])).toEqual([]);
  });
});

describe("Removing a Bank connection", () => {
  it("keeps its Accounts, Transactions and Source records, shows its Sources as disconnected and stops fetching them", () => {
    const service = makeService();
    applyDefaultChoices(service, connection, NOW);
    applySync(service, response([tx()]), NOW);

    disconnectSources(service, "conn-1");

    expect(listBankSources(service)).toEqual([
      expect.objectContaining({ status: "disconnected", accountName: "Demo Bank A · Cuenta corriente" }),
    ]);
    expect(Object.keys(tables(service).accounts)).toHaveLength(1);
    expect(novemberTransactions(service)).toHaveLength(1);
    expect(Object.keys(tables(service).sourceRecords)).toHaveLength(1);
    expect(buildSyncRequest(service, [{ connectionId: "conn-1", token: "tok-1" }])).toEqual({ connections: [] });
  });

  it("connecting the bank again picks its disconnected Sources up under their Accounts, from their cursor", () => {
    const service = makeService();
    applyDefaultChoices(service, connection, NOW);
    applySync(service, response([tx({ bookingDate: "2026-11-18" })]), NOW);
    disconnectSources(service, "conn-1");
    const reconnected: BankConnection = {
      ...connection,
      id: "conn-2",
      accounts: [{ ...connection.accounts[0], id: "acc-9", connectionId: "conn-2" }],
    };

    applyAccountChoices(service, reconnected, defaultChoices(service, reconnected), NOW);

    expect(listBankSources(service)).toEqual([
      expect.objectContaining({ status: "active", connectionId: "conn-2", accountName: "Demo Bank A · Cuenta corriente" }),
    ]);
    expect(Object.keys(tables(service).accounts)).toHaveLength(1);
    expect(buildSyncRequest(service, [{ connectionId: "conn-2", token: "tok-2" }])).toEqual({
      connections: [{ token: "tok-2", accounts: [{ id: "acc-9", since: "2026-11-18" }] }],
    });
  });
});

describe("Deleting a bank Transaction", () => {
  it("dismisses its Source record, so the next Sync doesn't create it again", () => {
    const service = makeService();
    applyDefaultChoices(service, connection, NOW);
    applySync(service, response([tx()]), NOW);
    const [created] = novemberTransactions(service);

    service.deleteTransaction(created.id!);
    const { created: createdAgain } = applySync(service, response([tx()]), NOW);

    expect(createdAgain).toBe(0);
    expect(novemberTransactions(service)).toEqual([]);
    expect(Object.values(tables(service).sourceRecords)).toEqual([
      expect.objectContaining({ entryReference: "e1", dismissed: true, transaction: "" }),
    ]);
  });
});

describe("Sync into a store whose Categories lack the Default category", () => {
  const serverCategories = {
    c_default: { name: "default", color: "#651fff" },
    c_super: { name: "Supermercado", color: "#0f0" },
  };
  const userCategories = { c_food: { name: "Food", color: "#f00" } };

  beforeEach(() => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({ data: { categories: serverCategories, defaultCategory: "c_default" } }),
    })) as unknown as typeof fetch;
  });

  const unmatchedTransactionAfterSync = (service: PlenifyService) => {
    applyDefaultChoices(service, connection, NOW);
    applySync(service, response([tx({ description: "SOMETHING UNKNOWN", counterparty: "" })]), NOW);
    return novemberTransactions(service).find((t) => t.description === "SOMETHING UNKNOWN")!;
  };

  it("stores the Default category of an unmatched Transaction when the stored Categories were loaded without it", async () => {
    const service = new PlenifyService();
    service.store.setTable("categories", userCategories);
    await service.setup();

    const [tag] = unmatchedTransactionAfterSync(service).tags;

    expect(service.getCategories()[tag]).toEqual(serverCategories.c_default);
  });

  it("stores the Default category of an unmatched Transaction after restoring a backup without it", async () => {
    const service = new PlenifyService();
    await service.setup();
    await service.importDb(
      JSON.stringify([{ transactions: {}, categories: userCategories, transactionCategories: {} }, { dataVersion: DATA_VERSION }])
    );

    const [tag] = unmatchedTransactionAfterSync(service).tags;

    expect(service.getCategories()[tag]).toEqual(serverCategories.c_default);
  });

  it("stores the Default category of an unmatched Transaction when it was removed after setup", async () => {
    const service = new PlenifyService();
    await service.setup();
    service.store.delRow("categories", "c_default");

    const [tag] = unmatchedTransactionAfterSync(service).tags;

    expect(service.getCategories()[tag]).toEqual(serverCategories.c_default);
  });
});
