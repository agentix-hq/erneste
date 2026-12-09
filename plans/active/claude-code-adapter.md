---
title: Claude Code Adapter (Claude Agent SDK + Dedicated Sandbox)
status: active
draft_completed: true
implementation_approved: true
created: 2026-12-09
branch: feat/claude-agent-sdk-adapter
---

# Claude Code Adapter (Claude Agent SDK + Dedicated Sandbox)

## Problem Statement
Erneste currently supports `opencode`, `antigravity`, `codex`, `fx`, and `pi` harnesses, but lacks a first-class Claude Code harness. Users want to run Claude Code via the official `@anthropic-ai/claude-agent-sdk` inside a dedicated, egress-restricted Docker sandbox (`erneste-claude`) with ToS-compliant authentication, strict MCP-only tool routing, and accurate usage tracking.

## Goal
Add a `"claude"` harness to Erneste that executes `@anthropic-ai/claude-agent-sdk` inside a dedicated `erneste-claude` Docker sandbox container, enforces strict MCP-only tool routing through Erneste's 3-tool MCP Gateway facade, supports both in-container OAuth login and `ANTHROPIC_API_KEY` authentication, and tracks hybrid usage (per-turn SDK token/cost metrics in SQLite + best-effort OAuth subscription quota windows).

---

## Requirements

1. **Dedicated Sandbox (`erneste-claude`)**
   - `packages/sandbox/docker/Dockerfile.claude` extending `erneste-base:latest`, installing `@anthropic-ai/claude-code` and `@anthropic-ai/claude-agent-sdk`, plus a lightweight in-container NDJSON bridge entrypoint.
   - Managed by `DockerHarnessManager` on `erneste-internal` with persistent auth volume `erneste-auth-claude:/home/agent` and Agent Workspace `/agents/<agent-id>`.
   - Egress allowlist includes Anthropic domains (`api.anthropic.com`, `claude.ai`, `console.anthropic.com`, `auth.anthropic.com`) in addition to the Erneste MCP Gateway.

2. **In-Container SDK Bridge & `ClaudeAdapter`**
   - `ClaudeAdapter` in `packages/acp-bridge/src/adapters/claude.ts` implementing `HarnessAdapter` (`harness: "claude"`).
   - Communicates with the in-container bridge process via NDJSON over `docker exec -i erneste-claude ...` stdio (no SDK execution or credential storage on the host).
   - Maps Claude Agent SDK streaming messages (`assistant`, `stream_event`, `tool_use`, `result`, `error`) to Erneste `StreamEvent`s (`text_delta`, `thinking_delta`, `tool_call_start`, `tool_call_result`, `done`, `error`, plus usage metadata).
   - Supports session continuity via Claude Agent SDK `session_id` (`resume`) across turns in an Erneste session, model switching (`setModel`), and cancellation (`cancel` -> SDK `AbortController` / interrupt).
   - **Zero-ToS-Violation Guarantee**: Never overwrites Claude Code's native system prompt; Agent Instructions are injected strictly additively via the Identity Layer (`AGENTS.md`, `.skills/`, and/or turn-1 `<agent-instructions>` preamble).

3. **Strict MCP-Only Tool Boundary**
   - All Claude Code built-in tools (`Bash`, `Read`, `Write`, `Edit`, `MultiEdit`, `Glob`, `Grep`, `WebFetch`, `WebSearch`, `NotebookEdit`, `TodoWrite`, `Task`, etc.) are disabled via SDK `tools: []` / `disallowedTools`.
   - Erneste's MCP Gateway (`McpServerConfig[]`) is passed into SDK `query({ options: { mcpServers } })` so every tool call flows through Erneste's 3-tool facade (`search_tools`, `execute`, `web_search`) and fail-closed Permission Layer (`allow` / `ask` / `deny`).

4. **Authentication (ToS-Compliant Dual Mode)**
   - **Mode 1 — In-container OAuth (`claude login`)**: Official interactive login via `HarnessLoginSession` PTY (`docker exec -i erneste-claude claude login`), persisted in `erneste-auth-claude:/home/agent`. Never copies or extracts host OAuth tokens.
   - **Mode 2 — API Key (`ANTHROPIC_API_KEY`)**: Optional API key authentication stored in the container's auth volume (`/home/agent/.claude/erneste-api-key` or encrypted in Erneste DB and passed via env on `docker exec`), selectable in the Connect Harness modal.
   - `HarnessAuth.checkStatus("claude")` detects active OAuth session or configured API key and reports `authenticated` + `authStatus` (indicating auth mode: OAuth vs API Key).
   - `HarnessAuth.logout("claude")` runs `claude logout` (best-effort) and clears `/home/agent/.claude` credentials + stored API key.

