import { bankApi } from "../api";
import { SourceResult, TransactionSource } from "./TransactionSource";

/** Pulls transactions from every connected bank through the server. */
export class BankApiSource implements TransactionSource {
  readonly id = "bank";

  async fetch(since: Record<string, string>): Promise<SourceResult> {
    const { accounts, transactions, errors } = await bankApi.sync(since);
    return { accounts, transactions, errors };
  }
}
