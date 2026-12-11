---
title: Preloading Local Models
status: approved
draft_completed: true
implementation_approved: true
issues: [14]
created: 2026-12-11
---

# Preloading Local Models

## Problem Statement
Local models (served via LM Studio, Ollama, or Air) incur cold-start load latency on the first request, which is especially noticeable when using a local model as a router. Erneste needs a safe, provider-native warm-up mechanism that never sends bogus empty chat prompts to arbitrary OpenAI-compatible endpoints and never claims readiness the runtime hasn't confirmed.

## Goal
1. Expose optional warm-up configuration **only** under **Add/Edit OpenAI-compatible provider** (disabled by default when the provider does not advertise a load operation).
2. Implement provider-native load adapters:
   - **LM Studio**: `POST /api/v1/models/load`
   - **Ollama**: model-only native load request (no prompt)
   - Never fall back to sending an empty chat prompt to an arbitrary OpenAI-compatible `/v1/chat/completions` endpoint.
3. Resolve the effective provider and model via Erneste's shared resolver (including when an ACP binding tells Erneste which model applies, while keeping the load request on the provider adapter — never over ACP). Skip preload when a harness chooses a model internally and Erneste cannot resolve the exact backend.
4. When selecting a router backed by a supported local model, show a small opt-in **`Preload [model]`** card above the prompt input; clicking it warms **only the router model** (not every target agent's model), displays `Loading`, `Ready`, or an error, and avoids reloading an already-warm model.

---

## Domain & Architecture

### Provider Warm-Up Configuration (`apps/server/src/db/schema.ts` & `packages/shared`)
- Extend OpenAI-compatible provider config with optional `warmupConfig`:
  ```ts
  export interface ProviderWarmupConfig {
    enabled: boolean;
    driver: "none" | "lmstudio" | "ollama" | "custom_load_endpoint";
    loadEndpointPath?: string; // restricted to the configured provider host (same origin)
    autoWarmDirectModel?: boolean; // background warm-up for direct local-model selection when enabled
  }
  ```
- **Host containment**: `loadEndpointPath` is resolved strictly against the configured provider's base URL host (no arbitrary external URLs, no HTTP redirects).

### Provider Load Adapter (`apps/server/src/model-preload.ts`)
- **`lmstudio`**: Calls `POST <providerOrigin>/api/v1/models/load` with `{ model }` (and checks loaded models state first if available so an already-warm model is not reloaded).
- **`ollama`**: Calls Ollama's native `POST <providerOrigin>/api/generate` (or `/api/chat`) with `{ model }` and no prompt, checking `/api/ps` first to skip if already warm.
- **`none` / unsupported**: Returns `{ status: "unsupported" }` — never sends an empty chat completion prompt.
- **State tracking**: In-memory status map keyed by `(providerId, model)` tracking `idle | loading | ready | error` with runtime confirmation (never claiming `ready` unless the runtime confirmed it).

### API Surface (`apps/server`)
- `GET /api/models/preload/status?providerId=...&model=...` (or `?routerId=...&presetId=...`)
- `POST /api/models/preload` (resolves effective provider/model using the shared resolver; for routers, resolves **only** the router's routing model; triggers provider-native load; returns `already_warm` | `loading` | `ready` | `unsupported` | `error`).

### Web UI (`apps/web`)
- **Settings → Providers (Add/Edit OpenAI-compatible provider)**:
  - Add optional **Model Warm-Up** section (driver selector: None / LM Studio / Ollama / Custom Load Path; optional background warm-up toggle for direct local-model selection). Hidden/off when unsupported.
- **Composer (`apps/web/src/components/ChatWorkspace.tsx`)**:
  - When a router backed by a supported local model is selected, render a compact **`Preload [model]`** card above the prompt input.
  - Clicking **Preload** calls `POST /api/models/preload` and updates the card state to **Loading**, **Ready**, or **Error** (with details). Already-warm models show **Ready** without triggering a reload.

---

## Requirements

### Functional Requirements
1. Warm-up configuration lives exclusively under Add/Edit OpenAI-compatible provider and defaults to off.
2. Uses native LM Studio (`POST /api/v1/models/load`) and Ollama (model-only) load requests; never sends an empty chat prompt as a generic fallback.
3. Keeps all load requests on the configured provider host (no redirects / external hosts).
4. Router selection shows an explicit opt-in `Preload [model]` card above the prompt input and warms only the router model.
5. Skips preload when a harness chooses a model internally and Erneste cannot resolve the exact backend.
6. Does not reload an already-warm model and never claims `Ready` without runtime confirmation.

### Non-Goals
- Preloading all target agents' models when a router is selected.
- Using ACP as a model-load transport.

---

## Implementation & Testing Decisions
- **Depends on**: Shared effective provider/model resolver from Plan 8 (`router-presets-execution-models.md`).
- **Testing**:
  - Unit tests for LM Studio and Ollama adapters (verifying exact request payloads, already-warm skip, host containment, and refusal to send empty chat prompts when unsupported).
  - Integration tests for `/api/models/preload` with router resolution (confirming only the router model is warmed, and internal-harness models return `unsupported`).
  - Web component tests for the `Preload [model]` card states (`idle` → `Loading` → `Ready` / `Error`).

---

## Vertical Implementation Slices

1. **Slice 1 — Provider Warm-Up Schema & Native Load Adapters**
   - Add `warmupConfig` to OpenAI-compatible provider config and implement LM Studio + Ollama + custom-path load adapters with host-containment and already-warm checks.
2. **Slice 2 — Preload API & Effective Model Resolution**
   - Implement `GET /api/models/preload/status` and `POST /api/models/preload` wired to the shared resolver (router model only; skip unresolvable harness-internal models).
3. **Slice 3 — Web UI: Provider Form & Router Preload Card**
   - Add warm-up config fields to Add/Edit OpenAI-compatible provider dialog.
   - Add the opt-in `Preload [model]` card above the prompt input when a supported local router is selected.

---

## Acceptance Criteria
- [ ] Warm-up configuration appears only in Add/Edit OpenAI-compatible provider and is off by default.
- [ ] Selecting a router backed by an LM Studio or Ollama local model shows the `Preload [model]` card above the prompt input; clicking it warms only the router model and transitions `Loading` → `Ready` (or shows an error).
- [ ] Clicking Preload on an already-warm model does not trigger a redundant reload.
- [ ] Providers without a supported load endpoint never receive an empty chat prompt fallback.
- [ ] Harnesses that choose a model internally without a resolvable backend cleanly skip preloading.

---

## Progress
- [ ] Slice 1: Provider Warm-Up Schema & Native Load Adapters
- [ ] Slice 2: Preload API & Effective Model Resolution
- [ ] Slice 3: Web UI (Provider Form & Router Preload Card)
