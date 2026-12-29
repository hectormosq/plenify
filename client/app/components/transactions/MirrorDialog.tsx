import { Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle } from "@mui/material";
import { plenifyService } from "@app/services";
import { accountName } from "@app/services/accounts";
import { descriptionText } from "@app/models/transaction";

interface MirrorDialogProps {
  mirrorId: string;
  onKeep: () => void;
  onDelete: () => void;
  onCancel: () => void;
}

export const mirrorAccountName = (mirrorId: string) =>
  accountName(plenifyService, plenifyService.getTransaction(mirrorId)?.accountId ?? "");

export function mirrorOrigin(mirrorId: string) {
  const mirror = plenifyService.getTransaction(mirrorId);
  return `Plenify created “${descriptionText(mirror?.description)}” in ${mirrorAccountName(mirrorId)} as the other side of this Transfer.`;
}

export default function MirrorDialog({ mirrorId, onKeep, onDelete, onCancel }: MirrorDialogProps) {
  return (
    <Dialog open onClose={onCancel} aria-labelledby="mirror-dialog-title" aria-describedby="mirror-dialog-text">
      <DialogTitle id="mirror-dialog-title">Delete the other side too?</DialogTitle>
      <DialogContent>
        <DialogContentText id="mirror-dialog-text">
          {mirrorOrigin(mirrorId)} If you keep it, it stays there as a Transfer without another side.
        </DialogContentText>
      </DialogContent>
      <DialogActions>
        <Button onClick={onCancel}>Cancel</Button>
        <Button onClick={onKeep}>Keep it</Button>
        <Button color="error" variant="contained" onClick={onDelete}>
          Delete it too
        </Button>
      </DialogActions>
    </Dialog>
  );
}
