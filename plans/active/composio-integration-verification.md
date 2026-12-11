---
title: Composio Integration Verification (Draft PR #7)
status: draft
draft_completed: true
implementation_approved: false
issues: []
created: 2026-12-11
---

# Composio Integration Verification (Draft PR #7)

## Problem Statement
Draft PR #7 (`agentix-hq/erneste#7`) implements Erneste's **Composio** hosted app integration, which is a distinct integration from the native host-process plugin registry (`#19`). Before PR #7 can be finalized and merged, it needs live end-to-end verification of its hosted app catalog and OAuth connection flow using a real Composio API key.

## Goal
Verify, harden, and prepare Draft PR #7 for merge while keeping Composio cleanly separated from the native plugin registry (`#19`):
1. Rebase/sync Draft PR #7 onto latest `main`.
2. Verify live Composio app catalog discovery, OAuth connection/callback flow, and tool execution through Erneste's Permission Layer (`allow` / `ask` / `deny`) using a real API key.
3. Confirm Composio's hosted app catalog remains clearly separated from native host-process plugins in Settings and in the MCP Gateway.

---

## Verification Scope & Checklist

1. **Branch Sync & Automated Tests**:
   - Rebase PR #7 onto latest `main`, run `bun run typecheck` and `bun test`.
2. **Live Catalog & OAuth Verification (Real Key)**:
   - Configure a real Composio API key via Erneste's encrypted secret storage.
   - Fetch the live Composio app catalog and connect at least one real app via OAuth.
   - Verify connected tools appear through the MCP Gateway 3-tool facade (`search_tools` / `execute`) and respect `allow` / `ask` / `deny` Permission Layer rules.
3. **Boundary Check**:
   - Confirm Composio settings/catalog do not bleed into or replace the native plugin registry (`#19`) or `#8` artifact verification.

---

## Vertical Verification Slices

1. **Slice 1 — Rebase & Automated Test Pass**
   - Sync PR #7 with `main` and ensure typecheck and unit/integration tests pass.
2. **Slice 2 — Live Key Catalog, OAuth & Tool Execution Walkthrough**
   - Verify live catalog listing, OAuth connect/disconnect, and Permission Layer enforcement against a real Composio account.
3. **Slice 3 — Defect Fixes & PR Readiness**
   - Fix any live-API or OAuth issues uncovered and mark PR #7 ready for review.

---

## Acceptance Criteria
- [ ] PR #7 is cleanly synced with `main` with green `bun run typecheck` and `bun test`.
- [ ] Live Composio catalog loads with a real API key and completes a real OAuth connection flow.
- [ ] Composio tools execute through the MCP Gateway respecting `allow` / `ask` / `deny` rules.
- [ ] Composio remains cleanly separated from the native plugin registry (`#19`).

---

## Progress
- [ ] Slice 1: Rebase & Automated Test Pass
- [ ] Slice 2: Live Key Catalog, OAuth & Tool Execution Walkthrough
- [ ] Slice 3: Defect Fixes & PR Readiness
