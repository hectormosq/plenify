import {
  Content,
  createMergeableStore,
  createQueries,
  MapValue,
  MergeableStore,
  ResultTable,
  Row,
  Value,
  Where,
} from "tinybase";
import type { IndexedDbPersister } from "tinybase/persisters/persister-indexed-db";
import { v4 } from "uuid";
import {
  SplitPart,
  Transaction,
  TransactionByType,
  TransactionChanges,
  TransactionType,
  UtilsType,
  isTransactionType,
  MatchMark,
  NO_MARK,
  isTransactionMark,
} from "../models/transaction";
import { currency, DEFAULT_CURRENCY } from "../models/currencies";
import { Categories } from "../models/categories";
import { SourceRecordKind, sourceRecordKindOf } from "../models/sources";
import { createStorePersister } from "./browserStorage";
import { asOneAction, removeChangesOf, withAbsorbed } from "./changeHistory";
import { assertSplitFits, categoriesOrDefault, partsByTransaction, partsOf } from "./parts";
import { dismissRecord } from "./dismissedRecords";
import { removeLinksOf, settleLinks } from "./linkedTransactions";
import { removeRejectedTransfersOf } from "./transferSuggestions";
import { assertReimbursementKept } from "./reimbursements";
import dayjs from "dayjs";
import { assertRestorable, backupDataVersion, DATA_VERSION } from "./dataVersion";

export enum Tables {
  transactions = "transactions",
  categories = "categories",
  transactionCategories = "transactionCategories",
  parts = "parts",
  accounts = "accounts",
  sources = "sources",
  sourceRecords = "sourceRecords",
  legacyAccounts = "legacyAccounts",
  imports = "imports",
  changes = "changes",
  differentMovements = "differentMovements",
  coveragePeriods = "coveragePeriods",
  links = "links",
  rejectedTransfers = "rejectedTransfers",
}

// Backups made before Accounts and Sources existed lack the newer tables,
// so only these are required on restore.
const REQUIRED_BACKUP_TABLES = [
  Tables.transactions,
  Tables.categories,
  Tables.transactionCategories,
];

