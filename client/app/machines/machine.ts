import { assign, fromPromise, raise, setup } from "xstate";
import {
  ControllerContext,
  ControllerEvent,
  isActiveDateEvent,
  SelectTransactionEvent,
  AddTransactionEvent,
  UpdateTransactionEvent,
  WithActiveDateRange,
} from "./types";
import { DEFAULT_CONTEXT } from "./defaults";
import { plenifyService } from "../services";
import {
  Transaction,
  TransactionByType,
  TransactionType,
  UtilsType,
  TransactionChanges,
} from "../models/transaction";
import dayjs from "dayjs";
import { BankSyncSummary, removeBankConnection, syncBanks } from "../bank/lib/syncBanks";
import { isBankSyncStale, lastBankSync } from "../bank/lib/lastBankSync";
import { applyAccountChoices, reenableSource } from "../services/bankIngest";
import { reassignKnownLegacyAccounts } from "../services/legacyAccounts";
import { addManualTransaction, recordLegacyTransactions } from "../services/sourceRecords";

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : "Sync failed");

export const machine = setup({
  types: {
    context: {} as ControllerContext,
    events: {} as ControllerEvent,
    input: DEFAULT_CONTEXT,
  },
  actors: {
    setup: fromPromise(async () => {
      await plenifyService.setup();
      reassignKnownLegacyAccounts(plenifyService);
      recordLegacyTransactions(plenifyService);
    }),
    reset: fromPromise(async () => {
      return plenifyService.reset();
    }),
    resetCategories: fromPromise(async () => {
      return plenifyService.resetCategories();
    }),
    setActiveDates: fromPromise(
      async ({ input }: { input: ControllerContext }) => {
        return {
          activeFromDate: input.activeFromDate,
          activeToDate: input.activeToDate,
        };
      }
    ),
    getCategories: fromPromise(async () => {
      return plenifyService.getCategories();
    }),
    getTransaction: fromPromise(
      async ({ input }: { input: { transactionId: string } }) => {
        return plenifyService.getTransaction(input.transactionId);
      }
    ),
    getTransactions: fromPromise(
      async ({ input }: { input: { fromDate: string; toDate: string } }) => {
        return plenifyService.getTransactionsByRangeDate(
          input.fromDate,
          input.toDate
        );
      }
    ),
    addTransaction: fromPromise(
      async ({
        input: { transaction },
      }: {
        input: { transaction: Transaction };
      }) => {
        return addManualTransaction(plenifyService, transaction);
      }
    ),
    updateTransaction: fromPromise(
      async ({
        input: { changes },
      }: {
        input: { changes: TransactionChanges };
      }) => {
        return plenifyService.updateTransaction(changes);
      }
    ),
    syncBanks: fromPromise(async () => syncBanks(plenifyService)),
    removeBankConnection: fromPromise(async ({ input: { connectionId } }: { input: { connectionId: string } }) =>
      removeBankConnection(plenifyService, connectionId)
    ),
    deleteTransaction: fromPromise(
      async ({
        input: { transactionId },
      }: {
        input: { transactionId: string };
      }) => {
        return plenifyService.deleteTransaction(transactionId);
      }
    ),
  },
  guards: {
    bankSyncRequestedAgain: ({ context }) => !!context.bankSyncAgain,
  },
  actions: {
    applyAccountChoices: ({ event }) => {
      if (event.type === "BANK_ACCOUNTS_CHOSEN") {
        applyAccountChoices(plenifyService, event.connection, event.choices);
      }
    },
    reenableSource: ({ event }) => {
      if (event.type === "BANK_SOURCE_REENABLED") {
        reenableSource(plenifyService, event.sourceId, event.choice);
      }
    },
    recordUpdateFailure: assign({ updateFailed: true }),
    forgetUpdateFailure: assign({ updateFailed: false }),
    reportError: ({ event }) => console.error((event as unknown as { error: unknown }).error),
    recordBankDataChange: assign({
      bankDataVersion: ({ context }) => (context.bankDataVersion ?? 0) + 1,
    }),
    restoreLastBankSync: assign({
      bankSync: ({ context }) => context.bankSync ?? lastBankSync.read(),
    }),
    recordBankSync: assign({
      bankSync: ({ event }) => (event as unknown as { output: BankSyncSummary }).output,
      bankDataVersion: ({ context }) => (context.bankDataVersion ?? 0) + 1,
    }),
    recordBankSyncFailure: assign({
      bankSync: ({ event }) => ({
        syncedAt: Date.now(),
        created: 0,
        notices: [],
        failure: errorMessage((event as unknown as { error: unknown }).error),
      }),
      bankDataVersion: ({ context }) => (context.bankDataVersion ?? 0) + 1,
    }),
  },
}).createMachine({
  id: "plenify",
  context: ({ input }) => ({
    ...input,
  }),
  type: "parallel",
  states: {
    app: {
      initial: "initializing",
      on: {
        ADD_TRANSACTION: ".transaction.add",
        DELETE_TRANSACTION: ".transaction.delete",
        GET_TRANSACTION: ".transaction.get",
        UPDATE_TRANSACTION: ".transaction.update",
        RESET: ".reset",
        RESET_CATEGORIES: ".resetCategories",
        SET_ACTIVE_DATE: ".initialized.transactions",
        EXIT_TRANSACTION: { actions: "forgetUpdateFailure" },
      },
      states: {
        initializing: {
          invoke: {
            src: "setup",
            onDone: {
              target: "initialized",
              actions: raise({ type: "STORE_READY" }),
            },
          },
        },

        initialized: {
          type: "parallel",
          states: {
            transactions: {
              type: "parallel",
              states: {
                list: {
                  initial: "activeDates",
                  states: {
                    activeDates: {
                      invoke: {
                        src: "setActiveDates",
                        input: ({
                          event,
                        }): { activeFromDate: string; activeToDate: string } => {
                          if (isActiveDateEvent(event)) {
                            return {
                              activeFromDate: dayjs(event.activeDate)
                                .startOf("month")
                                .toISOString(),
                              activeToDate: dayjs(event.activeDate)
                                .endOf("month")
                                .toISOString(),
                            };
                          }
                          return {
                            activeFromDate: dayjs().startOf("month").toISOString(),
                            activeToDate: dayjs().endOf("month").toISOString(),
                          };
                        },
                        onDone: {
                          actions: assign({
                            activeFromDate: ({ event }) => {
                              return event.output.activeFromDate;
                            },
                            activeToDate: ({ event }) => {
                              return event.output.activeToDate;
                            },
                          }),
                          target: "loading",
                        },
                      },
                    },
                    loading: {
                      invoke: {
                        src: "getTransactions",
                        input: ({ context }) => {
                          return {
                            fromDate: (context as WithActiveDateRange)
                              .activeFromDate,
                            toDate: (context as WithActiveDateRange).activeToDate,
                          };
                        },
                        onDone: {
                          target: "loaded",
                          actions: assign({
                            transactions: ({ event }) => {
                              return "output" in event
                                ? (event.output as TransactionByType)
                                : ({
                                    [TransactionType.EXPENSE]: [] as Transaction[],
                                    [TransactionType.INCOME]: [] as Transaction[],
                                    [UtilsType.ALL]: [] as Transaction[],
                                  } as TransactionByType);
                            },
                          }),
                        },
                        onError: "loaded",
                      },
                    },

                    loaded: {
                      type: "final",
                    },
                  },
                },
              },
            },

            categories: {
              initial: "loading",
              states: {
                loading: {
                  invoke: {
                    src: "getCategories",
                    onDone: {
                      target: "loaded",
                      actions: assign({
                        categories: ({ event }) => {
                          return "output" in event ? event.output : {};
                        },
                      }),
                    },
                  },
                },
                loaded: {
                  type: "final",
                },
              },
            },
          },
          onDone: {
            target: "#plenify.app.loaded",
          },
        },

        transaction: {
          initial: "get",
          states: {
            loaded: {
              on: {
                EXIT_TRANSACTION: {
                  actions: [
                    "forgetUpdateFailure",
                    assign({
                      currentTransaction: () => undefined,
                    }),
                  ],
                  target: "#plenify.app.loaded",
                },
              },
            },
            get: {
              initial: "loading",
              states: {
                loading: {
                  invoke: {
                    src: "getTransaction",
                    input: ({ event }) => {
                      const { transactionId } = event as SelectTransactionEvent;
                      return {
                        transactionId: transactionId,
                      };
                    },
                    onDone: {
                      actions: assign({
                        currentTransaction: ({ event }) => {
                          return "output" in event
                            ? (event.output as Transaction)
                            : undefined;
                        },
                      }),
                      target: "#plenify.app.transaction.loaded",
                    },
                  },
                },
              },
            },
            update: {
              entry: "forgetUpdateFailure",
              initial: "saving",
              states: {
                saving: {
                  invoke: {
                    src: "updateTransaction",
                    input: ({ event }) => {
                      const { changes } = event as UpdateTransactionEvent;
                      return {
                        changes,
                      };
                    },
                    onDone: {
                      target: "success",
                    },
                    onError: {
                      target: "#plenify.app.initialized.transactions",
                      actions: ["recordUpdateFailure", "reportError"],
                    },
                  },
                },
                success: {
                  after: {
                    100: "#plenify.app.initialized.transactions",
                  },
                },
              },
            },

            add: {
              invoke: {
                src: "addTransaction",
                input: ({ event }) => {
                  const { transaction } = event as AddTransactionEvent;
                  return {
                    transaction,
                  };
                },
                onDone: {
                  target: "#plenify.app.initialized.transactions",
                },
              },
            },
            delete: {
              initial: "confirm",
              states: {
                confirm: {
                  on: {
                    CONFIRM_DELETE: "deleting",
                    CANCEL_DELETE: "#plenify.app.transaction.loaded",
                  },
                },
                deleting: {
                  invoke: {
                    src: "deleteTransaction",
                    input: ({ event }) => {
                      const { transactionId } = event as SelectTransactionEvent;
                      return {
                        transactionId,
                      };
                    },
                    onDone: {
                      target: "#plenify.app.initialized.transactions",
                    },
                  },
                },
              },
            },
          },
          onDone: {
            target: "#plenify.app.loaded",
          },
        },

        loaded: {
          always: {
            guard: ({ context }) => (context.bankDataVersion ?? 0) !== (context.shownBankDataVersion ?? 0),
            target: "#plenify.app.initialized.transactions",
            actions: assign({ shownBankDataVersion: ({ context }) => context.bankDataVersion }),
          },
        },

        reset: {
          invoke: {
            src: "reset",
            onDone: {
              target: "#plenify.app.initialized",
            },
          },
        },
        resetCategories: {
          invoke: {
            src: "resetCategories",
            onDone: {
              target: "#plenify.app",
            },
          },
        },
      },
    },

    bankSync: {
      initial: "waitingForStore",
      states: {
        waitingForStore: {
          on: {
            STORE_READY: [
              {
                guard: () => isBankSyncStale(lastBankSync.read()?.syncedAt),
                target: "syncing",
                actions: "restoreLastBankSync",
              },
              { target: "idle", actions: "restoreLastBankSync" },
            ],
          },
        },
        idle: {
          on: {
            SYNC_BANKS: "syncing",
            BANK_ACCOUNTS_CHOSEN: { target: "syncing", actions: "applyAccountChoices" },
            BANK_SOURCE_REENABLED: { target: "syncing", actions: "reenableSource" },
            BANK_CONNECTION_REMOVED: "removingConnection",
          },
        },
        removingConnection: {
          invoke: {
            src: "removeBankConnection",
            input: ({ event }) => ({
              connectionId: event.type === "BANK_CONNECTION_REMOVED" ? event.connectionId : "",
            }),
            onDone: { target: "idle", actions: "recordBankDataChange" },
            onError: { target: "idle", actions: "recordBankDataChange" },
          },
        },
        syncing: {
          entry: assign({ bankSyncAgain: false }),
          on: {
            SYNC_BANKS: { actions: assign({ bankSyncAgain: true }) },
            BANK_ACCOUNTS_CHOSEN: { actions: ["applyAccountChoices", assign({ bankSyncAgain: true })] },
            BANK_SOURCE_REENABLED: { actions: ["reenableSource", assign({ bankSyncAgain: true })] },
          },
          invoke: {
            src: "syncBanks",
            onDone: [
              { guard: "bankSyncRequestedAgain", target: "syncing", reenter: true, actions: ["recordBankSync"] },
              { target: "idle", actions: ["recordBankSync"] },
            ],
            onError: [
              { guard: "bankSyncRequestedAgain", target: "syncing", reenter: true, actions: ["recordBankSyncFailure"] },
              { target: "idle", actions: ["recordBankSyncFailure"] },
            ],
          },
        },
      },
    },
  },
});
