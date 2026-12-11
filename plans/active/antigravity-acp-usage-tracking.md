---
title: Antigravity ACP/CLI Integration and JSON Usage Tracking
status: in_progress
draft_completed: true
implementation_approved: true
issues: []
created: 2026-12-11
---

# Antigravity ACP/CLI Integration and JSON Usage Tracking

## Problem Statement
Erneste's Antigravity harness adapter needs complete ACP/CLI integration and structured JSON usage tracking that clearly separates **account/model quota** (remaining plan allowance / reset window) from **per-run token usage** (input, output, cached tokens per turn/session) so operators have accurate visibility without conflating the two metrics.

## Goal
1. Complete and harden the **Antigravity** ACP/CLI integration in `packages/acp-bridge` and `packages/sandbox` (including native ToS-compliant in-container login and streaming).
2. Capture structured JSON **per-run token usage** (input, output, cache read/write, model, latency) on each turn and persist it cleanly in SQLite.
3. Surface **account/model quota** (when reported by the Antigravity CLI/ACP status) as a distinct concept from **per-run token usage** in the API and UI.

---

## Domain & Architecture

### Data Model (`apps/server/src/db/schema.ts`)
- **`run_usage_records` table** (per-run token usage):
  - `id` (text PK), `sessionId` (FK → `chat_sessions.id`), `messageId` (nullable), `harness` (text), `model` (text)
  - `inputTokens` (integer), `outputTokens` (integer), `cacheReadTokens` (integer, default 0), `cacheWriteTokens` (integer, default 0)
  - `rawUsageJson` (text — original structured JSON payload from harness), `createdAt`
- **Account / Model Quota (live/cached status, separate from `run_usage_records`)**:
  - Exposed via `GET /api/harnesses/antigravity/quota` returning plan/model quota windows and remaining percentages without mixing them into per-run token totals.

### ACP / CLI Adapter (`packages/acp-bridge`)
- Parse Antigravity ACP/CLI JSON usage events cleanly into normalized `RunUsage` records while preserving `rawUsageJson`.
- Query Antigravity account/model quota status via supported CLI/ACP status commands when requested.

---

## Requirements

### Functional Requirements
1. Reliable Antigravity ACP/CLI session lifecycle, streaming, and ToS-compliant in-container auth.
2. Persist structured JSON per-run token usage per turn/session.
3. Expose account/model quota separately from per-run token usage in both API and UI.

### Non-Goals
- Copying host OAuth tokens into Docker containers.
- Estimating dollar billing when the upstream harness does not report cost.

---

## Vertical Implementation Slices

1. **Slice 1 — Antigravity ACP/CLI Hardening & JSON Usage Parser**
   - Harden Antigravity adapter in `packages/acp-bridge` and parse structured JSON per-run usage events with unit tests.
2. **Slice 2 — Usage Persistence & Separate Quota Endpoint**
   - Add `run_usage_records` table, persist per-run usage, and add `GET /api/harnesses/antigravity/quota` (separate from token usage).
3. **Slice 3 — UI Visibility (Per-Run Usage vs. Account Quota)**
   - Display per-run token usage on sessions/messages and account/model quota in Antigravity harness settings as clearly distinct metrics.

---

## Acceptance Criteria
- [ ] Antigravity sessions run end to end over ACP/CLI with native in-container auth.
- [ ] Each completed run records structured JSON per-run token usage (`inputTokens`, `outputTokens`, `cacheReadTokens`, `rawUsageJson`).
- [ ] Account/model quota is displayed separately from per-run token usage and never conflated with it.

---

## Progress
- [ ] Slice 1: Antigravity ACP/CLI Hardening & JSON Usage Parser
- [ ] Slice 2: Usage Persistence & Separate Quota Endpoint
- [ ] Slice 3: UI Visibility (Per-Run Usage vs. Account Quota)
