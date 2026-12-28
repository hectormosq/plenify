/**
 * @jest-environment node
 */
import PlenifyService, { Tables } from "./plenify";
import { changesOf } from "./changeHistory";
import { matchNewRecord } from "./matcher";
import { addManualTransaction } from "./sourceRecords";
import { moveTransactionsToAccount, setTransactionsDate } from "./transactionsNeedingAttention";
import { editTransactionByUser } from "./userEdits";
import { TransactionType } from "../models/transaction";

jest.mock("tinybase/persisters/persister-indexed-db", () => ({
  createIndexedDbPersister: (store: unknown) => ({
    getStore: () => store,
    save: async () => undefined,
  }),
}));

const march = (day: number) => new Date(2026, 2, day);

function serviceWithCoffee() {
  const service = new PlenifyService();
  service.defaultCategoryId = "c_default";
  service.store.setTable(Tables.categories, {
    c_default: { name: "Uncategorized", color: "#999" },
    c_food: { name: "Food", color: "#0f0" },
  });
  service.store.setTable(Tables.accounts, {
    main: { name: "Main account", currency: "EUR" },
    travel: { name: "Travel", currency: "USD" },
  });
  const add = (description: string) =>
    addManualTransaction(service, {
      accountId: "main",
      date: march(10),
      description,
      amount: 2.5,
      transactionType: TransactionType.EXPENSE,
      tags: [],
    });
  return { service, coffee: add("Coffee"), tea: add("Tea") };
}

describe("an edit by the user", () => {
  it("writes one Change with only the fields that changed, from what to what", () => {
    const { service, coffee } = serviceWithCoffee();

    editTransactionByUser(
      service,
      {
        id: coffee,
        accountId: "main",
        date: march(11),
        description: "Coffee with Ana",
        notes: "Her treat",
        amount: 3,
        transactionType: TransactionType.INCOME,
        tags: ["c_food"],
      },
      5000
    );

    expect(changesOf(service, coffee)).toEqual([
      expect.objectContaining({
        action: "edit",
        automatic: false,
        actionId: expect.stringMatching(/.+/),
        ts: 5000,
        before: {
          date: march(10).getTime(),
          description: "Coffee",
          notes: "",
          amount: 2.5,
          transactionType: "EXPENSE",
          tags: ["c_default"],
        },
        after: {
          date: march(11).getTime(),
          description: "Coffee with Ana",
          notes: "Her treat",
          amount: 3,
          transactionType: "INCOME",
          tags: ["c_food"],
        },
      }),
    ]);
  });

  it("records the currency that comes with another Account", () => {
    const { service, coffee } = serviceWithCoffee();

    editTransactionByUser(service, { id: coffee, accountId: "travel" });

    expect(changesOf(service, coffee)[0]).toMatchObject({
      before: { accountId: "main", currency: "EUR" },
      after: { accountId: "travel", currency: "USD" },
    });
  });

  it("writes nothing when it is saved as it was", () => {
    const { service, coffee } = serviceWithCoffee();
    editTransactionByUser(service, { id: coffee, tags: ["c_food", "c_default"] });

    editTransactionByUser(service, {
      id: coffee,
      accountId: "main",
      date: new Date(2026, 2, 10, 15, 30),
      description: "Coffee",
      amount: 2.5,
      transactionType: TransactionType.EXPENSE,
      tags: ["c_default", "c_food"],
    });

    expect(changesOf(service, coffee)).toHaveLength(1);
  });
});

it("leaves the store as it was when an untouched Transaction in another currency than its Account is saved", () => {
  const { service, coffee } = serviceWithCoffee();
  service.store.setCell(Tables.transactions, coffee, "currency", "USD");
  const before = service.store.getJson();

  editTransactionByUser(service, { id: coffee, accountId: "main", description: "Coffee", tags: [] });

  expect(service.store.getJson()).toBe(before);
});

describe("an edit of several Transactions at once", () => {
  it.each([
    ["date", (service: PlenifyService, ids: string[]) => setTransactionsDate(service, ids, march(12))],
    ["accountId", (service: PlenifyService, ids: string[]) => moveTransactionsToAccount(service, ids, "travel")],
  ])("writes one Change on each for the %s, all of one action", (field, edit) => {
    const { service, coffee, tea } = serviceWithCoffee();

    edit(service, [coffee, tea]);

    const [onCoffee, ...restOfCoffee] = changesOf(service, coffee);
    const [onTea, ...restOfTea] = changesOf(service, tea);
    expect([...restOfCoffee, ...restOfTea]).toEqual([]);
    expect(onCoffee.action).toBe("edit");
    expect(Object.keys(onCoffee.after)).toContain(field);
    expect(onCoffee.actionId).not.toBe("");
    expect(onTea.actionId).toBe(onCoffee.actionId);
  });

  it("keeps the date it set when a bank record joins later", () => {
    const { service, coffee, tea } = serviceWithCoffee();
    service.deleteTransaction(tea);
    service.store.setTable(Tables.sources, { bank: { sourceKind: "bank", account: "main" } });
    service.store.delTable(Tables.sourceRecords);
    setTransactionsDate(service, [coffee], march(12));
    service.store.setTable(Tables.sourceRecords, {
      before: { kind: "legacy", transaction: coffee },
      incoming: { kind: "bank", source: "bank", bookingDate: "2026-03-11", amount: -2.5, currency: "EUR", description: "CARD COFFEE" },
    });

    expect(matchNewRecord(service, "incoming").outcome).toBe("joined");

    expect(service.getTransaction(coffee)?.date).toEqual(march(12));
  });
});
