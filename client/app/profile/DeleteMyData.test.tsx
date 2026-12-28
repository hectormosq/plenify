import "@testing-library/jest-dom";
import { act, fireEvent, render, screen, waitFor, waitForElementToBeRemoved, within } from "@testing-library/react";
import { useSession } from "next-auth/react";
import type { ReactNode } from "react";
import ProfileView from "./ProfileView";
import DeleteMyDataProvider from "./DeleteMyDataProvider";
import { deleteMyData, DeletionResult } from "../services/deleteMyData";
import { plenifyService } from "../services/index";
import { reloadPage } from "../services/reloadPage";

jest.mock("next-auth/react", () => ({ useSession: jest.fn(), signIn: jest.fn(), signOut: jest.fn() }));
jest.mock("../services/legacyAccounts", () => ({ restoreBackup: jest.fn() }));
jest.mock("../services/driveService", () => ({
  driveBackupDataVersion: jest.fn(),
  driveService: { findBackupFile: jest.fn().mockResolvedValue(null) },
}));
jest.mock("../services/index", () => ({ plenifyService: { getSetting: jest.fn(), downloadDb: jest.fn() } }));
jest.mock("../services/deleteMyData", () => ({ deleteMyData: jest.fn() }));
jest.mock("../services/reloadPage", () => ({ reloadPage: jest.fn() }));

type Session = ReturnType<typeof useSession>;

const signedIn = {
  data: { user: { name: "Ada", email: "ada@example.com" }, accessToken: "invented-access", expires: "" },
  status: "authenticated",
} as Session;
const guest = { data: null, status: "unauthenticated" } as Session;

const deletion = jest.mocked(deleteMyData);
const nothingLeft: DeletionResult = { unrevokedBanks: [], cookiesKept: false, storageKept: false };

const App = ({ page = <ProfileView bankEnabled /> }: { page?: ReactNode }) => <DeleteMyDataProvider>{page}</DeleteMyDataProvider>;

async function openConfirmation(session: Session) {
  jest.mocked(useSession).mockReturnValue(session);
  const app = render(<App />);
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Delete my data" })));
  return { ...within(screen.getByRole("dialog")), leaveProfile: () => app.rerender(<App page={null} />) };
}

type Dialog = Awaited<ReturnType<typeof openConfirmation>>;

const finalButton = (dialog: Dialog) => dialog.getByRole("button", { name: "Delete my data" });
const type = (dialog: Dialog, text: string) =>
  fireEvent.change(dialog.getByRole("textbox"), { target: { value: text } });
const driveCheckbox = (dialog: Dialog) => dialog.queryByRole("checkbox", { name: /Drive Backup/ });

async function confirm(dialog: Dialog) {
  type(dialog, "delete my data");
  await act(async () => void fireEvent.click(finalButton(dialog)));
}

beforeEach(() => {
  jest.clearAllMocks();
  deletion.mockResolvedValue(nothingLeft);
});

