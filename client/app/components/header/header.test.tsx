import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import { useSession } from "next-auth/react";
import Header from ".";

jest.mock("next-auth/react", () => ({ useSession: jest.fn(), signIn: jest.fn(), signOut: jest.fn() }));
jest.mock("../../services", () => ({ plenifyService: {} }));
jest.mock("../../services/legacyAccounts", () => ({ restoreBackup: jest.fn() }));
jest.mock("../../bank/components/BankSyncIndicator", () => () => null);
jest.mock("../ColorScheme/ColorSchemeMenuItems", () => () => null);
jest.mock("../ColorScheme/ColorSchemeToggle", () => () => null);

const guest = { data: null, status: "unauthenticated" } as ReturnType<typeof useSession>;

describe("Header for a Guest", () => {
  beforeEach(() => jest.mocked(useSession).mockReturnValue(guest));

  it("links to Profile from the Settings menu on desktop", () => {
    render(<Header />);

    fireEvent.click(screen.getByRole("button", { name: "Settings" }));

    expect(screen.getByRole("menuitem", { name: "Profile" })).toHaveAttribute("href", "/profile");
  });

  it("links to Profile in the mobile menu too", () => {
    render(<Header />);

    fireEvent.click(screen.getByRole("button", { name: "Open navigation" }));

    expect(screen.getByRole("presentation").querySelector('a[href="/profile"]')).toHaveTextContent("Profile");
  });
});
