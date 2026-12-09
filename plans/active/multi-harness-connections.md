---
title: Multi-Harness Connections (Multiple Isolated Sandboxes per Harness Kind)
status: in_progress
draft_completed: true
implementation_approved: true
created: 2026-12-10
branch: erneste-wip
---

# Multi-Harness Connections

## Problem Statement
Erneste currently treats each `Harness` (`codex`, `antigravity`, `claude`, `opencode`, `pi`, `fx`) as a 1:1 singleton (`erneste-<harness>` container and `erneste-auth-<harness>` volume). Users cannot connect two accounts of the same harness kind (e.g., Personal vs. Work Antigravity, Claude, or Codex accounts) with separate OAuth credentials, rate-limit quotas, or egress allowlists.

## Goal
Allow users to create, authenticate, start/stop, and select **multiple named Harness Connections** of any harness kind (including `claude`, `antigravity`, `codex`, `opencode`, `pi`, and `fx`), where every connection has its own isolated Docker container, persistent auth volume, optional egress domain overrides, usage polling settings, and model preferences — while remaining 100% backwards-compatible with existing single-harness IDs.

## Canonical Terminology
- **Harness Kind**: The underlying CLI/SDK runtime type (`codex`, `antigravity`, `claude`, `opencode`, `pi`, `fx`).
- **Harness Connection**: A named, persisted configuration of a Harness Kind (e.g., `antigravity` default or `antigravity-work` `"Antigravity (Work)"`), owning a dedicated container name, auth volume, and optional egress overrides.
- **Harness Instance (Sandbox)**: The running Docker container for a specific Harness Connection (`erneste-<connectionId>`).

## Key Decisions (Confirmed)
1. **Strict Container & Auth Isolation**: Each Harness Connection gets its own Docker container (`erneste-<connectionId>`) and persistent auth volume (`erneste-auth-<connectionId>`), using the shared base image for its Harness Kind (`erneste-<kind>:latest`).
2. **Backwards-Compatible Migration**: Existing built-in IDs (`codex`, `antigravity`, `claude`, `opencode`, `pi`, `fx`) remain valid default connection IDs (`containerName = erneste-<id>`, `volumeName = erneste-auth-<id>`). Additional connections receive slugified unique IDs (e.g., `antigravity-work`, `claude-team`) with user-defined display names.
3. **Per-Connection Customization (v1)**:
   - Custom display name & optional extra egress domains (`egressDomainsJson`).
   - Per-connection usage polling interval (e.g., `antigravity` connections track `agy usage --json` independently).
   - Per-connection model ordering, favorites, and hidden models (keyed by `connectionId` in `model-prefs.ts`).

## Requirements
- **Database (`apps/server/src/db/schema.ts` & `index.ts`)**:
  - Add `harness_connections` table: `id`, `kind`, `name`, `containerName`, `volumeName`, `egressDomainsJson`, `usagePollMinutes`, `added`, `createdAt`, `updatedAt`.
  - Seed default rows for all 6 harness kinds (`codex`, `antigravity`, `claude`, `opencode`, `pi`, `fx`) preserving existing `added_harnesses` state.
  - Existing `sessions.harness`, `agent_profiles.defaultHarness`, and `routers.upstreamHarness` continue storing the connection ID (seamlessly supporting both default IDs like `antigravity` and custom IDs like `antigravity-work`).
- **Sandbox & Auth (`packages/sandbox`)**:
  - Generalize `DockerHarnessManager`, `HarnessAuth`, and `startInteractiveLogin` to accept `(kind: Harness, connectionId: string)` (defaulting `connectionId = kind` for backwards compatibility), targeting container `erneste-${connectionId}` and volume `erneste-auth-${connectionId}` using image `erneste-${kind}:latest`.
  - Support per-connection usage cache and poll interval in `HarnessAuth` (keyed by `connectionId`).
  - Merge connection-specific `egressDomains` into `AllowlistEgressProxy` dynamically on connection create/update.
