---
title: Plugin Static Pipelines & Home Assistant Connector Prototype
status: approved
draft_completed: true
implementation_approved: true
parent_plan: plans/active/erneste-voice-pipelines.md
created: 2026-12-23
---

# Plugin Static Pipelines & Home Assistant Connector Prototype

## Problem Statement

Today, Erneste's fast-path **Static Commands** (`apps/server/src/voice-pipelines.ts`) only support:
1. Single-step YAML rules (`pattern → single tool call → responseTemplate`) loaded from `<dataDir>/voice-commands/*.yaml` and bundled defaults.
2. No way for **Plugins** (`packages/mcp-gateway/src/plugins.ts`) to declare and execute multi-step static pipelines directly alongside their tools.

For real-world voice commands like *"turn off kitchen lights"*, a single tool call isn't enough: the handler needs to **search/resolve devices → pick the best match(es) → call the device service → format a concise spoken reply**, all without spinning up an LLM/Harness session.

Meanwhile, `packages/mcp-gateway/src/starter-plugins/smart-home.ts` is a stub `smart-home` starter plugin calling `POST /api/states/:id` (which mutates HA state representation rather than actuating devices via `/api/services/<domain>/<service>`).

## Goal

1. Extend the **Plugin spec** (`PluginManifest`, `Plugin`, and `@subpolar/plugin-sdk` shim) so plugins can expose **Static Pipelines** — declarative pattern/slot metadata paired with plugin-owned `executeStaticPipeline(id, slots, ctx)` handlers whose `ctx.callTool()` invocations still flow through **MCP Gateway + Permission Layer**.
2. Surface each enabled plugin's static pipelines as a selectable **Static Command Set** (`plugin:<pluginId>`) in **Voice Pipelines** (`staticCommandSetIds`, `/api/voice/commands`, inline match tester, and `VoiceSatelliteHub`).
3. Replace the `smart-home` starter plugin with a single **`home-assistant`** plugin that uses real Home Assistant REST APIs (`/api/states`, `/api/services/<domain>/<service>`) and prototypes multi-step static pipelines (`turn on $QUERY`, `turn off $QUERY`, `toggle $QUERY`, `status of $QUERY`).

## Non-Goals

- Multi-turn clarification / pending slot-filling state in `VoiceSatelliteHub` (stateless v1; plugins return a concise spoken reply when nothing matches).
- A YAML/JSON step-execution DSL interpreted by the server (plugin code owns matching, branching, and formatting).
- Bypassing `read_only_ask` or `ApprovalManager` for plugin static pipelines (all tool calls remain fail-closed through `ctx.callTool()`).

---

## Resolved Design Decisions

| Decision | Choice |
| :--- | :--- |
| **Execution model** | **Hybrid**: `PluginManifest.staticPipelines[]` declares patterns, slots, description, declared `access`, and optional `tools`; `Plugin.executeStaticPipeline(id, slots, ctx)` executes real code using `ctx.callTool(toolName, args)` routed through **MCP Gateway + Permission Layer**. |
| **Home Assistant plugin** | **Replace `smart-home` with one `home-assistant` plugin** (no duplicate `smart-home` starter plugin). Use `/api/services/<domain>/<service>` for actuation and proper `readOnlyHint` annotations on read tools. |
| **Disambiguation policy** | Owned by the plugin's `executeStaticPipeline()` code (stateless v1). For `home-assistant`, fuzzy-rank entities by `friendly_name` / `entity_id` / domain and act on the best match above threshold (or return a concise spoken not-found reply). |
| **Opt-in & permissions** | Each enabled plugin exposing `staticPipelines` appears as a selectable command set `plugin:<pluginId>` in Voice Pipelines (`staticCommandSetIds`). Every `ctx.callTool()` call strictly enforces the pipeline's effective `permissionScope` (fail-closed). |

---

## Plugin Spec Extension (`packages/mcp-gateway/src/plugins.ts`)

