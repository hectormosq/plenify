/**
 * @jest-environment-options {"customExportConditions": ["node", "require"]}
 */
import { plenifyService } from "@app/services";

jest.mock("@app/services", () => {
  Object.assign(globalThis, { TextEncoder: jest.requireActual("util").TextEncoder });
  return { plenifyService: { setup: jest.fn(() => new Promise(() => undefined)) } };
});

describe("PlenifyContext in the browser", () => {
  it("starts the state machine and sets up the service", async () => {
    const { actor } = await import("./context");

    expect(actor.getSnapshot().status).toBe("active");
    expect(plenifyService.setup).toHaveBeenCalledTimes(1);
  });
});
