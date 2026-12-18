---
id: author-journal-manifest
title: Author the 84-entry journal art manifest and prompt bible
type: task
status: closed
assignee: current-session
labels:
  - wayfinder:task
blocked_by: []
blocks: []
---

## Question

Produce the final decision-complete handoff deliverables promised by the map destination:
1. Lock the canonical 84-entry `JOURNAL_ENTRY_KINDS` table (every key mapped 1:1 to its exact `src/game/` file/line(s) from [audit-journal-templates.md](../research/audit-journal-templates.md) and its 9 promoted sample mappings from [Lock prompt bible, sample reuse, WebP specs, and quota batching plan](./lock-style-bible-and-reuse.md)).
2. Write `assets/journal-raw/batch.json` (84 self-contained single-line prompts using the locked `styleBase`, palette cues, `1:1` → `192×192`, `q=78`, `method=6`, `model: "nano2"`, `jitter: "2-5"`, Flow project `81506f50-117b-402c-8c74-109a6716f211`) and `assets/journal-raw/PROMPTS.md`.
3. Copy the 9 approved raw `.jpg` masters from the prototype scratch folder into `assets/journal-raw/<canonical_stem>.jpg`.

Once closed, the map's destination is reached and implementation/generation can begin cleanly with zero open design decisions.

## Resolution

Completed on 2026-12-18:
- Wrote 84-entry `assets/journal-raw/batch.json` (`1:1` → `192×192` WebP `q=78` `method=6`, `model: "nano2"`, `jitter: "2-5"`, Flow project `81506f50-117b-402c-8c74-109a6716f211`) and `assets/journal-raw/PROMPTS.md`.
- Copied all 9 promoted `.jpg` masters into `assets/journal-raw/<canonical_stem>.jpg`.
- **Map Destination Reached** — transitioning directly into `/implement`.
