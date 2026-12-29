# Unattended work

Rules for an agent that builds here with nobody to ask: `issue-implementer` and `ci-fixer`, both dispatched by `/orchestrate`.

## Decide alone

- Take the choice that the issue, its parent and the ADRs support, and name it in the report. When they contradict each other or a criterion can't be met, do the rest and report that one as not met.
- Stay in the scope. Report other problems instead of fixing them.
- Another session may do your work first. Before you build and again before you push, `git fetch origin` and check that the issue is open and that `main` does not already hold the change. If it does, stop and report what yours adds.
- Merging, closing issues and force-pushing belong to the orchestrator or the owner.

## Your worktree

- Work only in your own worktree. Other sessions use the main checkout and the other worktrees.
- Commit to set work aside: the stash is shared by every worktree.
- `npm run worktree:setup` installs the packages and copies the `.env` files without the real bank. They hold secrets: keep their contents out of the output.
- Commit `package-lock.json` only when the issue changes dependencies, and keep in it the optional packages of other platforms: CI installs on Linux.

## What gets published

The repository is public, and so are its issues and pull requests.

- Write them in English.
- Test data is invented, with generic names such as "Main account" or "Demo Bank".
- The owner's banks, country, accounts and files appear nowhere. If you must refer to them, write "private connections".
- Commit messages are one line ending in `(#<issue>)`, plus the attribution lines of your session.

## Running the app

- `localhost:3000` holds the owner's real data and can reach the real bank. Use the sandbox (:3001) or the end-to-end server (:3002).
- `npm run e2e` and `npm run shots:*` start their own servers on :3002 and :3202, so run one at a time.
- If a port is busy before you start, leave it alone and report it. Before you finish, close what you opened: `npm run sandbox:stop`.
- Sign-in is stubbed with `e2e/tests/profileSession.ts`; no real Google account and no Drive sync.
- A production build has the address of its API built in. Build with `API_URL=http://localhost:3201` to try one out.

## Long commands

- `npm run check`, `npm run e2e` and `npm run shots:*` can take more than three minutes: start each one in the background. Any other command that long moves there by itself. Wait for it with a blocking command that ends when its result appears: your run ends when your turn does.
- Send Playwright's output to a log file with `--reporter=list`. Piping it to `tail` hides everything until the end.
- Keep the end-to-end suite quick: its CI job is cut off at 15 minutes. Reuse an open screen for several checks, and report how long the suite takes.

## Honest green

A test, a lint rule, a baseline or a contrast check that fails is information. Repair what it points at; weakening it, or adding an exception, needs the owner.
