# Client

The Plenify app: records a person's money movements, groups them by category, and shows the totals and trends.

## Language

**Transaction**:
A single movement of money, either an income or an expense, with a date, amount, description and categories.
_Avoid_: Movement, movimiento, operation

**Category**:
A label in a hierarchy (budget bucket → life context → expense type) that says what a Transaction was for.
_Avoid_: Tag (in user-facing language)

**Account**:
A place where the user holds money (a bank account, card, wallet or investment account) that has a balance and that Transactions belong to.
_Avoid_: Bank (a bank can hold several Accounts)

**Split**:
A Transaction divided into parts, each with its own Category and amount, such as the user's share of a dinner and the share paid on behalf of others.
_Avoid_: Divide, partial transaction

**Excluded transaction**:
A Transaction that still counts towards its Account's balance but is left out of income, expense and category totals.
_Avoid_: Non-computable, no computable, ignored

**Transfer**:
A movement of money between two of the user's own Accounts; it is neither income nor expense.
_Avoid_: Internal payment, traspaso

## Users

**Real user**:
A user who sees their own financial data, including data from their connected banks.

**Demo user**:
A user who sees sample financial data instead of real data, so the app can be shown or tried without exposing anyone's accounts.
_Avoid_: Demo environment, test mode
