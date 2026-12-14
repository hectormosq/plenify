import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { useSession } from "next-auth/react";
import ProfileView from "./ProfileView";

jest.mock("next-auth/react", () => ({
  useSession: jest.fn(),
  signIn: jest.fn(),
  signOut: jest.fn(),
}));

jest.mock("../services/driveService", () => ({
  driveService: { findBackupFile: jest.fn().mockResolvedValue(null) },
}));

jest.mock("../services/index", () => ({
  plenifyService: { getSetting: jest.fn() },
}));

type Session = ReturnType<typeof useSession>;

const signedIn = {
  data: { user: { name: "Ada", email: "ada@example.com" }, accessToken: "token", expires: "" },
  status: "authenticated",
} as Session;
const guest = { data: null, status: "unauthenticated" } as Session;

const bankConnectionsLink = () => screen.queryByRole("link", { name: /bank connections/i });

describe("ProfileView", () => {
  it.each([
    ["a signed-in user", signedIn],
    ["a Guest", guest],
  ])("links %s to Bank connections when bank sync is enabled", (_who, session) => {
    jest.mocked(useSession).mockReturnValue(session);

    render(<ProfileView bankEnabled />);

    expect(bankConnectionsLink()).toHaveAttribute("href", "/bank/connections");
  });

  it("shows no Bank connections link when bank sync is off", () => {
    jest.mocked(useSession).mockReturnValue(signedIn);

    render(<ProfileView bankEnabled={false} />);

    expect(bankConnectionsLink()).not.toBeInTheDocument();
  });
});
