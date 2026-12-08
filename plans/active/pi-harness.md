---
title: Pi Harness (Pi Durable + ACP) Sandbox Support
status: in_progress
draft_completed: true
implementation_approved: true
created: 2026-12-08
---

# Pi Harness (`erneste-pi`) Specification

## Problem Statement

Erneste currently supports `codex`, `opencode`, `antigravity`, and `fx` harnesses, but lacks first-class support for the **Pi** coding agent (`@mariozechner/pi-coding-agent`) backed by **Pi Durable** (`pi-durable`). Operators want a model-agnostic, crash-resilient, long-running harness inside Erneste's Docker sandbox where all tool execution is governed exclusively by Erneste's MCP Gateway and Permission Layer.

## Goal

Add full-on support for the **Pi** (`pi`) harness across Erneste's sandbox, ACP bridge, server runtime, and Web UI:
- Isolated Docker container (`erneste-pi`) running `pi-acp` over stdio with `pi-durable` underneath for durable checkpoints and crash/restart recovery.
- Provider API key & OAuth configuration persisted in `erneste-auth-pi`.
- Strict MCP-only tool surface (Pi's built-in `read`, `write`, `edit`, and `bash` tools disabled; all tools routed through Erneste's MCP Gateway).
- First-class UI support in `ConnectHarnessModal`, `SettingsModal` (Harnesses + Sessions), and `ComposerPicker` with ACP model auto-discovery.

## Non-Goals

- Exposing Pi's built-in local `bash` or filesystem tools inside the container (explicitly disabled by design).
- Syncing host `~/.pi` credentials automatically into the container (all auth stays inside `erneste-auth-pi`).
- Running Pi Durable on the Erneste host process.

## Architecture

```mermaid
flowchart LR
  UI["Erneste Web UI<br/>(Chat, Settings, ConnectHarnessModal)"] -->|SSE / REST| Server["Erneste Server<br/>(Hono + SQLite)"]
  Server -->|"PiAdapter<br/>(docker exec -i erneste-pi pi-acp)"| Container["Docker: erneste-pi<br/>(pi-acp + pi-coding-agent + pi-durable)"]
  Container -->|"Persistent Vol"| StateVol[("erneste-auth-pi<br/>(Pi Durable SQLite + provider auth)")]
  Container -->|"Bind Mount"| Workspace[("/agents/:agentId<br/>(Identity Layer)")]
  Container -->|"HTTP + Bearer (ONLY tools)"| MCP["Erneste MCP Gateway<br/>(/api/mcp)"]
  Container -->|"HTTPS_PROXY"| Proxy["Allowlist Egress Proxy<br/>(Provider APIs)"]
```

## Confirmed Decisions

1. **Transport**: `PiAdapter` extends `AcpAdapter` using `DockerExecAcpTransport('erneste-pi', ['pi-acp'])` with `defaultCwd = '/home/agent'` and automatic reconnect on exit. `pi-durable` runs underneath inside `erneste-pi` to persist session state and checkpoints.
2. **Authentication**: Provider API keys and OAuth configured inside `erneste-pi` (persisted in `erneste-auth-pi` volume) via `ConnectHarnessModal` and **Settings → Harnesses → Pi**.
3. **Durable State**: Pi Durable's SQLite checkpoint store lives inside the `erneste-auth-pi` Docker volume (`/home/agent/.pi/durable.sqlite`); final messages and tool activity are mirrored into Erneste's SQLite DB via SSE/ACP events.
4. **Tool Surface**: Pi's built-in `read`, `write`, `edit`, and `bash` tools are disabled (`--no-builtin-tools` / Pi config). Only Erneste's HTTP MCP Gateway (`http://host.docker.internal:3001/api/mcp` with per-profile Bearer token) is exposed to Pi via ACP `session/new` (`mcpServers`).
5. **Egress**: Extend default egress allowlist with Pi's common provider API domains (e.g., `api.anthropic.com`, `api.openai.com`, `generativelanguage.googleapis.com`, `openrouter.ai`) while keeping `NO_PROXY=host.docker.internal,localhost,127.0.0.1`.

## Vertical Implementation Slices

### Slice 1: Docker Sandbox Image & Manager (`packages/sandbox`)
- Add `packages/sandbox/docker/Dockerfile.pi` extending `erneste-base:latest`, installing `@mariozechner/pi-coding-agent`, `pi-durable`, and `pi-acp`, with Pi configured to disable built-in tools and use `/home/agent/.pi/durable.sqlite`.
- Add `'pi'` to `Harness` union in `packages/sandbox/src/docker-manager.ts`, `HarnessAuth.checkStatus('pi')`, `HarnessAuth.login('pi', apiKey?)`, and `HarnessAuth.logout('pi')`.

### Slice 2: ACP Bridge & Server Runtime (`packages/acp-bridge`, `apps/server`)
- Add `'pi'` to `HarnessType` in `packages/acp-bridge/src/types.ts`.
- Create `PiAdapter` in `packages/acp-bridge/src/adapters/pi.ts` and register it in `createDefaultRegistry()` and `apps/server/src/runtime.ts` with `DockerExecAcpTransport('erneste-pi', ['pi-acp'])`.
- Ensure `apps/server/src/app.ts` validates `'pi'` in `validHarness`, forwards per-profile MCP Gateway Bearer tokens via `mcpServers`, and supports `session_info_update` titles and `session/set_config_option` model selection.

### Slice 3: Web UI (`apps/web`)
- Add `'pi'` to `HarnessType` in `apps/web/src/lib/api.ts`.
- Add **Pi** to `ConnectHarnessModal`, `SettingsModal` (Harnesses list, Status, Sandbox Start/Stop, Authentication + Re-authenticate/Remove login, Models list, and Sessions default harness/model), and `ComposerPicker`.

### Slice 4: Testing & End-to-End Verification
- Unit tests for `PiAdapter` (ACP initialize, model discovery, prompt streaming, cancellation, reconnect) in `packages/acp-bridge/test/`.
- Unit tests for `DockerHarnessManager` and `HarnessAuth` with `'pi'` in `packages/sandbox/test/`.
- Build `erneste-pi:latest`, start the container, verify built-in tools are disabled, verify MCP Gateway tools are reachable, and run an end-to-end session in Erneste's Web UI.

## Acceptance Criteria

- [ ] `erneste-pi:latest` builds cleanly and starts on Erneste's sandbox network with `erneste-auth-pi` mounted at `/home/agent`.
- [ ] `PiAdapter` connects via `docker exec -i erneste-pi pi-acp`, auto-discovers models, streams responses, and survives container restarts via `pi-durable`.
- [ ] Pi's built-in `bash`/`read`/`write`/`edit` tools are disabled; only Erneste MCP Gateway tools are callable.
- [ ] **Settings → Harnesses → Pi** shows live status, Start/Stop, Authentication (Login / Re-authenticate / Remove login), and auto-discovered Models.
- [ ] `bun run typecheck`, `bun run --cwd apps/web build`, and `bun test` all pass.
