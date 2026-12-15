# Plan: Resolve Context Tier from Selected Model & Harness

- **Issue**: https://github.com/agentix-hq/erneste/issues/45
- **Status**: Approved

## Summary

Decouple `Context Tier` (`compact` | `standard` | `full`) from `Agent Profile` and `Project Agent Overrides`, and resolve it from the active session's selected model and harness instead.

The same agent (instructions, assigned skills, and permissions) can then run on a small local model (`compact`) or a capable cloud model (`standard` / `full`) without duplicating agent profiles, including when a router dynamically selects the execution model.

## Confirmed Design Decisions

1. **No `Auto` heuristic**: Do not infer local vs. cloud automatically. Resolution follows an explicit precedence chain:
   `session override → per-model preference → per-harness/connection default → standard`.
2. **Harnesses & OpenAI-compatible provider harnesses only**: Direct API providers (`direct_api_providers`, used for routing/title-gen fallback) do not participate in Context Tier preferences. Context Tier preferences apply to harness connections (`codex`, `claude`, `opencode`, `pi`, `antigravity`, and `fx` / OpenAI-compatible provider harnesses).
3. **Mid-session tier drop / model switch**: When switching models/harnesses such that the effective Context Tier changes (e.g., cloud → local / `standard` → `compact`), run compaction on the outgoing harness/context first to produce a bounded summary, then start/hand off to the new model with the updated Context Tier, bounded summary, and recent turns—without deleting the visible transcript.
4. **Tiered tool advertisement (post-routing permissions)**:
   - Always evaluate `permissionRules` against `currentSession.agentProfileId` (the resolved post-routing agent), never pre-routing `session.agentProfileId`. Changing tiers never grants or revokes permissions.
   - **Compact**: send only a minimal array of allowed tool names (plus schemas for a small set of core default tools if applicable), relying on on-demand `search_tools` + `execute` for everything else.
   - **Standard / Full**: include tool definitions (full definitions on `standard`/`full`, bounded appropriately) for allowed tools so capable models avoid extra discovery round-trips.
5. **Scope of removals**:
   - Remove Context Tier from global **Agent Profile** editing and **Project Agent Overrides**.
   - Leave **Bots** unchanged for now.
   - Do not treat legacy inherited `chat_sessions.context_tier` values as explicit session overrides.

## Architecture & Data Model

### 1. Persistence (`apps/server/src/db/schema.ts` & `apps/server/src/db/index.ts`)
- Add `defaultContextTier` (`text('default_context_tier').notNull().default('standard')`) to `harness_connections` (per-harness/connection fallback).
- Add `harness_model_preferences` table (or JSON column on `harness_connections`, dedicated table preferred for clean upsert/query):
  - `connectionId` (`text`, FK/key to `harness_connections.id`)
  - `modelId` (`text`)
  - `contextTier` (`text`: `'compact' | 'standard' | 'full'`)
  - `updatedAt` (`text`)
  - Primary key `(connectionId, modelId)`.
- Add nullable `contextTierOverride` (`text('context_tier_override')`, nullable) to `chat_sessions`:
  - `null` = follow model preference → harness default → `'standard'`.
  - Non-null (`'compact' | 'standard' | 'full'`) = explicit session-only override.
  - Existing rows default to `contextTierOverride = null` so old inherited `context_tier` values are never treated as explicit overrides.
  - Keep `contextTier` computed/stored as the resolved effective tier for fast reads and API responses, always recomputed on session create, model/harness/override patch, and post-routing.

### 2. Resolution Helper (`apps/server/src/context-tier.ts`)
```ts
export function resolveEffectiveContextTier(params: {
  sessionOverride: ContextTier | null;
  connectionId: string;
  modelId: string;
  modelPreference: ContextTier | null;
  harnessDefault: ContextTier | null;
}): { tier: ContextTier; source: 'session_override' | 'model_preference' | 'harness_default' | 'default' }
```
- Precedence: `sessionOverride ?? modelPreference ?? harnessDefault ?? 'standard'`.

## Vertical Slices