export const tablesSchema = {
  [Tables.transactions]: {
    date: { type: "number" },
    account: { type: "string" },
    accountId: { type: "string" },
    sample: { type: "boolean", default: false },
    description: { type: "string" },
    notes: { type: "string" },
    amount: { type: "number" },
    currency: { type: "string", default: DEFAULT_CURRENCY },
    transactionType: { type: "string" },
    createdTs: { type: "number" },
    mark: { type: "string" },
    matchedAutomatically: { type: "boolean" },
    possibleMatch: { type: "boolean" },
    possibleGapOrDuplicate: { type: "boolean" },
    editedFields: { type: "string" },
  },
  [Tables.categories]: {
    name: { type: "string" },
    color: { type: "string" },
  },
  [Tables.transactionCategories]: {
    transaction: { type: "string" },
    category: { type: "string" },
  },
  [Tables.parts]: {
    transaction: { type: "string" },
    position: { type: "number" },
    amount: { type: "number" },
    categories: { type: "string" },
    excluded: { type: "boolean", default: false },
  },
  [Tables.accounts]: {
    name: { type: "string" },
    kind: { type: "string" },
    currency: { type: "string", default: DEFAULT_CURRENCY },
    sample: { type: "boolean", default: false },
    createdTs: { type: "number" },
  },
  [Tables.sources]: {
    account: { type: "string" },
    bankAccountId: { type: "string" },
    matchKey: { type: "string" },
    connectionId: { type: "string" },
    institution: { type: "string" },
    name: { type: "string" },
    ibanMasked: { type: "string" },
    currency: { type: "string" },
    kind: { type: "string" },
    status: { type: "string" },
    sourceKind: { type: "string" },
    sample: { type: "boolean", default: false },
    cursor: { type: "string" },
    lastSyncTs: { type: "number" },
  },
  [Tables.sourceRecords]: {
    kind: { type: "string" },
    source: { type: "string" },
    entryReference: { type: "string" },
    rowIdentity: { type: "string" },
    import: { type: "string" },
    date: { type: "string" },
    bookingDate: { type: "string" },
    valueDate: { type: "string" },
    amount: { type: "number" },
    currency: { type: "string" },
    description: { type: "string" },
    counterparty: { type: "string" },
    transaction: { type: "string" },
    dismissed: { type: "boolean", default: false },
  },
  [Tables.legacyAccounts]: {
    value: { type: "string" },
    account: { type: "string" },
  },
  [Tables.imports]: {
    source: { type: "string" },
    fileName: { type: "string" },
    fileHash: { type: "string" },
    fromDate: { type: "string" },
    toDate: { type: "string" },
    rowCount: { type: "number" },
    alreadySeenCount: { type: "number" },
    createdTs: { type: "number" },
  },
  [Tables.changes]: {
    transaction: { type: "string" },
    action: { type: "string" },
    actionId: { type: "string" },
    automatic: { type: "boolean", default: false },
    record: { type: "string" },
    candidates: { type: "string", default: "[]" },
    chosen: { type: "string" },
    secondsToDecide: { type: "number", default: 0 },
    before: { type: "string", default: "{}" },
    after: { type: "string", default: "{}" },
    ts: { type: "number" },
  },
  [Tables.differentMovements]: {
    record: { type: "string" },
    transaction: { type: "string" },
    ts: { type: "number" },
  },
  [Tables.coveragePeriods]: {
    source: { type: "string" },
    fromDate: { type: "string" },
    toDate: { type: "string" },
  },
  [Tables.links]: {
    kind: { type: "string" },
    fromTransaction: { type: "string" },
    fromPart: { type: "string", default: "" },
    toTransaction: { type: "string" },
    toPart: { type: "string", default: "" },
    mirror: { type: "string", default: "" },
    fromExcluded: { type: "boolean", default: false },
    fromOrigin: { type: "string", default: "" },
    toExcluded: { type: "boolean", default: false },
    toOrigin: { type: "string", default: "" },
    fromMarked: { type: "boolean", default: false },
    toMarked: { type: "boolean", default: false },
  },
  [Tables.rejectedTransfers]: {
    one: { type: "string" },
    other: { type: "string" },
    ts: { type: "number" },
  },
} as const;

export const valuesSchema = {
  dataVersion: { type: "number", default: DATA_VERSION },
  autoSync: { type: "boolean", default: false },
  lastUpdated: { type: "number", default: 0 },
  lastSyncedRemoteVersion: { type: "number", default: 0 },
  earlierBankRecordsMatched: { type: "boolean", default: false },
  orphanedChangesRemoved: { type: "boolean", default: false },
} as const;

function matchMarksOf(transaction: Row): { matchMarks?: MatchMark[] } {
  const matchMarks = [
    ...(transaction.possibleMatch === true ? [MatchMark.POSSIBLE_MATCH] : []),
    ...(transaction.matchedAutomatically === true ? [MatchMark.MATCHED_AUTOMATICALLY] : []),
    ...(transaction.possibleGapOrDuplicate === true ? [MatchMark.POSSIBLE_GAP_OR_DUPLICATE] : []),
  ];
  return matchMarks.length ? { matchMarks } : {};
}

export type RestoreOptions = { olderVersionConfirmed?: boolean };

export default class PlenifyService {
  store: MergeableStore;
  persister: IndexedDbPersister;
  defaultCategoryId?: string;
  categoryList: Categories = {};

  constructor() {
    this.store = createMergeableStore().setSchema(tablesSchema, valuesSchema);
    this.persister = createStorePersister(this.store);
  }

  setSetting(key: keyof typeof valuesSchema, value: Value | MapValue) {
    this.store.setValue(key, value);
    // Setting a setting shouldn't necessarily update "lastUpdated" for data sync purposes?
    // Actually, settings are synced too (in the JSON), so maybe yes?
    // Let's stick to data changes primarily, but since settings are in the DB, they affect the hash.
    // For now, let's keep it manual in data mutation methods.
  }

  getSetting(key: keyof typeof valuesSchema): unknown {
    return this.store.getValue(key);
  }

  async fetchCategories() {
    const res = await fetch("/api/v1/categories");
    if (!res.ok) {
      throw new Error("There was a problem trying to load defaultCategories");
    }
    const { categories, defaultCategory } = (await res.json()).data;
    this.defaultCategoryId = defaultCategory;
    this.categoryList = categories;
    return categories;
  }

