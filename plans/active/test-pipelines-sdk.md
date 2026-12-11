---
title: Test Pipelines — JSON Suites and TypeScript SDK
status: approved
draft_completed: true
implementation_approved: true
issues: [20]
created: 2026-12-11
---

# Test Pipelines: JSON Suites and TypeScript SDK

## Problem Statement
Iterating on router instructions, models, and presets (including German dictation, ambiguous prompts, and expected `no_match` cases) is currently manual and slow. Users need a repeatable evaluation pipeline that can run both from the Web UI (**Settings → Developer → Test Pipelines**) and from CI/scripts via a small TypeScript SDK, without actually executing downstream target agents.

## Goal
1. Build a shared validation, execution, and results API for **Test Pipelines** supporting both JSON suite uploads in **Settings → Developer → Test Pipelines** and a lightweight `@erneste/test-sdk` (`packages/test-sdk`) client.
2. Support `version: 1` suites with `defaults`, named `variants` (e.g., `modifiedPrompt`, `agentId`, `model`), and `set` cases (`id`, `prompt`, `expectAgent`), resolving `defaults → variant → case` with later values winning and previewing the expanded matrix before running.
3. Evaluate routers in strict **router-only mode**: `expectAgent` is visible only to the scorer, prompts are never forwarded to the chosen target agent, and `no_match` / `error` outcomes are tracked separately from wrong-agent selections.
4. Report accuracy, per-case disagreements, and latency, and snapshot effective test settings so runs can be reproduced and compared later.
5. Add a `test` scope to External API Tokens so `ERNESTE_API_KEY` is test-scoped and never embedded in JSON suite files.

---

## Domain & Architecture

### Suite Schema (`packages/shared`)
```ts
export interface TestSuiteV1 {
  version: 1;
  name?: string;
  defaults?: {
    agentId?: string; // router under test
    presetId?: string;
    model?: string;
    modifiedPrompt?: string; // overrides router instructions, never user input
  };
  variants: Array<{
    id: string;
    agentId?: string;
    presetId?: string;
    model?: string;
    modifiedPrompt?: string;
  }>;
  set: Array<{
    id: string;
    prompt: string; // user input
    expectAgent: string | "no_match"; // scorer-only
    agentId?: string;
    presetId?: string;
    model?: string;
    modifiedPrompt?: string;
  }>;
}
```
- **Matrix expansion**: `variants.length × set.length` runs, resolving `defaults → variant → case`.

### Data Model (`apps/server/src/db/schema.ts`)
1. **`test_pipeline_runs` table**:
   - `id` (text PK), `userId` (FK → `user.id`), `suiteName` (text)
   - `suiteSnapshotJson` (text — exact expanded config & effective router settings for reproducibility)
   - `status` (`queued` | `running` | `completed` | `failed` | `cancelled`)
   - `summaryJson` (text — per-variant accuracy, latency p50/p95, `no_match` count, error count, disagreements)
   - `createdAt`, `finishedAt`
2. **`test_pipeline_results` table**:
   - `id` (text PK), `runId` (FK → `test_pipeline_runs.id`)
   - `variantId` (text), `caseId` (text), `prompt` (text)
   - `expectedAgent` (text), `actualAgent` (text, nullable)
   - `outcome` (`pass` | `wrong_agent` | `no_match` | `error`)
   - `latencyMs` (integer), `errorMessage` (text, nullable)
3. **External API Token Scope**:
   - Extend user External API Tokens with `scope` (`full` | `mcp` | `test`) so `ERNESTE_API_KEY` can be issued with `test`-only permissions (restricted to `/api/test-pipelines/*`).

### API Surface (`apps/server`)
- `POST /api/test-pipelines/validate` (validates `TestSuiteV1`, returns expanded matrix preview & effective settings)
- `POST /api/test-pipelines/runs` (starts a router-only evaluation run, snapshots effective settings, returns `runId`)
- `GET /api/test-pipelines/runs` & `GET /api/test-pipelines/runs/:id` (progress, per-variant summary, per-case disagreements, latency)
- `POST /api/test-pipelines/runs/:id/rerun` (re-runs using the saved effective settings snapshot)
- Authenticated via Better Auth session or `Bearer <ERNESTE_API_KEY>` (accepting `test` or `full` scope).