5. **Hybrid Usage Tracking**
   - **Per-turn SDK metrics (SQLite)**: Capture `usage` (`input_tokens`, `output_tokens`, `cache_read_input_tokens`, `cache_creation_input_tokens`) and `total_cost_usd` / `duration_ms` from Claude Agent SDK `result` events; persist in a new `usage_records` (or `session_usage`) Drizzle table in `apps/server/src/db/schema.ts` and expose aggregated usage via API.
   - **Best-effort Subscription Quota Windows**: When authenticated via Claude Pro/Max OAuth, `HarnessAuth.checkStatus("claude")` best-effort fetches/parses 5-hour and weekly quota windows (cached with a poll interval similar to Antigravity) into `HarnessAuthInfo.usageLimits`.

6. **Shared Types, Server Runtime & Web UI Wiring**
   - Add `"claude"` to `HarnessType` / `HarnessTypeSchema` across `packages/shared`, `packages/acp-bridge`, and `packages/sandbox`.
   - Register `ClaudeAdapter` in `HarnessAdapterRegistry` and wire `erneste-claude` in `apps/server/src/runtime.ts`.
   - Surface Claude Code in `apps/web` (`ConnectHarnessModal`, `ComposerPicker`, `SettingsModal` usage display).

---

## Non-Goals
- Enabling Claude Code's built-in filesystem/shell tools (explicitly disabled in favor of strict MCP-only routing).
- Copying host `~/.claude` credentials into the Docker container (violates ToS-Compliant Native Auth).
- Running `@anthropic-ai/claude-agent-sdk` directly on the host machine.

---

## Implementation & Testing Decisions

- **Testing Strategy**:
  - Unit tests in `packages/acp-bridge/test/` with a mocked NDJSON stdio transport verifying session start, `resume`, `setModel`, streaming `text_delta`/`thinking_delta`/tool events, `usage` extraction, `cancel`, and strict `disallowedTools` / `tools: []` enforcement.
  - Unit tests in `packages/sandbox/test/` with a mocked `CommandRunner` verifying `DockerHarnessManager` container args (`erneste-claude`, `erneste-auth-claude`, internal network, proxy), `HarnessAuth.checkStatus` / `login` / `logout` (both OAuth and API key), and `startInteractiveLogin("claude", ...)`.
  - Server tests in `apps/server/test/` verifying usage record persistence and aggregation API.
  - `bun test`, `bun run typecheck`, and `bun run --cwd apps/web build` must all pass.

---

## Vertical Implementation Slices

1. **Slice 1 — Shared Types & Sandbox Foundation**
   - Add `"claude"` to `HarnessTypeSchema`, `Harness`, and `HarnessType`.
   - Add `packages/sandbox/docker/Dockerfile.claude` and in-container NDJSON SDK bridge script.
   - Update `DockerHarnessManager`, `pty-login.ts`, and `egress-proxy` allowlist defaults.
2. **Slice 2 — `ClaudeAdapter` & NDJSON Bridge Protocol**
   - Implement `ClaudeAdapter` in `packages/acp-bridge/src/adapters/claude.ts` and register in `registry.ts`.
   - Enforce strict MCP-only (`tools: []` / `disallowedTools`) and additive Identity Layer.
   - Emit `StreamEvent`s including turn-level usage metrics.
3. **Slice 3 — Dual-Mode Auth & Hybrid Usage Tracking**
   - Implement `HarnessAuth` support for `"claude"` (OAuth PTY login + `ANTHROPIC_API_KEY` + logout + best-effort OAuth quota windows).
   - Add SQLite usage tracking table & server endpoints for per-turn token/cost metrics.
4. **Slice 4 — Server Runtime & Web UI Integration**
   - Wire `ClaudeAdapter` and `erneste-claude` in `apps/server/src/runtime.ts`.
   - Add Claude Code to `apps/web` (`ConnectHarnessModal`, `ComposerPicker`, `SettingsModal`).
   - Update `ARCHITECTURE.md` and `GLOSSARY.md` if needed.

---

## Acceptance Criteria
- [ ] `erneste-claude` Docker image builds cleanly with `@anthropic-ai/claude-agent-sdk` and `@anthropic-ai/claude-code`.
- [ ] `ClaudeAdapter` streams responses and routes all tool calls exclusively through Erneste's MCP Gateway (zero built-in Claude tools enabled).
- [ ] Users can authenticate `erneste-claude` via either in-container `claude login` (OAuth PTY) or `ANTHROPIC_API_KEY`, and log out cleanly.
- [ ] Per-turn token & USD cost metrics from SDK `result` events are persisted to SQLite, and OAuth quota windows are surfaced in `HarnessAuth.checkStatus` when available.
- [ ] All tests (`bun test`), typechecks (`bun run typecheck`), and web build (`bun run --cwd apps/web build`) pass.
