import { ReactNode } from "react";
import { Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle } from "@mui/material";
import Notice from "../Notice/Notice";
import type { RestoreOptions } from "../../services/plenify";
import { compareWithDataVersion, DATA_VERSION, UNVERSIONED } from "../../services/dataVersion";

type RestoreBackupDialogProps = {
  open: boolean;
  source: ReactNode;
  backupVersion: number;
  onConfirm: (options: Required<RestoreOptions>) => void;
  onCancel: () => void;
};

const followsColorScheme = { color: "var(--foreground)" };

const versionsOf = (backupVersion: number) =>
  backupVersion === UNVERSIONED
    ? `It has no data version; this app uses data version ${DATA_VERSION}.`
    : `It has data version ${backupVersion}; this app uses data version ${DATA_VERSION}.`;

export default function RestoreBackupDialog({ open, source, backupVersion, onConfirm, onCancel }: RestoreBackupDialogProps) {
  const comparison = compareWithDataVersion(backupVersion);

  return (
    <Dialog
      open={open}
      onClose={onCancel}
      slotProps={{ paper: { sx: { backgroundColor: "var(--background)", ...followsColorScheme } } }}
    >
      <DialogTitle sx={followsColorScheme}>Restore Backup</DialogTitle>
      <DialogContent>
        {comparison === "newer" ? (
          <Notice tone="warning">
            This Backup comes from a newer version of Plenify. {versionsOf(backupVersion)} Restoring it here would drop
            the data this version does not know, so update the app first and then restore it.
          </Notice>
        ) : (
          <>
            {comparison === "older" && (
              <Notice tone="warning">
                This Backup comes from an older version of Plenify, so some data may be missing after you restore it.{" "}
                {versionsOf(backupVersion)}
              </Notice>
            )}
            <DialogContentText sx={{ ...followsColorScheme, mt: comparison === "older" ? 2 : 0 }}>
              You are about to restore data from <strong>{source}</strong>. This <strong>replaces</strong> all current
              data on this device with the Backup.
            </DialogContentText>
          </>
        )}
      </DialogContent>
      <DialogActions>
        {comparison === "newer" ? (
          <Button onClick={onCancel} autoFocus>
            Close
          </Button>
        ) : (
          <>
            <Button onClick={onCancel}>Cancel</Button>
            <Button onClick={() => onConfirm({ olderVersionConfirmed: comparison === "older" })} color="error" autoFocus>
              {comparison === "older" ? "Restore anyway" : "Restore"}
            </Button>
          </>
        )}
      </DialogActions>
    </Dialog>
  );
}
