# Client

The Plenify app: records a person's money movements, groups them by category, and shows the totals and trends.

## Language

**Transaction**:
A single movement of money, with a date, amount, description, a Group and Categories. Its type, Income or Expense, says whether money came in or went out. It counts towards the totals unless it is an Excluded transaction or a Transfer.
_Avoid_: Movement, movimiento, operation

**Unreviewed transaction**:
A Transaction that arrived from the bank and that the user hasn't confirmed or edited yet; it stands out in the list of Transactions until they do.
_Avoid_: New transaction, pending transaction (pending is a bank status)

**Transaction needing attention**:
A Transaction stored without something every Transaction needs: a valid date, an amount, a description or its direction. It falls in no month or can't be added up, so the list of Transactions shows it apart until it is fixed or deleted.
_Avoid_: Invalid transaction, broken transaction

**Group**:
The 50/30/20 share a Transaction counts towards. Each Transaction has its own, filled in from the merchant's past Transactions or the first Category and changeable by hand; it keeps that Group when the defaults change later.
_Avoid_: Budget bucket, using a Category as the group

**Category**:
A label saying what a Transaction was for or which activity it came from. A Transaction carries an ordered list of them (Beisbol › Restaurantes); Categories don't form a tree, and the same Category can appear at any position on different Transactions.
_Avoid_: Tag (in user-facing language), subcategory

**Seed categories**:
The starter list of Categories Plenify gives every user, who then renames, adds and archives their own.
_Avoid_: Default categories, system categories

**Default category**:
The Category a Transaction falls into when it has no other; shown to the user as uncategorized, and it can't be renamed, archived or deleted.
_Avoid_: Other, misc

**Archived category**:
A Category no longer offered when categorizing, kept on past Transactions and in their totals.
_Avoid_: Deleted category

**Account**:
A place where the user holds money, named by the user, that has a balance and that every Transaction belongs to. Several sources can feed one Account over time (a bank account, a newer bank account that replaced it, uploaded files), so its history survives a change of account number. Its kind is Current, Savings, Card, Cash or Investment; a Card's balance is money owed. Its currency is chosen when it is created and never changes; its name and kind can be edited. Every account, card, pocket or vault a bank reports is its own Account; Accounts from the same bank are shown grouped, never nested.
_Avoid_: Bank (a bank can hold several Accounts), bank account (for the Account itself; that is one of its sources), subaccount

**Source**:
Something that feeds Transactions into an Account: a connected bank account, or the series of files exported from one bank account and uploaded over time. Each Source points to exactly one Account; the Account only receives from it and doesn't own it.
_Avoid_: Origin, feed, provider (the provider is the service behind a bank connection)

**Source record**:
What one Source said about one money movement, kept as it arrived (dates, amount, description, counterparty) and linked to the Transaction it belongs to. Every Transaction has at least one, and at most one per Source; one typed by hand has a Manual one, and those recorded before Sources existed have a Legacy one. A Dismissed source record belongs to no Transaction: the user skipped or deleted it, so it is not offered again.
_Avoid_: Raw transaction, bank transaction, import row (outside the upload screen)

**Skipped**:
The Dismissed source records of one Source, listed so the user can restore one; a restored record goes through Match again, so it joins a Transaction, waits in Matches to review, or becomes a new Transaction. A Legacy record has no Source, so it stays Dismissed and is listed nowhere.
_Avoid_: Trash, deleted items, ignored (that is a bank Source the user chose not to sync)

**Match**:
Recognising that a new Source record and an existing Transaction are the same money movement, so the record joins that Transaction instead of creating another. Clear-cut matches between bank and file happen on their own; doubtful ones, and any against a Transaction typed by hand, wait for the user.
_Avoid_: Duplicate (for a matched movement), merge (in user-facing language)

