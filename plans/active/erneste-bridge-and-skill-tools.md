---
title: Erneste Bridge (Remote Plugin Command Execution) & Skill-Only Tool Activation
status: draft
draft_completed: true
implementation_approved: false
created: 2026-12-30
---

# Erneste Bridge & Skill-Only Tool Activation

## Problem Statement
1. **Remote Plugin Command Execution**: `@subpolar/plugin-sdk` plugins can execute local CLI commands via `ctx.exec(executable, args, options)`, which currently runs `Bun.spawn` directly on the Erneste server host. Some plugins (such as `opencode-browse` / `browse` CLI) need to execute commands on a personal machine (e.g., the user's MacBook) rather than on the server, without opening inbound firewall ports or giving the server unrestricted shell access to the laptop.
2. **Intermittent / On-Demand Tools in Agents**: Tools backed by a personal machine (like a MacBook that is often asleep or disconnected) should not bloat an agent's default context or be always-on, yet the user still wants to configure their permissions (`allow` / `ask`) and manually invoke them on demand via a skill (e.g., `/browse` in a Productivity agent) without breaking the invariant that agent-initiated `get_skill` calls never escalate permissions.

## Goal
1. **Erneste Bridge (Outbound WS + Native macOS Menu-Bar App)**: Evolve `packages/connector` into an outbound WebSocket **Erneste Bridge** protocol paired with a manually launched, native SwiftUI (`MenuBarExtra`) macOS companion app.
2. **Declarative Plugin Command Grants**: Allow plugin manifests to declare `requestedCommands`, let users target a registered Bridge in **Settings → Plugins**, and require explicit one-time approval in the MacBook Bridge app bound to `(pluginId, requestedCommands)`.
3. **Skill-Only Tool Mode & Manual Invocation**: Add a `skill-only` context/availability mode in **Edit Agent → Permissions** so individual tools/plugins stay hidden from default agent context until the **user** manually invokes a skill that declares them in the composer.

---

## Domain & Architecture

### 1. Declarative Plugin `requestedCommands` (`packages/mcp-gateway`, `packages/shared`)
- Extend `PluginManifest` with optional `requestedCommands`:
  ```ts
  export interface PluginCommandSpec {
    executable: string;
    allowedArgPrefixes?: string[];
    reason?: string;
  }
  ```
- In `PluginHost`, route `ctx.exec(executable, args, options)` through an injectable `PluginCommandExecutor`:
  - **Local (default)**: Existing `Bun.spawn` on the Erneste server host.
  - **Remote Bridge**: Dispatches `exec_request` over the Bridge WebSocket hub to the configured Bridge target, returning `{ stdout, stderr, code }` or a clear offline/denied error if the Bridge is disconnected or rejects the command.

### 2. Erneste Bridge Protocol & Hub (`packages/connector`, `apps/server`)
- Evolve `packages/connector/src/protocol.ts` and `/api/connector/ws` (or `/api/bridge/ws` with backward compatibility) to support:
  - `auth` / `auth_ok` / `auth_error` (scoped per-bridge Bearer token, machine name, client version)
  - `ping` / `pong` heartbeats & live online/offline presence tracking
  - `grant_request` (server → bridge): `{ requestId, pluginId, pluginName, manifestHash, requestedCommands }`
  - `grant_decision` (bridge → server): `{ requestId, pluginId, manifestHash, approved: boolean, approvedCommands?: PluginCommandSpec[] }`
  - `exec_request` (server → bridge): `{ requestId, pluginId, executable, args, cwd?, env?, timeoutMs? }`
  - `exec_result` (bridge → server): `{ requestId, stdout, stderr, code, error? }`
- Persist Bridge registrations and cached grant statuses in SQLite (`bridges` and `bridge_plugin_grants` tables) so **Settings → Plugins** can show per-plugin Bridge target selection and grant state (`pending` / `approved` / `revoked` / `reapproval_required`).

### 3. Native SwiftUI macOS Bridge App (`apps/bridge-macos`)
- Ultra-lightweight native SwiftUI `MenuBarExtra` application:
  - **Manual launch only**: No LaunchAgent or login-item autostart by default; the user launches it only when they want their MacBook connected.
  - **Menu-bar status**: Shows connection state (`Connected`, `Connecting`, `Disconnected`), server URL, and recent command activity.
  - **Local Allowlist Enforcement**: Stores approved `(pluginId, manifestHash, requestedCommands)` locally on the MacBook (e.g., Application Support JSON / Keychain for the Bridge token). Even if the Erneste server is compromised, the Bridge app **refuses** any `exec_request` whose executable or arguments do not match a locally approved grant for that `pluginId`.
  - **Interactive Grant Approval**: When a `grant_request` arrives (e.g., after selecting MacBook Bridge for `opencode-browse` in Erneste Settings), the Bridge app posts a native macOS notification and opens a clean approval sheet listing the plugin name and exact requested commands (`Allow` / `Deny`). Grants can be revoked at any time from the Bridge app.
  - **Re-approval on Change**: If a plugin updates its `requestedCommands`, the `manifestHash` changes and the Bridge app requires fresh approval before executing new commands.

### 4. Skill-Only Tool Mode & Manual Composer Invocation (`apps/server`, `packages/mcp-gateway`, `apps/web`)
- **Skill Metadata**: Extend skill frontmatter parsing (`apps/server/src/skills.ts`) to support optional `tools` / `plugins` declarations (e.g., `tools: [opencode-browse.*]`).
- **Edit Agent → Permissions (`skill-only` context mode)**:
  - In the per-tool / per-plugin permission selectors, add a **Skill-only** availability toggle/mode alongside the permission decision (`allow` / `ask`).
  - Tools marked `skill-only` are **excluded** from the agent's default tool catalog (`search_tools`) and default prompt context, and cannot be executed during normal turns.
  - Preserves the security invariant: an agent autonomously calling `get_skill` **never** activates `skill-only` tools.
- **Manual User Invocation**:
  - When the **user** explicitly invokes a skill in the chat composer (e.g., `/browse`), Erneste:
    1. Checks the skill's declared tools against the agent's configured `skill-only` tools.
    2. Shows a composer chip indicating the temporarily activated tools and live Bridge presence (e.g., `MacBook Bridge: Online` or `Offline — launch Erneste Bridge on MacBook`).
    3. Temporarily activates those tools for that turn (or session, as selected), enforcing the `allow` / `ask` permission configured in **Edit Agent → Permissions**.

---

## Requirements

### Functional Requirements
1. Plugins can declare `requestedCommands` in their manifest and target a registered **Erneste Bridge** in **Settings → Plugins**.
2. Targeting a Bridge sends a `grant_request` to the macOS Bridge app; commands cannot execute until approved in the Bridge app.
3. The macOS Bridge app is launched manually (no autolaunch), connects outbound over WebSocket, and independently enforces its local allowlist on every `exec_request`.
4. Updating a plugin's `requestedCommands` invalidates the prior grant and triggers re-approval.
5. **Edit Agent → Permissions** supports a `skill-only` mode per tool/plugin so permissions (`allow` / `ask`) are pre-configured without exposing the tool in default context.
6. Manually invoking a skill in the composer activates its matching `skill-only` tools for that turn/session and displays target Bridge online/offline status; autonomous `get_skill` calls never activate `skill-only` tools.

### Non-Goals
- Auto-launching or running the macOS Bridge as a hidden background LaunchAgent by default.
- Giving the Erneste server unrestricted remote shell access to the MacBook (general remote terminals belong in [`integrated-terminals-and-sandboxes.md`](./integrated-terminals-and-sandboxes.md)).
- Allowing agents to self-grant `skill-only` tools via `get_skill`.

---

## Vertical Implementation Slices

1. **Slice 1 — Bridge Protocol, Hub & `PluginCommandExecutor`**
   - Extend `packages/connector` protocol with `grant_request`, `grant_decision`, `exec_request`, and `exec_result`.
   - Add `bridges` & `bridge_plugin_grants` DB tables, Bridge token management API, and `PluginCommandExecutor` routing in `packages/mcp-gateway`.
   - Add `requestedCommands` support to `PluginManifest` and starter `opencode-browse` plugin.
2. **Slice 2 — Native SwiftUI macOS Bridge App (`apps/bridge-macos`)**
   - Build manually launched SwiftUI `MenuBarExtra` app with WebSocket client, Keychain token storage, local allowlist store, native grant approval sheet, and `Process`-based command runner (strictly no shell interpolation — `executableURL` + `arguments` array).
3. **Slice 3 — Settings → Plugins Bridge Targeting UI**
   - Add Bridge registration/status UI and per-plugin execution target selector (Local Server vs. registered Bridge) with live grant status and "Request Grant" / "Re-request" actions.
4. **Slice 4 — `skill-only` Permission Mode & Manual Composer Skill Invocation**
   - Add `tools` frontmatter parsing in `apps/server/src/skills.ts`, `skill-only` mode in Tool Policy / Edit Agent Permissions, and composer `/skill` activation chip with Bridge online/offline indicator.

---

## Testing Decisions & Acceptance Criteria
- **Unit tests**:
  - `PluginCommandExecutor` routing (local vs. remote Bridge, offline error handling, timeout).
  - Local allowlist matcher (exact executable match, `allowedArgPrefixes` validation, `manifestHash` mismatch rejection, no shell-injection path).
  - `skill-only` policy evaluation: hidden from `search_tools` and denied on normal turns; unaffected by autonomous `get_skill`; enabled with configured `allow`/`ask` decision only on explicit user-invoked skill turns.
- **Integration tests**:
  - Simulated Bridge WS client connects → receives `grant_request` → approves → receives `exec_request` → returns `exec_result` to plugin `ctx.exec`.
  - Unapproved or modified `requestedCommands` are rejected fail-closed by both server and Bridge.
- **Manual / macOS verification**:
  - Launch SwiftUI `Erneste Bridge` menu-bar app manually → connect to local Erneste server → select MacBook Bridge for `opencode-browse` in Settings → approve grant in macOS sheet → invoke `/browse` in Productivity agent composer → command runs on MacBook and returns output.

---

## Progress
- [ ] Slice 1: Bridge Protocol, Hub & `PluginCommandExecutor`
- [ ] Slice 2: Native SwiftUI macOS Bridge App (`apps/bridge-macos`)
- [ ] Slice 3: Settings → Plugins Bridge Targeting UI
- [ ] Slice 4: `skill-only` Permission Mode & Manual Composer Skill Invocation
