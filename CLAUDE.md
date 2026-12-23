# CLAUDE.md

Monorepo: `client/` (Next.js app, all user data in the browser's IndexedDB via TinyBase) and `server/` (Express API, including bank sync). The `package.json` scripts are the command reference; the ones below are the non-obvious ones.

## Commands

```bash
npm run dev:windows        # client :3000 + server :3200; output also in artifacts/dev-logs/dev-YYYY-MM-DD.log
npm run dev:sandbox        # client :3001 + server :3201 with the mock bank and its own IndexedDB; safe for agents, runs beside dev:windows
npm run sandbox:stop       # kills the sandbox's whole process tree; stopping its terminal or task leaves next/tsx listening on Windows
npm run worktree -- 125 remove-connection   # ../plenify-125 on feat/125-remove-connection from origin/main, .env files copied without the real bank, npm i
npm run check              # what CI runs on every pull request: lint, unused, typecheck, test, build:client; run it before pushing
npm run worktree:clean     # lists merged worktrees and branches; -- --yes removes them. Keeps anything uncommitted, locked or without a merged pull request
npm run roadmap            # what to build next: the open milestone's order with blockers, and decisions nobody builds yet
npm run test               # client then server; test:client and test:server run one
npm run typecheck          # client (ignores stale .next/types) then server; typecheck:client and typecheck:server run one
npm run lint
npm run e2e                # Playwright on :3002 + :3202 with the mock bank and an empty browser; one file: npm run e2e -- connect-bank. First time: npx playwright install chromium
npm run unused             # fails on code only tests use; what waits for an issue is in scripts/unused-code-baseline.json
```

Single test: `npx jest path/to/file.test.ts` from `client/` or `server/`.

## Where things go

Each fact lives in one place, so nothing restates what can go stale:

| Place | Holds |
|---|---|
| Code | what and how, carried by names; ESLint `plenify/no-comments` enforces it |
| `GLOSSARY-MAP.md` → `client/GLOSSARY.md`, `server/GLOSSARY.md` | domain terms; use them in code, tests and UI |
| `docs/adr/` (system-wide), `client/docs/adr/` | why a decision was made; supersede with a new ADR instead of editing |
| `docs/*.md` | runbooks: how to set up and operate (every environment variable: `docs/configuration.md`; bank sync: `docs/bank-sync-setup.md`) |
| Open GitHub milestone | build order, in its description; read it with `npm run roadmap` |
| GitHub issues | what to build and its acceptance criteria; each choice between options (prototype variants, approaches) as a comment on the issue once made: the options weighed, the pick and why, what is left for later. Prototype branches are discarded after |
| This file | pointers and commands only |

When you remove every comment from a file listed in `client/eslint.comments-baseline.mjs`, remove it from that list.

ESLint `plenify-styling/no-retired-styling` rejects `styled()`, overrides of MUI's internal classes and literal colors outside the theme, in TypeScript and style sheets; the reasons are in ADR 0005 (client). When you migrate a file listed in `client/eslint.styling-baseline.mjs`, remove it from that list; lint fails if a clean or deleted file stays on it.

## Generated artifacts

Session files (screenshots, exports, one-off scripts) go in the session scratchpad. If one must persist for review, use `artifacts/<task-name>-YYYY-MM-DD/` (gitignored); never the repo root.

## Gotchas

- The Drive backup is plaintext JSON despite the `.enc` extension; `encryptionService.ts` is not wired in.
- IndexedDB is per browser profile and per origin: `localhost:3000` and `127.0.0.1:3000` hold different data.
- Colors come from the MUI theme in `client/app/styles/theme.ts`, one value per role and color scheme, and follow the Color scheme picked in the settings menu, by default the browser's. A bare MUI component needs no color CSS; an SCSS module asks for a role with `var(--pl-palette-…)`, such as `--pl-palette-text-secondary`. The older variables in `client/app/styles/_main.scss` point at those roles until #247 removes them; don't use them in new code. MUI's styles sit in the CSS layer `mui`, so any SCSS module wins over them without `!important`. Look at every new or changed screen in both light and dark.

## Agent skills

- Issues: GitHub Issues for `hectormosq/plenify` via `gh`; see `docs/agents/issue-tracker.md`.
- Triage labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`; see `docs/agents/triage-labels.md`.
- Domain docs: see `docs/agents/domain.md`.
