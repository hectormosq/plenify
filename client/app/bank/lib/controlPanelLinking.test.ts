import { needsControlPanelLinking } from "./controlPanelLinking";

const account = { id: "a", connectionId: "c", name: "Current", currency: "EUR", institution: "Bank" };

describe("needsControlPanelLinking", () => {
  it("asks to link the account when a real connection returns no accounts", () => {
    expect(needsControlPanelLinking({ provider: "enablebanking", accounts: [] })).toBe(true);
  });

  it("never asks for Demo banks", () => {
    expect(needsControlPanelLinking({ provider: "mock", accounts: [] })).toBe(false);
  });

  it("does not ask when the real connection returned accounts", () => {
    expect(needsControlPanelLinking({ provider: "enablebanking", accounts: [account] })).toBe(false);
  });
});
