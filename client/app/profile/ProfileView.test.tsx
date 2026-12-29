import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import { useSession } from "next-auth/react";
import ProfileView from "./ProfileView";
import { driveService } from "../services/driveService";
import { DATA_VERSION } from "../services/dataVersion";

jest.mock("next-auth/react", () => ({
  useSession: jest.fn(),
  signIn: jest.fn(),
  signOut: jest.fn(),
}));

jest.mock("../services/legacyAccounts", () => ({ restoreBackup: jest.fn() }));
jest.mock("../services/deleteMyData", () => ({ deleteMyData: jest.fn() }));

jest.mock("../services/driveService", () => ({
  ...jest.requireActual("../services/driveService"),
  driveService: {
    findBackupFile: jest.fn(),
    downloadBackup: jest.fn(),
    restoreDownloadedBackup: jest.fn(),
  },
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

describe("Pulling the Drive Backup", () => {
  const driveFile = (dataVersion?: number) => ({
    id: "file-1",
    modifiedTime: "2026-12-01T10:00:00Z",
    appProperties: { lastUpdated: "1", ...(dataVersion === undefined ? {} : { dataVersion: String(dataVersion) }) },
  });
  const downloaded = (dataVersion?: number) => ({
    content: JSON.stringify([{}, dataVersion === undefined ? {} : { dataVersion }]),
    lastUpdated: 1,
  });

  beforeEach(() => {
    jest.mocked(useSession).mockReturnValue(signedIn);
    jest.mocked(driveService.findBackupFile).mockReset().mockResolvedValue(driveFile(DATA_VERSION));
    jest.mocked(driveService.restoreDownloadedBackup).mockReset().mockResolvedValue(undefined);
  });

  const pull = async (dataVersion?: number) => {
    jest.mocked(driveService.downloadBackup).mockResolvedValue(downloaded(dataVersion));
    render(<ProfileView bankEnabled={false} />);
    fireEvent.click(await screen.findByRole("button", { name: /pull from cloud/i }));
  };

  it("applies a Backup of this data version straight away", async () => {
    await pull(DATA_VERSION);

    expect(await screen.findByText(/successfully pulled/i)).toBeInTheDocument();
    expect(driveService.restoreDownloadedBackup).toHaveBeenCalledWith(downloaded(DATA_VERSION), {
      olderVersionConfirmed: false,
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("asks before applying an older Backup and applies it once confirmed", async () => {
    await pull(undefined);

    expect(await screen.findByRole("dialog")).toHaveTextContent(/older version of Plenify/);
    expect(driveService.restoreDownloadedBackup).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Restore anyway" }));

    expect(await screen.findByText(/successfully pulled/i)).toBeInTheDocument();
    expect(driveService.restoreDownloadedBackup).toHaveBeenCalledWith(downloaded(undefined), {
      olderVersionConfirmed: true,
    });
  });

  it("leaves the data as it is when the user cancels an older Backup", async () => {
    await pull(undefined);

    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));

    expect(driveService.restoreDownloadedBackup).not.toHaveBeenCalled();
    expect(screen.queryByText(/successfully pulled/i)).not.toBeInTheDocument();
  });

  it("never applies a newer Backup", async () => {
    await pull(DATA_VERSION + 1);

    expect(await screen.findByRole("dialog")).toHaveTextContent(/newer version of Plenify/);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    expect(driveService.restoreDownloadedBackup).not.toHaveBeenCalled();
  });

  it("warns when the Drive Backup comes from a newer version", async () => {
    jest.mocked(driveService.findBackupFile).mockResolvedValue(driveFile(DATA_VERSION + 1));

    render(<ProfileView bankEnabled={false} />);

    expect(await screen.findByRole("alert")).toHaveTextContent(/Drive Backup comes from a newer version of Plenify/);
  });
});
