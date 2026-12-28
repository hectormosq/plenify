"use client";

import { FormEvent, useState } from "react";
import {
  Button,
  Checkbox,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  FormControlLabel,
  FormHelperText,
  TextField,
} from "@mui/material";
import DownloadIcon from "@mui/icons-material/Download";
import Notice from "../components/Notice/Notice";
import { deleteMyData, DeletionResult } from "../services/deleteMyData";
import { plenifyService } from "../services/index";
import { reloadPage } from "../services/reloadPage";
import classes from "./DeleteMyDataDialog.module.scss";

const CONFIRMATION_PHRASE = "delete my data";

const conjunctionList = new Intl.ListFormat("en-GB", { type: "conjunction" });

function Deleted({ result }: { result: DeletionResult }) {
  return (
    <>
      <DialogTitle>Your data was deleted</DialogTitle>
      <DialogContent className={classes.content}>
        {result.unrevokedBanks.length > 0 && (
          <Notice tone="warning">
            Plenify could not revoke its permission at {conjunctionList.format(result.unrevokedBanks)}. It stays active until it
            expires or you withdraw it at your bank; Plenify can no longer use it, because its token is gone.
          </Notice>
        )}
        {result.cookiesKept && (
          <Notice tone="warning">
            The cookies of the Bank connections could not be removed. They expire on their own within a week.
          </Notice>
        )}
        {result.storageKept && (
          <Notice tone="warning">
            Some of what this browser keeps outside your data could not be removed. To remove it, clear this site&apos;s
            data in your browser settings.
          </Notice>
        )}
        <DialogContentText>Close this to start again with an empty Plenify.</DialogContentText>
      </DialogContent>
      <DialogActions>
        <Button onClick={reloadPage} autoFocus>
          Close
        </Button>
      </DialogActions>
    </>
  );
}

export default function DeleteMyDataDialog({
  open,
  driveAccessToken,
  onCancel,
}: {
  open: boolean;
  driveAccessToken?: string;
  onCancel: () => void;
}) {
  const [phrase, setPhrase] = useState("");
  const [withDriveBackup, setWithDriveBackup] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [result, setResult] = useState<DeletionResult>();
  const confirmed = phrase === CONFIRMATION_PHRASE;

  const confirm = async (event: FormEvent) => {
    event.preventDefault();
    if (!confirmed || deleting) return;
    setDeleting(true);
    setFailure(undefined);
    try {
      setResult(
        await deleteMyData(plenifyService, {
          driveAccessToken: withDriveBackup ? driveAccessToken : undefined,
        })
      );
    } catch (error) {
      console.error(error);
      setFailure(error instanceof Error ? error.message : "Your data could not be deleted.");
      setPhrase("");
    } finally {
      setDeleting(false);
    }
  };

  const close = (_event: unknown, reason: "backdropClick" | "escapeKeyDown") => {
    if (deleting) return;
    if (!result) onCancel();
    else if (reason === "escapeKeyDown") reloadPage();
  };

  return (
    <Dialog open={open} onClose={close}>
      {result ? (
        <Deleted result={result} />
      ) : (
        <form onSubmit={confirm}>
          <DialogTitle>Delete my data</DialogTitle>
          <DialogContent className={classes.content}>
            {failure && <Notice tone="error">{failure}</Notice>}
            <DialogContentText component="div">
              This deletes everything Plenify keeps in this browser, and it can&apos;t be undone:
              <ul className={classes.losses}>
                <li>every Transaction and Account, with their Sources, Imports and Change history</li>
                <li>your Categories (the Seed categories come back) and your settings</li>
                <li>uploads you haven&apos;t finished</li>
                <li>your Bank connections: Plenify revokes its permission at your banks</li>
              </ul>
            </DialogContentText>
            <Button
              variant="outlined"
              startIcon={<DownloadIcon />}
              onClick={() => plenifyService.downloadDb()}
              disabled={deleting}
              className={classes.download}
            >
              Download my data first
            </Button>
            {driveAccessToken && (
              <div>
                <FormControlLabel
                  control={
                    <Checkbox checked={withDriveBackup} onChange={(event) => setWithDriveBackup(event.target.checked)} />
                  }
                  label="Also delete the Drive Backup"
                  disabled={deleting}
                />
                <FormHelperText>If you keep it, pulling from the cloud brings that data back.</FormHelperText>
              </div>
            )}
            <TextField
              label={`Type "${CONFIRMATION_PHRASE}" to confirm`}
              value={phrase}
              onChange={(event) => setPhrase(event.target.value)}
              disabled={deleting}
              autoComplete="off"
              fullWidth
            />
          </DialogContent>
          <DialogActions>
            <Button onClick={onCancel} disabled={deleting}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="contained"
              color="error"
              disabled={!confirmed || deleting}
              startIcon={deleting ? <CircularProgress size={20} color="inherit" /> : undefined}
            >
              {deleting ? "Deleting…" : "Delete my data"}
            </Button>
          </DialogActions>
        </form>
      )}
    </Dialog>
  );
}
