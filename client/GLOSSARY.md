# Client

The Plenify app: records a person's money movements, groups them by category, and shows the totals and trends.

## Language

**Transaction**:
A single movement of money, with a date, amount, description and categories. Its direction (money in or out) comes from the bank or file; its kind (Income, Expense or Transfer) says what the movement means and defaults from the direction.
_Avoid_: Movement, movimiento, operation

**Category**:
A label in a hierarchy (budget bucket → life context → expense type) that says what a Transaction was for.
_Avoid_: Tag (in user-facing language)

**Account**:
A place where the user holds money, named by the user, that has a balance and that every Transaction belongs to. Several sources can feed one Account over time (a bank account, a newer bank account that replaced it, uploaded files), so its history survives a change of account number. Its kind is Current, Savings, Card, Cash or Investment; a Card's balance is money owed.
_Avoid_: Bank (a bank can hold several Accounts), bank account (for the Account itself; that is one of its sources)

**Stated balance**:
An Account's balance known on a date, either reported by the bank on sync or typed by the user. The Account's balance is its latest Stated balance plus the Transactions after it.
_Avoid_: Bank balance, opening balance (it is only the first one)

**Balance discrepancy**:
The difference between a new Stated balance and the balance Plenify calculated for the same date; it points to Transactions missing or duplicated in that period.
_Avoid_: Error, descuadre (in English text)

**Balance adjustment**:
A Transaction that closes a Balance discrepancy nobody could explain; Excluded unless the user gives it a Category.
_Avoid_: Correction, reconciliation

**Archived account**:
An Account kept with its history but no longer offered for new Transactions.
_Avoid_: Deleted account, closed account

**Net worth**:
What the user has minus what they owe: the balances of all Accounts in the home currency (Cards count as debt), leaving out Archived accounts the user marked as outside net worth and Accounts with no Stated balance.
_Avoid_: Total balance, patrimonio (in English text)

**Split**:
A Transaction divided into parts whose amounts add up to the original; each part has its own Categories and can be Excluded on its own. Only the parts count towards totals; the original keeps its Categories so the Split can be undone.
_Avoid_: Divide, partial transaction

**Reimbursement**:
Money that comes back for an earlier expense, from a shop or from people who owe the user their share; it reduces that expense's Category instead of counting as income, and can be tied to the original expense so it counts in that expense's month.
_Avoid_: Income (for money given back), devolución as income

**Excluded transaction**:
A Transaction that still counts towards its Account's balance but is left out of income, expense and category totals.
_Avoid_: Non-computable, no computable, ignored

**Transfer**:
A movement of money between two of the user's own Accounts; it is neither income nor expense.
_Avoid_: Internal payment, traspaso

**Loan**:
Money lent to or borrowed from a person and expected to come back; both the money going out and the repayments are Excluded transactions. Money that is not expected back is an expense, not a Loan.
_Avoid_: Debt (for money lent), gift

## Users and sample data

**Real user**:
A user whose bank connections reach their actual banks.

**Demo user**:
A user whose bank connections reach Demo banks instead of real ones; their own uploads and manual entries are still real.
_Avoid_: Demo environment, test mode

**Guest**:
Someone using the app without signing in; always a Demo user, with no backup.
_Avoid_: Anonymous user, demo login

**Demo bank**:
A simulated bank that produces Sample data, so bank sync can be tried without exposing anyone's accounts.
_Avoid_: Sandbox bank, mock bank (in user-facing language)

**Sample data**:
Transactions and Accounts marked as demo; they stay marked even when edited, and are all removed together when cleared.
_Avoid_: Demo data, fake data, test data
