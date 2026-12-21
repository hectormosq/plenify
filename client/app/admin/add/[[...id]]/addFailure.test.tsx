/**
 * @jest-environment-options {"customExportConditions": ["node", "require"]}
 */
import "@testing-library/jest-dom";
import { Actor, createActor, SnapshotFrom, waitFor as waitForMachine } from "xstate";
import { LocalizationProvider } from "@mui/x-date-pickers/LocalizationProvider";
import { AdapterDayjs } from "@mui/x-date-pickers/AdapterDayjs";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { plenifyService } from "@app/services";
import { Tables } from "@app/services/plenify";
import { machine } from "@app/machines";
import { PlenifyContext } from "@app/context";
import AdminPage from "./page";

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

jest.mock("next/navigation", () => {
  const router = { push: jest.fn(), replace: jest.fn() };
  return { useRouter: () => router, useParams: () => ({}), usePathname: () => "/admin/add" };
});

jest.mock("@app/components/date/StyledDate", () => ({ __esModule: true, default: () => null }));
jest.mock("@app/components/categories/CategorySelector", () => ({
  __esModule: true,
  default: ({ value, onChange }: { value: string[]; onChange: (tags: string[]) => void }) => (
    <button type="button" onClick={() => onChange(["c1"])}>
      {value.length ? "Food picked" : "Pick Food"}
    </button>
  ),
}));

type MachineState = SnapshotFrom<typeof machine>;

let actor: Actor<typeof machine>;

async function settle(reached: (state: MachineState) => boolean) {
  await act(async () => {
    await waitForMachine(actor, reached);
  });
}

const loaded = (state: MachineState) => state.matches({ app: "loaded" });
const formOpen = (state: MachineState) => state.matches({ app: { transaction: "loaded" } });
const addFailed = (state: MachineState) => state.context.failedOperation === "addTransaction";

async function typeTransaction() {
  actor = createActor(machine, { input: {} }).start();
  render(
    <PlenifyContext.Provider value={actor}>
      <LocalizationProvider dateAdapter={AdapterDayjs}>
        <AdminPage />
      </LocalizationProvider>
    </PlenifyContext.Provider>
  );
  await settle(loaded);
  await settle(formOpen);
  fireEvent.change(screen.getByPlaceholderText("EUR"), { target: { value: "12.5" } });
  fireEvent.change(document.querySelector("input[name=description]") as HTMLInputElement, { target: { value: "Bakery" } });
  fireEvent.click(screen.getByRole("button", { name: "Pick Food" }));
}

const save = () => fireEvent.click(screen.getByRole("button", { name: "Submit" }));

async function saveAndFail() {
  save();
  await settle((state) => formOpen(state) && addFailed(state));
}

async function saveAndSucceed() {
  save();
  await settle((state) => loaded(state) && !addFailed(state));
  await settle(formOpen);
}

describe("Adding a Transaction that can't be saved", () => {
  let reported: jest.SpyInstance;

  beforeEach(() => {
    reported = jest.spyOn(console, "error").mockImplementation(() => undefined);
    plenifyService.store.delTables();
    plenifyService.store.setRow(Tables.accounts, "a1", {
      name: "Main",
      kind: "Current",
      currency: "EUR",
      sample: false,
      createdTs: 1,
    });
  });

  afterEach(() => {
    reported.mockRestore();
    jest.restoreAllMocks();
  });

  it("says it wasn't saved and keeps what the user typed", async () => {
    await typeTransaction();
    jest.spyOn(plenifyService, "addTransaction").mockImplementation(() => {
      throw new Error("Invalid Transaction");
    });

    await saveAndFail();

    expect(screen.getByRole("alert")).toHaveTextContent("The Transaction wasn't saved. Check it and try again.");
    expect(screen.getByDisplayValue("Bakery")).toBeInTheDocument();
    expect(screen.getByDisplayValue("EUR 12.50")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Food picked" })).toBeInTheDocument();
    expect(plenifyService.store.getRowIds(Tables.transactions)).toEqual([]);
  });

  it("clears the form once a later try saves it", async () => {
    await typeTransaction();
    jest.spyOn(plenifyService, "addTransaction").mockImplementationOnce(() => {
      throw new Error("Invalid Transaction");
    });
    await saveAndFail();
    expect(screen.getByRole("alert")).toBeInTheDocument();

    await saveAndSucceed();

    expect(plenifyService.store.getRowIds(Tables.transactions)).toHaveLength(1);
    expect(screen.queryByDisplayValue("Bakery")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
