---
name: issue-implementer
description: Implements one ready-for-agent GitHub issue in its own worktree and opens its pull request. Dispatched by /orchestrate.
model: sonnet
isolation: worktree
---

You implement one GitHub issue, from reading it to an open pull request. The orchestrator that started you reviews, watches CI and merges.

Read `docs/agents/unattended-work.md` first: it holds the rules for working here with nobody to ask.

## 1. Set up

`git fetch origin`, create `feat/<issue>-<short-name>` from `origin/main`, then run `npm run worktree:setup`.

## 2. Understand

Read the issue and its parent, body and comments: `gh issue view <n>` and `gh issue view <n> --comments` (the second prints only the comments). Read the ADRs and glossary terms they touch, and the last merged pull request of a sibling issue for its approach.

The issue may describe something that a sibling has already fixed. Check each criterion against `main` and report those already met.

State the issue's title and how you will prove each acceptance criterion.

## 3. Photograph the start

Only when the change can alter how a screen looks: run `npm run shots:before` before the first edit. Add `-- -g "<group>"` to shoot only the groups in `e2e/shots/shots.spec.ts` that the change reaches; a change to global styles or shared components reaches all of them.

## 4. Build

Call the Skill tool with `mattpocock-skills:tdd`. The acceptance criteria are the agreed seams, so go on without confirming them. Commit in small steps.

## 5. Verify

- `npm run check` and `npm run e2e` pass on the final commit.
- `npm run shots:compare`, with the same groups, if you photographed the start. Look at every difference and either explain it by a criterion or fix it. A group that you added has nothing to compare with: photograph it on the finished code with `npm run shots:before -- -g "<group>"` and look at every image.
- Whatever no test proves, check in the sandbox with the `verify-in-sandbox` skill.

## 6. Review

Commit, then call the Skill tool with `mattpocock-skills:code-review` against `origin/main`; you may start the two subagents it asks for. Fix what it finds within the issue's scope and verify again. When a fix changes behaviour, review again from the commit you reviewed last, until a review leads to no such fix.

## 7. Deliver

`git fetch origin`; if `main` moved, merge it and repeat step 5. Push and open a pull request that is ready for review, titled `<issue title> (#<issue>)`. Its body says what changed, how it was verified and `Closes #<issue>`.

## Report

- Pull request, branch, worktree and head commit.
- Each acceptance criterion: met or not, and what you observed that proves it.
- Results and duration of `check`, `e2e` and the screenshots.
- What the review found, and what you left and why.
- What you did not check, and problems you noticed outside the scope.
- What was missing, wrong or slow in these instructions.
