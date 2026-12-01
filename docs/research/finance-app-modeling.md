# How reference finance apps model splits, exclusions, transfers and accounts

Research for [#94](https://github.com/hectormosq/plenify/issues/94) (child of the v2 roadmap map #91). Researched 2026-12-01.

The goal is to give later design decisions a menu of options. It does not choose one.

Apps covered: **Fintonic**, **YNAB**, **Monarch Money**, **Copilot Money**, plus **Lunch Money** and **Actual Budget**. Actual Budget is open source and local-first, so it is the closest match to Plenify's architecture.

Sources are the official help centers and docs, linked inline. The section "What could not be verified" lists where the primary source could not be read and a search-engine summary of it was used instead.

## Plenify today (for contrast)

- `Transaction` (`client/app/models/transaction.ts`) has `transactionType: INCOME | EXPENSE`, a signed `amount`, and an optional free-text `account`. Categories are linked through the `transactionCategories` junction table.
- The overview nets income against expense per category. That is correct per category, but it inflates the global income and expense totals when a reimbursement or a transfer is counted as income.
- Plenify has no Account entity, no transfer link, no exclusion flag, and no split.

---

## 1. Splitting a transaction

| App | Model | Notes |
|---|---|---|
| YNAB | One transaction with a total amount and **split lines**. Each line has its own payee, category, memo and amount. A line can be a **transfer** to another account. | Leftover money can be auto-distributed. Leaving every line at 0 splits the total evenly. ([YNAB: Split Transactions](https://support.ynab.com/en_us/split-transactions-a-guide-SJLEKwY0q.md)) |
| Copilot | **Parent** plus **child** transactions. The parent splits in half by default, and you can add more children. Each child can be recategorized, **excluded**, or given its own **type**, for example Income for a work reimbursement inside a paycheck. | Removing children lowers the parent amount. ([Copilot: Splitting transactions](https://intercom.help/copilotmoney/en/articles/5325255-splitting-transactions)) |
| Monarch | Splits into parts that are categorized and managed independently. "Smart Split" rules split automatically by merchant, amount, account or category, using a fixed amount or a percentage. They can apply to existing transactions or only to future ones. | ([Monarch: Splitting Transactions](https://help.monarch.com/hc/en-us/articles/360050178492-Splitting-Transactions), [Monarch: Smart Split announcement](https://www.monarch.com/review-on-the-go-and-smart-split)) |
| Lunch Money | Split parts are separate rows that link back to the original. **Unsplit** brings the original back as a single entry, and one bulk-unsplit option deletes the parent permanently. A separate concept, **groups**, bundles several transactions into one row without changing their data. | ([Lunch Money: transaction types](https://support.lunchmoney.app/finances/transactions/transaction-types)) |
| Fintonic | No primary source found for splitting. | See "What could not be verified". |

**Patterns**

- **A. Parent with child lines, where the parent holds the bank amount** (YNAB, Copilot, Actual). The bank line stays intact for reconciliation and import deduplication. Reports read the children, never the parent.
- **B. Replace the original with independent rows** (Lunch Money, optionally). This is simpler to query. Undoing the split needs a back-reference to the original, or the original is lost.
- A split line usually carries **everything a transaction can**: category, amount, note, and in Copilot and YNAB its own type, exclusion or transfer target. That is what makes splits useful for reimbursements (see section 4).

**Trade-offs for Plenify**

- Plenify already has a `transactionCategories` junction. It could carry an amount per row, which makes a "light split" with categories only. But that cannot hold a per-part type, exclusion or note, and Copilot and YNAB both use those.
- A parent/child model keeps imports simple. The Issue #57 upload flow deduplicates on the bank line, and that line stays a single row.

## 2. Marking a transaction as "not counted"

| App | Mechanism | Scope of the effect |
|---|---|---|
| Fintonic | A **"No computable" category family** with subcategories: transfers between own accounts, investments, credit/debit card, other charges and credits. You set it with "Recategorizar". | Not income or expense, and not counted in totals or charts. The Análisis screen shows a separate category breakdown for "no computables". ([Fintonic help: categories in Análisis](https://fintonic.ladesk.com/272506-D%C3%B3nde-veo-mis-gastos-e-ingresos-por-categor%C3%ADas)) |
| Copilot | An **Exclude** option in the category picker, on the transaction or on one split child. | Kept out of spending totals everywhere. Can optionally be added back into Cash Flow. Filterable. Recurring transactions cannot be excluded. ([Copilot: Excluded transactions](https://help.copilot.money/en/articles/9718801-excluded-transactions), [Copilot: Transactions FAQ](https://help.copilot.money/en/articles/10761907-transactions-faq)) |
| Monarch | **Hide transaction** works per transaction and can be set by a rule. Separately, **exclude a category from the budget** works per category. | Hiding removes the transaction from the list, cash flow, reports and budget. Balances and **net worth are unchanged**. Excluding a category only affects the budget, so it still counts in cash flow and spending. ([Monarch: Hiding or Unhiding Transactions](https://help.monarch.com/hc/en-us/articles/4405041904916), [Monarch: Budget](https://help.monarch.com/hc/en-us/articles/360048883631-Budget)) |
| Lunch Money | Exclusion is a **category property**: "Exclude from budget" and "Exclude from totals". The default "Payment, Transfer" category has both set. | Follows from the category. ([Lunch Money: transactions](https://support.lunchmoney.app/finances/transactions/transactions)) |
| YNAB | No exclude flag. Off-plan behaviour comes from **account type**: tracking and loan accounts are outside the plan and show only in Net Worth. | ([YNAB: Account Types](https://support.ynab.com/en_us/account-types-an-overview-BkmGM0qCq.md)) |

**Patterns**

- **A. Exclusion as a category (or category property)** (Fintonic, Lunch Money, Monarch's category exclude). There is one place to set it, and import rules that assign categories get exclusion for free. The cost is that the transaction loses its "real" category. A refund you exclude can no longer also be "Food".
- **B. Exclusion as a per-transaction flag, independent of category** (Copilot, Monarch hide). The real category is kept, which is useful for "this was a Food charge but don't count it". It needs a flag column, and every aggregation must respect it.
- In every app, **exclusion never touches account balance or net worth**. This matches Plenify's GLOSSARY definition of an Excluded transaction.

## 3. Transfers between your own accounts

| App | Model | Detection and matching |
|---|---|---|
| YNAB | A **linked pair**. It shows once in Spending and in both account registers. Payee is "Transfer: \<account\>". Between two on-plan accounts it has no category. From an on-plan account to a tracking account it needs a category, because money leaves the plan. | The first imported transfer comes in as a regular transaction. If you enter it by hand first, the import **auto-matches** it. Changing the payee to the transfer account converts it. After that, the same bank payee becomes a transfer automatically. Approving one side approves the other. ([YNAB: Transfer Transactions](https://support.ynab.com/en_us/transfer-transactions-a-guide-HJOsZz4Jj.md)) |
| Actual Budget | A **linked pair**. Payee, amount, notes and schedule stay in sync. Cleared status, category and date are independent per side. Date sync is optional. | Import one account, create the transfer, then import the other, and it reconciles to the transfer. Or select two existing transactions and choose **"Make transfer"**. This needs different accounts and equal, opposite amounts. ([Actual: Transfers](https://actualbudget.org/docs/transactions/transfers/)) |
| Copilot | A **transaction type** "Internal Transfer", alongside Regular and Income. It cannot be categorized, and it is excluded from spending budgets. | Set manually from the type menu, optionally with a **name-based rule** for similar transactions. The help center does not describe automatic pair detection. ([Copilot: Transaction types](https://help.copilot.money/en/articles/3971267-transaction-types)) |
| Monarch | A **category group of type "Transfers"**. The default categories include Credit Card Payment, and you can add custom transfer categories. Transfers are excluded from budget and spending. | The help center does not describe linking the two sides. See "What could not be verified". ([Monarch: Custom categories and groups](https://help.monarch.com/hc/en-us/articles/360048883771-Creating-Custom-Categories-and-Groups), [Monarch: Default Categories](https://help.monarch.com/hc/en-us/articles/360048883851)) |
| Lunch Money | A "Payment, Transfer" category that is excluded from totals. Both legs can be **grouped** into one row. | Manual grouping. ([Lunch Money: transactions](https://support.lunchmoney.app/finances/transactions/transactions)) |
| Fintonic | A "No computable > traspasos y transferencias" subcategory. | Categorization, not linking. |

**Patterns**

- **A. Linked pair: one logical transfer, two account legs** (YNAB, Actual). This is the most correct for per-account balances, and it gives a natural "Make transfer" action and import matching. It requires a first-class **Account** entity, because the link points to an account.
- **B. Type or flag on each leg, no link** (Copilot) or **a transfer category** (Monarch, Lunch Money, Fintonic). This works without real accounts and without both legs present. The cost is that nothing checks that the two legs balance, and a lone leg is just "excluded".
- **Matching heuristics** in the docs are simple. Actual requires different accounts plus equal and opposite amounts. YNAB matches a hand-entered transfer against the import and learns from payee names. No source documents a date window. A candidate rule for Plenify would be: same absolute amount, opposite sign, different account, dates within N days, and the user confirms.

**Trade-offs for Plenify.** With only a free-text `account` field, pattern A means promoting `account` to an entity first. Pattern B (a "Transfer" type, flag or category) works today, and a link between legs could be added later.

## 4. Reimbursements (pay 100 € for dinner, friends pay back 75 €)

None of the apps has a first-class "reimbursement" object. All of them reuse splits, categories or transfers.

| App | Documented approach |
|---|---|
| Copilot | **Categorize the incoming money into the original purchase's category** as a Regular transaction, not Income. If needed, **backdate it to the purchase month**. If the reimbursement sits inside a larger deposit, split it and set that part to Regular in the original category. ([Copilot: Refund and reimbursement transactions](https://help.copilot.money/en/articles/5325170-refund-and-reimbursement-transactions)) |
| YNAB | Budget-centric approaches: assign up front, overspend temporarily, or pre-fund a reimbursement category. In Income v Expense, inflows categorized to an expense category (for example a refund to Clothing) **appear in Expenses, not Income**. For loans to friends repaid over time, use a **tracking (asset) account** that starts at the amount owed, and record each repayment as a transfer into cash. For shared bills, Splitwise "I Pay" split lines go to a "Splitting" category. ([YNAB: Reimbursements](https://support.ynab.com/en_us/reimbursements-in-ynab-H1W7ilhC5.md), [YNAB: Income v Expense](https://support.ynab.com/en_us/income-v-expense-Byu1BYWRq.md), [YNAB: Loans to family and friends](https://support.ynab.com/en_us/tracking-loans-to-family-and-friends-rkOkPvYPgx.md), [YNAB: Splitwise](https://support.ynab.com/en_us/splitwise-and-ynab-a-guide-H1GwOyuCq.md)) |
| Lunch Money | **Split the purchase**, and put the friends' share in a "Reimbursed" category that is excluded from totals and budgets. (From a search summary of the Lunch Money knowledge base; see "What could not be verified".) |
| Fintonic, Monarch | Not documented in the sources read. |

The 100 € / 75 € example under each pattern:

- **A. Net the inflow into the expense category** (Copilot, YNAB reporting). Record −100 € in Restaurants and +75 € in Restaurants, so the category nets to 25 €. Global totals show **25 € expense and 0 € income**, but only if aggregation sums by category sign rather than by transaction type. This is the fix for Plenify's inflated totals: a positive amount in an expense category reduces expense instead of adding income.
- **B. Split the outflow at purchase time** (Lunch Money, YNAB Splitwise). Record −25 € in Restaurants and −75 € as excluded or receivable. When the 75 € arrives, mark it excluded or as a transfer from the receivable. Expense is right immediately, but it needs splits plus exclusion.
- **C. Receivable account** (YNAB tracking account). The 75 € moves to a "Friends owe me" account, and the repayment is a transfer back. This gives the most bookkeeping accuracy and shows what is still owed. It needs accounts and transfers.

## 5. Accounts and net worth

| App | Account kinds | Manual vs synced | Net worth |
|---|---|---|---|
| YNAB | Cash, Credit (in plan). Loan, Tracking asset or liability (off plan). | Linked or unlinked. YNAB says tracking accounts are often "more reliable" updated manually. | Net Worth report includes all accounts, filterable. Tracking and loan activity shows **only** in Net Worth, so the monthly income-minus-expense figure won't match the change in net worth. ([YNAB: Account Types](https://support.ynab.com/en_us/account-types-an-overview-BkmGM0qCq.md), [YNAB: Net Worth](https://support.ynab.com/en_us/net-worth-BkwQO5WA5.md)) |
| Actual Budget | **On-budget** (categorized, affects budget) vs **off-budget** (uncategorized, balance-only: investments, mortgage). | Local account or bank sync. Created with a current balance. | Balance over time. ([Actual: Accounts](https://actualbudget.org/docs/accounts/)) |
| Monarch | Synced and **manual** accounts. | A manual balance is edited directly. Balance history can be uploaded by CSV, for synced or manual accounts. Adding a manual transaction to a **synced** account does **not** change its balance, because the bank is the source of truth. For manual accounts, an import can optionally adjust the balance. | Net worth timeline from balance history. ([Monarch: Manual Accounts](https://help.monarch.com/hc/en-us/articles/360058187072), [Monarch: Manually Edit an Account Balance](https://help.monarch.com/hc/en-us/articles/32368722344212-Manually-Edit-an-Account-Balance), [Monarch: Import Balance History](https://help.monarch.com/hc/en-us/articles/14882425704212)) |
| Copilot | Depository and investment count as assets. Credit card and loan count as debt. | Manual accounts: you edit **today's balance**, and history starts at creation with no backfill. Manual investment accounts can track **holdings** for a live estimate. | Accounts can be excluded from the Net Worth chart total. ([Copilot: Understanding manual accounts](https://help.copilot.money/en/articles/10682991-understanding-manual-accounts), [Copilot: Accounts tab](https://help.copilot.money/en/articles/6213732-accounts-tab-overview), [Copilot: Holdings](https://help.copilot.money/en/articles/6097003-tracking-holdings-with-manual-accounts)) |
| Fintonic | Aggregates bank accounts via its data-access service. | Synced. | Not researched in depth. |

**Two ways to get an account balance**

- **A. Derived**: balance = opening balance + sum of transactions (YNAB, Actual). This is consistent and works offline. It drifts if imports have gaps or duplicates, which is why reconciliation features exist.
- **B. Stated**: a balance snapshot entered by the user or reported by the bank (Monarch, Copilot manual accounts, synced accounts generally). This stays correct even with incomplete transaction history. Net worth needs a balance-history table, and a stated balance does not agree with the transaction sum.
- A hybrid is common. Monarch keeps snapshots for synced accounts, and for manual accounts a transaction import can optionally adjust the balance.

**Second axis: does the account participate in income/expense?** YNAB's on/off plan and Actual's on/off budget make an account-level "counts toward cash flow" flag. Transfers into an off-budget account then count as spending (YNAB requires a category), or are modeled explicitly.

---

## Options for Plenify (to be decided in grilling)

These are not recommendations, just the design space the reference apps outline.

1. **How income and expense are aggregated.** Today the transaction type decides. The alternative is to let the category decide, and treat a positive amount in an expense category as negative expense (Copilot and YNAB behaviour). This fixes reimbursement inflation without new entities.
2. **Exclusion.**
   - (a) a category or category group of kind "not counted" (Fintonic, Lunch Money)
   - (b) a per-transaction `excluded` flag that keeps the category (Copilot, Monarch hide)
   - (c) both
3. **Transfer.**
   - (a) a third `TransactionType.TRANSFER`, with each leg standalone (Copilot)
   - (b) a transfer category or kind (Monarch, Fintonic)
   - (c) a linked pair with a `transferId` or counterpart reference, which requires an Account entity (YNAB, Actual)

   The detection candidate is the "Make transfer" rule: equal and opposite amounts in different accounts, plus a date window, with the user confirming.
4. **Split.**
   - (a) an amount per row on `transactionCategories`, categories only
   - (b) a parent with full child transactions (YNAB, Copilot, Actual)
   - (c) replace the original with independent rows plus a back-reference (Lunch Money)
5. **Account.**
   - (a) keep free text
   - (b) an Account entity with a derived balance (opening balance + transactions)
   - (c) an Account entity with stated balance snapshots for net worth
   - (d) a hybrid, plus an optional on/off-budget flag

   The local-first architecture with Drive sync favours derived balances (b). A future bank sync would supply stated balances.
6. **Reimbursement.**
   - (a) net into the original category, optionally backdated (needs option 1)
   - (b) split at purchase plus exclusion
   - (c) a receivable account with transfers (needs options 3c and 5)

**Dependencies.** 3c and 6c need 5b or 5c. 6a needs 1. 6b needs 2 and 4. Option 1 is the cheapest change that addresses the inflated-totals problem described in #91.

## What could not be verified

- **Fintonic.** The official help article "Tengo un movimiento que no quiero contabilizar como gasto o ingreso" (`ayuda.fintonic.com/hc/es/articles/360015831498`) did not resolve (DNS failure). The description of "No computable" (its subcategories, and that it is excluded from totals and charts) comes from a search-engine summary of that page and of fintonic.mx support. The one page read directly (fintonic.ladesk.com) confirms that "no computables" has its own breakdown in Análisis, but does not define it. No source was found for Fintonic splits, reimbursements or transfer matching.
- **Monarch.** Help center pages returned HTTP 403 to the fetcher. Hiding, split, transfer-group, manual-account and balance-history claims come from search-engine summaries of the official help.monarch.com pages. The Smart Split page was read directly. **Whether Monarch links the two legs of a transfer is unverified.** One user forum post says it does not, but that is not authoritative.
- **Lunch Money.** The "Reimbursed" category and "Exclude from totals" property claims come from a search summary of the Lunch Money knowledge base. The transaction-types page, read directly, covers only splits, groups and recurring.
- **YNAB.** The reimbursements article was read, but it does not say how a reimbursement inflow is categorized. The sub-article "Organizing and Tracking Your Reimbursements" was not read. Income v Expense confirms that expense-category inflows sit under Expenses, but not explicitly that they are netted.
- **Copilot.** The excluded-transactions article does not say how exclusion affects budgets or net worth. Automatic detection of internal-transfer pairs is not documented.
- **Firefly III** (double-entry, with withdrawal, deposit and transfer types) was considered as a reference, but its docs returned 403 and it is not included.
