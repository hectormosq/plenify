/**
 * @jest-environment-options {"customExportConditions": ["node", "require"]}
 */
import "@testing-library/jest-dom";
import { act, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { hydrateRoot } from "react-dom/client";
import { createActor, waitFor } from "xstate";
import { plenifyService } from "@app/services";
import { machine } from "@app/machines";
import { PlenifyContext } from "@app/context";
import DataOperationFailure from "@app/components/DataOperationFailure/DataOperationFailure";
import { usePlenifyState } from "./usePlenifyState";

jest.mock("tinybase/persisters/persister-indexed-db", () => ({
  createIndexedDbPersister: (store: unknown) => ({
    getStore: () => store,
    save: async () => undefined,
    startAutoLoad: async () => undefined,
    startAutoSave: async () => undefined,
  }),
}));

jest.mock("@app/services", () => {
  Object.assign(globalThis, {
    TextEncoder: jest.requireActual("util").TextEncoder,
    fetch: async () => ({
      ok: true,
      json: async () => ({ data: { categories: { c1: { name: "Food", color: "#ff0000" } }, defaultCategory: "c1" } }),
    }),
  });
  const PlenifyService = jest.requireActual("@app/services/plenify").default;
  return { plenifyService: new PlenifyService() };
});

jest.mock("@app/bank/lib/syncBanks", () => ({
  syncBanks: async () => ({ syncedAt: 1, created: 0, notices: [] }),
  removeBankConnection: jest.fn(),
}));

function Page() {
  const { loading } = usePlenifyState();
  return <p>{loading ? "Loading" : "Loaded"}</p>;
}

const app = (actor: ReturnType<typeof createActor<typeof machine>>) => (
  <PlenifyContext.Provider value={actor}>
    <DataOperationFailure>
      <Page />
    </DataOperationFailure>
  </PlenifyContext.Provider>
);

async function hydrateOnceTheMachineHas(reached: Parameters<typeof waitFor<ReturnType<typeof createActor<typeof machine>>>>[1]) {
  const container = document.createElement("div");
  container.innerHTML = renderToString(app(createActor(machine, { input: {} })));
  document.body.appendChild(container);
  const browserActor = createActor(machine, { input: {} }).start();
  await waitFor(browserActor, reached);
  const hydrationErrors: unknown[] = [];
  await act(async () => {
    hydrateRoot(container, app(browserActor), { onRecoverableError: (error) => hydrationErrors.push(error) });
  });
  return hydrationErrors;
}

describe("hydrating a page the server rendered while the data was loading", () => {
  let reported: jest.SpyInstance;

  beforeEach(() => {
    reported = jest.spyOn(console, "error").mockImplementation(() => undefined);
    plenifyService.store.delTables();
    document.body.innerHTML = "";
  });

  afterEach(() => {
    reported.mockRestore();
    jest.restoreAllMocks();
  });

  it("matches the server when setup failed before hydration, then shows the failure", async () => {
    jest.spyOn(plenifyService, "setup").mockRejectedValue(new Error("Server unreachable"));

    const hydrationErrors = await hydrateOnceTheMachineHas((state) => state.matches({ app: "setupFailed" }));

    expect(hydrationErrors).toEqual([]);
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't load your data.");
    expect(screen.queryByText("Loading")).not.toBeInTheDocument();
  });

  it("matches the server when setup succeeded before hydration, then shows the data", async () => {
    const hydrationErrors = await hydrateOnceTheMachineHas(
      (state) => state.matches({ app: "loaded", bankSync: "idle" }) && state.context.bankDataVersion === state.context.shownBankDataVersion
    );

    expect(hydrationErrors).toEqual([]);
    expect(screen.getByText("Loaded")).toBeInTheDocument();
  });
});