### TypeScript SDK (`packages/test-sdk`)
- Zero server dependencies; pure `fetch` client:
  ```ts
  import { createTestClient } from "@erneste/test-sdk";
  const client = createTestClient({
    baseUrl: process.env.ERNESTE_URL!,
    apiKey: process.env.ERNESTE_API_KEY!,
  });
  const result = await client.runSuite(suite);
  ```

### Web UI (`apps/web`)
- **Settings → Developer → Test Pipelines**:
  - Upload or paste `test.json`, preview the expanded variant × case matrix before starting, run, and view side-by-side variant comparison (accuracy, per-case disagreements table, latency, `no_match` vs `wrong_agent` vs `error`, and Rerun from snapshot).
- **Settings → Account → External API Tokens**:
  - Add `test` scope option when creating an API token.

---

## Requirements

### Functional Requirements
1. Shared validation, execution, and results API powering both `Settings → Developer → Test Pipelines` and `packages/test-sdk`.
2. `defaults → variant → case` resolution with pre-run matrix preview; `modifiedPrompt` overrides router instructions only, never user `prompt`.
3. `expectAgent` is never shown to the router; prompts are never forwarded to the chosen target agent.
4. Separate tracking of `pass`, `wrong_agent`, `no_match`, and `error`, plus per-case disagreements and latency.
5. Effective test settings are snapshotted per run for reproducibility.
6. `ERNESTE_URL` + test-scoped `ERNESTE_API_KEY` (no credentials in JSON files).

### Non-Goals
- Full end-to-end multi-turn agent execution benchmarks in v1 (router evaluation is the first concrete scope).

---

## Implementation & Testing Decisions
- **Testing**:
  - Unit tests for `TestSuiteV1` Zod validation, `defaults → variant → case` precedence, matrix expansion, and scorer classification (`pass` / `wrong_agent` / `no_match` / `error`).
  - Integration tests verifying `expectAgent` is stripped from router prompts, target agents are never invoked, and `test`-scoped tokens are rejected on non-test routes.
  - SDK unit test against a mock HTTP server verifying `createTestClient().runSuite()`.

---

## Vertical Implementation Slices

1. **Slice 1 — Suite Schema, Matrix Resolver & Test-Scoped API Tokens**
   - Add `TestSuiteV1` Zod schema + matrix expander in `packages/shared`.
   - Add `test` scope to External API Tokens and `test_pipeline_runs` / `test_pipeline_results` tables.
2. **Slice 2 — Router-Only Execution Engine & API (`apps/server`)**
   - Implement `/api/test-pipelines/validate`, `/runs`, `/runs/:id`, and `/rerun` in strict router-only mode with settings snapshots.
3. **Slice 3 — TypeScript SDK (`packages/test-sdk`)**
   - Implement `createTestClient({ baseUrl, apiKey }).runSuite(suite)` with TypeScript types and tests.
4. **Slice 4 — Web UI: Settings → Developer → Test Pipelines**
   - Build JSON upload/paste, expanded matrix preview, live run progress, variant accuracy/latency comparison, and per-case disagreements view.

---

## Acceptance Criteria
- [ ] Uploading a `test.json` with 2 prompts × 2 variants previews 4 runs before starting and executes all 4 in router-only mode without invoking target agents.
- [ ] `modifiedPrompt` changes router instructions without modifying user `prompt`, and `expectAgent` is never passed to the router.
- [ ] Results clearly distinguish `pass`, `wrong_agent`, `no_match`, and `error`, and highlight per-case disagreements and latency across variants.
- [ ] `@erneste/test-sdk` runs the same suite using `ERNESTE_URL` and a `test`-scoped `ERNESTE_API_KEY` (which is denied access to non-test endpoints).
- [ ] Effective test settings are snapshotted and can be rerun later.

---

## Progress
- [ ] Slice 1: Suite Schema, Matrix Resolver & Test-Scoped API Tokens
- [ ] Slice 2: Router-Only Execution Engine & API
- [ ] Slice 3: TypeScript SDK (`packages/test-sdk`)
- [ ] Slice 4: Web UI (Settings → Developer → Test Pipelines)
