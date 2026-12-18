---
id: audit-bundle-and-release-guards
title: Audit asset bundling, release guards, and expansion art pipeline conventions
type: research
status: closed
assignee: research-subagent
labels:
  - wayfinder:research
blocked_by: []
blocks:
  - lock-style-bible-and-reuse
  - define-journal-entry-contract
---

## Question

How do `vite-plugin-singlefile`, `src/ui/card-art.ts`, `scripts/build-expansion-art.mjs`, `scripts/package-release.mjs`, and `src/ui/card-art.test.ts` load, validate, budget, and test WebP assets — and what exact constraints govern adding a new `src/assets/journal/*.webp` pack of ~80–85 `192×192` WebPs?

Specifically confirm:
1. How `import.meta.glob` in `src/ui/card-art.ts` (and any other loader) maps asset paths into base64 data URIs inside `dist/index.html`, and whether `vite.config.ts` needs changes.
2. Every check in `scripts/package-release.mjs` (image counts, byte budgets, `media/` copy rules, `README.txt` copy, manifest checks) that would fail or drift when adding `src/assets/journal/`.
3. The full contract of `scripts/build-expansion-art.mjs` (manifest schema, collision allowlist, auth check, jitter, atomic WebP encode, CLI flags) so `scripts/build-journal-art.mjs` mirrors repo conventions.
4. Any existing tests (e.g. `card-art.test.ts`, `design-system.test.ts`, `dialogs.test.ts`) that inspect `src/assets/` counts or embedded data URIs.

## Resolution

Completed in [audit-bundle-and-release-guards.md](../research/audit-bundle-and-release-guards.md) (2026-12-18). Key facts: `vite.config.ts` needs no changes (`assetsInlineLimit: 100_000_000`); follow `src/ui/card-art.ts` `import.meta.glob` in a dedicated `src/ui/journal-art.ts`; `scripts/package-release.mjs:175` only copies `media/journal/` if `"journal"` is added to `assetTypes`; keep one `<li>` per entry, exact `#dlg h2` headings, `font-family: var(--script)` in `#dlg.paper`, and no pure-black CSS values.