describe("Delete my data", () => {
  it("says what will be lost and offers to download the data first", async () => {
    const dialog = await openConfirmation(guest);

    expect(screen.getByRole("dialog")).toHaveTextContent(/Transaction.*Account.*Categor.*Bank connection/);
    fireEvent.click(dialog.getByRole("button", { name: "Download my data first" }));

    expect(plenifyService.downloadDb).toHaveBeenCalled();
    expect(deletion).not.toHaveBeenCalled();
  });

  it("can be confirmed only once the exact phrase is typed", async () => {
    const dialog = await openConfirmation(guest);
    expect(finalButton(dialog)).toBeDisabled();

    for (const nearMiss of ["delete my dat", "Delete my data", "delete my data "]) {
      type(dialog, nearMiss);
      expect(finalButton(dialog)).toBeDisabled();
    }
    type(dialog, "delete my data");

    expect(finalButton(dialog)).toBeEnabled();
  });

  it("deletes nothing when cancelled, and asks for the phrase again", async () => {
    const dialog = await openConfirmation(guest);
    type(dialog, "delete my data");

    fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    await waitForElementToBeRemoved(() => screen.queryByRole("dialog"));

    expect(deletion).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Delete my data" }));
    expect(within(screen.getByRole("dialog")).getByRole("textbox")).toHaveValue("");
  });

  it("offers a Guest no Drive Backup to delete", async () => {
    const dialog = await openConfirmation(guest);

    expect(driveCheckbox(dialog)).not.toBeInTheDocument();
    await confirm(dialog);

    expect(deletion).toHaveBeenCalledWith(plenifyService, { driveAccessToken: undefined });
  });

  it.each([
    ["keeps the Drive Backup of a signed-in user by default", false, undefined],
    ["deletes it when the box is ticked", true, "invented-access"],
  ])("%s", async (_what, ticked, driveAccessToken) => {
    const dialog = await openConfirmation(signedIn);
    expect(driveCheckbox(dialog)).not.toBeChecked();
    if (ticked) fireEvent.click(driveCheckbox(dialog)!);

    await confirm(dialog);

    expect(deletion).toHaveBeenCalledWith(plenifyService, { driveAccessToken });
  });

  it("tells why nothing was deleted and lets the user try again", async () => {
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    deletion.mockRejectedValueOnce(new Error("The Drive Backup could not be deleted."));
    const dialog = await openConfirmation(signedIn);

    await confirm(dialog);

    expect(dialog.getByRole("alert")).toHaveTextContent("The Drive Backup could not be deleted.");
    await confirm(dialog);
    expect(screen.getByRole("dialog")).toHaveTextContent("Your data was deleted");
  });

  it("cannot be left while it deletes", async () => {
    deletion.mockReturnValue(new Promise(() => undefined));
    const dialog = await openConfirmation(guest);

    await confirm(dialog);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });

    expect(dialog.getByRole("button", { name: "Cancel" })).toBeDisabled();
    expect(dialog.getByRole("button", { name: /Deleting/ })).toBeDisabled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("shows the result until the user closes it, and then reloads the page", async () => {
    const dialog = await openConfirmation(guest);

    await confirm(dialog);

    expect(screen.getByRole("dialog")).toHaveTextContent("Your data was deleted");
    expect(dialog.queryByRole("alert")).not.toBeInTheDocument();
    fireEvent.click(document.querySelector(".MuiBackdrop-root")!);
    expect(reloadPage).not.toHaveBeenCalled();
    fireEvent.click(dialog.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(reloadPage).toHaveBeenCalled());
  });

  it("names the banks whose permission stays active", async () => {
    deletion.mockResolvedValue({ unrevokedBanks: ["Demo Bank", "Other Bank"], cookiesKept: false, storageKept: false });
    const dialog = await openConfirmation(guest);

    await confirm(dialog);

    expect(dialog.getByRole("alert")).toHaveTextContent(
      "Plenify could not revoke its permission at Demo Bank and Other Bank. It stays active until it expires or you withdraw it at your bank; Plenify can no longer use it, because its token is gone."
    );
  });

  it("tells when the cookies of the Bank connections stayed", async () => {
    deletion.mockResolvedValue({ unrevokedBanks: [], cookiesKept: true, storageKept: false });
    const dialog = await openConfirmation(guest);

    await confirm(dialog);

    expect(dialog.getByRole("alert")).toHaveTextContent(/cookies/);
  });

  it("tells when something outside the data stayed in the browser", async () => {
    deletion.mockResolvedValue({ unrevokedBanks: [], cookiesKept: false, storageKept: true });
    const dialog = await openConfirmation(guest);

    await confirm(dialog);

    expect(dialog.getByRole("alert")).toHaveTextContent(/clear this site's data/i);
  });

  it("still shows the result when the user leaves Profile while it deletes", async () => {
    let finish: (result: DeletionResult) => void = () => undefined;
    deletion.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const dialog = await openConfirmation(guest);
    await confirm(dialog);

    dialog.leaveProfile();
    await act(async () => finish(nothingLeft));

    expect(screen.getByRole("dialog")).toHaveTextContent("Your data was deleted");
  });
});
