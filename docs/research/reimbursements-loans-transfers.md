# How bookkeeping records reimbursements, loans and money sent to others

Research for [#109](https://github.com/hectormosq/plenify/issues/109) (child of the v2 roadmap map #91). Researched 2026-12-02.

It builds on [#94](https://github.com/hectormosq/plenify/issues/94) ([findings](https://github.com/hectormosq/plenify/blob/research/finance-app-modeling/docs/research/finance-app-modeling.md)), which covered how reference apps model splits, exclusions, transfers and accounts. This file covers what happens to the **numbers** in three cases, and which option needs the least effort from the user.

Terms follow `client/GLOSSARY.md`: **Transaction**, **Category**, **Account**, **Split**, **Excluded transaction**, **Transfer**. A new term is used here: **receivable**, meaning money owed to the user. It is not in the glossary yet.

Sources are accounting references (IRS Publication 538, AccountingTools, AccountingCoach) and the official help docs of the apps, linked inline. "What could not be verified" lists where a claim comes from a search-engine summary instead of the page itself.

---

## 0. Accounting background

**Cash basis vs accrual basis.**

- Cash method: "you generally report income in the tax year you receive it" and "deduct expenses in the tax year in which you pay the expenses." ([IRS Pub. 538](https://www.irs.gov/publications/p538))
- Accrual method: "you generally report income in the tax year you earn it, regardless of when payment is received" and "deduct expenses in the tax year you incur them, regardless of when payment is made." ([IRS Pub. 538](https://www.irs.gov/publications/p538))
- The **matching principle** "requires that revenues and any related expenses be recognized together in the same reporting period". It is "one of the most essential concepts in accrual basis accounting", and "the matching principle is ignored when you use the cash basis of accounting." ([AccountingTools: Matching principle](https://www.accountingtools.com/articles/the-matching-principle))

The cross-month mismatch in case 1 (60 out this month, 40 back next month) is exactly what cash basis produces and accrual basis avoids.

**Receivables.** Accounts receivable is "money due to a seller from buyers who have not yet paid". It is recorded as a debit to accounts receivable, "an asset account", and when cash comes in it is "a debit to the cash account and a credit to the accounts receivable account". ([AccountingTools: Accounts receivable](https://www.accountingtools.com/articles/accounts-receivable))

**Loans.**

- Lender: loans receivable is "the primary asset account of a lender". Lending debits Loans Receivable. Each repayment credits Loans Receivable for the principal and Interest Income for the interest. ([AccountingTools: Loans receivable](https://www.accountingtools.com/articles/loans-receivable))
- Borrower: loan proceeds are "recorded with a debit to Cash and a credit to a liability account", and "any repayment of the principal amount will not be an expense". Only interest is an expense. ([AccountingCoach: Principal payment](https://www.accountingcoach.com/blog/principal-payment-financial-statement))
- Money that is never repaid: under the direct write-off method the entry is "a debit to the bad debt expense account and a credit to the accounts receivable account". If it is later paid after all, the company "reverses the write-off entry and records the cash received". ([AccountingTools: How to write off a bad debt](https://www.accountingtools.com/articles/how-to-write-off-a-bad-debt.html)) The direct method breaks the matching principle (the expense lands when you give up, not when the money left), but it is the simple method used by small businesses. ([AccountingTools: Direct write-off method](https://www.accountingtools.com/articles/what-is-the-direct-write-off-method.html), search summary)

**The rule that ties all three cases together.** Whether money that leaves is an expense depends on one thing: **does the user have a right to get it back?**

- Yes: it is an asset (a receivable). Cash goes down, the receivable goes up, and net worth does not change. No expense.
- No: it is an expense. Net worth goes down.
- Once the right is given up (a loan is forgiven), the remaining receivable becomes an expense at that moment.

---

## 1. Shared expense paid up front, repaid later

**Example.** The user pays 60 for a group dinner on 30 November. Their own share is 20. Friends repay 40 on 2 December. The user starts with 1,000 in cash.

### What double-entry accounting does

| Date | Debit | Credit |
|---|---|---|
| 30 Nov | Restaurants (expense) 20; Receivable "friends" (asset) 40 | Cash 60 |
| 2 Dec | Cash 40 | Receivable "friends" 40 |

The expense is 20 in November and nothing in December. The repayment is never income. Net worth is 980 at both month-ends: in November it is cash 940 + receivable 40.

On a pure cash basis there is no receivable, so the 40 would appear only when it arrives, in December.

### What the apps document

| App | Documented approach | Source |
|---|---|---|
| Copilot | Put the incoming money **in the same category as the original purchase**, as a Regular transaction, not Income. "Edit the date on the refund transaction to match the date of the original transaction" when the purchase was in an earlier month. If the repayment is inside a larger deposit, split it and change that part from Income to Regular. | [Copilot: Refund and reimbursement transactions](https://help.copilot.money/en/articles/5325170-refund-and-reimbursement-transactions) |
| YNAB | Three budget approaches: assign money up front (recommended), overspend temporarily (credit cards only), or pre-fund a reimbursement category. In reports, inflows in an expense category "appear in the Expenses section instead of Income", so they reduce that category. | [YNAB: Reimbursements](https://support.ynab.com/en_us/reimbursements-in-ynab-H1W7ilhC5.md), [YNAB: Income v Expense](https://support.ynab.com/en_us/income-v-expense-Byu1BYWRq.md) |
| Actual Budget | A return should "flow directly back to the category that was used to purchase it". For reimbursements, add the repayment to the account that received it with the category used for the spending. If it arrives in a later month, turn on "Rollover overspending" for that category. For people sharing costs, a "Partner Reimbursements" category is applied to the spending category, and if repayment is immediate the two "zero each other out". | [Actual: Returns and reimbursements](https://actualbudget.org/docs/budgeting/returns-and-reimbursements), [Actual: Joint accounts](https://actualbudget.org/docs/budgeting/joint-accounts/) |
| Lunch Money | Two options. **Group** the friends' repayments with the original bill, so the grouped row shows only the user's share. Or **split** the bill and put the friends' part in a "Reimbursed" category with the "Exclude from totals" and "Exclude from budget" properties. "Exclude from totals" means the category "will not be counted towards total spending or income calculations and summaries". | [Lunch Money: Transactions FAQ](https://support.lunchmoney.app/finances/transactions/transactions), [Lunch Money: Category properties](https://support.lunchmoney.app/setup/categories/category-properties) |
| Monarch | A return goes in the same category as the purchase and offsets it. There is a default "Reimburse" tag, and a rule can hide reimbursements from budgets and reports. | Search summaries of [Creating your budget](https://help.monarch.com/hc/en-us/articles/360048883631-Creating-Your-Budget-in-Monarch), [Tags](https://help.monarch.com/hc/en-us/articles/4409690120596-Organizing-Transactions-with-Tags), [Hiding transactions](https://help.monarch.com/hc/en-us/articles/4405041904916-Hiding-or-Unhiding-Transactions). Not read directly. |
| Fintonic | No documented reimbursement approach found. Its "No computable" category family can keep a movement out of totals (from #94). | See "What could not be verified". |

The common default across the apps is **net into the original category**. Only Copilot adds backdating. Lunch Money adds split plus exclusion. YNAB uses a receivable only for longer-term loans (case 2).

### How each option changes the numbers

Plenify today counts the 40 as income.

| Option | Nov expense | Nov income | Dec expense | Dec income | Restaurants Nov / Dec | Net worth end Nov / end Dec | User effort |
|---|---|---|---|---|---|---|---|
| **0. Today: repayment as income** | 60 | 0 | 0 | 40 | −60 / 0 (and 40 of "income") | 940 / 980 | None, but totals are wrong: income and expense both inflated by 40 |
| **A. Net into category** (cash basis) | 60 | 0 | −40 (net) | 0 | −60 / +40 | 940 / 980 | Pick the category on the repayment. Two-month total is right (20); each month is wrong |
| **B. Net into category + backdate to 30 Nov** (Copilot) | 20 | 0 | 0 | 0 | −20 / 0 | 980 / 980 (the cash balance on 30 Nov no longer matches the bank) | Pick category and change the date. Breaks bank reconciliation and import dedup, which key on the bank date |
| **C. Split + exclusion** (Lunch Money) | 20 | 0 | 0 | 0 | −20 / 0 | 940 / 980 | Split at purchase, exclude at repayment. Nothing shows what is still owed |
| **D. Receivable Account** (double-entry, YNAB-style) | 20 | 0 | 0 | 0 | −20 / 0 | 980 / 980 | Split at purchase into a Transfer to the receivable; mark the repayment as a Transfer from it. Shows what is still owed. Needs Account and linked Transfers |

Notes:

- Options B, C and D all give the accrual answer for monthly totals (20 in November). Only D also gives the accrual answer for net worth.
- In YNAB, a transfer from a budget account to a tracking account "require[s] a category", and Income v Expense includes those transfers unless the user unchecks them ([YNAB: Income v Expense](https://support.ynab.com/en_us/income-v-expense-Byu1BYWRq.md)). So even YNAB's receivable route does not give clean totals by default.
- If the friends never pay, A leaves the 60 as the expense, which happens to be correct. C leaves 40 permanently excluded (understated expense). D leaves 40 in the receivable until written off as an expense.

### Recommendation for Plenify

**A, plus an optional link from the repayment to the original Transaction ("this repays…").**

- A needs no new entity. It falls out of the #94 recommendation to total categories by the sign of the amount instead of `transactionType`. Over any period that contains both legs, the result is correct.
- The link fixes the month mismatch **without changing the bank date**. Reports attribute the linked inflow to the month of the expense it repays. The bank date stays as imported, so import dedup and future bank sync keep working. This is a better variant of Copilot's backdating, which changes the date itself.
- Effort: one tap. Plenify can suggest candidates: recent expenses in the same category, larger than the inflow, within a short window before it. With no link, the result is still A, which is acceptable.
- C and D cost an extra step at purchase time, when the user often does not yet know who will repay what. That is the moment users are least likely to do extra work. Keep D for real loans (case 2).

---

## 2. Loans given and received

**Example.** The user lends 60 to a friend in November. The friend repays 40 in December. In January the user forgives the remaining 20.

### What double-entry accounting does

| When | Debit | Credit | Effect |
|---|---|---|---|
| Lend (Nov) | Loan receivable 60 | Cash 60 | No expense. Net worth unchanged |
| Repaid (Dec) | Cash 40 | Loan receivable 40 | No income. Net worth unchanged |
| Forgiven (Jan) | Bad debt or gift expense 20 | Loan receivable 20 | Expense of 20 in January. Net worth −20 |
| Interest, if any | Cash | Interest income | Only interest is income |

Borrowing is the mirror image. Cash in is a liability (loan payable), not income. Repaying the principal reduces the liability and is "not an expense". Only interest is an expense. ([AccountingTools: Loans receivable](https://www.accountingtools.com/articles/loans-receivable), [AccountingCoach: Principal payment](https://www.accountingcoach.com/blog/principal-payment-financial-statement), [AccountingTools: Bad debt write-off](https://www.accountingtools.com/articles/how-to-write-off-a-bad-debt.html))

### What the apps document

| App | Documented approach | Source |
|---|---|---|
| YNAB | Two options. (1) **Scheduled inflows** for each expected repayment, with the outstanding balance kept in the memo. (2) A **tracking (asset) account** that starts at the loan amount. Each repayment is a transfer from it to cash, and the loan is repaid "once the balance of that tracking account is zero". YNAB's Loan Planner "is only for debt that you owe to a lender". The article does not cover borrowing, forgiveness or categories. | [YNAB: Tracking loans to family and friends](https://support.ynab.com/en_us/tracking-loans-to-family-and-friends-rkOkPvYPgx.md) |
| Actual Budget | No loan-to-a-person guide. Off-budget accounts "track balances over time" and their transactions cannot be categorized. A transfer between an on-budget and an off-budget account takes a category on the on-budget side. | [Actual: Accounts](https://actualbudget.org/docs/accounts/), [Actual: Transfers](https://actualbudget.org/docs/transactions/transfers/) |
| Copilot | No loan guidance. Its types are Regular, Income and Internal Transfer ("money you move between accounts"), and only Income and Internal Transfer are excluded from spending budgets. A loan to a person fits none of them exactly. The nearest documented tool is Exclude (from #94). | [Copilot: Transaction types](https://help.copilot.money/en/articles/3971267-transaction-types) |
| Lunch Money | No loan guidance. The "Exclude from totals" category property is documented for "payments and/or transfers between accounts, or reimbursable items". | [Lunch Money: Category properties](https://support.lunchmoney.app/setup/categories/category-properties) |
| Monarch | No loan-to-a-person guidance found. Hide, or a Transfers-type category, keeps a movement out of budgets (from #94). | See "What could not be verified". |
| Fintonic | No loan guidance found. "No computable" keeps a movement out of totals (from #94). | See "What could not be verified". |

### How each option changes the numbers

| Option | Nov | Dec | Jan | Net worth end Nov / Dec / Jan | What is still owed? |
|---|---|---|---|---|---|
| **0. Today: out = expense, in = income** | expense 60 | income 40 | 0 | 940 / 980 / 980 | Not visible. Expense and income both inflated |
| **E. Exclude both legs** (no-computable / Excluded transaction) | 0 | 0 | 0 | 940 / 980 / 980 | Not visible. The forgiven 20 never becomes an expense unless the user reclassifies it |
| **E + counterparty** (exclude both legs, tag each with "who") | 0 | 0 | expense 20 (reclassify) | 940 / 980 / 980 | Sum of the tagged legs per person: 60 − 40 = 20 |
| **D. Receivable Account** (YNAB tracking account, double-entry) | 0 | 0 | expense 20 (write-off) | 1,000 / 1,000 / 980 | The Account balance: 20 |

Borrowing works the same way with a payable: E keeps both legs out of totals, and D adds a liability Account whose balance is what the user still owes.

### Recommendation for Plenify

**E + counterparty now, D later if an Account entity arrives.**

- Mark both legs as **Excluded transactions** (or a "Loan" category with an exclusion kind), and add an optional "with whom" field. Monthly totals are correct right away, and the amount still owed per person can be **derived** by summing the tagged legs. No Account entity is needed.
- When a loan is forgiven, the user turns the remainder into an expense: split the original loan Transaction and move the forgiven part to a normal category such as Gifts. This matches the direct write-off idea.
- Net worth only counts cash, so it reads low while a loan is outstanding (940 instead of 1,000 in November). For a single user with occasional small loans this is a fair trade. Once Plenify has an Account entity, a receivable or payable Account (D) fixes it, and the counterparty sums map onto it directly.
- Large formal loans (a mortgage or car loan) are out of scope here. Those are Accounts with their own balance (#94, section 5).

---

## 3. Money sent to family or others (gifts, support, paying someone's debt)

**Example.** The user sends 60 to a relative in November as support, with no expectation of repayment.

### What double-entry accounting does

There is no right to get the money back, so there is no asset. It is an expense (Debit Gifts or Support 60, Credit Cash 60). Net worth falls by 60 permanently. The same applies when the user pays a debt **on someone's behalf** as a gift: the creditor is irrelevant, and it is an expense in the user's books. If the user expects to be repaid, it is case 2 instead.

Money received as a gift is income for the receiver.

### What the apps document

None of the apps has a special mechanism for gifts. Copilot's definition covers it: "Money you spend ... is considered a Regular transaction" ([Copilot: Transaction types](https://help.copilot.money/en/articles/3971267-transaction-types)). In YNAB, gift money received is an inflow that can carry a payee such as "Gift Money" (search summary of [YNAB: Adding income and other inflows](https://support.ynab.com/en_us/how-to-add-income-and-other-inflows-H1ZNjfZJi)). Gifts are an ordinary expense category everywhere.

### How each option changes the numbers

| Option | Nov expense | Gifts/Support (Nov) | Net worth end Nov |
|---|---|---|---|
| **Expense in a Gifts or Support category** | 60 | −60 | 940 |
| Excluded (wrong) | 0 | 0 | 940. Spending understated by 60 |
| Transfer (wrong) | 0 | 0 | 940. The relative's account is not the user's Account |

### Recommendation for Plenify

**A plain expense Category ("Gifts and support"). Nothing new to build.** If the support is regular, it is a recurring expense like any other. The only risk is users wrongly marking these as Transfers or exclusions. The glossary already says a Transfer is "between two of the user's own Accounts", which rules that out.

---

## Summary of recommendations

| Case | Accounting answer | Lowest-effort option for Plenify | Needs |
|---|---|---|---|
| 1. Shared expense repaid later | Own share = expense; others' share = receivable | Net the repayment into the original Category, with an optional link to the original Transaction so reports use the original month (bank date unchanged) | Total categories by sign (#94 option 1); an optional `reimbursesId` link |
| 2. Loans given or received | Receivable or payable, never income or expense; forgiven part = expense | Excluded transactions with an optional counterparty, owed amount derived per person; receivable Account later | Excluded transaction (#94 option 2); counterparty field; later an Account entity |
| 3. Gifts and support | Expense | Ordinary expense Category | Nothing |

What would change these recommendations:

- If the user wants **net worth** to be right at every month-end, case 1 and case 2 need receivable Accounts (D), which in turn need the Account entity and linked Transfers.
- If repayments usually arrive **inside larger deposits**, case 1 needs Splits as well.
- If most shared costs are known **at purchase time** (for example, a fixed split with one housemate), split + exclusion (C) or a receivable (D) at purchase becomes cheap enough to prefer.

---

## What could not be verified

- **Monarch.** Help pages were not read directly (they returned HTTP 403 in #94). The return, "Reimburse" tag and hide-rule claims come from a search-engine summary of help.monarch.com. No Monarch guidance on loans to people was found.
- **Fintonic.** No official help page on reimbursements, loans or gifts was found. Searches returned only loan-marketing and complaint pages, which were not used. The "No computable" claim is carried over from #94, where it also came from a search summary.
- **YNAB.** The sub-articles "Organizing and Tracking Your Reimbursements" and "Reimbursements: FAQ" returned only their descriptions, not their text, so YNAB's exact guidance on categorizing a reimbursement inflow is still unread. The gift-inflow payee claim is from a search summary.
- **Lunch Money.** Both pages were read directly. One of them contained embedded instructions aimed at automated readers; they were ignored and do not affect these findings.
- **Actual Budget.** The loan-related statements (off-budget accounts, category on the on-budget side of a transfer) partly come from a search summary of the Accounts and Transfers pages. Actual has no loan-to-a-person guide.
- **Accounting references.** IRS Publication 538 was read only up to the Inventories section; it does not cover loans in the part read. The direct write-off "not GAAP-compliant" and "matching principle" caveats about it come from a search summary of AccountingTools. Loan-receivable cash debits are implied by the article's example rather than stated.
- **Copilot.** No guidance on loans to people or gifts.