### Slice 1: Schema, Resolver, and Settings API
- Add `default_context_tier` migration on `harness_connections`, `harness_model_preferences` table, and nullable `context_tier_override` on `chat_sessions`.
- Implement `resolveEffectiveContextTier` and unit tests.
- Add API endpoints:
  - `PATCH /api/harnesses/:id` (or existing harness settings endpoint) to update `defaultContextTier`.
  - `GET/PUT/DELETE /api/harnesses/:id/models/:modelId/context-tier` (or `PATCH /api/harnesses/:id/model-preferences`) to set/clear per-model Context Tier per `(connectionId, modelId)`.
  - Return per-harness default and per-model preferences in harness/models payloads.

### Slice 2: Session Creation, Routing, and Patch Resolution
- Update `POST /api/sessions`: stop inheriting `profile.contextTier`; resolve effective tier from `(harness, model)` unless an explicit `contextTierOverride` is passed.
- Update `PATCH /api/sessions/:id`:
  - Support setting `contextTierOverride` (`'compact' | 'standard' | 'full' | null` to reset to model/harness preference).
  - Recompute effective `contextTier` whenever `harness`, `model`, or `contextTierOverride` changes.
- Update turn execution & routing in `POST /api/sessions/:id/messages`:
  - After `resolveEffectiveExecutionModel` picks the routed `(nextHarness, nextModel)`, recompute effective `contextTier` and persist it before `generateIdentityLayer` and tool block generation.
  - Fix `permissionRules` lookup to use `currentSession.agentProfileId` instead of `session.agentProfileId`.

### Slice 3: Tiered Tool Advertisement & Mid-Session Compaction Handoff
- Update `availableToolsBlock` generation:
  - Filter strictly by `currentSession.agentProfileId`'s `permissionRules`.
  - `compact`: minimal tool-name array (plus core default schemas if configured) + on-demand `search_tools` instruction.
  - `standard` / `full`: include tool definitions for allowed tools.
- Update mid-session switch handling (`PATCH /api/sessions/:id` and turn start):
  - When switching model/harness and the effective tier drops (e.g., `standard`/`full` → `compact`) or harness changes, run compaction on the outgoing harness/context to produce a bounded summary, then initialize/hand off to the new model with the updated Context Tier, bounded summary, and recent turns while preserving all visible transcript messages.

### Slice 4: Settings UI, Composer Picker, and Agent/Project Cleanup
- **Settings → Harnesses**:
  - Add per-harness default Context Tier selector (`Compact`, `Standard`, `Full`).
  - In **Settings → Harnesses → Models** (including `fx` / OpenAI-compatible provider harnesses), add a JSON `{}` (`Braces`) icon button on each model row that directly opens the **Set preferred context tier** modal (`Use harness default`, `Compact`, `Standard`, `Full`).
- **Composer Model Picker (`ComposerPicker.tsx`)**:
  - Keep existing `ComposerPicker` UI unchanged; wire its existing Context Tier control to set `contextTierOverride` on the session (and display the resolved effective tier).
- **Remove from Agent & Project UI**:
  - Remove Context Tier from `AgentProfileModal.tsx` and `ProjectView.tsx` (Project Agent Overrides).
  - Leave `BotWorkspace.tsx` untouched.

## Testing Decisions & Acceptance Criteria

1. **Unit tests**:
   - `resolveEffectiveContextTier` precedence (`session override → model preference → harness default → standard`).
   - Tiered tool advertisement formatting (`compact` vs `standard`/`full`) and strict post-routing `deny` filtering.
2. **Server integration tests**:
   - Model preferences survive restart and stay isolated across different connections with the same model ID.
   - Same agent resolves `compact` on a model/harness configured as `compact` and `standard`/`full` on a cloud model, including after router execution.
   - Setting and resetting (`null`) `contextTierOverride` restores the model/harness preference.
   - Switching cloud → local triggers outgoing compaction, sends bounded summary + recent turns at `compact` tier, and preserves the full visible transcript.
   - Routed turn never advertises tools denied to the resolved target agent.
3. **Web UI**:
   - `bun run typecheck`, `bun test`, and `bun run --cwd apps/web build` pass cleanly.
