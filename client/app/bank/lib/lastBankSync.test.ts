import { isBankSyncStale, lastBankSync } from "./lastBankSync";

describe("lastBankSync", () => {
  beforeEach(() => localStorage.clear());

  it("keeps the last Sync summary, notices included, across page loads", () => {
    const summary = {
      syncedAt: 1_700_000_000_000,
      created: 3,
      notices: [{ connectionId: "c1", kind: "other" as const, message: "Waiting for a choice" }],
    };
    lastBankSync.write(summary);

    expect(lastBankSync.read()).toEqual(summary);
  });

  it("reads nothing when no Sync was recorded or the record is unreadable", () => {
    expect(lastBankSync.read()).toBeUndefined();

    localStorage.setItem("plenify.bank.lastSync", "{not json");
    expect(lastBankSync.read()).toBeUndefined();

    localStorage.setItem("plenify.bank.lastSync", JSON.stringify({ created: 1 }));
    expect(lastBankSync.read()).toBeUndefined();
  });

  it("treats a missing or hour-old Sync as stale", () => {
    const now = 1_700_000_000_000;
    expect(isBankSyncStale(undefined, now)).toBe(true);
    expect(isBankSyncStale(now - 61 * 60 * 1000, now)).toBe(true);
    expect(isBankSyncStale(now - 5 * 60 * 1000, now)).toBe(false);
  });
});
