# A mark keeps a Transaction out of the totals; Reimbursement is not a kind

A Transaction keeps the type it has today, Income or Expense, which says whether money came in or went out. An optional mark on it says that it does not count towards income, expense and Category totals, and why: **Excluded** or **Transfer**. Without the mark it counts. A Transaction can also be Split into parts that always add up to it, each counted or Excluded; then only its parts count and carry Categories, never the Transaction itself.

Money given back for an expense uses those two pieces: the same amount becomes Excluded on both sides, and only the larger side is split. A dinner of 100 repaid with three payments of 25 ends as 25 counted and three Excluded parts of 25. An expense of 30 repaid with 30 needs no Split: both are Excluded. What is given back beyond the expense counts as income.

The two sides of a repayment, and the two sides of a Transfer, are stored as **Linked transactions**: a reference to go from one to the other and to undo the action. Totals never read it; they depend only on the marks and the parts.

This supersedes ADR 0001 (client), which stored a kind (Income, Expense or Transfer) apart from the direction and treated a Reimbursement as an incoming Expense.

## Considered Options

- **Kind apart from direction, with Reimbursement as an incoming Expense (ADR 0001)**: rejected. A Category could end a month below zero, which a pie chart can't draw; a repayment in a later month needed a link just to count in the right one; and a Transaction typed by hand needed its direction asked for.
- **Excluded, Transfer and Reimbursement as three separate treatments**: rejected, because for the totals they are one, "does not count". Transfer keeps its own name because another of the user's Accounts is on the other side.
- **No stored link between the sides of a Transfer (#110)**: rejected, because the user wants to follow the money from one side to the other, and a Transfer without its other side can then be told apart.
- **One optional mark, plus Split, plus links that only serve as references**: chosen.

## Consequences

- No stored Transaction needs converting: one without the mark counts, as it does today. ADR 0004 (client) stays the only rule about older data: a Backup is never converted. The migration that ADR 0001 announced is not built.
- The expense is reduced in its own month, whenever the money comes back, so the totals of a past month can go down later.
- Where ADR 0003 (client) says that a Source never sets the kind, read the mark.
