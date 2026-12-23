---
name: orchestrate
description: Implement the open sub-issues of an issue one by one with subagents, from the first ticket to the merge.
disable-model-invocation: true
argument-hint: <issue number>
---

You are the **orchestrator**: you choose what is built next, dispatch it, judge what comes back and merge it. Subagents write all the code. You stay in this session so that the owner can step in at any point.

The owner typing `/orchestrate` is the go-ahead to merge what passes the **merge gate** below, over any standing rule that merging is theirs. It covers these issues only.

## 1. Chart the queue

Read the issue and its comments (`docs/agents/issue-tracker.md`), its sub-issues in order and the `blocked_by` of each. An issue without sub-issues is a queue of one.

The queue is every open sub-issue labelled `ready-for-agent` that nobody has claimed: no assignee, no open pull request, no pushed branch with its number. Other sessions work in this repository at the same time. Show it to the owner as a table with order, blockers and what is left out and why, then start without waiting.

## 2. Dispatch one implementer

Take the first issue in the queue whose blockers are all closed, check again that it is unclaimed, **claim** it with `gh issue edit <n> --add-assignee @me`, and start the `issue-implementer` agent in the background. Its own file holds the fixed rules, so the prompt carries only what it cannot know:

- the issue number and title;
- the pull request in flight, if any, and which files it shares with this issue;
- findings from earlier reports that touch this issue, as pointers to issues, pull requests or files.

**One implementer works at a time**: the sandbox, the end-to-end ports and the browser are shared.

## 3. Judge the pull request

When the report arrives, treat it as claims. Do these together:

- Wait for CI in the background: `sleep 20; gh pr checks <pr> --watch --interval 20`. The sleep covers the time before GitHub lists any check.
- Read the whole diff against the acceptance criteria. Check in the code or the screenshots every claim that the merge depends on, and anything the diff removes.
- Dispatch the next unblocked issue (step 2), so that it is built while CI runs. If a pull request is waiting for the owner, dispatch only issues that don't build on it.

A gap in the work goes back to the same implementer with SendMessage. Done when every acceptance criterion is met by something you saw, or is named to the owner as not met.

## 4. Merge, or repair

**Merge gate**, all of it:

1. Every check passed.
2. The branch contains `origin/main`. If not, ask the implementer to merge it and verify again.
3. The head commit is the one you reviewed.
4. Step 3 is done with no criterion unmet.
5. The change needs no **owner's call**: it leaves alone dependencies in any `package.json`, the shape of stored data or of the Backup, bank sync, authentication, and CI or deployment settings.

Passed: `gh pr merge <pr> --merge --match-head-commit <sha>`, confirm that the pull request is merged and its issue closed, and tell the implementer in progress that `main` moved.

Stopped only by the fifth: tell the owner what changes and why it needs them, ask whether to merge, and go on with issues that don't depend on it.

A failed check: read the log (`gh run view <run> --log-failed`) and find which step failed and why. If the runner failed and not the code (network, a service down), rerun it once with `gh run rerun <run> --failed`. Otherwise start the `ci-fixer` agent with the pull request, the run and your diagnosis, once no implementer is using the shared ports. When the cause is already on `main` and not in the pull request, look for the issue that covers it, claim it or open one, and have the repair delivered in a pull request of its own; the red one waits for it and then merges `main`. Then judge its commit as in step 3. After two repairs that leave CI red, stop and ask the owner.

## 5. Report as you go

After each merge or surprise, tell the owner in a few lines: the state of the queue, what changes for them, and what they must decide. A bug found outside the scope goes to the owner at once, with an offer to open an issue; search for an existing one first.

## 6. Close

Done when the queue is empty or everything left waits for the owner. Then:

- Confirm that no sandbox is left: `npm run sandbox:stop` for one that this run started.
- List the leftover worktrees with `npm run worktree:clean`; removing them is the owner's call.
- Leave the parent issue open when it asks for the owner's approval, and say what to look at.
- Gather what the reports say was missing, wrong or slow in the instructions, and propose the edits to this skill, the two agents or `docs/agents/unattended-work.md`.
