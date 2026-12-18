/**
 * @jest-environment node
 */
import { plenifyService } from "@app/services";

jest.mock("@app/services", () => ({
  plenifyService: { setup: jest.fn(() => new Promise(() => undefined)) },
}));

describe("PlenifyContext during server rendering", () => {
  it("does not start the state machine when window is undefined", async () => {
    await import("./context");

    expect(typeof window).toBe("undefined");
    expect(plenifyService.setup).not.toHaveBeenCalled();
  });
});
