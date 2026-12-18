---
title: Harness Lifecycle Hooks & Cross-Harness Model Preloading
status: draft
draft_completed: true
implementation_approved: false
created: 2026-12-17
---

# Harness Lifecycle Hooks & Cross-Harness Model Preloading

## Problem Statement

Erneste already has provider-native model warm-up (`apps/server/src/model-preload.ts`) for OpenAI-compatible `direct_api_providers` and local routers, but it cannot preload or unload models when connecting/stopping a **Harness** (`pi`, `opencode`, `claude`, `codex`, `antigravity`, `fx`) or when selecting specific models in a harness. Operators need a per-harness **Hooks** system to automate model preloading, unloading (e.g., freeing VRAM on sandbox stop), and lightweight lifecycle webhooks.

## Goal

Add a per-harness-connection **Hooks** section in **Settings → Harnesses → `<Harness>`** supporting:
1. Lifecycle triggers: `on_connect`, `on_stop` / `on_disconnect`, and `on_model_select` (filtered by model glob/regex or provider).
2. Two typed, non-blocking actions:
   - **Preload / Unload Model**: Reuses `apps/server/src/model-preload.ts` drivers (`lmstudio`, `ollama`, `custom_load_endpoint`) and adds `unload` support.
   - **HTTP Webhook**: Configurable method, URL, headers, and JSON body template (`{{model}}`, `{{harness}}`, `{{connectionId}}`, `{{event}}`).
3. Non-blocking execution with short timeouts and observable status/logs so a failed hook never blocks connecting, stopping, or chatting.

## Non-Goals

- Arbitrary shell command execution on the Erneste host or inside containers from hooks.
- Blocking chat prompts or harness startup on slow or failing hooks.
- Replacing the existing OpenAI-compatible provider warm-up config or router `Preload [model]` card.

## Architecture

```mermaid
flowchart LR
  Events["Harness Lifecycle Events<br/>(on_connect, on_stop, on_model_select)"] --> Runner["HarnessHookRunner<br/>(apps/server/src/harness-hooks.ts)"]
  Runner -->|Match model/provider filter| Actions{"Action Type"}
  Actions -->|preload / unload| Preload["ModelPreloadManager<br/>(lmstudio / ollama / custom endpoint)"]
  Actions -->|webhook| Webhook["HTTP Webhook<br/>(templated JSON, timeout, non-blocking)"]
  Runner --> Log["Last Run Status / Error<br/>(exposed in Settings UI & SSE)"]
```

## Confirmed Decisions

1. **Per-Harness Scope**: Hooks are configured per harness connection under **Settings → Harnesses → `<Harness>` → Hooks** and stored in SQLite (`harness_hooks` table or JSON column on `harness_connections`).
2. **Supported Triggers**:
   - `on_connect` — fires when a harness sandbox starts / connects.
   - `on_stop` (alias `on_disconnect`) — fires when a harness sandbox stops / disconnects.
   - `on_model_select` — fires when a model is selected in the composer or session for that harness, optionally filtered by a model glob/regex pattern (e.g., `local/*`, `*qwen*`) or provider ID.
3. **Supported Actions**:
   - `preload_model` — calls `ModelPreloadManager.preload(...)` using a configured provider + model (or `{{model}}` from the event).
   - `unload_model` — extends `ModelPreloadManager` with `unload(...)` for `ollama` (`keep_alive: 0`), `lmstudio` (unload API), and `custom_load_endpoint` (configurable unload path).
   - `http_webhook` — sends an HTTP request with templated `{{model}}`, `{{harness}}`, `{{connectionId}}`, `{{event}}` placeholders, configurable timeout (default 10s), and SSRF/redirect safety matching Erneste's existing server conventions.
4. **Non-Blocking Failure Semantics**: All hooks run asynchronously with bounded timeouts. Failures are recorded (last status, timestamp, error message) and surfaced in Settings/SSE without blocking sandbox start/stop or chat turns.

## Vertical Implementation Slices

### Slice 1: Unload Support & Hook Schema (`packages/shared`, `apps/server`)
- Extend `ProviderWarmupConfig` with optional `unloadEndpointPath` for `custom_load_endpoint`.
- Add `unload(...)` to `ModelPreloadManager` in `apps/server/src/model-preload.ts` (`ollama`, `lmstudio`, `custom_load_endpoint`).
- Add `harness_hooks` schema in `apps/server/src/db/schema.ts` and shared Zod types in `packages/shared/src/index.ts`.

### Slice 2: `HarnessHookRunner` & Lifecycle Wiring (`apps/server`)
- Implement `HarnessHookRunner` in `apps/server/src/harness-hooks.ts` (pattern matching, template rendering, `preload_model` / `unload_model` / `http_webhook` dispatch, non-blocking execution, last-run status tracking).
- Add CRUD + test-fire API routes under `/api/harnesses/:connectionId/hooks`.
- Wire lifecycle triggers into sandbox start/connect (`on_connect`), sandbox stop/disconnect (`on_stop`), and model selection (`on_model_select`).

### Slice 3: Settings UI — Harness Hooks Section (`apps/web`)
- Add a **Hooks** section inside **Settings → Harnesses → `<Harness>`** (`SettingsModal.tsx` / dedicated `HarnessHooksPanel.tsx`) to list, create, edit, toggle, test-fire, and delete hooks, showing last-run status and errors.

### Slice 4: Testing & Verification
- Unit tests for `ModelPreloadManager.unload(...)` and `HarnessHookRunner` (model pattern matching, template rendering, timeout/failure isolation).
- Integration tests for `/api/harnesses/:connectionId/hooks` and lifecycle trigger dispatch.
- `bun run typecheck`, `bun run --cwd apps/web build`, and `bun test`.

## Acceptance Criteria

- [ ] Operators can add, edit, enable/disable, test-fire, and delete hooks under **Settings → Harnesses → `<Harness>` → Hooks**.
- [ ] `on_connect`, `on_stop`, and `on_model_select` (with model pattern matching) fire the configured `preload_model`, `unload_model`, or `http_webhook` action asynchronously.
- [ ] Hook failures or timeouts never block sandbox start/stop or chat turns, and record clear error details visible in the UI.
- [ ] `ModelPreloadManager` supports both `preload` and `unload` across `lmstudio`, `ollama`, and `custom_load_endpoint`.
- [ ] `bun run typecheck`, `bun run --cwd apps/web build`, and `bun test` all pass.