```ts
export interface PluginStaticPipelineSpec {
  id: string;
  description?: string;
  /** Human-friendly patterns (`"turn off $QUERY"`) or named-group regexes. */
  patterns: string[];
  /** Coarse access hint for UI badges and validation. */
  access?: 'read' | 'write' | 'destructive';
  /** Optional list of plugin tool names invoked by this pipeline. */
  tools?: string[];
}

export interface StaticPipelineContext {
  /** Transcript that triggered the match. */
  transcript: string;
  /** Optional Voice Pipeline ID executing this request. */
  pipelineId?: string;
  /** Optional Voice Satellite ID executing this request. */
  satelliteId?: string;
  /** Abort signal for cancellation/timeouts. */
  signal: AbortSignal;
  /**
   * Call a tool through the Erneste MCP Gateway + Permission Layer.
   * For unqualified names (e.g. "list_devices"), resolved against this plugin.
   */
  callTool(toolName: string, args: Record<string, unknown>): Promise<unknown>;
}

export interface StaticPipelineResult {
  /** Concise text to speak back via TTS. */
  reply: string;
  /** Optional structured data for /test traces or logs. */
  data?: unknown;
}

export interface PluginManifest {
  // ...existing fields unchanged...
  staticPipelines?: PluginStaticPipelineSpec[];
}

export interface Plugin {
  manifest: PluginManifest;
  execute(name: string, args: Record<string, unknown>): Promise<unknown>;
  executeStaticPipeline?(
    id: string,
    slots: Record<string, string>,
    ctx: StaticPipelineContext,
  ): Promise<StaticPipelineResult>;
}
```

### External `@subpolar/plugin-sdk` Compatibility
Extend the `Bun.plugin` shim in `ensureSubpolarSdkShim()` so external plugins using `definePlugin({ ..., staticPipelines: [...] })` can declare `staticPipelines` with per-pipeline `execute(slots, ctx)` handlers, adapted into `Plugin.executeStaticPipeline(id, slots, ctx)` during plugin loading in `PluginHost`.

---

## Integration with Voice Pipelines (`apps/server`)

### 1. Command Set Registry (`plugin:<pluginId>`)
- Extend `StaticCommandSet.source` from `'builtin' | 'file'` to `'builtin' | 'file' | 'plugin'`.
- Extend `StaticCommandRule` with optional `pluginId?: string` and `pipelineId?: string` (making `tool` optional for plugin-backed rules).
- When listing/reloading/matching static command sets (`GET /api/voice/commands`, `POST /api/voice/commands/reload`, `POST /api/voice/commands/match`, and inside `VoiceSatelliteHub`), dynamically include every enabled plugin in `PluginHost` that declares `manifest.staticPipelines.length > 0` as command set `id: "plugin:<pluginId>"`, `label: "<Plugin Name> (Plugin)"`.
- Reuse the existing `compileCommandPattern()` helper so plugin patterns support `$QUERY` / `{slot}` / optional `[segments]` and named-group regexes identically to YAML rules.

### 2. Execution in `VoiceSatelliteHub` & `POST /api/voice/pipelines/:id/test`
- When a matched `StaticCommandRule` has `source === 'plugin'` (i.e., `rule.pluginId` + `rule.pipelineId`):
  1. Look up the loaded `Plugin` instance from `PluginHost`.
  2. Build `StaticPipelineContext` where `ctx.callTool(name, args)` qualifies bare tool names with `${pluginId}.` (or `${pluginId}__` matching gateway naming) and delegates to `gateway.execute(gatewayCtx, qualifiedName, args)` under `resolution.effectivePolicy` (so `read_only_ask`, `read_only_deny`, and `inherit` all apply identically!).
  3. Call `plugin.executeStaticPipeline(rule.pipelineId, matched.slots, ctx)`.
  4. Stream `result.reply` via sentence-pipelined PCM TTS over `/api/voice/satellites/ws` (or return `{ replyText: result.reply, data: result.data, stage: 'static_pipeline' }` in `/test`).
