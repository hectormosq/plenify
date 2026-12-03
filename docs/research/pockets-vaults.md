# How the bank-data provider exposes multi-currency pockets and vaults

Research for [#112](https://github.com/hectormosq/plenify/issues/112), child of the v2 roadmap map [#91](https://github.com/hectormosq/plenify/issues/91). It feeds the decision in [#96](https://github.com/hectormosq/plenify/issues/96) on whether each pocket becomes its own Account.
Researched 2026-12-03 against the Enable Banking API reference and the PSD2 (account information) API reference that a multi-currency neobank publishes on its developer portal. Where a fact could not be checked against a primary source, it is marked **unverified**.

> The neobank is not named in this public repo. Its developer-portal sources are cited as "the bank's API spec" and were read on 2026-12-03. Identifiers from its examples are paraphrased, not copied.

## Short answer

1. **Each currency balance is its own account.** The bank's API spec returns a list of accounts, each with its own immutable `AccountId` and exactly one `Currency`. Its exchange example books the bought currency on a different `AccountId`. Enable Banking passes this through: every account object has a required, single `currency` and its own `uid` and `identification_hash`. There is no "sub-balance" or parent-account field anywhere in either API.
2. **Interest-bearing savings vaults are also their own accounts**, with `AccountSubType: Savings` (Enable Banking: `cash_account_type: SVGS`). In the bank's example, a savings account has **no IBAN**, only a bank-proprietary internal account id, so Enable Banking will give it `account_id.other` instead of `account_id.iban`.
3. **Plain budgeting pockets (non-interest "set aside" money) are not documented at all.** The account sub-types the bank can return are only `CurrentAccount`, `Savings` and `CreditCard`. Whether pockets show up as extra `CurrentAccount`s, are folded into the main balance, or are hidden is **unverified**. Only a real connection can tell.
4. **Balances are per account**, so per currency and per savings account. There is no balances endpoint that reports pockets inside an account.
5. **Moves between balances are two ordinary transactions, one on each account.** A currency exchange shows as a debit on the source-currency account and a credit on the target-currency account, both with the bank's code `EXCHANGE` and a currency-exchange block (rate, source and target currency). Nothing links the two legs except time, amounts and rate. A move into a savings vault is **unverified**: there is no example, but it most likely uses the code `TRANSFER` with no IBAN on the vault side.

**What this means for #96:** the provider's data already has one Account per currency and per savings vault, each with a stable id and its own balance. "Pocket = own Account, grouped under its parent" matches the data. The grouping has to come from Plenify, because the API has no parent link. Matching by connection plus institution is the only signal available.

## Enable Banking (the adapter's provider)

Source: [Enable Banking API reference](https://enablebanking.com/docs/api/reference/), schemas `AccountResource`, `AccountIdentification`, `GenericIdentification`, `BalanceResource`, `Transaction`, `ExchangeRate`, `BankTransactionCode`.

### Accounts (`AccountResource`, returned in the session)

| Field | What the reference says | Why it matters here |
|---|---|---|
| `uid` | Id for fetching balances and transactions, valid only while the session is `AUTHORIZED` | Per session, so not a stable key (the adapter already knows this) |
| `identification_hash` (required) | "Primary account identification hash" for matching accounts across sessions, even when different users authorised them | Stable key for each currency account and each vault |
| `identification_hashes` | Several possible hashes, based on the account numbers, for fuzzy matching. Not all are guaranteed to be unique | An account with an IBAN plus other numbers gets several |
| `account_id` | `AccountIdentification`: `iban`, or `other` (a `GenericIdentification` with `identification`, `scheme_name` and optional `issuer`) "if iban is not provided" | A vault with no IBAN comes through as `other` |
| `all_account_ids` | "All account identifiers provided by ASPSPs", including the primary one | |
| `cash_account_type` (required) | `CACC` current, `CARD`, `CASH`, `LOAN`, `OTHR`, `SVGS` "Account used for savings" | Tells a savings vault apart from a currency account |
| `currency` (required) | "Specifies the currency of the account" (one value) | One currency per account object, so multi-currency means several accounts |
| `name` | **Account holder name(s)**, not the account's name | See the adapter note below |
| `details` | Account description, "set by the PSU or provided by the ASPSP" | Most likely where a user-given vault or pocket name appears (**unverified**) |
| `product` | The bank's own product name | |
| `credit_limit`, `psu_status`, `usage`, `legal_age` | Not relevant here | |

There is no field linking an account to a parent account.

### Balances (`GET /accounts/{uid}/balances`)

The response is a `balances` array of `BalanceResource`, each with `name` ("Label of the balance"), `balance_amount` (amount and currency), `balance_type` (`CLAV`, `CLBD`, `ITAV`, `ITBD`, `OPAV`, `OPBD`, ...), `reference_date`, `last_change_date_time` and `last_committed_transaction`. The array holds the different balance *types* of one account. Because each account has one currency, the balance is per currency account. The reference does not say whether one account's balances can use different currencies.

### Transactions

Relevant `Transaction` fields: `transaction_amount` and `balance_after_transaction` (amount and currency); `exchange_rate` (`ExchangeRate`: `unit_currency`, `exchange_rate` "the factor used for conversion of an amount from one currency to another", `rate_type`, `contract_identification`, `instructed_amount`); `bank_transaction_code` (`code`, `sub_code`, `description`); `creditor_account` and `debtor_account`; `note` ("the internal note made by PSU").

**Unverified:** whether Enable Banking puts the bank's own code (`EXCHANGE`, `TRANSFER`, `CARD_PAYMENT`) into `bank_transaction_code.code` or `.description`.

## The bank's own PSD2 API (what Enable Banking reads from)

Source: the bank's API spec (OpenAPI 3.1 file on its developer portal), paths `/accounts`, `/accounts/{AccountId}/balances`, `/accounts/{AccountId}/transactions`, and schemas `OBAccount3` and `OBExternalAccountSubType1Code`. It is an Open-Banking-style API (not Berlin Group).

- **Accounts.** `OBAccount3` requires `AccountId` ("The unique and immutable ID to identify the account resource"), `Currency`, `AccountType` (`Personal` / `Business`) and `AccountSubType`. `AccountSubType` can only be `CurrentAccount`, `Savings` or `CreditCard`. There is an optional `Nickname`: "The nickname of the account that the account owner assigns to easily identify the account."
- **Currency.** Each account has one `Currency`. The schema adds: "This value is used only when one account number covers multiple accounts for different currencies". So the bank's model is one account number with several per-currency accounts under it, each with its own `AccountId`.
- **Savings example.** The spec's "Savings Account" example has `AccountSubType: Savings` and only one identifier, using a bank-proprietary "internal account id" scheme whose value equals the `AccountId`. It has **no IBAN**. The current-account example has an IBAN and a domestic account number.
- **Balances.** `GET /accounts/{AccountId}/balances` is per account. The example returns one `InterimAvailable` balance in the account's currency.
- **Transactions.** `GET /accounts/{AccountId}/transactions` is per account. The examples include:
  - `TRANSFER` (code issued by the bank), with `CreditorAccount` / `DebtorAccount` IBANs. One outgoing transfer carries a `CurrencyExchange` block because it was paid out in another currency.
  - `EXCHANGE`: a **credit** on the target-currency account (description "To <currency>"), with `CurrencyExchange` (`SourceCurrency`, `TargetCurrency`, `UnitCurrency`, `ExchangeRate`, `InstructedAmount`) and no counterparty account. The matching debit on the source-currency account is not shown, but follows from each currency being its own account.
  - `CARD_PAYMENT`, with merchant and card details.
  - There is **no example of a move into a savings vault or pocket**.
- **History limit.** Full history is available only in the first 5 minutes after consent. After that, only the last 90 days, and at most 4 unattended fetches per account per 24 hours. This applies to each currency account and vault separately.
- **Changelog.** A December 2025 notice announced changes for March 2026 (credit-card `AccountSubType` was returned as `Loan`, plus auth-config changes). Nothing about pockets or vaults.

The bank's product pages describe pockets as sub-accounts "under your main account" for setting money aside. They describe the interest-bearing savings as separate from pockets (pockets replaced the older "vaults" naming). These are marketing pages, seen only as search snippets (**unverified**), not API docs. They do not say what an aggregator sees.

## Notes for the current adapter

`server/src/banking/providers/enableBanking/mapper.ts`:

- **`mapAccount` uses `account.name` as the display name, but in Enable Banking `name` is the holder's name.** For a multi-currency bank, every currency account and vault would show up with the user's own name. A better fallback order is `details` → `product` → `"<institution> <currency>"`. Add `cash_account_type` (savings or not) to the label.
- **`maskIban` returns nothing for vaults** (no IBAN). Show `account_id.other.identification` masked, or nothing.
- **`currency` defaults to `"EUR"` when missing**, but it is required in the reference, so the fallback should never be needed.
- **`matchKey = identification_hash`** works per currency account and per vault, since each has its own primary hash.
- **Exchanges and vault moves will import as two unrelated transactions** (an outflow on one account, an inflow on another). They need the Transfer pairing from the glossary to avoid counting as spending or income. Clues to pair on: same connection, opposite sign, close timestamps, and an `exchange_rate` block on exchanges.

## Open questions only a real connection can answer

These are cheap to settle: authorise the private connection once and log the raw `/accounts` and `/transactions` responses (locally, never committed).

1. Do non-savings pockets appear as accounts at all, and with which `cash_account_type`?
2. Does a vault's or pocket's user-given name come through in `details`?
3. What do moves into or out of a vault look like (code, description, counterparty)?
4. Does the consent screen let the user pick which currency accounts and vaults to share? Enable Banking's session returns only the accounts the user authorised.

## Sources

- Enable Banking, [API reference](https://enablebanking.com/docs/api/reference/), read 2026-12-03.
- The bank's PSD2 / Open Banking API spec (OpenAPI 3.1 file on the bank's developer portal), read 2026-12-03. Not linked here to keep the bank unnamed.
- The bank's developer changelog post of December 2025 on Open Banking changes, read 2026-12-03. Not linked, same reason.
