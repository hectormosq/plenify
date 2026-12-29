import { UploadFileConfigFormValues } from "../model/UploadFile";
import { FileSignature } from "../model/fileSignature";
import { isCompleteSplit, Transaction } from "@/app/models/transaction";
import classes from "./TransactionFormMapper.module.scss";
import ReviewQueueSidebar from "./ReviewQueueSidebar";
import TransactionRowCard from "./TransactionRowCard";
import { CommitResult, useUploadReview } from "../hooks/useUploadReview";
import {
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Divider,
  FormControlLabel,
  IconButton,
  LinearProgress,
  Menu,
  MenuItem,
  Snackbar,
  TextField,
  Typography,
} from "@mui/material";
import CreditCardIcon from "@mui/icons-material/CreditCard";
import MoreVertIcon from "@mui/icons-material/MoreVert";
import { useMemo, useState } from "react";
import { plenifyService } from "@/app/services";
import { accountsToOffer } from "@/app/services/accounts";
import { lockedPartsOf } from "@/app/services/reimbursements";
import Notice from "@/app/components/Notice/Notice";

type TransactionFormMapperProps = {
  fileRows: string[][];
  formValues: UploadFileConfigFormValues;
  maxLength: number;
  fileName: string;
  fileSignature: FileSignature;
};

