/**
 * @jest-environment-options {"customExportConditions": ["node", "require"]}
 */
import "@testing-library/jest-dom";
import { act, render, screen } from "@testing-library/react";
import { plenifyService } from "@app/services";
import { applyAccountChoices, disconnectSources } from "@app/services/bankIngest";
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

const renderPage = () => act(async () => void render(<BankConnectionsPage />));

beforeEach(() => {
  plenifyService.store.delTable("sources");
  plenifyService.store.delTable("accounts");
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
});