**Matches to review**:
The Transactions with a possible Match the user hasn't decided yet; each shows its candidates side by side, and the user joins one, picks another, or says they are different movements, after which that pair is never offered again. A Match made automatically stays visible and can be undone, but isn't waiting for review. Possible Transfers are listed and counted with them.
_Avoid_: Duplicates, inbox, Unreviewed transaction (that is a Transaction from the bank the user hasn't confirmed yet)

**Possible Transfer**:
Two Transactions that look like the two sides of one Transfer: different Accounts, one Income and one Expense, the same amount and currency, at most 4 days apart; never Sample data, or a Transaction that is split, Excluded, reimbursed or already linked. The app only suggests: the user accepts, which marks and links both and can be undone from the Change history, or says it is not a Transfer, after which that pair is never offered again.
_Avoid_: Possible match (that is one movement recorded twice), detected transfer

**Import**:
One upload of one file into an Account; the Source records it brought in point back to it.
_Avoid_: Upload (for the record of it), batch

**Coverage period**:
A date range in which a Source is known to have delivered all of an Account's movements; a movement missing inside it points to a gap or a duplicate. An Import covers its file's dates once every row of it was reviewed; a complete Sync covers from the first movement the bank delivered to the day of the Sync. The first and last days are partial, so nothing is concluded from them.
_Avoid_: Synced range, imported period

**Possible gap or duplicate**:
The mark on a new Transaction that matched nothing although another Source of its Account covers its date; it goes away once a record of another Source joins it.
_Avoid_: Possible match (that one has candidates), missing transaction

**Number format**:
How an uploaded file writes its amounts: which character separates the decimals and which, if any, groups the thousands (`-1.234,56` or `-1,234.56`). It belongs to the file and so to its Source, never to the user: anyone may upload a file written in another language's format. Amounts are stored as plain numbers and carry no format.
_Avoid_: Locale (for a file), Display format (that is how the app shows amounts)

**Date format**:
How an uploaded file writes its dates: the order of day, month and year (`DDMMYYYY`, `MMDDYYYY` or `YYYYMMDD`), whatever the separator, if any, or any time after it. Like the Number format it belongs to the file, and is applied exactly: a date that doesn't fit it is never read another way. Spreadsheet cells that are already dates need none.
_Avoid_: Date type (that is how the app stores a date)

**Display format**:
How the app shows an amount: its separators and number of decimals, taken from the user's language and region unless the user chooses another. Every amount on screen goes through it.
_Avoid_: Number format (that is how a file writes amounts), locale

**Color scheme**:
Whether the app is shown in light or dark colors: System, which follows the browser, Light or Dark. Each device keeps its own.
_Avoid_: Theme, dark mode, appearance

**Bank connection**:
The user's permission, given at their bank, for Plenify to read the accounts they chose there; it lasts a limited time and then needs renewing, and is held only on the device that made it.
_Avoid_: Link, integration, consent (in user-facing language)

**Sync**:
Fetching the new movements and the current balances of every Account behind the user's Bank connections; it only happens while the user has the app open, never in the background.
_Avoid_: Refresh (that is the button), import (that is for files), background update

**Backup**:
The encrypted copy of a user's data in their own Google Drive, through which their devices share the same data: each device merges it into what it holds instead of replacing one with the other. It never holds Bank connections or a device's own settings.
_Avoid_: Sync (that is for bank data), cloud sync, export (that is the manual file download)

**Data version**:
The number of the shape of the stored data, raised whenever that shape changes and recorded in every Backup and downloaded file; restoring one of another Data version warns first, and one from a newer version is refused until the app is updated. A Backup without one counts as the oldest.
_Avoid_: Schema version, app version, backup version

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

**Account merge**:
Moving every Transaction and Source of one Account into another Account in the same currency, after which the first Account no longer exists; it can't be undone.
_Avoid_: Combine, join

**Net worth**:
What the user has minus what they owe: the balances of all Accounts in the home currency (Cards count as debt), leaving out Archived accounts the user marked as outside net worth and Accounts with no Stated balance.
_Avoid_: Total balance, patrimonio (in English text)

**Split**:
A Transaction divided into parts whose amounts always add up to it, with nothing left unassigned. Each part has its own Categories and can be Excluded on its own. Only the parts count towards totals, never the Transaction itself; the Categories it had are kept only to undo the Split.
_Avoid_: Divide, partial transaction

**Reimbursement**:
Money that comes back for an earlier expense, from a shop or from people who owe the user their share. The same amount becomes Excluded on both, so the expense goes down in its own month and nothing counts as income, except what is given back beyond the expense. The two are Linked transactions.
_Avoid_: Income (for money given back), devolución as income

**Excluded transaction**:
A Transaction, or a part of a Split, that is left out of income, expense and Category totals. It keeps its Categories and still counts towards its Account's balance.
_Avoid_: Non-computable, no computable, ignored

**Linked transactions**:
Two Transactions, or parts of them, tied because one explains the other: a Reimbursement and its expense, or the two sides of a Transfer. The link is a reference to go from one to the other; it never changes a total by itself.
_Avoid_: Match (that is two records of the same movement), relation

**Transfer**:
A movement of money between two of the user's own Accounts, left out of the totals like an Excluded transaction. Money sent to or received from other people is never a Transfer, even when it moves by bank transfer: it is an Expense, Income or Reimbursement. Each side is its own Transaction in its own Account; when the other Account is kept by hand (Cash, an untracked broker), the other side is created along with it, so cash withdrawals and money sent to investments stay traceable instead of counting as spending.
_Avoid_: Internal payment, traspaso, transferencia (for money sent to or from people)

**Account kept by hand**:
An Account that no bank or file Source feeds, such as Cash, so its Transactions are only there when someone puts them.
_Avoid_: Manual account

**Mirror**:
The other side of a Transfer that the app creates in an Account kept by hand. It follows the date and amount of the side it was created from and can't be edited on its own, until a bank or file record matches it. Deleting it is the user's choice; the screens call it the other side.
_Avoid_: Copy, duplicate

**Loan**:
Money lent to or borrowed from a person and expected to come back; both the money going out and the repayments are Excluded transactions. Money that is not expected back is an expense, not a Loan.
_Avoid_: Debt (for money lent), gift

**Change**:
One action recorded on a Transaction, by the user or by the app: which fields went from what to what, when, and whether it came from a suggestion. Dismissing or restoring a Source record is a Change on the Transaction it left or joined; a row skipped before it was ever saved, or a record left behind by a deleted Transaction, belongs to none, so its Change names only the record. An action that touches several Transactions (an edit of several at once, a Split, both sides of a Transfer) leaves one Change on each, all with the same action id. A Change is never edited, and is removed only with its Transaction; undoing an action is a new Change. Recording a Transaction for the first time is not a Change.
_Avoid_: Decision log, audit log, event

**Change history**:
All the Changes of one Transaction, shown newest first on its page. While a Match has joined another Transaction to it, it includes that one's Changes too; undoing the Match gives them back. Deleting the Transaction deletes it whole. It records what happened; each action it can undo has its own undo, and restoring an earlier value is an ordinary edit.
_Avoid_: Undo history, revisions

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