function plural(count: number, noun: string) {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

export default function TransactionFormMapper(
  props: TransactionFormMapperProps
) {
  const { fileName, fileSignature } = props;
  const {
    initialized,
    currentIndex,
    totalRows,
    rowStates,
    rowForm,
    mark,
    split,
    currentItem,
    rowSummaries,
    alreadyUploaded,
    nothingNew,
    accountId,
    chooseAccount,
    updateRowForm,
    saveAndNext,
    skipAndNext,
    goPrevious,
    jumpToRow,
    finishImport,
    leaveForLater,
    discardImport,
    reviewedCount,
    createdCount,
    createdId,
    isDirty,
    snackState,
    closeSnack,
  } = useUploadReview(props);
  const accounts = useMemo(() => accountsToOffer(plenifyService, accountId), [accountId]);
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [dialog, setDialog] = useState<"finish" | "discard" | null>(null);
  const [removeCreated, setRemoveCreated] = useState(false);

  if (!initialized || !currentItem) {
    return null;
  }

  const pendingCount = totalRows - reviewedCount;
  const progress = totalRows > 0 ? (reviewedCount / totalRows) * 100 : 100;
  const currentRowAlreadyUploaded = alreadyUploaded.has(currentIndex) && !rowStates[currentIndex];
  const joinedOnItsOwn = rowForm.linked
    ? currentItem.transactions.find((transaction) => transaction.id === rowForm.transactionId)
    : undefined;
  const becomesPossibleMatch = currentItem.transactions.length > 0 && !rowForm.linked && !currentRowAlreadyUploaded;

  // The import never ends by itself: once the last row is decided and nothing is
  // pending, offer to finish.
  function afterCommit(result: CommitResult) {
    if (result === "all-reviewed") setDialog("finish");
  }

  function openDialog(which: "finish" | "discard") {
    setMenuAnchor(null);
    setRemoveCreated(false);
    setDialog(which);
  }

  return (
    <Box className={classes.review}>
      <ReviewQueueSidebar
        rows={rowSummaries}
        rowStates={rowStates}
        alreadyUploaded={alreadyUploaded}
        activeIndex={currentIndex}
        onSelect={jumpToRow}
      />

      <Box className={classes.reviewContent}>
        <Box className={classes.reviewHeader}>
          <Box className={classes.reviewToolbar}>
            <Box className={classes.reviewAccount}>
              <CreditCardIcon color="primary" />
              <Box>
                <TextField
                  select
                  size="small"
                  value={accountId}
                  onChange={(e) => chooseAccount(e.target.value)}
                  slotProps={{ select: { native: true }, htmlInput: { "aria-label": "Account" } }}
                  title="Changing it moves every transaction already saved in this import too"
                >
                  {!accountId && <option value="">Choose an Account</option>}
                  {accounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.name}
                    </option>
                  ))}
                </TextField>
                <Typography variant="caption" className={classes.mutedText}>
                  Statement: {fileName}
                  {fileSignature.label !== "Unlabeled import" && ` — ${fileSignature.label}`}
                </Typography>
              </Box>
            </Box>
            <IconButton
              color="inherit"
              aria-label="Import actions"
              onClick={(e) => setMenuAnchor(e.currentTarget)}
            >
              <MoreVertIcon />
            </IconButton>
            <Menu
              anchorEl={menuAnchor}
              open={!!menuAnchor}
              onClose={() => setMenuAnchor(null)}
            >
              <MenuItem onClick={() => openDialog("finish")}>Finish import</MenuItem>
              <MenuItem onClick={() => openDialog("discard")} className={classes.discard}>
                Discard import…
              </MenuItem>
            </Menu>
          </Box>
          <Typography variant="h6" className={`${classes.sectionTitle} ${classes.progressTitle}`}>
            {reviewedCount} of {totalRows} reviewed · {progress.toFixed(1)}%
          </Typography>
          <LinearProgress variant="determinate" value={progress} className={classes.progress} />
          <Typography variant="caption" className={classes.mutedText}>
            Row {currentIndex + 1} of {totalRows}
          </Typography>
        </Box>

        {nothingNew ? (
          <Notice tone="info" className={classes.notice}>
            Nothing new: every row in this file was already uploaded into this Account.
          </Notice>
        ) : (
          currentRowAlreadyUploaded && (
            <Notice tone="info" className={classes.notice}>
              This row was already uploaded into this Account, so it isn&apos;t saved again.
            </Notice>
          )
        )}

        <TransactionRowCard
          transaction={currentItem.processedRow as Transaction}
          actions
          rowForm={rowForm}
          skipped={!!rowStates[currentIndex]?.skip}
          lockedParts={lockedPartsOf(plenifyService, rowForm.transactionId ?? "")}
          onTagsChange={(tags) => updateRowForm({ tags })}
          onNotesChange={(notes) => updateRowForm({ notes })}
          mark={mark}
          onMarkChange={(mark) => updateRowForm({ mark })}
          split={split}
          onSplitChange={(split) => updateRowForm({ split })}
        />

        {joinedOnItsOwn && (
          <Notice tone="info" className={classes.notice}>
            Joins &quot;{joinedOnItsOwn.description}&quot; on its own, marked Matched automatically. You can undo it
            from the list of Transactions.
          </Notice>
        )}

        {becomesPossibleMatch && (
          <Notice tone="info" className={classes.notice}>
            This row may be the same movement as {plural(currentItem.transactions.length, "existing transaction")}. It
            is saved as its own transaction marked Possible match, and you decide in the list of Transactions.
          </Notice>
        )}

        <Divider className={classes.footerDivider} />

        <Box className={classes.footerBar}>
          <Button onClick={goPrevious} disabled={currentIndex === 0}>
            Previous
          </Button>
          {/* Skipping a row this import already saved removes that transaction. */}
          <Button variant="outlined" onClick={() => afterCommit(skipAndNext())}>
            {createdId ? "Remove & skip" : "Skip"}
          </Button>
          {nothingNew ? (
            <Button variant="contained" onClick={() => openDialog("finish")}>
              Finish import
            </Button>
          ) : (
            <Button
              variant="contained"
              disabled={
                currentRowAlreadyUploaded ||
                (split.length > 0 && !isCompleteSplit(split, currentItem.processedRow.amount))
              }
              onClick={() => afterCommit(saveAndNext())}
            >
              Save & Next
            </Button>
          )}
        </Box>

        <Dialog open={dialog === "finish"} onClose={() => setDialog(null)}>
          <DialogTitle>Finish import?</DialogTitle>
          <DialogContent>
            <DialogContentText>
              {pendingCount > 0
                ? `${plural(pendingCount, "transaction")} of ${totalRows} ${pendingCount === 1 ? "has" : "have"} not been reviewed. If you finish now, ${pendingCount === 1 ? "it" : "they"} will not be imported.`
                : `All ${plural(totalRows, "transaction")} are reviewed.`}
            </DialogContentText>
            {isDirty && (
              <DialogContentText className={classes.dialogNote}>
                The open transaction has changes that are not saved yet.
              </DialogContentText>
            )}
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setDialog(null)}>Keep reviewing</Button>
            {pendingCount > 0 && (
              <Button onClick={leaveForLater}>Leave and resume later</Button>
            )}
            <Button variant="contained" onClick={finishImport}>
              Finish
            </Button>
          </DialogActions>
        </Dialog>

        <Dialog open={dialog === "discard"} onClose={() => setDialog(null)}>
          <DialogTitle>Discard import?</DialogTitle>
          <DialogContent>
            <DialogContentText>
              The saved progress for this statement will be removed.
              {createdCount > 0 &&
                ` ${plural(createdCount, "transaction")} already saved by this import ${createdCount === 1 ? "stays" : "stay"} in your data unless you remove ${createdCount === 1 ? "it" : "them"} below.`}
            </DialogContentText>
            {createdCount > 0 && (
              <FormControlLabel
                className={classes.dialogNote}
                control={
                  <Checkbox
                    checked={removeCreated}
                    onChange={(e) => setRemoveCreated(e.target.checked)}
                  />
                }
                label={`Also remove the ${plural(createdCount, "transaction")} this import created`}
              />
            )}
            <DialogContentText variant="body2" className={classes.dialogNote}>
              Transactions that existed before and were linked are never removed.
            </DialogContentText>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setDialog(null)}>Keep reviewing</Button>
            <Button
              variant="contained"
              color="error"
              onClick={() => {
                setDialog(null);
                discardImport(removeCreated);
              }}
            >
              Discard
            </Button>
          </DialogActions>
        </Dialog>

        <Snackbar
          open={snackState.state}
          autoHideDuration={6000}
          onClose={closeSnack}
          message={snackState.message}
        />
      </Box>
    </Box>
  );
}
