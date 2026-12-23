---
title: Erneste Voice Pipelines & Voice Settings Tabs
status: draft
draft_completed: true
implementation_approved: false
parent_plan: plans/active/voice-assistant-satellites.md
created: 2026-12-19
---

# Erneste Voice Pipelines & Voice Settings Tabs

## Context & Goal

This plan zooms in on the **Erneste** side of [voice-assistant-satellites.md](./voice-assistant-satellites.md):
1. Reorganize **Settings → Voice** (`apps/web/src/components/VoiceSettings.tsx`) with top-level tabs: **`Pipelines`** (default) and **`Providers`**.
   - **`Providers`**: moves **Voice input**, **Voice output**, **Voice provider plugins** (AIR Voice), and **Playground** together in one tab.
   - **`Pipelines`**: houses **Pipelines** (list + create/edit dialog), **Wake words** (`.onnx` upload + shared base model status), and **Satellites** (pairing + online/offline status + pipeline assignment).
2. Define how a **Voice Pipeline** chains **Wake Word → STT → Static Commands (optional) → Target (`Router` or `Agent Profile`) with overrides → TTS**, reusing Erneste's existing **Routers**, **Router Presets**, **Tool Policies**, **Permission Layer**, and streaming **Voice** endpoints.

> **Prerequisite before implementation**: Local `main` is currently 37 commits behind `origin/main` (which already contains `ToolAccessKind`, `toolPolicies`, `resolveToolPolicy`, Gemini TTS, and streaming PCM `/api/voice/speak` in PRs #66–#78). Fast-forward/rebase onto `origin/main` before starting Slice 1.

---

## Key Codebase Findings (Baseline on `origin/main`)

- **UI (`apps/web/src/components/VoiceSettings.tsx`)**: Currently a single 1,440-line vertical stack (`Voice input`, `Voice output`, `Voice provider plugins`, `VoicePlayground`). The repo already has Radix-based `components/ui/tabs.tsx` (`Tabs`, `TabsList`, `TabsTrigger`, `TabsContent`).
- **Voice Server (`apps/server/src/voice.ts`)**: Stores `voice_plugins`, `voice_input`, `voice_output` in `app_settings`; exposes `/api/voice/transcribe`, streaming PCM `/api/voice/speak` (`responseFormat: 'pcm' | 'wav'`), `/api/voice/plugins/*`, and `/api/voice/playground/stt-compare`.
- **Routers (`apps/server/src/db/schema.ts`, `app.ts`)**:
  - `routers` has `whitelistAgentIdsJson`, `blacklistAgentIdsJson`, `agentOverridesJson` *(column exists, not yet wired in UI/runtime)*, `fallbackAgentId`, and `enabled`.
  - `router_presets` has `routingProviderId`, `routingHarness`, `routingModel`, `policy` (`any` | `local_only`), and `agentModelOverridesJson`.
- **Permissions (`packages/mcp-gateway/src/permissions.ts`, `apps/server/src/app.ts`)**:
  - Live turns in `app.ts` currently build `ProfilePolicy` from legacy `permissionRules`, while `toolPolicies` / `resolveToolPolicy()` (`read-only` | `ask` | `write` quick modes + `ToolAccessKind`: `read` | `write` | `destructive`) already exists in schema, CRUD routes, tests, and `runtime.ts` (for `activeMetaProfileId`).
  - Note: in `resolveToolPolicy()`, `read-only` currently only denies tools whose `access` is explicitly present in `toolAccessMap` and `!== 'read'`. Untagged tools are **not** yet escalated fail-closed.
- **Turn Execution (`apps/server/src/runtime.ts`)**:
  - `executeSessionTurn()` buffers the entire `assistantText` before returning, so Voice Pipelines need a streaming variant (`streamSessionTurn()`) that yields `text_delta` incrementally for sentence-pipelined TTS.

---

## Voice Settings UI Architecture (`apps/web`)

Use `Tabs` from `apps/web/src/components/ui/tabs.tsx` with `defaultValue="pipelines"`.

```
Settings → Voice
┌──────────────────────────────────────────────────────────┐
│  [ Pipelines ]   [ Providers ]                           │
├──────────────────────────────────────────────────────────┤
│  (Active tab content)                                    │
└──────────────────────────────────────────────────────────┘
```

### Tab 1: `Pipelines` (Default)
Extract into `apps/web/src/components/VoicePipelinesTab.tsx` to keep `VoiceSettings.tsx` maintainable.

1. **Voice pipelines** (primary section, `tools-section-heading` + `+` add button):
   - Rows match the existing grid style (`Switch` enabled toggle · Name + Badges (`Default`, `Router` or `Agent`, `Read-only + Ask` / `Strict read-only` / `Inherit`) + concise chain subtitle `Wake word(s) → Target → TTS voice` · `⋮` actions menu: `Edit`, `Set as default`, `Test run`, `Enable/Disable`, `Delete`).
   - Empty state explains creating a pipeline to connect a wake word, STT, Router/Agent, and TTS voice.
   - Non-operator users (`!status?.canConfigure`) see a read-only list of enabled pipelines without create/edit/delete controls.
2. **Wake words** (compact section, `+` upload `.onnx` button for operators):
   - Displays shared base model readiness (`melspectrogram.onnx` and `embedding_model.onnx` — Ready / Missing + upload button).
   - Lists uploaded `openWakeWord` `.onnx` classifiers with name, slug, default threshold, size/SHA-256 short prefix, which pipelines reference it, and `⋮` menu (`Edit threshold`, `Replace model`, `Delete`).
3. **Static commands** (compact read-only section for operators):
   - Shows loaded YAML command sets from `<dataDir>/voice-commands/*.yaml` (+ bundled defaults), validation errors if any, a **Reload** button, and a quick inline **Match test** input showing which rule/slots would fire.
4. **Satellites** (compact section, `Pair satellite` button for operators):
   - Lists paired/pending/revoked satellites with online/offline badge, last seen, assigned pipelines (`All enabled` or subset), and `⋮` menu (`Assign pipelines`, `Revoke`, `Delete`).

### Tab 2: `Providers`
Contains everything previously stacked directly in `VoiceSettings.tsx`, unchanged in functionality:
1. **Voice input** (STT providers — Wyoming, OpenAI-compatible, Browser)
2. **Voice output** (TTS providers — Browser, Wyoming, OpenAI-compatible, Gemini TTS)
3. **Voice provider plugins** (AIR Voice connect / sync / configure / disconnect)
4. **Voice Playground** (`<VoicePlayground />` — STT & TTS side-by-side comparison)

---

## Voice Pipeline Data Model & Chaining Semantics

A **Voice Pipeline** executes linearly:

```
Wake Word (or Default manual trigger)
  → STT Provider (pipeline override or active default)
  → Static Commands (enabled YAML command sets; optional AIR /v1/decision fallback)
  → Target: Agent Profile  OR  Router (with Router-level & per-Agent overrides)
  → Voice Permission Overlay (Tool Policy + Permission Scope + sensitiveTools)
  → TTS Provider & Voice (pipeline override or active default, streaming PCM)
```

### Target & Override Schema

```ts
export type VoicePermissionScope = 'read_only_ask' | 'read_only_deny' | 'inherit';

export interface VoiceAgentOverride {
  /** Select a specific Tool Policy owned by this Agent Profile. */
  toolPolicyId?: string | null;
  /** Override the pipeline's default voice permission scope for this agent. */
  permissionScope?: VoicePermissionScope | null;
  /** Optional harness/model execution override (respecting router preset local_only). */
  harness?: string | null;
  model?: string | null;
  /** Optional context tier override (e.g. 'compact' for fast local voice responses). */
  contextTier?: 'compact' | 'standard' | 'full' | null;
  /** Additive instructions appended inside <voice-instructions> (never modifies system prompt). */
  instructionsAppend?: string | null;
}

export type VoicePipelineTarget =
  | {
      kind: 'agent';
      agentProfileId: string;
      override?: VoiceAgentOverride;
    }
  | {
      kind: 'router';
      routerId: string;
      /** Optional Router Preset override (defaults to the router's default preset). */
      presetId?: string | null;
      /** Optional per-routed-agent overrides keyed by agentProfileId. */
      agentOverrides?: Record<string, VoiceAgentOverride>;
    };
```

### Deterministic Resolution Rules

1. **Execution Target (Agent vs. Router)**:
   - **`kind: 'agent'`**: Always invokes `target.agentProfileId`.
   - **`kind: 'router'`**:
     - Runs the Router on **each new voice turn** (so *"what's on my calendar?"* followed shortly by *"turn off the office lights"* routes cleanly to different agents instead of locking the satellite to the first agent).
     - Uses `target.presetId` (or the router's default preset). Enforces `preset.policy === 'local_only'` strictly — returns a spoken/structured error instead of silently falling back to a cloud model.
     - Candidate agents are determined by the router's existing `whitelistAgentIdsJson` / `blacklistAgentIdsJson` / `fallbackAgentId`.
2. **Model, Harness & Context Tier Precedence**:
   - **`kind: 'agent'`**: `target.override` → `agentProfile` default.
   - **`kind: 'router'`**: `target.agentOverrides[resolvedAgentId]` → `routerPreset.agentModelOverrides[resolvedAgentId]` → `agentProfile` default.
   - **`contextTier`**: `override.contextTier` → `toolPolicy.defaultContextTier` → `agentProfile.contextTier`.
3. **Voice Instructions**:
   - If `override.instructionsAppend` (or pipeline-level `instructionsAppend`) is set, append it in an additive `<voice-instructions>` block after `<agent-instructions>`. Never modify the underlying harness system prompt.
4. **Effective Permission Policy Resolution**:
   - **Base policy**:
     - If `override.toolPolicyId` is set (validated to belong to `resolvedAgentId`), resolve via `resolveToolPolicy(policies, override.toolPolicyId, { toolAccessMap })`.
     - Else if `resolvedAgentId` has a default `tool_policies` row (`isDefault = true`), resolve that row.
     - Else fall back to the agent's legacy `permission_rules`.
   - **Voice Permission Scope overlay** (`effectiveScope = override.permissionScope ?? pipeline.permissionScope`, default `'read_only_ask'`):
     - **`read_only_ask`**:
       - `deny` stays `deny`.
       - Tools explicitly annotated `access === 'read'` keep their base decision, **except** patterns in `pipeline.sensitiveTools` which escalate `allow` → `ask`.
       - Tools annotated `write`, `destructive`, **or untagged (missing from `toolAccessMap`)** escalate `allow` → `ask` (fail-closed).
     - **`read_only_deny`**:
       - Same classification as above, but escalates `write`, `destructive`, untagged, and `sensitiveTools` to `deny`.
     - **`inherit`**:
       - Applies the resolved base policy with no extra voice overlay.
   - **Approval origin**: Any `ask` approval created by a voice turn records `source: 'voice'`, `satelliteId`, `pipelineId`, and `wakeWordId`, and defaults mobile notification actions to `approved_once` (never cross-satellite `approved_session`).
5. **Session Continuity**:
   - **Agent pipeline**: Rolling session keyed by `(satelliteId, pipelineId)` with idle auto-rotation (`sessionIdleTimeoutMs`, default `600_000` ms / 10 min).
   - **Router pipeline**: Rolling session keyed by `(satelliteId, pipelineId, resolvedAgentId)` with the same idle timeout, so follow-ups routed to the same agent preserve context while switching domains routes cleanly.

---

## Pipeline Editor Dialog (`apps/web`)

Uses the existing `Dialog` pattern from `VoiceSettings.tsx` (single linear form, no node graph):
- **General**: Name, Enabled switch, `Set as default for manual voice` switch.
- **Trigger & Audio**:
  - Wake words multi-select (shows uploaded `.onnx` models; optional inline link to upload one).
  - STT provider dropdown (`Default active provider` or specific configured input provider).
  - Static command sets multi-select + `Use AIR /v1/decision fallback` toggle.
  - TTS provider dropdown (`Default active provider` or specific server-side output provider) + Voice selector.
- **Routing & Target**:
  - Segmented toggle: **`Agent`** | **`Router`**.
  - When **`Agent`** is selected: Agent Profile dropdown + collapsible **Overrides** block (Tool Policy selector, Permission scope: `Read-only + Ask` / `Read-only (deny)` / `Inherit`, Harness/Model override, Context Tier, Voice instructions).
  - When **`Router`** is selected: Router dropdown + Router Preset dropdown (optional) + default pipeline Permission scope + **Per-agent overrides** list showing the router's candidate agents (whitelist minus blacklist + fallback). Each row shows `Using defaults` or active override badges (`Tool Policy`, `Scope`, `Model`, `Instructions`) and expands/opens an inline editor for that agent's `VoiceAgentOverride`.
- **Advanced**:
  - Sensitive tool patterns (comma/newline glob list forced to `ask` even if annotated `read`).
  - Rolling session idle timeout (default `10 min`).
  - Approval timeout (default `90 s`, fail-closed).
  - VAD hints sent to satellites (`vadSilenceMs`, `maxCaptureMs`).

---

## Database Schema (`apps/server/src/db/schema.ts`)

```ts
export const wakeWordModels = sqliteTable('wake_word_models', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  filePath: text('file_path').notNull(),
  sha256: text('sha256').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  defaultThreshold: text('default_threshold').notNull().default('0.5'),
  engine: text('engine').notNull().default('openwakeword_onnx'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const voicePipelines = sqliteTable('voice_pipelines', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  isDefault: integer('is_default', { mode: 'boolean' }).notNull().default(false),
  wakeWordIdsJson: text('wake_word_ids_json').notNull().default('[]'),
  sttProviderId: text('stt_provider_id'),
  ttsProviderId: text('tts_provider_id'),
  ttsVoice: text('tts_voice'),
  staticCommandSetIdsJson: text('static_command_set_ids_json').notNull().default('[]'),
  useDecisionClassifier: integer('use_decision_classifier', { mode: 'boolean' }).notNull().default(false),
  targetKind: text('target_kind').notNull(), // 'agent' | 'router'
  targetJson: text('target_json').notNull(), // validated VoicePipelineTarget
  permissionScope: text('permission_scope').notNull().default('read_only_ask'),
  sensitiveToolsJson: text('sensitive_tools_json').notNull().default('[]'),
  instructionsAppend: text('instructions_append'),
  sessionIdleTimeoutMs: integer('session_idle_timeout_ms').notNull().default(600_000),
  approvalTimeoutMs: integer('approval_timeout_ms').notNull().default(90_000),
  vadSilenceMs: integer('vad_silence_ms').notNull().default(1_200),
  maxCaptureMs: integer('max_capture_ms').notNull().default(15_000),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const voiceSatellites = sqliteTable('voice_satellites', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  tokenHash: text('token_hash'),
  pairingCodeHash: text('pairing_code_hash'),
  pairingExpiresAt: text('pairing_expires_at'),
  status: text('status').notNull().default('pending'), // 'pending' | 'paired' | 'revoked'
  enabledPipelineIdsJson: text('enabled_pipeline_ids_json'), // null => all enabled
  capabilitiesJson: text('capabilities_json').notNull().default('{}'),
  lastSeenAt: text('last_seen_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const voiceSatelliteSessions = sqliteTable('voice_satellite_sessions', {
  id: text('id').primaryKey(),
  satelliteId: text('satellite_id').notNull(),
  pipelineId: text('pipeline_id').notNull(),
  resolvedAgentProfileId: text('resolved_agent_profile_id').notNull(),
  sessionId: text('session_id').notNull(),
  lastActiveAt: text('last_active_at').notNull(),
});
```

---

## API Surface (`apps/server/src/voice.ts` + `voice-pipelines.ts`)

All existing `/api/voice/*` routes remain unchanged. New routes (operator-gated for mutations):
- **Pipelines**:
  - `GET /api/voice/pipelines`
  - `POST /api/voice/pipelines`
  - `PATCH /api/voice/pipelines/:id`
  - `DELETE /api/voice/pipelines/:id`
  - `POST /api/voice/pipelines/:id/test` (text or WAV dry-run returning stage trace: `transcript`, `matchedCommand?`, `routedAgentId?`, `effectiveModel`, `effectiveScope`, `replyText`, optional TTS audio)
- **Wake Words**:
  - `GET /api/voice/wake-words` (includes shared base models status)
  - `POST /api/voice/wake-words` (multipart `.onnx` upload, validates extension/max size, computes SHA-256)
  - `PUT /api/voice/wake-words/base/:kind` (`melspectrogram` | `embedding_model`)
  - `PATCH /api/voice/wake-words/:id` (name, defaultThreshold)
  - `DELETE /api/voice/wake-words/:id` (rejects with `409` or clears references safely)
  - `GET /api/voice/wake-words/:id/download` (auth: operator session OR paired satellite Bearer token)
  - `GET /api/voice/wake-words/base/:kind/download` (same auth)
- **Static Commands**:
  - `GET /api/voice/commands` (loaded sets + validation diagnostics)
  - `POST /api/voice/commands/reload`
  - `POST /api/voice/commands/match` (dry-run match test for a transcript)
- **Satellites**:
  - `GET /api/voice/satellites`
  - `POST /api/voice/satellites/pairing` (creates 6-digit pairing code with short TTL)
  - `POST /api/voice/satellites/pair` (satellite exchanges pairing code → receives scoped Bearer token, stored SHA-256 hashed)
  - `PATCH /api/voice/satellites/:id` (name, `enabledPipelineIds`)
  - `POST /api/voice/satellites/:id/revoke`
  - `DELETE /api/voice/satellites/:id`
  - `WS /api/voice/satellites/ws` (mirrors `ConnectorHub` auth/heartbeat; pushes `manifest_sync` whenever wake words, pipelines, or satellite assignments change)

---

## Assumptions for Skipped Draft Decisions

- **Static Commands authoring/storage**: File-based YAML under `<dataDir>/voice-commands/*.yaml` (plus bundled defaults in code), Zod-validated on load/reload, surfaced read-only in the **Pipelines** tab with a **Reload** button and inline match tester.
- **Default pipeline**: At most one enabled pipeline can be marked `Default` for manual / non-wake-word voice turns (Web/Mobile Talk).

---

## Vertical Implementation Slices

1. **Slice 1 — Voice Settings Tabs (`Pipelines` | `Providers`)**
   - Fast-forward/rebase onto `origin/main`.
   - Split `VoiceSettings.tsx` into `Pipelines` (default) and `Providers` tabs (`Voice input`, `Voice output`, `Voice provider plugins`, `Playground`).
   - Add `VoicePipelinesTab.tsx` backed by real `/api/voice/pipelines`, `/api/voice/wake-words`, and `/api/voice/satellites` APIs (and SQLite schema).
   - Render screenshots of both tabs and the Pipeline Editor dialog (`agent` and `router` modes).
2. **Slice 2 — Policy Overlay & Override Resolution**
   - Add `applyVoicePermissionScope(basePolicy, { scope, sensitiveTools, toolAccessMap })` in `packages/mcp-gateway/src/permissions.ts` (handling `read`, `write`, `destructive`, and untagged tools fail-closed).
   - Add `resolveVoicePipelineExecution()` unifying `agent` and `router` targets, `router_presets` (`local_only` strictness), `toolPolicyId` overrides, and `instructionsAppend`.
3. **Slice 3 — Streaming Turn Runner & Satellite WS Hub**
   - Add `streamSessionTurn()` in `apps/server/src/runtime.ts` (shared streaming iterator, sentence chunker → `/api/voice/speak` PCM stream).
   - Implement `/api/voice/satellites/ws` (`VoiceSatelliteHub`), live `manifest_sync` push on mutations, rolling `(satelliteId, pipelineId[, agentId])` sessions, `approval_waiting` cue emission, and `POST /api/voice/pipelines/:id/test`.
4. **Slice 4 — Declarative YAML Static Commands**
   - Implement Zod-validated YAML loader (`<dataDir>/voice-commands/*.yaml`), safe template interpolation, MCP Gateway execution under effective voice policy, optional AIR `/v1/decision` fallback, and inline match tester in `VoicePipelinesTab.tsx`.

*(Downstream integration with Mini two-module refactor and Erneste Mobile ntfy/UnifiedPush approvals continues in Slices 4–5 of [voice-assistant-satellites.md](./voice-assistant-satellites.md).)*

---

## Testing Decisions

- **Server (`bun test`)**:
  - `applyVoicePermissionScope`: `read` allowed, `sensitiveTools` escalated to `ask`, `write`/`destructive`/untagged escalated to `ask` (in `read_only_ask`) or `deny` (in `read_only_deny`), `deny` never downgraded, `inherit` unchanged.
  - `resolveVoicePipelineExecution`: direct `agent` override precedence; `router` mode with `routerPreset` + `agentOverrides` winning over preset; `local_only` violation throws typed error; `toolPolicyId` belonging to a different agent is rejected.
  - Wake-word `.onnx` upload validation, SHA-256 verification, and satellite-token download auth (revoked token rejected).
  - Pipeline CRUD + single `isDefault` invariant + WS `manifest_sync` broadcast on wake-word/pipeline changes.
  - End-to-end mocked pipeline turn: static command hit (skips harness), router miss → routed agent → streaming PCM TTS chunks, `ask` tool triggers `approval_waiting` and resumes on `approved_once` / fails closed on timeout.
- **Web (`bun test` + visual proof)**:
  - Component tests verifying `Pipelines` is the default active tab, `Providers` renders Input, Output, Voice provider plugins, and Playground, and switching target between `Agent` and `Router` exposes the corresponding override controls.
  - Rendered screenshots of **Pipelines** tab, **Providers** tab, and **Pipeline Editor Dialog** (Agent + Router modes).

---

## Acceptance Criteria

- [ ] Opening **Settings → Voice** defaults to the **Pipelines** tab; **Providers** tab contains **Voice input**, **Voice output**, **Voice provider plugins**, and **Playground** with all existing functionality intact.
- [ ] Operators can upload `.onnx` wake-word models and shared base models, view SHA-256 status, and download them using a paired satellite token.
- [ ] Operators can create/edit a Voice Pipeline chaining **Wake word(s) → STT → Static commands → Agent Profile OR Router → TTS**, with overrides at the Agent level (for Agent target) or at both Router and per-routed-Agent level (for Router target).
- [ ] `read_only_ask` allows non-sensitive `read` tools while escalating `write`, `destructive`, untagged, and `sensitiveTools` to `ask`; `read_only_deny` denies them; `inherit` leaves base policy untouched.
- [ ] Router pipelines re-evaluate routing on each new turn, keep rolling sessions per `(satelliteId, pipelineId, resolvedAgentId)`, and strictly enforce `router_presets.policy === 'local_only'`.
- [ ] Changes to wake words, pipelines, or satellite assignments push `manifest_sync` to connected satellites over `/api/voice/satellites/ws`.
- [ ] Declarative YAML static commands execute through the MCP Gateway before invoking the Router/Agent and can be reloaded and match-tested from the **Pipelines** tab.
- [ ] Non-operator users see read-only pipeline status on **Pipelines** and retain existing dictation/TTS playground behavior on **Providers**.

---

## Progress

- [x] Slice 1: Voice Settings Tabs (`Pipelines` | `Providers`), Schema & CRUD APIs
- [x] Slice 2: Policy Overlay & Override Resolution (`applyVoicePermissionScope`, `resolveVoicePipelineExecution`)
- [x] Slice 3: Streaming Turn Runner & Satellite WS Hub (`streamSessionTurn`, `VoiceSatelliteHub` on `/api/voice/satellites/ws`, live `manifest_sync` broadcasts)
- [x] Slice 4: Declarative YAML Static Commands (YAML loader, `$CITY`/`{slot}` compiler, `/api/voice/commands*`, inline match tester, and live MCP Gateway execution wired in `VoiceSatelliteHub`)
