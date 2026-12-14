import { bankOwnerFor } from "./guestOwner";

const SECRET = "bank-api-key-for-tests";
const NOW = Date.parse("2026-12-14T10:00:00Z");
const DAY_MS = 86_400_000;

describe("Bank owner", () => {
  it("is the signed-in user, with no Guest cookie", () => {
    const { guestCookie: earlierGuest } = bankOwnerFor(undefined, undefined, SECRET, NOW);
    expect(bankOwnerFor("google-sub-1", earlierGuest, SECRET, NOW)).toEqual({ owner: "google-sub-1" });
  });

  it("is a new Guest for a visitor who isn't signed in, named by a cookie to set", () => {
    const first = bankOwnerFor(undefined, undefined, SECRET, NOW);
    expect(first.owner).toMatch(/^guest:[0-9a-f-]{36}$/);
    expect(first.guestCookie).toEqual(expect.any(String));
    expect(bankOwnerFor(undefined, undefined, SECRET, NOW).owner).not.toBe(first.owner);
  });

  it("stays the same Guest while the visitor comes back within 7 days of their last visit", () => {
    const first = bankOwnerFor(undefined, undefined, SECRET, NOW);
    const sixDaysLater = bankOwnerFor(undefined, first.guestCookie, SECRET, NOW + 6 * DAY_MS);
    const twelveDaysLater = bankOwnerFor(undefined, sixDaysLater.guestCookie, SECRET, NOW + 12 * DAY_MS);
    expect(sixDaysLater.owner).toBe(first.owner);
    expect(twelveDaysLater.owner).toBe(first.owner);
  });

  it("is a new Guest once the visitor has been away more than 7 days", () => {
    const first = bankOwnerFor(undefined, undefined, SECRET, NOW);
    expect(bankOwnerFor(undefined, first.guestCookie, SECRET, NOW + 7 * DAY_MS + 1).owner).not.toBe(first.owner);
  });

  it("is a new Guest when the cookie was changed or signed with another key", () => {
    const first = bankOwnerFor(undefined, undefined, SECRET, NOW);
    const [payload, signature] = (first.guestCookie as string).split(".");
    const otherId = Buffer.from(
      JSON.stringify({ ...JSON.parse(Buffer.from(payload, "base64url").toString()), id: "someone-else" })
    ).toString("base64url");
    for (const cookie of [`${otherId}.${signature}`, "garbage"]) {
      expect(bankOwnerFor(undefined, cookie, SECRET, NOW).owner).toMatch(/^guest:[0-9a-f-]{36}$/);
    }
    expect(bankOwnerFor(undefined, first.guestCookie, "another-key", NOW).owner).not.toBe(first.owner);
  });
});
