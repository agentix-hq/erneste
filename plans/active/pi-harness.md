---
title: Pi Harness (@earendil-works/pi-durable + Custom ACP Bridge)
status: in_progress
draft_completed: true
implementation_approved: true
created: 2026-12-08
updated: 2026-12-19
---

# Pi Harness (`erneste-pi`) Specification

## Problem Statement

Erneste's current `Dockerfile.pi` attempts to install `@mariozechner/pi-coding-agent`, unscoped `pi-durable` (which 404s on npm — the real package is `@earendil-works/pi-durable`), and `pi-acp`, with no actual wiring between `pi-acp` and `@earendil-works/pi-durable`. Operators want a first-class, crash-resilient **Pi** harness inside Erneste's Docker sandbox powered directly by `@earendil-works/pi-durable`, with strict MCP-only tool execution and safe manual recovery on container crashes.

## Goal

Replace the broken `pi-acp` + `pi-durable` setup with a custom Erneste ACP bridge wrapping `@earendil-works/pi-durable` (mirroring `erneste-claude-bridge.mjs`):
- Isolated Docker container (`erneste-pi`) running `node /usr/local/bin/erneste-pi-bridge.mjs` over stdio with `@earendil-works/pi-durable` persisting checkpoints to `/home/agent/.pi/durable.sqlite`.
- Strict MCP-only tool surface (no built-in container bash/fs tools; all tools routed through Erneste's MCP Gateway + Fail-Closed Permission Layer).
- Reuse Erneste's existing Pi Provider Logins (`/home/agent/.pi/auth.json`) + configured OpenAI-compatible provider endpoints for model discovery.
- Manual crash/restart recovery: when `erneste-pi` crashes or restarts mid-turn, mark the interrupted turn as paused in the UI, notify the user about the crash, and resume from `durable.sqlite` only when the user clicks **Resume** or sends a follow-up message.

## Non-Goals

- Installing `@mariozechner/pi-coding-agent` or `pi-acp` inside `erneste-pi`.
- Exposing container-local `bash`, `read`, `write`, or `edit` tools inside `erneste-pi`.
- Automatic mid-turn replay without user awareness after a container crash.
- Running `@earendil-works/pi-durable` on the Erneste host process.

## Architecture

```mermaid
flowchart LR
  UI["Erneste Web UI<br/>(Chat, Pause/Resume Banner, Crash Notification)"] -->|SSE / REST| Server["Erneste Server<br/>(Hono + SQLite)"]
  Server -->|"PiAdapter<br/>(docker exec -i erneste-pi node /usr/local/bin/erneste-pi-bridge.mjs)"| Container["Docker: erneste-pi<br/>(erneste-pi-bridge.mjs + @earendil-works/pi-durable)"]
  Container -->|"Persistent Vol"| StateVol[("erneste-auth-pi<br/>(/home/agent/.pi/durable.sqlite + auth.json)")]
  Container -->|"Bind Mount"| Workspace[("/agents/:agentId<br/>(Identity Layer)")]
  Container -->|"HTTP + Bearer (ONLY tools)"| MCP["Erneste MCP Gateway<br/>(/api/mcp)"]
  Container -->|"HTTPS_PROXY"| Proxy["Allowlist Egress Proxy<br/>(Provider APIs)"]
```

## Confirmed Decisions

1. **Runtime & Bridge**: Write a custom ACP stdio bridge (`packages/sandbox/docker/erneste-pi-bridge.mjs`, installed at `/usr/local/bin/erneste-pi-bridge.mjs`) wrapping `@earendil-works/pi-durable` directly, following the same pattern as `erneste-claude-bridge.mjs`. Drop `@mariozechner/pi-coding-agent` and `pi-acp` from `Dockerfile.pi`.
2. **Strict MCP-Only Tool Surface**: Disable/omit all built-in container shell and filesystem tools. Every tool call is discovered from and routed through Erneste's HTTP MCP Gateway (`http://host.docker.internal:3001/api/mcp` with per-profile Bearer token passed in ACP `session/new` `mcpServers`).
3. **Manual Crash Recovery + User Notification**:
   - `@earendil-works/pi-durable` persists checkpoints to `/home/agent/.pi/durable.sqlite` on the persistent `erneste-auth-<connectionId>` volume.
   - If the container or bridge exits mid-turn, `PiAdapter` / server marks the turn as `paused_after_crash` (not silently replayed), emits a crash notification to the user, and surfaces a **Resume** action in the session UI.
   - Clicking **Resume** (or sending a follow-up message) reconnects to `erneste-pi`, loads the session's durable checkpoint from `durable.sqlite`, and continues execution.
4. **Auth & Model Discovery**: Reuse Erneste's existing Pi Provider Logins (`/home/agent/.pi/auth.json`) and configured OpenAI-compatible provider endpoints. The bridge reads `/home/agent/.pi/auth.json` and configured provider endpoints to advertise available models via ACP.
5. **Egress**: Keep `erneste-pi` on Erneste's internal Docker network with `AllowlistEgressProxy` permitting configured provider API domains and `NO_PROXY=host.docker.internal,localhost,127.0.0.1`.

## Vertical Implementation Slices

### Slice 1: `Dockerfile.pi` & `erneste-pi-bridge.mjs` (`packages/sandbox`)
- Update `packages/sandbox/docker/Dockerfile.pi` to install `@earendil-works/pi-durable` (and any required MCP client dependency) and copy `erneste-pi-bridge.mjs` to `/usr/local/bin/erneste-pi-bridge.mjs`.
- Implement `erneste-pi-bridge.mjs` speaking ACP over stdio (`initialize`, `session/new`, `session/prompt`, `session/resume`, `session/cancel`, `session/set_config_option`), backed by `@earendil-works/pi-durable` with `PI_DURABLE_DB=/home/agent/.pi/durable.sqlite`.
- Wire MCP-only tool execution against `mcpServers` passed in `session/new`, and read `/home/agent/.pi/auth.json` + OpenAI-compatible provider config for model discovery.

### Slice 2: `PiAdapter` & Crash/Pause Lifecycle (`packages/acp-bridge`, `apps/server`)
- Update `PiAdapter` (`packages/acp-bridge/src/adapters/pi.ts`) and `apps/server/src/runtime.ts` to launch `['node', '/usr/local/bin/erneste-pi-bridge.mjs']`.
- Detect unexpected bridge/container exit during an active turn: mark the session turn as paused (`paused_after_crash`), emit a user-facing crash notification event over SSE, and expose a `POST /api/sessions/:id/resume` endpoint.
- Wire `POST /api/sessions/:id/resume` (and follow-up messages on a paused turn) to resume from `@earendil-works/pi-durable` state.

### Slice 3: Web UI Crash Notification & Resume UX (`apps/web`)
- Display a non-intrusive crash notification toast/alert when a `pi` sandbox crashes mid-turn.
- Render an inline **Paused after sandbox crash — Resume** banner/button in the session view.

### Slice 4: Testing & End-to-End Verification
- Unit tests for `erneste-pi-bridge.mjs` (ACP handshake, MCP-only tool routing, checkpoint persistence, and manual resume after simulated process kill).
- Integration tests in `apps/server` verifying crash detection → `paused_after_crash` state + notification → manual resume.
- Build `erneste-pi:latest`, start the container, verify MCP Gateway tools work, kill the container mid-turn, confirm notification + manual resume from `durable.sqlite`.

## Acceptance Criteria

- [x] `erneste-pi:latest` builds cleanly using `@earendil-works/pi-durable` (no 404 on unscoped `pi-durable`, no `pi-acp` or `@mariozechner/pi-coding-agent`).
- [x] `PiAdapter` connects via `docker exec -i erneste-pi node /usr/local/bin/erneste-pi-bridge.mjs`, discovers models from `/home/agent/.pi/auth.json` + OpenAI-compatible providers, and streams responses.
- [x] Only Erneste MCP Gateway tools are callable; no built-in container bash/fs tools exist.
- [ ] Killing `erneste-pi` mid-turn marks the turn paused, sends a crash notification to the user, and resumes cleanly from `/home/agent/.pi/durable.sqlite` when the user clicks **Resume** or sends a follow-up. *(Covered by unit/integration tests and Docker `session/new` → fresh container `session/resume` smoke test; live LLM-turn kill test pending configured provider key.)*
- [ ] `bun run typecheck`, `bun run --cwd apps/web build`, and `bun test` all pass. *(`typecheck`, `apps/web build`, and 307/319 tests pass; 12 unrelated pre-existing failures on `origin/main` from missing `routers.agent_overrides_json` column and context-tier assertions.)*