  async setup() {
    await this.fetchCategories();
    await this.persister.startAutoLoad(this.startingContent());
    await this.persister.startAutoSave();
    this.stampStoredData();
  }

  private startingContent(): Content {
    const categories = Object.entries(this.categoryList).map(([id, { name, color }]) => [id, { name, color }]);
    return [{ [Tables.categories]: Object.fromEntries(categories) }, {}];
  }

  private stampStoredData() {
    this.store.setValue("dataVersion", DATA_VERSION);
    this.storeDefaultCategory();
  }

  resetStoredData() {
    this.store.setContent(this.startingContent());
    this.stampStoredData();
  }

  private storeDefaultCategory() {
    const store = this.persister.getStore();
    const defaultCategoryId = this.defaultCategoryId;
    const defaultCategory = defaultCategoryId && this.categoryList[defaultCategoryId];
    if (!defaultCategory || store.hasRow(Tables.categories, defaultCategoryId)) return;
    store.setRow(Tables.categories, defaultCategoryId, { name: defaultCategory.name, color: defaultCategory.color });
  }

  async resetCategories() {
    const categories = await this.fetchCategories();
    this.persister.getStore().delTable(Tables.categories);
    this.persister.getStore().setTable(Tables.categories, categories);
    this.updateLastUpdated();
  }

  updateTransaction(changes: TransactionChanges) {
    const { id, accountId, date, description, notes, amount, transactionType, tags, mark, split } = changes;
    const store = this.persister.getStore();
    if (!store.hasRow(Tables.transactions, id)) {
      throw new Error(`Transaction ${id} doesn't exist`);
    }
    const currency = changes.currency ?? this.accountCurrency(accountId);
    assertReimbursementKept(this, changes);
    if (split !== undefined || amount !== undefined || mark) {
      const stored = store.getRow(Tables.transactions, id);
      assertSplitFits(split ?? partsOf(this, id), amount ?? Number(stored.amount), mark ?? String(stored.mark ?? ""));
    }

    store.transaction(() => {
      store.setPartialRow(Tables.transactions, id, {
        ...(accountId ? { accountId } : {}),
        ...(date !== undefined ? { date: date.getTime() } : {}),
        ...(description !== undefined ? { description } : {}),
        ...(notes !== undefined ? { notes } : {}),
        ...(amount !== undefined ? { amount } : {}),
        ...(currency !== undefined ? { currency } : {}),
        ...(transactionType !== undefined ? { transactionType } : {}),
        ...(mark ? { mark } : {}),
      });
      if (mark === NO_MARK) store.delCell(Tables.transactions, id, "mark");
      if (accountId) store.delCell(Tables.transactions, id, "account");
      if (tags) {
        this.deleteTransactionCategories(id);
        this.addTransactionCategories(id, tags);
      }
      if (split) this.setParts(id, split);
      settleLinks(this, [id]);
      this.updateLastUpdated();
    });

    return { [id]: changes };
  }

  private accountCurrency(accountId?: string) {
    return accountId ? this.store.getCell(Tables.accounts, accountId, "currency") : undefined;
  }

  private addTransactionCategories(transactionId: string, tags?: string[]) {
    if (!tags?.length) this.storeDefaultCategory();
    const categories = tags?.length ? tags : [this.defaultCategoryId!];
    for (const category of categories) {
      this.persister.getStore().setRow(Tables.transactionCategories, v4(), { transaction: transactionId, category });
    }
  }

  setParts(transactionId: string, parts: SplitPart[]) {
    this.deleteParts(new Set([transactionId]));
    if (parts.some((part) => !part.categories.length)) this.storeDefaultCategory();
    parts.forEach(({ id, amount, categories, excluded }, position) => {
      this.store.setRow(Tables.parts, id, {
        transaction: transactionId,
        position,
        amount,
        categories: JSON.stringify(categoriesOrDefault(this, categories)),
        excluded,
      });
    });
  }