- **Fail-closed**: If `ctx.callTool` triggers `ask` and times out or is denied, the plugin pipeline throws / returns a denial message and never bypasses the Permission Layer.

### 3. Backward Compatibility
- Existing YAML static command sets in `<dataDir>/voice-commands/*.yaml` and builtins keep working untouched.
- Plugins that do not declare `staticPipelines` require zero changes.

---

## Prototype: Unified `home-assistant` Plugin

Replace `packages/mcp-gateway/src/starter-plugins/smart-home.ts` with `packages/mcp-gateway/src/starter-plugins/home-assistant.ts` (and update `plugins.ts`, `catalog.json`, and any references to `smart-home`).

### Tools
1. `list_entities` (`annotations: { readOnlyHint: true }`)
   - Calls `GET /api/states` (optional `domain` filter, optional `query` substring filter).
   - Returns compact normalized records: `{ entity_id, domain, state, friendly_name, area? }`.
2. `get_entity_state` (`annotations: { readOnlyHint: true }`)
   - Calls `GET /api/states/:entity_id`.
3. `call_service` (`annotations: { readOnlyHint: false, destructiveHint: false }`)
   - Calls `POST /api/services/:domain/:service` with `{ entity_id, ...service_data }`.
4. `turn_on` / `turn_off` / `toggle` (`annotations: { readOnlyHint: false }`)
   - Convenience wrappers calling `POST /api/services/<domain>/<turn_on|turn_off|toggle>` (extracting `<domain>` from `entity_id`, defaulting to `homeassistant` if mixed domains).

### Static Pipelines
- **`turn_off`** (`access: 'write'`, `tools: ['list_entities', 'turn_off']`):
  - Patterns: `turn off $QUERY`, `switch off $QUERY`, `shut off $QUERY`, `disable $QUERY`
  - Handler: calls `ctx.callTool('list_entities', {})` → filters to controllable domains (`light`, `switch`, `fan`, `media_player`, `cover`, `climate`, `script`, `input_boolean`, `scene`) → fuzzy-scores by `friendly_name` and `entity_id` (case/punctuation-insensitive, substring + token overlap) → if no match above threshold, returns `{ reply: "I couldn't find <query> in Home Assistant." }` → calls `ctx.callTool('turn_off', { entity_id: best.entity_id })` → returns `{ reply: "Turned off <friendly_name>." }`.
- **`turn_on`** (`access: 'write'`, `tools: ['list_entities', 'turn_on']`):
  - Patterns: `turn on $QUERY`, `switch on $QUERY`, `enable $QUERY`
  - Same resolution flow calling `turn_on` → `"Turned on <friendly_name>."`.
- **`toggle`** (`access: 'write'`, `tools: ['list_entities', 'toggle']`):
  - Patterns: `toggle $QUERY`
  - Same resolution flow calling `toggle` → `"Toggled <friendly_name>."`.
- **`entity_status`** (`access: 'read'`, `tools: ['list_entities']`):
  - Patterns: `status of $QUERY`, `is $QUERY on`, `is $QUERY off`, `what is the state of $QUERY`
  - Read-only lookup → `"<friendly_name> is <state>."`.

### Config & Migration
- Config field: `endpoint` (Home Assistant base URL, e.g., `http://homeassistant.local:8123`)
- Secret field: `token` (Home Assistant Long-Lived Access Token)
- Plugin ID: `home-assistant` (replaces `smart-home`; remove `smart-home.ts` and update `plugins.ts` + `starter-plugins/catalog.json` + tests referencing `smart-home`).

---

## Testing Decisions

- **`packages/mcp-gateway` (`bun test`)**:
  - `home-assistant` plugin unit tests (mocked `fetch`):
    - `list_entities` domain/query filtering & `friendly_name` normalization.
    - `turn_off` / `turn_on` / `toggle` call `POST /api/services/<domain>/<service>` (not `/api/states`).
    - Fuzzy matcher picks exact/best match (e.g. `"kitchen lights"` → `light.kitchen_lights`), ignores non-controllable sensors when toggling, and returns concise not-found reply when no match exceeds threshold.
    - `executeStaticPipeline` routes every call through `ctx.callTool()` and propagates permission denials fail-closed.
