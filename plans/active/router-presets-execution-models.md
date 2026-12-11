---
title: Router Presets and Per-Agent Execution Models
status: approved
draft_completed: true
implementation_approved: true
issues: [12]
created: 2026-12-11
---

# Router Presets and Per-Agent Execution Models

## Problem Statement
Today a router's model choice and the downstream target agent's execution model are not cleanly separated into reusable presets. Users want to run a fast local model for the routing decision while independently configuring which execution model each target agent runs with — including distinct local-only and cloud presets — without silently falling back to a cloud model when a local-only policy is active.

## Goal
1. Introduce **Router Presets** that separate the **routing model** from optional **per-agent execution model overrides** (allowing separate local and cloud presets).
2. Keep the router's contract strictly to emitting a validated `agentId` or `no_match` — the router never chooses the execution model.
3. Resolve the effective execution model deterministically via a shared provider/model resolver: preset per-agent override → agent's default model, subject to the preset's locality policy (`local_only` vs `any`).
4. Enforce `local_only` strictly: if the resolved execution model cannot run locally, surface a clear error instead of silently using a cloud model.

---

## Domain & Architecture

### Shared Effective Model Resolver (`packages/shared` & `apps/server`)
Create one canonical `resolveEffectiveExecutionModel({ preset, targetAgent, providers })` helper shared across Router Presets (`#12`), Preloading (`#14`), and Test Pipelines (`#20`):
- Input: active preset, validated target `AgentProfile`, configured providers/models.
- Resolution order:
  1. Preset's per-agent override (`preset.agentModelOverrides[targetAgent.id]`), if present.
  2. Otherwise `targetAgent.defaultHarness` + `targetAgent.defaultModel`.
- Policy check:
  - If `preset.policy === 'local_only'` and the resolved provider/model is not local, return a typed `LOCAL_ONLY_VIOLATION` error (never silently fall back to cloud).

### Data Model (`apps/server/src/db/schema.ts`)
- **`router_presets` table**:
  - `id` (text PK), `routerId` (FK → `routers.id`), `name` (text, e.g., `Local Fast`, `Cloud Frontier`)
  - `routingProviderId` (text), `routingModel` (text)
  - `policy` (`any` | `local_only`, default `any`)
  - `agentModelOverridesJson` (text — JSON map `{ [agentProfileId]: { providerId?, harness?, model } }`)
  - `isDefault` (boolean, default false), `createdAt`, `updatedAt`

### API Surface (`apps/server`)
- `GET /api/routers/:id/presets`
- `POST /api/routers/:id/presets`
- `PATCH /api/routers/:id/presets/:presetId`
- `DELETE /api/routers/:id/presets/:presetId`
- Extend session/router execution to accept `presetId` (defaulting to the router's default preset), validate the router's emitted `agentId`, resolve the execution model via the shared resolver, and return a clear `422` / inline error on `LOCAL_ONLY_VIOLATION`.

### Web UI (`apps/web/src/components/RouterModal.tsx` & Composer)
- **Router Preset Editor**:
  - Manage multiple named presets per router (e.g., Local vs Cloud).
  - Configure routing model, locality policy (`Any` / `Local only`), and a table of target agents with optional per-agent execution model overrides (showing "Agent default" when unset, and warning immediately if a `local_only` preset points to a cloud model).
- **Composer**:
  - When a router is selected, allow picking the active Router Preset cleanly.

---

## Requirements

### Functional Requirements
1. Each Router Preset configures its own routing model, locality policy (`any` | `local_only`), and optional per-agent execution model overrides.
2. Changing a target agent's execution model override never modifies the router prompt or routing model.
3. The router emits only a target `agentId` or `no_match`; Erneste validates the agent and resolves the execution model.
4. `local_only` presets refuse to run cloud models and surface a clear error rather than silently falling back.
5. Share one canonical provider/model resolver across `#12`, `#14`, and `#20`.

### Non-Goals
- Automatic cost-based dynamic model selection by the router LLM itself.

---

## Implementation & Testing Decisions
- **Testing**:
  - Unit tests for `resolveEffectiveExecutionModel`: override wins over agent default, missing override uses agent default, `local_only` rejects cloud override or cloud default with `LOCAL_ONLY_VIOLATION`, unknown agent ID rejected.
  - Integration tests for Router Preset CRUD and end-to-end router dispatch verifying the target agent runs with the preset's override model without altering the routing model.

---

## Vertical Implementation Slices

1. **Slice 1 — Schema & Shared Effective Model Resolver**
   - Add `router_presets` table and implement `resolveEffectiveExecutionModel()` with unit tests.
2. **Slice 2 — Router Presets API & Dispatch Wiring**
   - Implement `/api/routers/:id/presets` CRUD and wire router dispatch to resolve execution models via the active preset and enforce `local_only`.
3. **Slice 3 — Web UI: Preset Editor & Composer Selection**
   - Add preset management (routing model, locality policy, per-agent override table) to `RouterModal.tsx` and preset selection in the composer.

---

## Acceptance Criteria
- [ ] A local Router Preset routes to `Calendar` using a local routing model and runs `Calendar` with its configured execution model override; changing the override does not change the router prompt or routing model.
- [ ] Un-overridden target agents use their own default model.
- [ ] A `local_only` preset surfaces a clear error when a target agent's default or overridden model is cloud-hosted, never silently calling a cloud provider.
- [ ] Both local and cloud presets can coexist on the same router and be switched cleanly.

---

## Progress
- [ ] Slice 1: Schema & Shared Effective Model Resolver
- [ ] Slice 2: Router Presets API & Dispatch Wiring
- [ ] Slice 3: Web UI (Preset Editor & Composer Selection)