- **ACP Bridge & Runtime (`apps/server/src/runtime.ts` & `app.ts`)**:
  - Dynamically instantiate/register adapters per Harness Connection ID in `AdapterRegistry` using the connection's `kind` and `containerName`.
  - Add `POST /api/sandboxes/connections` (`{ kind, name, egressDomains? }`), `PATCH /api/sandboxes/:id` (`{ name?, egressDomains?, usagePollMinutes? }`), and `DELETE /api/sandboxes/:id` (stops container, removes non-default connection).
  - Keep all existing `/api/sandboxes/:id/{start,stop,login,login/start,login/input,login/cancel,logout}` routes working for any valid `connectionId`.
- **Web UI (`apps/web`)**:
  - **ConnectHarnessModal**: Allow selecting any Harness Kind (even if already connected), entering a custom **Connection Name** (e.g., `Antigravity (Work)`), and optionally adding extra egress domains.
  - **Settings → Harnesses**: List all added connections (showing name, kind badge, and running status); allow renaming, editing extra egress domains, configuring usage polling, and removing non-default connections.
  - **ComposerPicker & Model Prefs**: List all added connections in the left rail by display name; key model favorites, hidden models, and drag order by `connectionId`.

## Non-Goals
- Multi-user RBAC / per-user ownership of harness connections (deferred to multi-user milestone).
- Hot-migrating a running session's container state between two different connections of the same kind without a handoff.

## Vertical Implementation Slices
1. **Slice 1 — Sandbox & Auth Connection Parameterization**:
   - Update `DockerHarnessManager`, `HarnessAuth`, and `startInteractiveLogin` to accept `connectionId` alongside `kind` (with `connectionId = kind` default).
   - Unit tests in `packages/sandbox/test/` verifying isolated container/volume naming and per-connection usage cache.
2. **Slice 2 — DB Schema, Dynamic Adapter Registry & Server API**:
   - Add `harness_connections` table + migration from `added_harnesses`.
   - Wire dynamic adapter creation per connection in `runtime.ts` and CRUD + lifecycle routes in `app.ts`.
   - Integration tests verifying two connections of the same kind resolve to distinct containers/adapters.
3. **Slice 3 — Web UI: Connect Modal, Settings & Model Picker**:
   - Update `ConnectHarnessModal` (connection name + optional egress domains, allow adding duplicate kinds).
   - Update `SettingsModal` (list connections by name, rename/edit egress/delete non-default connections, per-connection usage polling & model prefs).
   - Update `ComposerPicker` and `model-prefs.ts` to key by `connectionId`.
4. **Slice 4 — End-to-End Verification & Docs**:
   - Verify creating a second `antigravity` or `claude` connection, starting both containers simultaneously, independent auth status, and switching between them in the model picker.
   - Update `ARCHITECTURE.md` and `GLOSSARY.md`.

## Testing Decisions
- **Unit**: Container/volume naming, per-connection auth & usage cache isolation in `packages/sandbox/test/`.
- **Integration**: `harness_connections` CRUD, backwards-compatible default IDs, and dynamic `AdapterRegistry` resolution in `apps/server`.
- **Build & Typecheck**: `bun test`, `bun run typecheck`, `bun run --cwd apps/web build`.

## Acceptance Criteria
- [ ] Existing sessions, agents, routers, and default harnesses (`codex`, `antigravity`, `claude`, `opencode`, `pi`, `fx`) continue working with zero breaking changes.
- [ ] User can add a second connection of the same harness kind (e.g., `Antigravity (Work)`) with its own container (`erneste-antigravity-work`) and auth volume (`erneste-auth-antigravity-work`).
- [ ] Both connections can run simultaneously with separate logins, separate usage limits, and separate model favorites/order/hidden lists.
- [ ] Non-default connections can be renamed, have custom egress domains configured, and be removed cleanly.
