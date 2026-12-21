import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import RestoreBackupDialog from "./RestoreBackupDialog";
import { DATA_VERSION, UNVERSIONED } from "../../services/dataVersion";

const renderDialog = (backupVersion: number) => {
  const onConfirm = jest.fn();
  const onCancel = jest.fn();
  render(
    <RestoreBackupDialog
      open
      source="plenify-backup.json"
      backupVersion={backupVersion}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
  return { onConfirm, onCancel };
};

describe("RestoreBackupDialog", () => {
  it("asks to confirm a Backup of this data version without a version warning", () => {
    const { onConfirm } = renderDialog(DATA_VERSION);

    expect(screen.getByText(/plenify-backup.json/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Restore" }));

    expect(onConfirm).toHaveBeenCalledWith({ olderVersionConfirmed: false });
  });

  it("warns that an older Backup may miss data and lets the user confirm it", () => {
    const { onConfirm } = renderDialog(DATA_VERSION - 1);

    expect(screen.getByRole("alert")).toHaveTextContent(/older version of Plenify/);
    expect(screen.getByRole("alert")).toHaveTextContent(/some data may be missing/i);
    fireEvent.click(screen.getByRole("button", { name: "Restore anyway" }));

    expect(onConfirm).toHaveBeenCalledWith({ olderVersionConfirmed: true });
  });

  it("says a Backup without a data version comes from an older version", () => {
    renderDialog(UNVERSIONED);

    expect(screen.getByRole("alert")).toHaveTextContent(/has no data version/);
  });

  it("blocks a newer Backup and asks to update the app first", () => {
    const { onConfirm, onCancel } = renderDialog(DATA_VERSION + 1);

    expect(screen.getByRole("alert")).toHaveTextContent(/newer version of Plenify/);
    expect(screen.getByRole("alert")).toHaveTextContent(/update the app/i);
    expect(screen.queryByRole("button", { name: /restore/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    expect(onCancel).toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
