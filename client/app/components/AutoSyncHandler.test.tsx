import "@testing-library/jest-dom";
import { act, render } from "@testing-library/react";
import AutoSyncHandler from "./AutoSyncHandler";
import { holdDataWrites } from "../services/dataWriters";

const mockSettings = { autoSync: true };
let mockChanged: () => void = () => undefined;

jest.mock("next-auth/react", () => {
  const session = { data: { accessToken: "invented-access" } };
  return { useSession: () => session };
});

jest.mock("../services/legacyAccounts", () => ({ restoreBackup: jest.fn() }));

jest.mock("../services/index", () => ({
  plenifyService: {
    store: {
      addTablesListener: (listener: () => void) => {
        mockChanged = listener;
        return "listener";
      },
      delListener: () => undefined,
    },
    getSetting: (name: string) => mockSettings[name as keyof typeof mockSettings],
    setSetting: jest.fn(),
    exportDb: () => "[{}, {}]",
  },
}));

let methods: string[] = [];

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(console, "log").mockImplementation(() => undefined);
  jest.spyOn(console, "error").mockImplementation(() => undefined);
  methods = [];
  globalThis.fetch = jest.fn(async (_url: string, init: RequestInit = {}) => {
    methods.push(init.method ?? "GET");
    return { ok: true, json: async () => ({ files: [], id: "invented-backup" }) };
  }) as unknown as typeof fetch;
  mockSettings.autoSync = true;
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const changeSomething = () => act(() => mockChanged());
const waitOutTheDebounce = () => act(() => jest.advanceTimersByTimeAsync(10_000));

describe("An automatic upload scheduled by a change", () => {
  it("uploads the Backup when its time comes", async () => {
    render(<AutoSyncHandler />);
    changeSomething();

    await waitOutTheDebounce();

    expect(methods).toEqual(["GET", "POST"]);
  });

  it("does nothing once automatic upload is off, as after deleting the data", async () => {
    render(<AutoSyncHandler />);
    changeSomething();
    mockSettings.autoSync = false;

    await waitOutTheDebounce();

    expect(methods).toEqual([]);
  });

  it("does not upload while the data is being deleted", async () => {
    render(<AutoSyncHandler />);
    changeSomething();
    const release = await holdDataWrites();

    await waitOutTheDebounce();
    release();

    expect(methods).not.toContain("POST");
  });
});
