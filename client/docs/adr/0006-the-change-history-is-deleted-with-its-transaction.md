# The Change history belongs to its Transaction and is deleted with it

The History section on the Transaction page is the only place that shows Changes, so the Changes of a deleted Transaction could never be seen again: they stayed stored, and travelled in every Backup, naming an id with no row. Deleting a Transaction now deletes its Changes in the same operation; the Dismissed records it leaves behind get a Change that names only the record. This reverses the decision of #132 to keep them.

A Transaction absorbed by a Match is joined, not deleted. Its Changes keep their own id and are never rewritten: the survivor's history is worked out by following the joins still in effect, so undoing one gives each Transaction its own history back without moving anything.

## Considered Options

- **Keep the Changes of deleted Transactions (#132)**: rejected because no screen shows them and the user asked for the data to be deleted.
- **Move the absorbed Transaction's Changes to the survivor**: rejected because a Change is never edited, and undoing the Match would have to tell them apart again.
- **Delete with the Transaction, follow the joins when reading**: chosen.

## Consequences

ADR 0003 expected every match decision to stay logged, to measure an automatic review against what the user chose. That log now covers only the Transactions that still exist and those joined to them.
