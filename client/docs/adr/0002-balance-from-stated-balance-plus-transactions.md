# An Account's balance is its latest Stated balance plus the Transactions after it

Every Account, synced or manual, gets its balance from its latest Stated balance (a figure on a date, reported by the bank on sync or typed by the user) plus the Transactions after that date. When a new Stated balance disagrees with the calculated one, the difference is kept and shown as a Balance discrepancy for that period instead of being silently overwritten. The user explains it by adding or removing Transactions, or closes it with a Balance adjustment (Excluded unless given a Category).

## Considered Options

- **Sum of all Transactions from zero**: rejected because years of uploaded history are never complete (skipped card payments, missing statements), so every balance would be wrong with no way to correct it short of fixing all of history.
- **Bank-reported balance only**: rejected because manual Accounts (Cash, unsynced cards) have no bank, and showing the bank's figure as-is hides missing or duplicated Transactions, which is exactly what the user wants to catch.
- **Latest Stated balance plus later Transactions, with discrepancies shown**: chosen. One rule for every Account; gaps before the first Stated balance don't matter; each sync or manual count is also a check.

## Consequences

Each sync stores the bank's booked balance as a new Stated balance and compares it against booked Transactions only; pending ones are shown apart so they don't create false discrepancies. An Account with no Stated balance shows no balance and stays out of Net worth. Net worth over time is calculated backwards from the first Stated balance, and months before it are marked as estimated.
