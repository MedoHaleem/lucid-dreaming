---
id: define-journal-entry-contract
title: Define structured JournalEntry contract across Dream core and hosts
type: grilling
status: closed
assignee: current-session
labels:
  - wayfinder:grilling
blocked_by:
  - audit-journal-templates
  - audit-bundle-and-release-guards
blocks: []
---

## Question

How should structured **Journal entry** records flow across the [ADR 0001](../../../adr/0001-dom-free-dream-core-with-host-seam.md) host seam (`src/game/` → `DreamSnapshot` / `summary` event → `src/ui/dialogs.ts`) without breaking existing prose-based tests or leaking UI asset paths into `src/game/`?

Decide specifically:
1. Typed `JournalEntryKind` string union (lives in `src/game/types.ts`?) and `JournalEntry { kind: JournalEntryKind; text: string }` shape.
2. Whether `DreamSnapshot.log: string[]` and `summary.lines: string[]` stay as derived projections alongside `entries` / `summary.entries`, or get replaced.
3. Whether `log(text)` is replaced by `log(kind, text)` across all 78 call sites (compile-time exhaustiveness!) with a helper/rule keeping `src/game/` unaware of WebP paths.
4. Whether this structural seam change merits a short ADR under `docs/adr/`.

## Resolution

Locked on 2026-12-18 (**yes to all**):

1. **Runtime tuple + pure JSON type (`src/game/types.ts`)**: Define `const JOURNAL_ENTRY_KINDS = [...] as const` (exact 84 snake_case keys matching `src/assets/journal/<kind>.webp` 1:1), derive `type JournalEntryKind = (typeof JOURNAL_ENTRY_KINDS)[number]`, and define `interface JournalEntry { kind: JournalEntryKind; text: string }` — pure JSON, zero asset URLs or DOM references (honors ADR 0001).
2. **Additive backward compatibility**: Keep `log: string[]` on `DreamState`/`DreamSnapshot` and `lines: string[]` on `"summary"` `DreamEvent` unchanged. Add `journal: JournalEntry[]` to `DreamState` and `DreamSnapshot` (pushed in lockstep with `log` so `marks` and `sceneLogStart` index both identically and `flow-guard.test.ts` JSON equality holds) and optional `entries?: JournalEntry[]` on `{ type: "summary"; lines: string[]; entries?: JournalEntry[] }`.
3. **Compile-time enforcement**: Update `DreamContext.log(kind, text)` (`src/game/contracts.ts:36`), `TerrorRevealActions.log(kind, text)` (`src/game/expansion.ts:219`), and `Dream.finish(kind, why)` (`src/game/dream.ts:797`) so every emission requires a typed `JournalEntryKind` while keeping prose verbatim (preserving `NIGHTMARE_REASON` in `src/ui/spec/waking-ceremony.ts:101, 261`).
4. **Shared UI helper (`src/ui/dialogs.ts`)**: Keep `showSummary(lines, settings)` accepting optional `entries?: readonly JournalEntry[]` inside `SummaryDialogSettings` (plain text `<li>` fallback when omitted). Route both `showSummary` and `showJournal` through one shared `renderJournalEntries()` helper (preserving `snapshot.journal` with defensive `snapshot.log` fallback for minimal test stubs).
5. **No new ADR**: Extends ADR 0001 directly; rationale lives in this ticket and map.
