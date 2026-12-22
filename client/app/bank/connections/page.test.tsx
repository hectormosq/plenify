/**
 * @jest-environment-options {"customExportConditions": ["node", "require"]}
 */
import "@testing-library/jest-dom";
import { act, render, screen, within } from "@testing-library/react";
import { plenifyService } from "@app/services";
import { applyAccountChoices, disconnectSources } from "@app/services/bankIngest";
import { Tables } from "@app/services/plenify";
import { fileSourceIdOf, startImport } from "@app/services/fileImports";
import { usePlenifyState } from "@app/hooks/usePlenifyState";
import { StoredConnectionToken, tokenStore } from "../lib/tokenStore";
import type { BankConnection } from "../lib/wire";
import BankConnectionsPage from "./page";

jest.mock("tinybase/persisters/persister-indexed-db", () => ({
  createIndexedDbPersister: (store: unknown) => ({
    getStore: () => store,
    save: async () => undefined,
    startAutoLoad: async () => undefined,
    startAutoSave: async () => undefined,
  }),
}));

jest.mock("@app/services", () => {
  Object.assign(globalThis, { TextEncoder: jest.requireActual("util").TextEncoder });
  const PlenifyService = jest.requireActual("@app/services/plenify").default;
  return { plenifyService: new PlenifyService() };
});

jest.mock("@app/hooks/usePlenifyState", () => ({ usePlenifyState: jest.fn() }));

jest.mock("../lib/tokenStore", () => ({ tokenStore: { list: jest.fn() } }));

jest.mock("../lib/api", () => ({
  bankApi: { institutions: jest.fn().mockResolvedValue({ provider: "mock", institutions: [{ name: "Demo Bank A", country: "XX" }] }) },
}));

const connection: BankConnection = {
  id: "conn-here",
  provider: "mock",
  institution: { name: "Demo Bank A", country: "XX" },
  validUntil: "2099-01-01T00:00:00Z",
  createdAt: "2026-12-01T10:00:00Z",
  accounts: [
    {
      id: "acc-1",
      connectionId: "conn-here",
      matchKey: "hash-1",
      name: "Demo Bank A · Current",
      ibanMasked: "•••• 0001",
      currency: "EUR",
      institution: "Demo Bank A",
      kind: "Current",
    },
  ],
};

const storedConnection: StoredConnectionToken = {
  connectionId: connection.id,
  token: "token",
  validUntil: connection.validUntil,
  institution: connection.institution.name,
};

const notConnectedHereNotice = () => screen.queryByText(/Not connected on this device/);
const noBanksYet = () => screen.queryByText(/No banks connected on this device yet/);

function storedConnectionsReadPending() {
  let resolve: (stored: StoredConnectionToken[]) => void = () => undefined;
  jest.mocked(tokenStore.list).mockReturnValue(new Promise((r) => (resolve = r)));
  return (stored: StoredConnectionToken[]) => act(async () => resolve(stored));
}

const shown = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString();

const renderPage = () => act(async () => void render(<BankConnectionsPage />));

beforeEach(() => {
  plenifyService.store.delTable("sources");
  plenifyService.store.delTable("accounts");
  plenifyService.store.delTable("imports");
  plenifyService.store.delTable("coveragePeriods");
  applyAccountChoices(plenifyService, connection, [
    { bankAccountId: "acc-1", action: "create", name: "Everyday", kind: "Current" },
  ]);
  jest.mocked(usePlenifyState).mockReturnValue({ idle: true } as ReturnType<typeof usePlenifyState>);
});

describe("Bank connections page", () => {
  it("does not call a connection's Sources not connected here while this device's stored connections are being read", async () => {
    const finishRead = storedConnectionsReadPending();

    await renderPage();

    expect(notConnectedHereNotice()).not.toBeInTheDocument();
    expect(noBanksYet()).not.toBeInTheDocument();

    await finishRead([storedConnection]);

    expect(screen.getByText(/Access valid until/)).toBeInTheDocument();
    expect(notConnectedHereNotice()).not.toBeInTheDocument();
  });

  it("says a connection's Sources are not connected here once the read finds no stored connection for them", async () => {
    const finishRead = storedConnectionsReadPending();
    await renderPage();

    await finishRead([]);

    expect(notConnectedHereNotice()).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Renew" })).toBeInTheDocument();
  });

  it("says a removed connection's Sources are disconnected once the read finds no stored connection for them", async () => {
    disconnectSources(plenifyService, connection.id);
    const finishRead = storedConnectionsReadPending();
    await renderPage();

    await finishRead([]);

    expect(screen.getByText(/Disconnected: its Accounts and Transactions stay here/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Connect again" })).toBeInTheDocument();
    expect(notConnectedHereNotice()).not.toBeInTheDocument();
  });

  it("shows the Coverage periods of a bank Source, connected here or not", async () => {
    const [sourceId] = plenifyService.store.getRowIds(Tables.sources);
    plenifyService.store.setRow(Tables.coveragePeriods, "p1", {
      source: sourceId,
      fromDate: "2026-04-02",
      toDate: "2026-04-20",
    });
    const finishRead = storedConnectionsReadPending();
    await renderPage();
    await finishRead([]);

    expect(screen.getByText(`Covers ${shown("2026-04-02")} – ${shown("2026-04-20")}`)).toBeInTheDocument();
  });

  it("lists each file Source with its Account, Coverage periods and Imports, and no such section without files", async () => {
    const finishRead = storedConnectionsReadPending();
    await renderPage();
    await finishRead([]);
    expect(screen.queryByRole("region", { name: "Uploaded files" })).not.toBeInTheDocument();
    const [accountId] = plenifyService.store.getRowIds(Tables.accounts);
    const row = (iso: string) => ({ date: new Date(`${iso}T00:00:00`), amount: -1, description: "Coffee" });
    act(() => {
      const importId = startImport(plenifyService, {
        accountId,
        fileName: "q1.csv",
        fileHash: "h",
        rows: [row("2026-01-05"), row("2026-03-30")],
        alreadySeenCount: 3,
      });
      plenifyService.store.setRow(Tables.sourceRecords, "r1", {
        source: fileSourceIdOf(accountId),
        import: importId,
        transaction: "t1",
      });
      plenifyService.store.setCell(Tables.imports, importId, "rowCount", 4);
    });

    storedConnectionsReadPending();
    await renderPage();

    const [files] = screen.getAllByRole("region", { name: "Uploaded files" });
    within(files).getByText("Files uploaded into Everyday");
    within(files).getByText(`Covers ${shown("2026-01-05")} – ${shown("2026-03-30")}`);
    const q1 = within(files).getByRole("listitem", { name: "q1.csv" });
    expect(q1).toHaveTextContent("1 new · 0 joined · 3 already seen");
  });
});
