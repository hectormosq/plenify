"use client";

import { usePlenifyState } from "@app/hooks/usePlenifyState";
import {
  canBeSplit,
  isCompleteSplit,
  isValidDate,
  MarkChoice,
  NO_MARK,
  SplitPart,
  Transaction,
  TransactionChanges,
  TransactionDefaultForm,
  TransactionType,
} from "../../../models/transaction";
import StyledDate from "@app/components/date/StyledDate";
import CategorySelector from "@app/components/categories/CategorySelector";
import Loader from "@app/components/loader";
import classes from "./page.module.scss";
import InputNumber from "@app/components/inputs/InputNumber";
import DeleteIcon from "@mui/icons-material/Delete";
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  TextField,
} from "@mui/material";
import { useForm, useWatch, Controller, SubmitHandler } from "react-hook-form";
import { currency, DEFAULT_CURRENCY } from "@app/models/currencies";
import { useEffect, useMemo, useRef, useState } from "react";
import AccountSelect from "@app/components/accounts/AccountSelect";
import { useAccountTarget } from "@app/hooks/useAccountTarget";
import { useAccountSetupGate } from "@app/hooks/useAccountSetupGate";
import { ErrorMessage } from "@hookform/error-message";
import TransactionTypeSelector from "@app/components/buttons/TransactionTypeSelector";
import TransactionMarkSelector from "@app/components/buttons/TransactionMarkSelector";
import {
  HELD_BY_A_REIMBURSEMENT,
  MARK_FIELD_NAME,
  MARKED_HAS_NO_SPLIT,
  SPLIT_HAS_NO_MARK,
} from "@app/components/transactions/markText";
import SplitEditor, { newSplit } from "@app/components/transactions/SplitEditor";
import { plenifyService } from "@app/services";
import { isAmountAndTypeFixed } from "@app/services/userEdits";
import { followedTransactionOf, mirrorLostBy, mirrorOf } from "@app/services/linkedTransactions";
import { lockedPartsOf } from "@app/services/reimbursements";
import MirrorDialog, { mirrorOrigin } from "@app/components/transactions/MirrorDialog";
import TransactionLink from "@app/components/transactions/TransactionLink";
import Notice from "@app/components/Notice/Notice";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useRouter } from "next/navigation";

type SubmittedValues = Omit<Transaction, "mark" | "split"> & { mark: MarkChoice; split: SplitPart[] };