  private deleteParts(transactionIds: ReadonlySet<string>) {
    for (const [partId, part] of Object.entries(this.store.getTable(Tables.parts))) {
      if (transactionIds.has(String(part.transaction))) this.store.delRow(Tables.parts, partId);
    }
  }

  moveTransactionToAccount(transactionId: string, accountId: string) {
    const store = this.persister.getStore();
    if (!store.hasRow(Tables.transactions, transactionId)) return false;
    store.setCell(Tables.transactions, transactionId, "accountId", accountId);
    store.delCell(Tables.transactions, transactionId, "account");
    settleLinks(this, [transactionId]);
    this.updateLastUpdated();
    return true;
  }

  deleteTransaction(transactionId: string, now = Date.now()) {
    const store = this.persister.getStore();
    if (!store.hasRow(Tables.transactions, transactionId)) return;
    store.transaction(() => {
      const deletedIds = withAbsorbed(this, [transactionId]);
      store.delRow(Tables.transactions, transactionId);
      this.deleteTransactionCategories(transactionId);
      this.deleteParts(deletedIds);
      removeChangesOf(this, deletedIds);
      asOneAction(this, () => {
        removeLinksOf(this, deletedIds, now);
        removeRejectedTransfersOf(this, deletedIds);
        for (const [recordId, record] of Object.entries(store.getTable(Tables.sourceRecords))) {
          if (!deletedIds.has(String(record.transaction ?? ""))) continue;
          if (sourceRecordKindOf(record) === SourceRecordKind.MANUAL) store.delRow(Tables.sourceRecords, recordId);
          else dismissRecord(this, recordId, now);
        }
      });
      this.updateLastUpdated();
    });
  }

  deleteTransactionCategories(transactionId: string) {
    const store = this.persister.getStore();

    const query = createQueries(store);
    query.setQueryDefinition(
      "transactionCategoriesByTransactionId",
      Tables.transactionCategories,
      ({ select, where }) => {
        select("transaction");

        where((getCell) => {
          const transactionCell = getCell("transaction");
          return (
            typeof transactionCell === "string" &&
            transactionCell === transactionId
          );
        });
      }
    );

    const transactionCategories = query.getResultTable(
      "transactionCategoriesByTransactionId"
    );
    Object.entries(transactionCategories).forEach(([id]) => {
      this.persister.getStore().delRow(Tables.transactionCategories, id);
    });
  }

  addTransaction(transaction: Transaction) {
    const {
      id: transactionId = v4(),
      accountId,
      sample = false,
      date,
      description,
      notes,
      amount,
      currency = this.accountCurrency(accountId) ?? DEFAULT_CURRENCY,
      transactionType,
      tags,
      mark,
      split,
      createdTs = new Date().getTime()
    } = transaction;
    if (split?.length) assertSplitFits(split, amount, mark);

    this.persister.getStore().transaction(() => {
      this.store.setRow(Tables.transactions, transactionId, {
        ...(accountId ? { accountId } : {}),
        sample,
        amount,
        date: date.getTime(),
        description,
        notes: notes || "",
        currency,
        transactionType,
        createdTs,
        ...(mark ? { mark } : {}),
      });
      this.addTransactionCategories(transactionId, tags);
      if (split) this.setParts(transactionId, split);
      this.updateLastUpdated();
    });

    return { [transactionId]: transaction };
  }

  getTransaction(id: string): Transaction | undefined {
    const transaction = this.persister
      .getStore()
      .getRow(Tables.transactions, id);

    if (!transaction || Object.keys(transaction).length === 0) {
      return undefined;
    }

    const transactionCategoriesGrouped = this._getTransactionCategories();
    const currentTransaction = this._buildTransactionFromRow(
      id,
      transaction,
      transactionCategoriesGrouped,
      partsByTransaction(this)
    );

    return currentTransaction;
  }

  getTransactionByProps(props: Transaction): TransactionByType {
    const normalizedProps = props || {};

    const store = this.persister.getStore();
    const queries = createQueries(store);
    queries.setQueryDefinition(
      "transactionsByProps",
      Tables.transactions,
      ({ select, where }) => {
        select("id");
        select("date");
        select("accountId");
        select("description");
        select("notes");
        select("amount");
        select("currency");
        select("transactionType");
        select("mark");
        select("matchedAutomatically");
        select("possibleMatch");
        select("possibleGapOrDuplicate");

        this._executeWhere(normalizedProps, where);
      }
    );

    const transactions = queries.getResultTable("transactionsByProps");
    return this._formatTransactionByType(transactions);
  }

