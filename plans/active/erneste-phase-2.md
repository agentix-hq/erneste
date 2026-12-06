---
title: Erneste Phase 2 — Open WebUI Replacement & Executor-Class MCP Gateway
status: in_progress
draft_completed: true
implementation_approved: true
created: 2026-12-06
---

# Erneste Phase 2 Plan

## Problem Statement
With `feat/erneste-mvp` (and outbound MCP OAuth 2.1, `subpolar-tools` plugin registries, and configurable `metaCapabilities`) complete, a few high-leverage glue, UX, and MCP Gateway capabilities remain before Erneste can cleanly replace Open WebUI and rival dedicated gateways like `executor.sh`.

## Goal
Ship **Erneste Phase 2** so you can migrate your 11 Open WebUI agents in one shot, run `Omni` as a live Erneste meta-agent, attach files/images in chat, fork/export sessions, and upgrade the MCP Gateway with **Code Mode**, **Context-Tier output truncation**, and **Inbound OAuth 2.1**.

---

## In-Scope Features

### A. Finishing Glue & Open WebUI Migration
1. **Live `erneste-meta` Runtime Binding**: Register `ernesteMetaPlugin` in `apps/server/src/runtime.ts`, dynamically resolving the active session's `AgentProfile.metaCapabilities` so `Omni` (and any permitted profile) can list/upsert profiles, inspect tools, and check connectors live in chat.
2. **Subpolar Plugin Registry UI (`Settings → Tools`)**: Add CRUD + sync endpoints (`GET/POST/DELETE /api/tools/registries`, `POST /api/tools/registries/:id/sync`) backed by `PluginHost.loadRegistry()` so `subpolar-tools` `catalog.json` URLs/paths can be added and synced from the UI.
3. **Open WebUI → Erneste One-Shot Importer**: Import an Open WebUI models export JSON (via Settings UI or CLI) into Erneste `agent_profiles` + `permission_rules` (with smart merging of `-local` duplicates like `homie` + `homie-local` into a single profile with Context Tiers).

### B. Everyday Chat UX
4. **File & Image Attachments (Vision + Workspace Uploads)**: Wire the composer `📎` button to upload files/images into `/agents/<agent-id>/uploads/` (`POST /api/sessions/:id/attachments`), display attachment chips/previews in the chat stream, and forward them through the ACP Bridge.
5. **Session Forking & Markdown/Obsidian Export**:
   - **Fork**: Fork a session from any message (`POST /api/sessions/:id/fork`) to test a different model/sandbox without mutating the original thread.
   - **Export**: Export any session (including collapsed tool summaries) as clean Markdown (`GET /api/sessions/:id/export.md`) ready for Obsidian.

### C. Executor-Class MCP Gateway
6. **Output Truncation & Smart Pagination by Context Tier**:
   - Cap tool outputs automatically in `McpGateway` based on the active **Context Tier** (e.g., `compact`: 4 KB, `standard`: 16 KB, `full`: 64 KB).
   - Store oversized payloads in a short-lived in-memory/SQLite output handle so the agent can fetch slices (`execute` / `read_output_chunk`) without blowing up local model context.
7. **Code Mode (`execute` Sandboxed Scripting)**:
   - Extend the `execute` tool in the 3-Tool Facade to accept an optional `code` (TS/JS snippet) mode running inside an isolated Bun Worker / sandboxed VM with injected `tools.<namespace>.<tool>(args)` proxies.
   - Every tool call made inside Code Mode still passes through the **Permission Layer** (`allow` / `ask` / `deny`, pausing cleanly for inline `ask` approvals) and respects a strict execution timeout + output cap.
8. **Inbound OAuth 2.1 Server (for External MCP Clients)**:
   - Expose RFC 9728 `/.well-known/oauth-protected-resource`, RFC 8414 `/.well-known/oauth-authorization-server`, RFC 7591 Dynamic Client Registration, PKCE `/oauth/authorize` consent screen (using Better Auth session), and `/oauth/token` issuing profile-scoped access + refresh tokens accepted by `/api/mcp` alongside existing static Bearer tokens.

---

## Explicit Non-Goals (Deferred to Phase 3)
- Scheduled / background automations (cron & webhooks)
- Persistent cross-session Agent Memory (`memory.md`)
- OpenAPI / REST → MCP auto-wrapping
- Remote Parakeet dictation & Agent Router voice routing (tracked in `ARCHITECTURE-TODO.md`)

---

## Vertical Implementation Slices

1. **Slice 1: Live `erneste-meta` Binding + Plugin Registry UI + Open WebUI Importer**
   - Wire `ernesteMetaPlugin` in `runtime.ts`, add `plugin_registries` table + `Settings → Tools` registry sync UI, and add Open WebUI JSON importer.
2. **Slice 2: Context-Tier Output Truncation & Smart Pagination**
   - Add tier-aware output capping + chunk handle retrieval in `packages/mcp-gateway` with unit tests.
3. **Slice 3: File & Image Attachments + Session Forking & Markdown Export**
   - Multipart upload route, composer `📎` wiring, ACP attachment forwarding, `POST /api/sessions/:id/fork`, and `GET /api/sessions/:id/export.md`.
4. **Slice 4: Code Mode inside `execute`**
   - Sandboxed Bun Worker runner with `tools.*` RPC proxy through `ApprovalManager` + timeout/memory caps + integration tests.
5. **Slice 5: Inbound OAuth 2.1 Server for `/api/mcp`**
   - Well-known metadata, DCR, Better Auth–backed PKCE consent page, token issuance/refresh, and `/api/mcp` bearer verification.

---

## Acceptance Criteria
- [ ] `Omni` can list and update Agent Profiles via `erneste-meta.*` in chat, while profiles without `metaCapabilities` are denied.
- [ ] User can add and sync a `subpolar-tools` `catalog.json` registry from **Settings → Tools** and import an Open WebUI models export JSON.
- [ ] User can attach files/images in the composer, fork a session from any turn, and export a session to Markdown.
- [ ] Oversized tool outputs are truncated according to `compact` / `standard` / `full` Context Tier with retrievable chunks.
- [ ] Code Mode executes multi-tool TS/JS snippets in an isolated worker while enforcing `allow`/`ask`/`deny` permissions per nested call.
- [ ] External MCP clients (T3 Code, Claude Desktop, Open WebUI) can authenticate to Erneste's `/api/mcp` via Inbound OAuth 2.1 (PKCE + DCR).
- [ ] `bun run typecheck`, `bun run --cwd apps/web build`, and `bun test` all pass.
