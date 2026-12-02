# Transaction kind is separate from money direction

A Transaction's kind (Income, Expense or Transfer) is stored on the Transaction itself, separately from its direction (money in or out), which comes from the bank or file and is never edited. The kind defaults from the direction, and the user changes it only for Reimbursements (incoming Expense, which reduces the original Category) and Transfers. Until now the sign alone decided income vs expense, which counted refunds and repayments as income and card payments and savings moves as expenses, inflating both totals.

## Considered Options

- **Kind on the Category** (Fintonic's "No computable" family, Monarch's category-group types): rejected because a Transaction carries several flat Categories, so no single Category can decide its kind, and an Excluded or reimbursed Transaction would lose its real Category.
- **Kind on the Transaction** (Copilot's per-transaction type): chosen.

## Consequences

Existing Transactions are migrated by copying today's INCOME/EXPENSE value into both direction and kind, so every total stays identical until the user reclassifies something. Older Drive backups get the same migration on restore. Totals sum by kind and direction, never by sign alone.