  private _formatTransactionByType(transactions: ResultTable) {
    const transactionByType: TransactionByType = {
      [TransactionType.EXPENSE]: [] as Transaction[],
      [TransactionType.INCOME]: [] as Transaction[],
      [UtilsType.ALL]: [] as Transaction[],
    };
    const transactionCategoriesGrouped = this._getTransactionCategories();
    const parts = partsByTransaction(this);

    Object.entries(transactions).forEach(([id, transaction]) => {
      const currentTransaction = this._buildTransactionFromRow(
        id,
        transaction,
        transactionCategoriesGrouped,
        parts
      );

      if (isTransactionType(currentTransaction.transactionType)) {
        transactionByType[currentTransaction.transactionType].push(currentTransaction);
      }
      transactionByType[UtilsType.ALL].push(currentTransaction);
    });

    return transactionByType;
  }

  getTransactionsByRangeDate(
    fromDate: string,
    toDate: string
  ): TransactionByType {
    const minDate = new Date(fromDate).getTime();
    const maxDate = new Date(toDate).getTime();

    const store = this.persister.getStore();
    const queries = createQueries(store);
    queries.setQueryDefinition(
      "transactionsByDateRange",
      Tables.transactions,
      ({ select, where }) => {
        select("id");
        select("date");
        select("accountId");
        select("description");
        select("amount");
        select("currency");
        select("transactionType");
        select("mark");
        select("matchedAutomatically");
        select("possibleMatch");
        select("possibleGapOrDuplicate");

        where((getCell) => {
          const dateCell = getCell("date");
          return (
            typeof dateCell === "number" &&
            dateCell >= minDate &&
            dateCell <= maxDate
          );
        });
      }
    );

    const transactions = queries.getResultTable("transactionsByDateRange");
    return this._formatTransactionByType(transactions);
  }

  getCategories(): Categories {
    const categoriesRows = this.persister
      .getStore()
      .getTable(Tables.categories);

    const categories = Object.entries(categoriesRows)
      .map(([id, category]) => ({
        [id]: {
          name: category.name.toString(),
          color: category.color.toString(),
        },
      }))
      .reduce(
        (acc, curr) => ({
          ...acc,
          ...curr,
        }),
        {} as Categories
      );

    return categories;
  }

  updateLastUpdated() {
    this.store.setValue("lastUpdated", Date.now());
  }

  exportDb(): string {
    return this.persister.getStore().getJson();
  }

  downloadDb() {
    const values = this.exportDb();
    const jsonString = `data:text/json;chatset=utf-8,${encodeURIComponent(
      values
    )}`;

    const link = document.createElement("a");
    link.href = jsonString;
    link.download = `plenify-${new Date().getTime()}.json`;

    link.click();
  }

  async importDb(json: string, { olderVersionConfirmed = false }: RestoreOptions = {}) {
    const data = JSON.parse(json);
    
    assertRestorable(backupDataVersion(json), olderVersionConfirmed);
    this._validateSchema(data);

    this.persister.getStore().setJson(json);
    this.store.setValue("dataVersion", DATA_VERSION);
    this.storeDefaultCategory();
  }

