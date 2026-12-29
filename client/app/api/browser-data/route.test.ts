/**
 * @jest-environment node
 */
import { DELETE } from "./route";

describe("Clearing the cookies Plenify sets", () => {
  it("expires the Guest cookie and the one of an unfinished Bank connection", async () => {
    const response = await DELETE();

    expect(response.status).toBe(204);
    const cookies = response.headers.getSetCookie();
    expect(cookies).toHaveLength(2);
    for (const name of ["plenify_guest", "plenify_bank_pending"]) {
      expect(cookies.find((cookie) => cookie.startsWith(`${name}=;`))).toMatch(/Path=\/;.*Max-Age=0/);
    }
  });
});
