import { useSelector } from "@xstate/react";
import { useCallback, useSyncExternalStore } from "react";
import { createActor, SnapshotFrom } from "xstate";
import { usePlenifyContext } from "../context";
import {
  Transaction,
  TransactionType,
  UtilsType,
  TransactionChanges,
} from "../models/transaction";
import { Categories } from "../models/categories";
import { ActiveDateEvent, DEFAULT_CONTEXT, machine } from "../machines";
import type { ChosenBankAccounts, ReenabledBankSource } from "../bank/lib/syncBanks";

type PlenifySnapshot = SnapshotFrom<typeof machine>;

const SERVER_RENDERED_SNAPSHOT: PlenifySnapshot = createActor(machine, { input: DEFAULT_CONTEXT }).getSnapshot();

const subscribeToNothing = () => () => {};

const useHydrated = () =>
  useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false
  );

const useSelectorMatchingServer = <T>(
  actor: ReturnType<typeof usePlenifyContext>,
  selector: (state: PlenifySnapshot) => T
) => {
  const hydrated = useHydrated();
  const selected = useSelector(actor, selector);
  return hydrated ? selected : selector(SERVER_RENDERED_SNAPSHOT);
};

export const usePlenifyState = () => {
  const actor = usePlenifyContext();

  const activeFromDate = useSelectorMatchingServer(actor, (state) =>
    state.matches({ app: "loaded" }) ? (state.context.activeFromDate as string) : ""
  );

  const activeToDate = useSelectorMatchingServer(actor, (state) =>
    state.matches({ app: "loaded" }) ? (state.context.activeToDate as string) : ""
  );

  const transactions = useSelectorMatchingServer(actor, (state) =>
    state.matches({ app: "loaded" }) && state.context.transactions
      ? state.context.transactions
      : {
          [TransactionType.INCOME]: [] as Transaction[],
          [TransactionType.EXPENSE]: [] as Transaction[],
          [UtilsType.ALL]: [] as Transaction[],
        }
  );

  const categories = useSelectorMatchingServer(actor, (state) =>
    state.matches({ app: "loaded" }) || state.matches({ app: { transaction: "loaded" } }) || state.matches({ app: { transaction: { delete: "confirm" } } })
      ? (state.context.categories ?? ({} as Categories))
      : ({} as Categories)
  );

  const idle = useSelectorMatchingServer(actor, (state) => {
    return state.matches({ app: "loaded" }) ? true : false;
  });

  const loading = useSelectorMatchingServer(actor, (state) => {
    return !state.matches({ app: "loaded" }) && !state.matches({ app: { transaction: "loaded" } }) && !state.matches({ app: { transaction: { delete: "confirm" } } }) ? true : false;
  });

  const currentTransaction = useSelectorMatchingServer(actor, (state) => {
    return state.matches({ app: { transaction: "loaded" } }) || state.matches({ app: { transaction: { delete: "confirm" } } })
      ? (state.context.currentTransaction as Transaction)
      : undefined;
  });

  const failedOperation = useSelectorMatchingServer(actor, (state) => state.context.failedOperation);

  const deleteConfirmation = useSelectorMatchingServer(actor, (state) => {
    return state.matches({ app: { transaction: { delete: "confirm" } } })
  });


  const storeReady = useSelectorMatchingServer(
    actor,
    (state) => !state.matches({ app: "initializing" }) && !state.matches({ app: "setupFailed" })
  );

  const bankSyncing = useSelectorMatchingServer(actor, (state) => state.matches({ bankSync: "syncing" }));
  const bankSync = useSelectorMatchingServer(actor, (state) => state.context.bankSync);

  const syncBanks = useCallback(() => {
    actor.send({ type: "SYNC_BANKS" });
  }, [actor]);

  const bankAccountsChosen = useCallback(
    (chosen: ChosenBankAccounts) => {
      actor.send({ type: "BANK_ACCOUNTS_CHOSEN", ...chosen });
    },
    [actor]
  );

  const bankSourceReenabled = useCallback(
    (reenabled: ReenabledBankSource) => {
      actor.send({ type: "BANK_SOURCE_REENABLED", ...reenabled });
    },
    [actor]
  );

  const bankConnectionRemoved = useCallback(
    (connectionId: string) => {
      actor.send({ type: "BANK_CONNECTION_REMOVED", connectionId });
    },
    [actor]
  );

  const selectTransaction = useCallback(
    (transactionId: string) => {
      actor.send({
        type: "GET_TRANSACTION",
        transactionId: transactionId,
      });
    },
    [actor]
  );

  const deleteTransaction = useCallback(
    () => {
      actor.send({
        type: "DELETE_TRANSACTION",
      });
    },
    [actor]
  );

  const confirmDelete = useCallback(
    (transactionId: string) => {
      actor.send({
        type: "CONFIRM_DELETE",
        transactionId: transactionId,
      });
    },
    [actor]
  );

  const cancelDelete = useCallback(
    () => {
      actor.send({
        type: "CANCEL_DELETE"
      });
    },
    [actor]
  );

  const addTransaction = useCallback(
    (transaction: Transaction) => {
      actor.send({
        type: "ADD_TRANSACTION",
        transaction,
      });
    },
    [actor]
  );

  const updateTransaction = useCallback(
    (changes: TransactionChanges) => {
      actor.send({
        type: "UPDATE_TRANSACTION",
        changes,
      });
    },
    [actor]
  );

  const dismissFailure = useCallback(() => {
    actor.send({ type: "DISMISS_FAILURE" });
  }, [actor]);

  const exitTransaction = useCallback(() => {
    actor.send({
      type: "EXIT_TRANSACTION",
    });
  }, [actor]);

  const reset = useCallback(() => {
    actor.send({
      type: "RESET",
    });
  }, [actor]);

    const resetCategories = useCallback(() => {
    actor.send({
      type: "RESET_CATEGORIES",
    });
  }, [actor]);
  

  const setActiveDate = useCallback(
    (activeDate: string) => {
      actor.send({
        type: "SET_ACTIVE_DATE",
        activeDate: activeDate,
      } as ActiveDateEvent);
    },
    [actor]
  );

  return {
    idle,
    storeReady,
    loading,
    transactions,
    activeFromDate,
    activeToDate,
    categories,
    currentTransaction,
    failedOperation,
    dismissFailure,
    deleteConfirmation,
    confirmDelete,
    cancelDelete,
    deleteTransaction,
    selectTransaction,
    addTransaction,
    updateTransaction,
    exitTransaction,
    reset,
    resetCategories,
    setActiveDate,
    bankSyncing,
    bankSync,
    syncBanks,
    bankAccountsChosen,
    bankSourceReenabled,
    bankConnectionRemoved,
  };
};