  private _validateSchema(data: unknown) {
    // 1. Validate General Structure (TinyBase JSON is [Tables, Values])
    if (!Array.isArray(data) || data.length < 1) {
       throw new Error("Invalid backup file: Expected TinyBase JSON format [Tables, Values].");
    }

    const tables = data[0]; 

    // 2. Validate Table Existence
    if (!tables || typeof tables !== 'object') {
       throw new Error("Invalid backup file: Missing tables object.");
    }
    const hasAllTables = REQUIRED_BACKUP_TABLES.every(table => Object.prototype.hasOwnProperty.call(tables, table));

    if (!hasAllTables) {
      throw new Error("Invalid backup file: Missing required database tables.");
    }

    // 3. Validate Row Data Types against Schema
    for (const [tableName, tableData] of Object.entries(tables)) {
      // Validate if tableName is a valid Table
      if (!Object.values(Tables).includes(tableName as Tables)) {
         continue; // strict: could throw error for unknown tables too
      }
      
      const tableKey = tableName as Tables;
      // Use type assertion to help TS understand we are indexing with a valid key
      const schema = tablesSchema[tableKey] as Record<string, { type: string }>;

      // If it's a known table, validate its rows
      if (schema) {
         if (typeof tableData !== 'object' || tableData === null) {
            throw new Error(`Invalid table format: '${tableName}' is not an object.`);
         }
         
         Object.entries(tableData).forEach(([rowId, row]) => {
            if (typeof row !== 'object' || row === null) {
               throw new Error(`Invalid row format in table '${tableName}', row '${rowId}'.`);
            }
            
            Object.entries(row).forEach(([colName, colValue]) => {
               // Check if column exists in schema
               if (Object.prototype.hasOwnProperty.call(schema, colName)) {
                 const colSchema = schema[colName];
                 const expectedType = colSchema.type;
                 const actualType = typeof colValue;

                 if (expectedType !== actualType) {
                   throw new Error(
                     `Schema Validation Error - Table: '${tableName}', Row: '${rowId}', Column: '${colName}'. ` +
                     `Expected type '${expectedType}', got '${actualType}'.`
                   );
                 }
               }
            });
         });
      }
    }
  }

  private _buildTransactionFromRow(
    id: string,
    transaction: Row,
    transactionCategoriesGrouped: Record<string, string[]>,
    parts: Record<string, SplitPart[]>
  ) {
    return {
      id,
      ...(transaction.accountId ? { accountId: transaction.accountId.toString() } : {}),
      date: new Date(typeof transaction.date === "number" ? transaction.date : NaN),
      description: String(transaction.description ?? ""),
      notes: transaction.notes?.toString() || "",
      amount: typeof transaction.amount === "number" ? transaction.amount : NaN,
      currency: String(transaction.currency || DEFAULT_CURRENCY) as currency,
      tags: transactionCategoriesGrouped[id] ?? [],
      transactionType: String(transaction.transactionType ?? "") as TransactionType,
      ...(isTransactionMark(transaction.mark) ? { mark: transaction.mark } : {}),
      ...matchMarksOf(transaction),
      ...(parts[id] ? { split: parts[id] } : {}),
    };
  }

  private _executeWhere(normalizedProps: Transaction, where: Where) {
    const queryWhitelist = [
      "amount",
      "transactionType",
      { key: "date", type: "rangeDate" },
    ];

    queryWhitelist.forEach((queryItem) => {
      const key = typeof queryItem === "object" ? queryItem.key : queryItem;

      const formProp = normalizedProps[key as keyof Transaction];
      if (formProp !== undefined && formProp !== null) {
        const type = typeof queryItem === "object" ? queryItem.type : undefined;

        this._executeWhereConditionByType(where, key, formProp, type);
      }
    });
  }

  private _executeWhereConditionByType(
    where: Where,
    key: string,
    formProp: unknown,
    type?: string
  ) {
    if (
      type === "rangeDate"
    ) {
      const date = dayjs(formProp as Date);
      const minDate = date.subtract(1, "day").startOf("day").valueOf();
      const maxDate = date.add(1, "day").endOf("day").valueOf();
      where((getCell) => {
        const dateCell = getCell(key);
        return typeof dateCell === "number" && dateCell >= minDate && dateCell <= maxDate;
      });
    } else {
      where((getCell) => {
        const value = getCell(key);
        return value === formProp;
      });
    }
  }

  private _getTransactionCategories() {
    const transactionCategories = this.persister
      .getStore()
      .getTable(Tables.transactionCategories);

    const transactionCategoriesGrouped = Object.values(transactionCategories)
      .map((transactionCat) => transactionCat)
      .reduce((acc, curr) => {
        const transactionId = curr.transaction.toString();
        const categoryId = curr.category.toString();
        return {
          ...acc,
          [transactionId]: [...(acc[transactionId] ?? []), categoryId],
        };
      }, {} as Record<string, string[]>);
    return transactionCategoriesGrouped;
  }
}
