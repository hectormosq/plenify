---
name: verify-in-sandbox
description: Check a change in the running Plenify app, in the sandbox (mock bank, its own IndexedDB) and never on the user's real profile. Use to run or open the app, confirm a UI or bank-sync change works, or reproduce a bug in the browser.
---

The sandbox is `npm run dev:sandbox`: client on http://localhost:3001, server on :3201, Demo banks only, no Google sign-in needed. It is shared by every checkout and worktree, so one sandbox runs at a time.

## 1. Start

Run `npm run dev:sandbox` in the background from the checkout under test.

- If it exits with `:3001 is already in use` or `:3201 ...`, another sandbox is up, maybe another session's: ask the user before running `npm run sandbox:stop`.
- Done when http://localhost:3001/bank/connections answers 200 and :3201 answers at all.

## 2. Check

Drive http://localhost:3001 with the Playwright MCP browser. Its profile keeps sandbox data between runs, so read what is there before acting.

- Write one check per acceptance criterion of the change: the action, and what should be seen.
- Connecting a bank: pick a Demo bank; the mock sends the browser straight back through `/bank/callback`.
- A check that touches the UI passes only when it holds in both color schemes: switch with `browser_emulate_media` (`colorScheme` dark, then light); the browser starts in light, and the app follows it only while the Color scheme in its settings menu is System.
- A new screen joins `SCREENS` in `e2e/tests/contrast.spec.ts`, which measures text contrast in both color schemes; a journey worth keeping becomes a test in `e2e/tests/`.
- Read the console after each check; a 404 on `favicon.ico` is noise.
- Done when every check has an observed result, pass or fail.

## 3. Stop

Always, also after a failed check or an error:

1. Close the Playwright browser.
2. Run `npm run sandbox:stop`. Stopping the background task alone leaves `next dev` and `tsx watch` listening on Windows; this script kills the whole process tree.

Done when it prints `Sandbox stopped: :3001 and :3201 are free`.

## 4. Report

For each check: what you did, what you saw, pass or fail. Then the console errors that matter, and anything you could not check.
