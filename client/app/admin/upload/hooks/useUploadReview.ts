import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { plenifyService } from "@/app/services";
import {
  categoriesShownOf,
  isCompleteSplit,
  isValidDate,
  MarkChoice,
  NO_MARK,
  signedAmount,
  SplitPart,
  Transaction,
} from "@/app/models/transaction";
import { UploadFileConfigFormValues } from "../model/UploadFile";
import {
  DraftProgress,
  RowState,
  computeDraftKey,
  loadDraft,
  saveDraft,
  saveDraftProgress,
  clearDraft,
} from "../model/uploadDraft";
import { FileSignature } from "../model/fileSignature";
import { processRow } from "../model/processRow";
import type { RowSummary } from "../components/ReviewQueueSidebar";
import {
  FileRow,
  discardImport as discardRecordedImport,
  discardImportIfEmpty,
  fileContentHash,
  importExists,
  moveImportToAccount,
  recordFileRow,
  skipFileRow,
  rowIdentities,
  rowsAlreadyUploaded,
  startImport,
} from "@/app/services/fileImports";
import { CandidateTransaction, candidatesForFileRow, joinRecord } from "@/app/services/matcher";
import { moveTransactionsToAccount } from "@/app/services/transactionsNeedingAttention";
import { editTransactionByUser } from "@/app/services/userEdits";
import { flagPossibleGapOrDuplicate } from "@/app/services/coverage";
import { clearPossibleMatch, markPossibleMatch } from "@/app/services/matchesToReview";
import { partsByTransaction } from "@/app/services/parts";
import { removeReimbursementsOf } from "@/app/services/reimbursements";

export type UploadReviewParams = {
  fileRows: string[][];
  formValues: UploadFileConfigFormValues;
  maxLength: number;
  fileName: string;
  fileSignature: FileSignature;
};

const emptyRowState: RowState = { skip: false, tags: [], notes: "" };

export type CommitResult = "advanced" | "all-reviewed" | "failed";

function pendingIndexes(
  rowStates: Record<number, RowState>,
  totalRows: number,
  alreadyUploaded: ReadonlySet<number>
) {
  const pending: number[] = [];
  for (let index = 0; index < totalRows; index++) {
    if (!rowStates[index] && !alreadyUploaded.has(index)) pending.push(index);
  }
  return pending;
}

const fileRowOf = (transaction: Transaction): FileRow => ({
  date: transaction.date,
  amount: signedAmount(transaction.amount, transaction.transactionType),
  description: String(transaction.description ?? ""),
});

const linkedTo = (match: CandidateTransaction, matchedAutomatically: boolean): RowState => ({
  skip: false,
  tags: match.tags ?? [],
  notes: match.notes ?? "",
  transactionId: match.id,
  linked: true,
  matchedAutomatically,
});

const automaticMatchAmong = (candidates: CandidateTransaction[]) =>
  candidates.length === 1 && !candidates[0].typedByHand ? candidates[0] : undefined;

const storedMarkOf = (transactionId?: string): MarkChoice =>
  (transactionId ? plenifyService.getTransaction(transactionId)?.mark : undefined) ?? NO_MARK;

const storedSplitOf = (transactionId?: string): SplitPart[] =>
  (transactionId ? plenifyService.getTransaction(transactionId)?.split : undefined) ?? [];

const secondsSince = (startTs: number) => Math.round((Date.now() - startTs) / 1000);

function errorMessage(e: unknown) {
  return e instanceof Error ? e.message : String(e);
}

/**
 * State and persistence for the one-row-at-a-time upload review: which row is open, the
 * decision recorded for each row, the saved draft, and the writes to PlenifyService.
 */