- **`apps/server` (`bun test`)**:
  - Plugin static pipelines show up under `plugin:<pluginId>` in `GET /api/voice/commands` and match inside `POST /api/voice/commands/match`.
  - `VoiceSatelliteHub` matches `"turn off kitchen lights"`, invokes `plugin.executeStaticPipeline('turn_off', { query: 'kitchen lights' }, ctx)`, enforces `applyVoicePermissionScope` (`read_only_ask` escalates `turn_off` to `ask`, `inherit` allows it), and streams the resulting `reply` via PCM TTS.
  - `POST /api/voice/pipelines/:id/test` runs plugin static pipelines and returns trace metadata (`stage: 'static_pipeline'`, `replyText`, `data`).

---

## Vertical Implementation Slices

1. **Slice 1 — Plugin Spec & SDK Shim (`packages/mcp-gateway`)**
   - Add `PluginStaticPipelineSpec`, `StaticPipelineContext`, `StaticPipelineResult`, optional `Plugin.executeStaticPipeline()`, and `staticPipelines` support in `ensureSubpolarSdkShim()` / `PluginHost`.
2. **Slice 2 — Unified `home-assistant` Plugin (replaces `smart-home`)**
   - Implement `starter-plugins/home-assistant.ts` with real HA `/api/services/*` calls, `readOnlyHint` annotations, fuzzy entity matcher, and `turn_off` / `turn_on` / `toggle` / `entity_status` static pipelines.
   - Remove `starter-plugins/smart-home.ts`, update `plugins.ts` and `starter-plugins/catalog.json`, and add unit tests.
3. **Slice 3 — Voice Pipeline & `VoiceSatelliteHub` Integration (`apps/server`)**
   - Expose enabled plugins with `staticPipelines` as `plugin:<pluginId>` command sets in `voice-pipelines.ts` (`/api/voice/commands*`, `/api/voice/pipelines/:id/test`).
   - Dispatch matched plugin static pipelines in `VoiceSatelliteHub` with `ctx.callTool()` routed through `gateway.execute()` and `resolution.effectivePolicy`.
   - Add integration tests verifying matching, permission enforcement, and TTS reply streaming.
4. **Slice 4 — Web UI & Docs**
   - Verify `VoicePipelinesTab.tsx` displays `plugin:<pluginId>` sets cleanly in the Static Commands list and Pipeline Editor selector (with `Plugin` badge if helpful).
   - Update `GLOSSARY.md` (`Static Pipeline` under Plugins) and `ARCHITECTURE.md`.

---

## Acceptance Criteria

- [ ] `PluginManifest` supports `staticPipelines[]` and `Plugin` supports optional `executeStaticPipeline(id, slots, ctx)`.
- [ ] `smart-home` starter plugin is removed and replaced by a single `home-assistant` plugin using `/api/states` and `/api/services/<domain>/<service>`.
- [ ] `"turn off $QUERY"` resolves the best-matching Home Assistant entity and invokes `turn_off` via `ctx.callTool()`, returning a concise spoken confirmation (or not-found reply).
- [ ] Enabled plugins with `staticPipelines` appear as selectable `plugin:<pluginId>` command sets in Voice Pipelines.
- [ ] Every `ctx.callTool()` inside `executeStaticPipeline()` goes through the MCP Gateway + Permission Layer (fail-closed under `read_only_ask` / `read_only_deny`).
- [ ] All unit & integration tests pass across `packages/mcp-gateway` and `apps/server`, and `bun run typecheck` passes with 0 errors.

---

## Progress

- [x] Slice 1: Plugin Spec & SDK Shim (`packages/mcp-gateway`)
- [x] Slice 2: Unified `home-assistant` Plugin (replaces `smart-home`)
- [x] Slice 3: Voice Pipeline & `VoiceSatelliteHub` Integration (`apps/server`)
- [x] Slice 4: Web UI & Docs
