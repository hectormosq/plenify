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

const signedIn = {
  data: { user: { name: "Ada", email: "ada@example.com" }, accessToken: "token", expires: "" },
  status: "authenticated",
};
const guest = { data: null, status: "unauthenticated" };

const bankConnectionsLink = () => screen.queryByRole("link", { name: /bank connections/i });

describe("ProfileView", () => {
  it.each([
    ["a signed-in user", signedIn],
    ["a Guest", guest],
  ])("links %s to Bank connections when bank sync is enabled", async (_who, session) => {
    jest.mocked(useSession).mockReturnValue(session as ReturnType<typeof useSession>);

    render(<ProfileView bankEnabled />);

    expect(await screen.findByRole("link", { name: /bank connections/i })).toHaveAttribute(
      "href",
      "/bank/connections",
    );
  });

  it("shows no Bank connections link when bank sync is off", () => {
    jest.mocked(useSession).mockReturnValue(signedIn as ReturnType<typeof useSession>);

    render(<ProfileView bankEnabled={false} />);

    expect(bankConnectionsLink()).not.toBeInTheDocument();
  });
});