export function useUploadReview(params: UploadReviewParams) {
  const router = useRouter();
  const { fileRows, formValues, maxLength, fileName, fileSignature } = params;

  const [snackState, setSnackState] = useState({
    state: false,
    message: "",
  });

  const draftKey = useMemo(
    () => computeDraftKey(fileSignature, fileRows),
    [fileSignature, fileRows]
  );

  const totalRows = fileRows.length - (formValues.selectedRow as number);

  const [initialized, setInitialized] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [rowStates, setRowStates] = useState<Record<number, RowState>>({});
  const [rowForm, setRowForm] = useState<RowState>(emptyRowState);
  const [openedForm, setOpenedForm] = useState<RowState>(emptyRowState);
  const rowOpenedAtRef = useRef<number>(Date.now());
  const [accountId, setAccountId] = useState(formValues.accountId ?? "");
  const [importId, setImportId] = useState<string | undefined>(undefined);
  const draftCreatedAtRef = useRef<number>(Date.now());

  const effectiveFormValues = useMemo(
    () => ({ ...formValues, accountId }),
    [formValues, accountId]
  );

  const rowsToImport = useMemo(
    () => fileRows.slice(formValues.selectedRow as number).map((row) => fileRowOf(processRow(row ?? [], formValues))),
    [fileRows, formValues]
  );
  const identities = useMemo(() => rowIdentities(rowsToImport), [rowsToImport]);
  const fileHash = useMemo(() => fileContentHash(fileRows), [fileRows]);
  const alreadyUploaded = useMemo(
    () => (accountId ? rowsAlreadyUploaded(plenifyService, accountId, identities, importId) : new Set<number>()),
    [accountId, identities, importId]
  );

  const persistWarnedRef = useRef(false);

  // The transactions themselves are in PlenifyService either way; what is lost when the
  // draft can't be written is only the ability to resume. Said once, not on every row.
  function warnNotPersisted() {
    if (persistWarnedRef.current) return;
    persistWarnedRef.current = true;
    setSnackState({
      state: true,
      message:
        "Progress could not be saved in this browser. Saved transactions are kept, but this import cannot be resumed if you leave.",
    });
  }

  function persistProgress(progress: Omit<DraftProgress, "importId">, currentImportId = importId) {
    if (!saveDraftProgress(draftKey, { ...progress, importId: currentImportId })) warnNotPersisted();
  }

  // Load a previously paused review for this exact file, or start a fresh one.
  useEffect(() => {
    const existing = loadDraft(draftKey);
    if (existing) {
      draftCreatedAtRef.current = existing.createdAt;
      setCurrentIndex(Math.min(existing.currentIndex, Math.max(totalRows - 1, 0)));
      setRowStates(existing.rowStates);
      setImportId(importExists(plenifyService, existing.importId) ? existing.importId : undefined);
    } else {
      draftCreatedAtRef.current = Date.now();
      const firstNotUploaded = Array.from({ length: totalRows }, (_, index) => index).find(
        (index) => !alreadyUploaded.has(index)
      );
      setCurrentIndex(firstNotUploaded ?? 0);
      const stored = saveDraft({
        draftKey,
        label: fileSignature.label,
        createdAt: draftCreatedAtRef.current,
        fileName,
        rows: fileRows,
        maxLength,
        formValues,
        currentIndex: firstNotUploaded ?? 0,
        rowStates: {},
      });
      if (!stored) warnNotPersisted();
    }
    setInitialized(true);
    // Only re-run if we're looking at a different file/draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey]);

  // Cheap - pure parsing, safe to recompute on every keystroke (e.g. editing Account).
  const processedRow = useMemo(() => {
    const fileRowIndex = (formValues.selectedRow as number) + currentIndex;
    const row = fileRows[fileRowIndex];
    if (!row) return null;
    return { fileRowIndex, row: processRow(row, effectiveFormValues) };
  }, [fileRows, formValues, effectiveFormValues, currentIndex]);

  const possibleMatches = useMemo(() => {
    const fileRowIndex = (formValues.selectedRow as number) + currentIndex;
    const row = fileRows[fileRowIndex];
    if (!row || !accountId) return [];
    return candidatesForFileRow(plenifyService, accountId, fileRowOf(processRow(row, formValues)), identities[currentIndex]);
  }, [fileRows, formValues, currentIndex, accountId, identities]);

  const createdId = rowStates[currentIndex]?.linked
    ? undefined
    : rowStates[currentIndex]?.transactionId;

  // A row saved earlier in this import would otherwise list its own record as a
  // "possible match" (same amount/date), showing the categories it was saved with.
  const currentItem = useMemo(
    () =>
      processedRow
        ? {
            fileRowIndex: processedRow.fileRowIndex,
            processedRow: processedRow.row,
            transactions: createdId
              ? possibleMatches.filter((t) => t.id !== createdId)
              : possibleMatches,
          }
        : null,
    [processedRow, possibleMatches, createdId]
  );

  // Seed the on-screen form when the current row changes: restore a previous decision,
  // or start empty.
  useEffect(() => {
    if (!initialized || !currentItem) return;
    const existing = rowStates[currentIndex];
    const automaticMatch = alreadyUploaded.has(currentIndex) ? undefined : automaticMatchAmong(currentItem.transactions);
    const opened = existing ?? (automaticMatch ? linkedTo(automaticMatch, true) : emptyRowState);
    setRowForm(opened);
    setOpenedForm(opened);
    rowOpenedAtRef.current = Date.now();
    // Only when a different row opens (or the draft has just loaded). currentItem is
    // rebuilt on every keystroke in the Account field, and re-seeding then would wipe
    // the notes/categories typed on the open row.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialized, currentIndex]);

  function updateRowForm(patch: Partial<RowState>) {
    setRowForm((prev) => ({ ...prev, ...patch }));
  }

  // Records the decision for the open row (save or skip), writes it to PlenifyService and
  // moves on. Returns "all-reviewed" when it was the last row and nothing is pending, so
  // the caller can offer to finish; the import never ends on its own.
  function commitRow(skip: boolean): CommitResult {
    if (!currentItem) return "failed";

    const linkedId = !skip && rowForm.linked ? rowForm.transactionId : undefined;
    let transactionId: string | undefined;

    if (!skip && !Number.isFinite(currentItem.processedRow.amount)) {
      setSnackState({ state: true, message: "This row's amount can't be read; skip it or fix the file" });
      return "failed";
    }

    if (!skip && !isValidDate(currentItem.processedRow.date)) {
      setSnackState({
        state: true,
        message: "This row's date doesn't match the chosen Date format; skip it or go back and change the format",
      });
      return "failed";
    }

    if (!skip && !accountId) {
      setSnackState({ state: true, message: "Choose the Account for this import before saving" });
      return "failed";
    }

    if (!skip && rowForm.split?.length && !isCompleteSplit(rowForm.split, currentItem.processedRow.amount)) {
      setSnackState({ state: true, message: "The parts of this row don't add up to its amount yet" });
      return "failed";
    }

    const isAlreadyUploaded = alreadyUploaded.has(currentIndex);
    if (!skip && isAlreadyUploaded) {
      setSnackState({ state: true, message: "This row was already uploaded into this Account; it isn't saved again" });
      return "failed";
    }

    const rowIdentity = identities[currentIndex];
    let currentImportId = importId;
    if (skip && createdId) removeReimbursementsOf(plenifyService, new Set([createdId]), Date.now());
    const markOfRemoved = skip && createdId ? storedMarkOf(createdId) : undefined;
    const splitOfRemoved = skip && createdId ? storedSplitOf(createdId) : undefined;
    try {
      if (skip) {
        // Only remove what this import created - a linked transaction existed before
        // the import, so skipping just leaves it untouched.
        if (createdId) plenifyService.deleteTransaction(createdId);
        const fileRow = fileRowOf(currentItem.processedRow);
        if (!isAlreadyUploaded && accountId && Number.isFinite(fileRow.amount)) {
          currentImportId = currentImportId ?? startImportOfThisFile();
          skipFileRow(plenifyService, currentImportId, rowIdentity, fileRow);
        }
      } else if (linkedId) {
        currentImportId = currentImportId ?? startImportOfThisFile();
        const previous = rowStates[currentIndex];
        const alreadyJoined = !!previous?.linked && previous.transactionId === linkedId;
        const recordId = recordFileRow(
          plenifyService,
          currentImportId,
          rowIdentity,
          fileRowOf(currentItem.processedRow),
          linkedId
        );
        if (recordId && !alreadyJoined) {
          const automatic = !!rowForm.matchedAutomatically;
          joinRecord(plenifyService, recordId, linkedId, {
            automatic,
            candidates: currentItem.transactions.flatMap((candidate) => (candidate.id ? [candidate.id] : [])),
            secondsToDecide: automatic ? 0 : secondsSince(rowOpenedAtRef.current),
          });
        }
        editTransactionByUser(plenifyService, {
          id: linkedId,
          tags: rowForm.tags,
          notes: rowForm.notes,
          mark: rowForm.mark,
          split: rowForm.split,
        });
        // The row was saved as a new transaction before being linked to an existing
        // one - drop that copy, or the import leaves a duplicate behind.
        if (createdId && createdId !== linkedId) plenifyService.deleteTransaction(createdId);
        transactionId = linkedId;
      } else {
        const payload: Transaction = {
          ...currentItem.processedRow,
          tags: rowForm.tags,
          notes: rowForm.notes,
        };
        const result = createdId
          ? plenifyService.updateTransaction({ ...payload, id: createdId })
          : plenifyService.addTransaction({
              ...payload,
              ...(rowForm.mark ? { mark: rowForm.mark } : {}),
              ...(rowForm.split?.length ? { split: rowForm.split } : {}),
            });
        if (createdId && (rowForm.mark !== undefined || rowForm.split !== undefined)) {
          editTransactionByUser(plenifyService, { id: createdId, mark: rowForm.mark, split: rowForm.split });
        }
        transactionId = createdId ?? Object.keys(result)[0];
        currentImportId = currentImportId ?? startImportOfThisFile();
        recordFileRow(plenifyService, currentImportId, rowIdentity, fileRowOf(currentItem.processedRow), transactionId);
        if (currentItem.transactions.length) markPossibleMatch(plenifyService, transactionId);
        else clearPossibleMatch(plenifyService, transactionId);
        flagPossibleGapOrDuplicate(plenifyService, transactionId);
      }
    } catch (e) {
      console.error(e);
      setSnackState({
        state: true,
        message: `Could not save this transaction: ${errorMessage(e)}`,
      });
      return "failed";
    }

    setImportId(currentImportId);

    const markNotOnATransaction = transactionId ? undefined : (rowForm.mark ?? markOfRemoved);
    const splitNotOnATransaction = transactionId || rowForm.linked ? undefined : (rowForm.split ?? splitOfRemoved);
    if (skip) updateRowForm({ mark: markNotOnATransaction, split: splitNotOnATransaction });

    const nextRowStates = isAlreadyUploaded
      ? rowStates
      : {
          ...rowStates,
          [currentIndex]: {
            ...rowForm,
            mark: markNotOnATransaction,
            split: splitNotOnATransaction,
            skip,
            transactionId,
            linked: !!linkedId,
          },
        };
    setRowStates(nextRowStates);

    let nextIndex = currentIndex + 1;
    while (nextIndex < totalRows && alreadyUploaded.has(nextIndex) && !nextRowStates[nextIndex]) nextIndex++;
    let result: CommitResult = "advanced";
    if (nextIndex >= totalRows) {
      // Last row of the file: go back to whatever was jumped over, if anything.
      const pending = pendingIndexes(nextRowStates, totalRows, alreadyUploaded);
      if (pending.length === 0) {
        nextIndex = currentIndex;
        result = "all-reviewed";
      } else {
        nextIndex = pending[0];
        setSnackState({
          state: true,
          message: `${pending.length} transaction${pending.length === 1 ? "" : "s"} still pending`,
        });
      }
    }

    persistProgress(
      {
        formValues: effectiveFormValues,
        currentIndex: nextIndex,
        rowStates: nextRowStates,
      },
      currentImportId
    );
    setCurrentIndex(nextIndex);
    return result;
  }

  function startImportOfThisFile() {
    return startImport(plenifyService, {
      accountId,
      fileName,
      fileHash,
      rows: rowsToImport,
      alreadySeenCount: alreadyUploaded.size,
    });
  }

  function saveAndNext() {
    return commitRow(false);
  }

  function skipAndNext() {
    return commitRow(true);
  }

  function goPrevious() {
    if (currentIndex > 0) setCurrentIndex(currentIndex - 1);
  }

  // Stable identity so ReviewQueueSidebar (memoized) doesn't re-render on every
  // keystroke elsewhere in the review (e.g. editing the Account field).
  const jumpToRow = useCallback(
    (index: number) => {
      if (index >= 0 && index < totalRows) setCurrentIndex(index);
    },
    [totalRows]
  );

  // Every row parsed once per column mapping, for the sidebar list - only processRow
  // (pure parsing, no I/O). Deliberately does NOT call candidatesForFileRow here: scanning every
  // Transaction per row is what made the old all-rows-at-once review freeze the tab, and it
  // stays scoped to only the single currently-open row (see currentItem above).
  // Uses formValues (stable), NOT effectiveFormValues (re-identified on every keystroke
  // in the Account field) - RowSummary never shows the account, so re-parsing all rows
  // on every character typed would just be wasted work that froze the page.
  const parsedRows = useMemo(() => {
    const selectedRow = formValues.selectedRow as number;
    const parsed: Omit<RowSummary, "tags">[] = [];
    for (let fileRowIndex = selectedRow; fileRowIndex < fileRows.length; fileRowIndex++) {
      const row = fileRows[fileRowIndex];
      if (!row) continue;
      const processed = processRow(row, formValues);
      parsed.push({
        index: fileRowIndex - selectedRow,
        description: processed.description,
        amount: processed.amount,
        transactionType: processed.transactionType,
        date: processed.date,
      });
    }
    return parsed;
  }, [fileRows, formValues]);

  // The categories come from the decisions, which change on every save - merged here so
  // a save doesn't re-parse the whole file.
  const rowSummaries: RowSummary[] = useMemo(() => {
    const storedParts = partsByTransaction(plenifyService);
    return parsedRows.map((row) => {
      const state = rowStates[row.index];
      const parts = state?.split ?? storedParts[state?.transactionId ?? ""];
      return { ...row, tags: categoriesShownOf({ split: parts, tags: state?.tags ?? [] }) };
    });
  }, [parsedRows, rowStates]);

  // Declares the statement done: the draft (and the raw rows it holds) is removed.
  // Everything saved so far is already in PlenifyService.
  function finishImport() {
    if (importId) discardImportIfEmpty(plenifyService, importId);
    clearDraft(draftKey);
    router.push("/overview");
  }

  // Leaves the review with the draft intact, to be resumed from the upload page.
  function leaveForLater() {
    router.push("/overview");
  }

  // Throws the draft away. Optionally also removes the transactions this import
  // created; linked ones existed before the import and are never deleted.
  function discardImport(removeCreated: boolean) {
    if (removeCreated) {
      try {
        if (importId) discardRecordedImport(plenifyService, importId);
        Object.values(rowStates).forEach((state) => {
          if (state.transactionId && !state.linked) {
            plenifyService.deleteTransaction(state.transactionId);
          }
        });
      } catch (e) {
        console.error(e);
        setSnackState({
          state: true,
          message: `Could not remove the imported transactions: ${errorMessage(e)}`,
        });
        return;
      }
    }
    clearDraft(draftKey);
    router.push("/overview");
  }

  function chooseAccount(chosenAccountId: string) {
    if (chosenAccountId === accountId) return;

    let updatedCount = 0;
    try {
      const linkedIds = Object.values(rowStates).flatMap(({ linked, transactionId }) =>
        linked && transactionId ? [transactionId] : []
      );
      updatedCount += moveTransactionsToAccount(plenifyService, linkedIds, chosenAccountId);
      Object.values(rowStates).forEach((state) => {
        if (!state.transactionId || state.linked) return;
        if (plenifyService.moveTransactionToAccount(state.transactionId, chosenAccountId)) {
          updatedCount += 1;
        }
      });
      if (importId) {
        const alreadySeen = [...rowsAlreadyUploaded(plenifyService, chosenAccountId, identities, importId)];
        const notDecidedHere = alreadySeen.filter((index) => !rowStates[index]);
        moveImportToAccount(plenifyService, importId, chosenAccountId, notDecidedHere.length);
      }
    } catch (e) {
      console.error(e);
      setSnackState({
        state: true,
        message: `Could not move saved transactions to that Account: ${errorMessage(e)}`,
      });
      return;
    }
    setAccountId(chosenAccountId);

    persistProgress({ formValues: { ...formValues, accountId: chosenAccountId }, currentIndex, rowStates });

    if (updatedCount > 0) {
      setSnackState({
        state: true,
        message: `Moved ${updatedCount} already-saved transaction${updatedCount === 1 ? "" : "s"} to the chosen Account`,
      });
    }
  }

  const reviewedCount = totalRows - pendingIndexes(rowStates, totalRows, alreadyUploaded).length;
  const nothingNew = totalRows > 0 && alreadyUploaded.size === totalRows;
  const createdCount = Object.values(rowStates).filter(
    (state) => state.transactionId && !state.linked
  ).length;

  // Whether the open row has edits that Save & Next has not written yet.
  const baseline = rowStates[currentIndex] ?? openedForm;
  const openedTransactionId = rowStates[currentIndex]?.transactionId ?? rowForm.transactionId;
  const mark = rowForm.mark ?? storedMarkOf(openedTransactionId);
  const split = rowForm.split ?? storedSplitOf(openedTransactionId);
  const isDirty =
    JSON.stringify(split) !== JSON.stringify(baseline.split ?? storedSplitOf(openedTransactionId)) ||
    mark !== (baseline.mark ?? storedMarkOf(openedTransactionId)) ||
    rowForm.notes !== baseline.notes ||
    rowForm.tags.join("|") !== baseline.tags.join("|") ||
    !!rowForm.linked !== !!baseline.linked ||
    (!!rowForm.linked && rowForm.transactionId !== baseline.transactionId);

  function closeSnack() {
    setSnackState({ state: false, message: "" });
  }

  return {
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
  };
}