export default function AdminPage() {
  const router = useRouter();
  const {
    addTransaction,
    updateTransaction,
    deleteConfirmation,
    deleteTransaction,
    selectTransaction,
    exitTransaction,
    confirmDelete,
    cancelDelete,
    categories,
    idle,
    loading,
    currentTransaction,
    failedOperation,
  } = usePlenifyState();

  const { id } = useParams() as { id: string[] };
  const transactionId = id?.[0] || null;
  const accountsSetUp = useAccountSetupGate();
  const {
    target: accountTarget,
    setTarget: setAccountTarget,
    accounts,
    currency: accountCurrency,
    resolveAccountId,
  } = useAccountTarget(accountsSetUp, DEFAULT_CURRENCY, currentTransaction?.accountId);
  const [accountError, setAccountError] = useState("");
  const saved = useRef(false);

  const defaultTransaction = useMemo<
    Omit<TransactionDefaultForm, "mark" | "split"> & { mark: MarkChoice; split: SplitPart[] }
  >(
    () => ({
      transactionType: TransactionType.EXPENSE,
      date: new Date(),
      description: "",
      currency: DEFAULT_CURRENCY as currency,
      amount: null,
      tags: [],
      mark: NO_MARK,
      split: [],
    }),
    []
  );

  const { control, handleSubmit, reset, formState } = useForm({
    defaultValues: defaultTransaction,
  });
  const [amount, split, mark] = useWatch({ control, name: ["amount", "split", "mark"] });
  const isSplit = split.length > 0;
  const incompleteSplit = isSplit && !isCompleteSplit(split, amount || 0);
  const amountAndTypeFixed = !!currentTransaction?.id && isAmountAndTypeFixed(plenifyService, currentTransaction.id);
  const followedId = transactionId ? followedTransactionOf(plenifyService, transactionId) : undefined;
  const mirrorId = transactionId ? mirrorOf(plenifyService, transactionId) : undefined;
  const lockedParts = transactionId ? lockedPartsOf(plenifyService, transactionId) : new Set<string>();
  const heldWhole = lockedParts.has("");
  const reimbursed = lockedParts.size > 0;
  const [changesAsked, setChangesAsked] = useState<{ changes: TransactionChanges; mirrorId: string }>();

  useEffect(() => {
    return () => {
      exitTransaction();
    };
  }, [exitTransaction]);

  useEffect(() => {
    if (idle) {
      selectTransaction(transactionId ?? "");
    }
  }, [transactionId, selectTransaction, idle]);

  const saveFailed = failedOperation === "addTransaction" || failedOperation === "updateTransaction";

  useEffect(() => {
    if (!formState.isSubmitSuccessful || !saved.current || loading) return;
    saved.current = false;
    if (!saveFailed) reset(defaultTransaction);
  }, [formState.isSubmitSuccessful, loading, saveFailed, reset, defaultTransaction]);

  const failureMessage =
    failedOperation === "updateTransaction"
      ? currentTransaction
        ? "Your changes couldn't be saved. Try again."
        : "This Transaction no longer exists, so your changes weren't saved."
      : failedOperation === "addTransaction"
        ? "The Transaction wasn't saved. Check it and try again."
        : failedOperation === "getTransaction"
          ? "Couldn't open this Transaction."
          : undefined;

  useEffect(() => {
    reset(
      currentTransaction && currentTransaction.id
        ? {
            transactionType: currentTransaction.transactionType,
            date: currentTransaction.date,
            description: currentTransaction.description,
            amount: currentTransaction.amount,
            tags: currentTransaction.tags,
            mark: currentTransaction.mark ?? NO_MARK,
            split: currentTransaction.split ?? [],
          }
        : defaultTransaction
    );
  }, [reset, currentTransaction, defaultTransaction]);

  const REQUIRED_FIELD_ERROR = "Field is Required";

  const save = (changes: TransactionChanges, deletingMirror = false) => {
    saved.current = true;
    setChangesAsked(undefined);
    if (deletingMirror) updateTransaction(changes, true);
    else updateTransaction(changes);
  };

  const onSubmit: SubmitHandler<SubmittedValues> = (data) => {
    const accountId = resolveAccountId();
    setAccountError(accountId ? "" : accountTarget?.action === "create" ? "Name the new Account" : "Choose an Account");
    if (!accountId) return;
    if (transactionId) {
      const changes = {
        id: transactionId,
        accountId,
        transactionType: data.transactionType,
        date: data.date,
        description: data.description,
        amount: data.amount,
        tags: data.tags,
        mark: data.mark,
        split: data.split,
      };
      const lostMirrorId = mirrorLostBy(plenifyService, changes);
      if (lostMirrorId) setChangesAsked({ changes, mirrorId: lostMirrorId });
      else save(changes);
    } else {
      saved.current = true;
      addTransaction({
        accountId,
        transactionType: data.transactionType,
        date: data.date,
        description: data.description,
        amount: data.amount,
        tags: data.tags,
        ...(data.mark ? { mark: data.mark } : {}),
        ...(data.split.length ? { split: data.split } : {}),
      });
    }
  };

  const confirmDeletion = (withMirror = false) => {
    confirmDelete(transactionId!, withMirror);
    exitTransaction();
    router.push("/overview");
  };
  const handleCancel = () => {
    cancelDelete()
  };

  const onDelete = () => {
    if (transactionId) {
      deleteTransaction();
    }
  };

  const generateFake = () => {
    if (accountTarget?.action !== "addTo") return;
    const categoryIds = Object.keys(categories);
    const randomIndex = Math.floor(Math.random() * categoryIds.length);
    const tags = [categoryIds[randomIndex]];

    if (Math.random() > 0.5 && categoryIds.length > 1) {
      let secondRandomIndex;
      do {
        secondRandomIndex = Math.floor(Math.random() * categoryIds.length);
      } while (secondRandomIndex === randomIndex);
      tags.push(categoryIds[secondRandomIndex]);
    }
    const date = new Date();
    const fakeTransaction: Transaction = {
      transactionType:
        Math.random() > 0.5 ? TransactionType.EXPENSE : TransactionType.INCOME,
      date: date,
      accountId: accountTarget.accountId,
      description: "Fake Transaction " + date.toISOString(),
      amount: Math.floor(Math.random() * 501),
      tags: tags,
    };
    addTransaction(fakeTransaction);
  };

  return (
    <>
      {failureMessage && !loading && (
        <Notice tone="error" className={classes.failure}>
          {failureMessage}
          {failedOperation !== "addTransaction" && (
            <>
              {" "}
              <Link href="/transaction-list">Back to the list</Link>
            </>
          )}
        </Notice>
      )}
      {loading || !accountsSetUp ? (
        <Loader />
      ) : !transactionId || currentTransaction ? (
        <div className={classes.pageContainer}>
          <div className={classes.contentContainer}>
            <div className={classes.pageHeader}>
              <h1>
                {transactionId ? "Edit Transaction" : "Add New Transaction"}
              </h1>
              {transactionId ? (
                <Button
                  variant="outlined"
                  color="error"
                  startIcon={<DeleteIcon />}
                  onClick={onDelete}
                >
                  Delete
                </Button>
              ) : null}
            </div>
            {followedId ? (
              <p className={classes.follows}>
                Plenify created this Transaction as the other side of{" "}
                <TransactionLink
                  id={followedId}
                  description={plenifyService.getTransaction(followedId)?.description ?? ""}
                />
                . It follows that one&apos;s date and amount, so it can&apos;t be edited on its own.
              </p>
            ) : (
              <form
                className={classes.form}
                onSubmit={handleSubmit((data) => {
                  onSubmit(data as SubmittedValues);
                })}
              >
                <div className={classes.row}>
                  <div className={classes.form__item}>
                    <label htmlFor="account">Account</label>
                    {accountTarget && (
                      <AccountSelect
                        id="account"
                        value={accountTarget}
                        onChange={(target) => {
                          setAccountTarget(target);
                          setAccountError("");
                        }}
                        accounts={accounts}
                        newAccountCurrency={transactionId ? undefined : DEFAULT_CURRENCY}
                        error={accountTarget.action === "create" ? accountError : ""}
                      />
                    )}
                    {accountError && accountTarget?.action !== "create" && (
                      <div className="form__error">{accountError}</div>
                    )}
                  </div>
                  <div className={classes.form__item}>
                    <label htmlFor="amount">Amount</label>
                    <Controller
                      name="amount"
                      control={control}
                      rules={{
                        required: REQUIRED_FIELD_ERROR,
                        min: { value: 0.01, message: "Must be greater than 0" },
                      }}
                      render={({ field }) => (
                        <InputNumber
                          className={classes.form__item}
                          {...field}
                          disabled={amountAndTypeFixed || heldWhole}
                          prefix={accountCurrency}
                          onChange={(values) => {
                            field.onChange(values.floatValue);
                          }}
                        />
                      )}
                    />
                    <ErrorMessage
                      errors={formState.errors}
                      name="amount"
                      render={(error) => (
                        <div className="form__error">{error.message}</div>
                      )}
                    />
                  </div>
                  <div className={classes.form__item}>
                    <label>Date</label>
                    <Controller
                      name="date"
                      control={control}
                      rules={{
                        required: REQUIRED_FIELD_ERROR,
                        validate: (date) => isValidDate(new Date(date)) || "Choose a valid date",
                      }}
                      render={({ field }) => <StyledDate {...field} />}
                    />
                    <ErrorMessage
                      errors={formState.errors}
                      name="date"
                      render={(error) => (
                        <div className="form__error">{error.message}</div>
                      )}
                    />
                  </div>
                </div>
                <div className={classes.row}>
                  <div className={classes.form__item}>
                    <label htmlFor="concept">Description</label>
                    <Controller
                      name="description"
                      control={control}
                      rules={{ required: REQUIRED_FIELD_ERROR }}
                      render={({ field }) => (
                        <TextField
                          className={classes.form__item}
                          {...field}
                          onChange={(e) => {
                            field.onChange(e.target.value);
                          }}
                        />
                      )}
                    />
                    <ErrorMessage
                      errors={formState.errors}
                      name="description"
                      render={(error) => (
                        <div className="form__error">{error.message}</div>
                      )}
                    />
                  </div>
                </div>
                <div className={`${classes.row}`}>
                  {!isSplit && (
                    <div className={classes.form__item}>
                      <label htmlFor="tags">Categories</label>
                      <Controller
                        name="tags"
                        control={control}
                        rules={{ validate: (tags, values) => values.split.length > 0 || tags.length > 0 || REQUIRED_FIELD_ERROR }}
                        render={({ field }) => <CategorySelector {...field} />}
                      />
                      <ErrorMessage
                        errors={formState.errors}
                        name="tags"
                        render={(error) => (
                          <div className="form__error">{error.message}</div>
                        )}
                      />
                    </div>
                  )}
                  <div className={classes.form__item}>
                    <label htmlFor="transactionType">Transaction</label>
                    <Controller
                      name="transactionType"
                      control={control}
                      rules={{ required: REQUIRED_FIELD_ERROR }}
                      render={({ field }) => (
                        <TransactionTypeSelector {...field} disabled={amountAndTypeFixed || reimbursed} />
                      )}
                    />
                    <ErrorMessage
                      errors={formState.errors}
                      name="transactionType"
                      render={(error) => (
                        <div className="form__error">{error.message}</div>
                      )}
                    />
                  </div>
                </div>
                {amountAndTypeFixed && (
                  <div className={classes.hint}>
                    The amount and type come from the bank or file record. Split the Transaction to say what they were for.
                  </div>
                )}
                {reimbursed && <div className={classes.hint}>{HELD_BY_A_REIMBURSEMENT}</div>}
                <Controller
                  name="split"
                  control={control}
                  render={({ field }) =>
                    field.value.length ? (
                      <div className={classes.split}>
                        <label>Split</label>
                        <SplitEditor
                          total={amount || 0}
                          currency={accountCurrency}
                          parts={field.value}
                          onChange={field.onChange}
                          onUndo={() => field.onChange([])}
                          lockedParts={lockedParts}
                        />
                      </div>
                    ) : (
                      <div className={classes.split}>
                        <Button
                          className={classes.splitButton}
                          variant="outlined"
                          disabled={heldWhole || !canBeSplit({ amount: Number(amount), mark })}
                          onClick={() => field.onChange(newSplit())}
                        >
                          Split
                        </Button>
                        {!!mark && !heldWhole && <div className={classes.hint}>{MARKED_HAS_NO_SPLIT}</div>}
                      </div>
                    )
                  }
                />
                <div className={classes.row}>
                  <div className={classes.form__item}>
                    <label>{MARK_FIELD_NAME}</label>
                    <Controller
                      name="mark"
                      control={control}
                      render={({ field }) => (
                        <TransactionMarkSelector
                          value={field.value}
                          onChange={field.onChange}
                          disabled={isSplit || heldWhole}
                        />
                      )}
                    />
                    {isSplit && <div className={classes.hint}>{SPLIT_HAS_NO_MARK}</div>}
                  </div>
                </div>
                <div className={classes.actions}>
                  <Button className={classes.submit} type="submit" variant="contained" disabled={incompleteSplit}>
                    Submit
                  </Button>
                </div>
                <Button
                  onClick={generateFake}
                  disabled={accountTarget?.action !== "addTo"}
                  color="secondary"
                  className={classes.generateFake}
                >
                  Generate Fake
                </Button>
              </form>
            )}
          </div>

          {changesAsked && (
            <MirrorDialog
              mirrorId={changesAsked.mirrorId}
              onKeep={() => save(changesAsked.changes)}
              onDelete={() => save(changesAsked.changes, true)}
              onCancel={() => setChangesAsked(undefined)}
            />
          )}

          <Dialog
            open={deleteConfirmation}
            onClose={handleCancel}
            aria-labelledby="alert-dialog-title"
            aria-describedby="alert-dialog-description"
          >
            <DialogTitle id="alert-dialog-title">
              {"Delete Transaction?"}
            </DialogTitle>
            <DialogContent>
              <DialogContentText id="alert-dialog-description">
                {mirrorId ? `${mirrorOrigin(mirrorId)} Delete it too?` : "Do you want t delete the transaction ?."}
                {reimbursed && " Its reimbursement is undone first, so the other side counts again."}
              </DialogContentText>
            </DialogContent>
            <DialogActions>
              
              <Button onClick={handleCancel} autoFocus>
                Cancel
              </Button>
              {mirrorId ? (
                <>
                  <Button onClick={() => confirmDeletion()}>Delete only this one</Button>
                  <Button color="error" variant="contained" onClick={() => confirmDeletion(true)}>
                    Delete both
                  </Button>
                </>
              ) : (
                <Button onClick={() => confirmDeletion()}>Confirm</Button>
              )}
            </DialogActions>
          </Dialog>
        </div>
      ) : (
        !failureMessage && <div>Transaction not Found</div>
      )}
    </>
  );
}
