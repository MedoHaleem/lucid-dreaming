---
id: audit-journal-templates
title: Audit every journal log emission site and existing assertions
type: research
status: closed
assignee: research-subagent
labels:
  - wayfinder:research
blocked_by: []
blocks:
  - confirm-template-granularity
  - define-journal-entry-contract
---

## Question

What is the exact, exhaustive catalog of every journal log emission site (file, line, exact prose template, and every conditional sub-branch) in `src/game/*.ts` (excluding tests), and what existing tests or UI code assert on `snapshot.log`, `state.log`, `showJournal`, or `showSummary`?

Specifically confirm:
1. Every `log(...)` and `finish(...)` call site across `abilities.ts`, `dream.ts`, `enemies.ts`, `expansion.ts`, `fear.ts`, `locations.ts`, `powers.ts`, and any other non-test file.
2. Every dynamic sub-branch inside a single `log()` call (e.g., `returns` vs first visit, `dorm`/`mirror` 3 tones, `Mom` vs `The Warden`, `Cynical Relative` strip vs restore, `TERROR_REVEAL_EFFECTS`, `Waking Dark Breach`, `finish()` reasons).
3. Whether any `log()` lines are emitted elsewhere (e.g., `src/ui/`, `tutorial`, `headless-host.ts`).
4. Every test assertion and consumer reading `log`, `marks`, `showJournal`, or `summary` events so we know backward-compatibility constraints before designing `JournalEntry`.

## Resolution

Completed in [audit-journal-templates.md](../research/audit-journal-templates.md) (2026-12-18). Found **75 prose `log()` sites + 2 forwarding + 4 `finish()` = 81 calls** yielding **85 distinct template variants** (`82 log + 3 finish`), zero emissions outside `src/game/`, and critical compatibility constraints including `NIGHTMARE_REASON` (`waking-ceremony.ts:101, 261`), `cues.test.ts` pre/post-mutation log timing, `flow.test.ts` exact summary arrays, and `flow-guard.test.ts` JSON equality between `dream.state` and `dream.snapshot`.
