import { createCategorizer, normalizeText } from "../categorize";
import { ingest, latestBookingDates, rowId } from "../ingest";
import { toTransaction } from "../toTransaction";
import { BankTransactionRow, NormalizedTransaction, UNCATEGORIZED_ID } from "../types";
import OverviewService from "@app/services/overview";
import { TransactionType } from "@app/models/transaction";

const categories = {
  c_super: { name: "Supermercado", color: "#0f0" },
  c_rest: { name: "Restaurantes", color: "#0f0" },
  c_fuel: { name: "Combustible", color: "#00f" },
  c_work: { name: "Trabajo", color: "#fff" },
  c_tech: { name: "Tecnologia", color: "#fff" },
};

const tx = (over: Partial<NormalizedTransaction> = {}): NormalizedTransaction => ({
  externalId: "e1",
  accountId: "a1",
  bookingDate: "2026-11-02",
  amount: -42.1,
  currency: "EUR",
  description: "COMPRA SUPERMERCADO EL PUENTE",
  status: "booked",
  ...over,
});

describe("categorize", () => {
  const categorize = createCategorizer(categories);

  it("strips accents and case", () => {
    expect(normalizeText("Nómina  ÉMPRESA")).toBe("nomina empresa");
  });

  it("matches keywords as whole words", () => {
    expect(categorize("COMPRA MERCADONA 1234")).toBe("c_super");
    expect(categorize("Bar La Plaza")).toBe("c_rest");
    expect(categorize("BARCELONA TICKET")).toBe("");
    expect(categorize("REPSOL E.S. 22")).toBe("c_fuel");
    expect(categorize("Nómina noviembre")).toBe("c_work");
    expect(categorize("APPLE.COM/BILL")).toBe("c_tech");
  });

  it("ignores rules whose category does not exist", () => {
    expect(categorize("FARMACIA CENTRAL")).toBe("");
  });
});

describe("ingest", () => {
  const categorize = createCategorizer(categories);

  it("adds, dedupes and auto-categorizes", () => {
    const first = ingest("bank", {}, [tx(), tx({ externalId: "e2", description: "GASOLINERA REPSOL" })], categorize, 1);
    expect(first.added).toBe(2);
    const row = first.rows[rowId("bank", "a1", "e1")];
    expect(row).toMatchObject({ categoryId: "c_super", categorySource: "rule", amount: -42.1, importedAt: 1 });

    const again = ingest("bank", first.rows, [tx(), tx({ externalId: "e2", description: "GASOLINERA REPSOL" })], categorize, 2);
    expect(again).toEqual({ rows: {}, added: 0, updated: 0 });
  });

  it("never overwrites a manual category", () => {
    const id = rowId("bank", "a1", "e1");
    const existing: Record<string, BankTransactionRow> = {
      [id]: { ...ingest("bank", {}, [tx()], categorize, 1).rows[id], categoryId: "c_rest", categorySource: "manual" },
    };
    const res = ingest("bank", existing, [tx({ amount: -43 })], categorize, 2);
    expect(res.updated).toBe(1);
    expect(res.rows[id]).toMatchObject({ categoryId: "c_rest", categorySource: "manual", amount: -43, importedAt: 1 });
  });

  it("keeps a manual 'Uncategorized' instead of re-applying the rule", () => {
    const id = rowId("bank", "a1", "e1");
    const existing: Record<string, BankTransactionRow> = {
      [id]: { ...ingest("bank", {}, [tx()], categorize, 1).rows[id], categoryId: "", categorySource: "manual" },
    };
    const res = ingest("bank", existing, [tx()], categorize, 2);
    expect(res.updated).toBe(0);
    expect(existing[id]).toMatchObject({ categoryId: "", categorySource: "manual" });
  });

  it("keeps existing categories when no categorizer is available", () => {
    const first = ingest("bank", {}, [tx()], categorize, 1);
    const res = ingest("bank", first.rows, [tx(), tx({ externalId: "new" })], null, 2);
    expect(res.rows[rowId("bank", "a1", "e1")]).toBeUndefined(); // unchanged
    expect(res.rows[rowId("bank", "a1", "new")]).toMatchObject({ categoryId: "", categorySource: "" });
  });

  it("skips pending transactions and leaves unmatched uncategorized", () => {
    const res = ingest("bank", {}, [tx({ status: "pending" }), tx({ externalId: "x", description: "TRANSFER" })], categorize);
    expect(Object.values(res.rows)).toHaveLength(1);
    expect(Object.values(res.rows)[0]).toMatchObject({ categoryId: "", categorySource: "" });
  });

  it("computes per-account cursors", () => {
    const { rows } = ingest(
      "bank",
      {},
      [tx(), tx({ externalId: "2", bookingDate: "2026-11-10" }), tx({ externalId: "3", accountId: "a2", bookingDate: "2026-10-01" })],
      categorize
    );
    expect(latestBookingDates(Object.values(rows), "bank")).toEqual({ a1: "2026-11-10", a2: "2026-10-01" });
  });
});

describe("toTransaction + existing OverviewService", () => {
  it("feeds the existing overview logic unchanged", () => {
    const categorize = createCategorizer(categories);
    const { rows } = ingest(
      "bank",
      {},
      [
        tx(),
        tx({ externalId: "2", amount: 2000, description: "NOMINA" }),
        tx({ externalId: "3", amount: -10, description: "TRANSFER" }),
      ],
      categorize
    );
    const txs = Object.entries(rows).map(([id, r]) => toTransaction({ ...r, id }));
    expect(txs.find((t) => t.amount === 2000)?.transactionType).toBe(TransactionType.INCOME);
    expect(txs.find((t) => t.amount === 10)?.tags).toEqual([UNCATEGORIZED_ID]);

    const overview = new OverviewService(txs);
    expect(overview.getTotalIncome()).toBe(2000);
    expect(overview.getTotalExpense()).toBeCloseTo(52.1);
    const byCat = overview.getTransactionsByCategoryAndMonth();
    expect(Object.keys(byCat).sort()).toEqual(["c_super", "c_work", UNCATEGORIZED_ID].sort());
  });
});
