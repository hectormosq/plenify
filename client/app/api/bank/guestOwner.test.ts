import { guestOwnerFrom, mintGuestCookie } from "./guestOwner";

const SECRET = "bank-api-key-for-tests";
const NOW = Date.parse("2026-12-14T10:00:00Z");
const DAY_MS = 86_400_000;

describe("Guest owner cookie", () => {
  it("names a new Guest owner and reads the same owner back from its cookie", () => {
    const { owner, value } = mintGuestCookie(SECRET, NOW);
    expect(owner).toMatch(/^guest:[0-9a-f-]{36}$/);
    expect(guestOwnerFrom(value, SECRET, NOW + DAY_MS)).toBe(owner);
  });

  it("gives every new Guest a different owner", () => {
    expect(mintGuestCookie(SECRET, NOW).owner).not.toBe(mintGuestCookie(SECRET, NOW).owner);
  });

  it("stops naming the Guest after 7 days", () => {
    const { value } = mintGuestCookie(SECRET, NOW);
    expect(guestOwnerFrom(value, SECRET, NOW + 7 * DAY_MS + 1)).toBeUndefined();
  });

  it("refuses a cookie that was changed or signed with another key", () => {
    const { value } = mintGuestCookie(SECRET, NOW);
    const [data, mac] = value.split(".");
    const otherOwner = Buffer.from(
      JSON.stringify({ ...JSON.parse(Buffer.from(data, "base64url").toString()), id: "someone-else" })
    ).toString("base64url");
    expect(guestOwnerFrom(`${otherOwner}.${mac}`, SECRET, NOW)).toBeUndefined();
    expect(guestOwnerFrom(value, "another-key", NOW)).toBeUndefined();
    expect(guestOwnerFrom(undefined, SECRET, NOW)).toBeUndefined();
    expect(guestOwnerFrom("garbage", SECRET, NOW)).toBeUndefined();
  });
});
