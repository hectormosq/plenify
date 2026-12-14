import crypto from "node:crypto";
import { BankAccount, BankAccountKind, NormalizedTransaction } from "../../types.js";

/** Subset of the Enable Banking payloads we rely on. */
export interface EbAmount {
  amount: string;
  currency: string;
}

export interface EbTransaction {
  entry_reference?: string | null;
  transaction_id?: string | null;
  transaction_amount: EbAmount;
  credit_debit_indicator: "CRDT" | "DBIT";
  status?: string | null;
  booking_date?: string | null;
  value_date?: string | null;
  transaction_date?: string | null;
  creditor?: { name?: string | null } | null;
  debtor?: { name?: string | null } | null;
  remittance_information?: string[] | string | null;
  bank_transaction_code?: { description?: string | null } | null;
  note?: string | null;
}

export interface EbAccount {
  uid: string;
  name?: string | null;
  details?: string | null;
  product?: string | null;
  currency?: string | null;
  account_id?: {
    iban?: string | null;
    other?: { identification?: string | null } | null;
  } | null;
  /** Same for the same account across sessions (uids are per session). */
  identification_hash?: string | null;
  cash_account_type?: string | null;
}

const KIND_BY_CASH_ACCOUNT_TYPE: Record<string, BankAccountKind> = {
  CACC: "Current",
  SVGS: "Savings",
  CARD: "Card",
};

const clean = (s?: string | null) => (s ?? "").replace(/\s+/g, " ").trim();

const compact = (s?: string | null) => (s ?? "").replace(/\s+/g, "");

function accountLabel(account: EbAccount, institution: string, currency: string): string {
  const base = [account.details, account.product].map(clean).find(Boolean) || institution;
  return `${base} · ${currency}`;
}

export function maskIdentifier(identifier?: string | null): string | undefined {
  const compacted = compact(identifier);
  if (!compacted) return undefined;
  return `•••• ${compacted.slice(-4)}`;
}

function accountIdentifier(account: EbAccount): string | undefined {
  return [account.account_id?.iban, account.account_id?.other?.identification]
    .map(compact)
    .find(Boolean);
}

export function mapAccount(
  account: EbAccount,
  institution: string
): Omit<BankAccount, "connectionId"> {
  const currency = account.currency || "EUR";
  return {
    id: account.uid,
    name: accountLabel(account, institution, currency),
    ibanMasked: maskIdentifier(accountIdentifier(account)),
    currency,
    institution,
    matchKey: account.identification_hash || undefined,
    kind: KIND_BY_CASH_ACCOUNT_TYPE[account.cash_account_type ?? ""] ?? "Current",
  };
}

function describe(tx: EbTransaction): string {
  const remittance = Array.isArray(tx.remittance_information)
    ? tx.remittance_information.join(" ")
    : tx.remittance_information;
  return (
    clean(remittance) ||
    clean(tx.credit_debit_indicator === "DBIT" ? tx.creditor?.name : tx.debtor?.name) ||
    clean(tx.bank_transaction_code?.description) ||
    clean(tx.note) ||
    "(no description)"
  );
}

/**
 * Maps Enable Banking transactions to the normalized model.
 * Banks don't always send an id, so we fall back to a content hash plus an
 * occurrence counter (two identical coffees on the same day stay distinct).
 */
export function mapTransactions(
  accountId: string,
  transactions: EbTransaction[]
): NormalizedTransaction[] {
  const seen = new Map<string, number>();

  return transactions.map((tx) => {
    const sign = tx.credit_debit_indicator === "DBIT" ? -1 : 1;
    const amount = sign * Math.abs(Number(tx.transaction_amount.amount));
    const bookingDate =
      tx.booking_date || tx.value_date || tx.transaction_date || "";
    const description = describe(tx);
    const counterparty =
      clean(tx.credit_debit_indicator === "DBIT" ? tx.creditor?.name : tx.debtor?.name) ||
      undefined;

    // entry_reference is stable across sessions. transaction_id is not: Enable
    // Banking says it "may change if the list of transactions is retrieved again".
    let externalId = tx.entry_reference || "";
    if (!externalId) {
      const base = crypto
        .createHash("sha256")
        .update([accountId, bookingDate, amount.toFixed(2), description].join("|"))
        .digest("hex")
        .slice(0, 24);
      const n = seen.get(base) ?? 0;
      seen.set(base, n + 1);
      externalId = `h:${base}:${n}`;
    }

    return {
      externalId,
      accountId,
      bookingDate,
      valueDate: tx.value_date || undefined,
      amount,
      currency: tx.transaction_amount.currency,
      description,
      counterparty,
      status: !tx.status || tx.status === "BOOK" ? "booked" : "pending",
    };
  });
}
