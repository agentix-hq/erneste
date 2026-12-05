---
title: Erneste MVP Specification
status: active
draft_completed: true
implementation_approved: true
created: 2026-12-05
---

# Erneste MVP Plan

## Problem Statement
AI workflows are currently fragmented across separate tools: `subpolar` (chat UI tightly coupled to embedded Pi), `harness-trap` (sandboxed harness & ACP/MCP bridge), `subpolar-tools` (MCP gateway & native plugins), and external chat UIs. Running different harnesses and mixing frontier cloud models with local models creates context-bloat, security/sandboxing, and tool-management friction.

## Goal
Build **Erneste**: a unified, harness-agnostic meta-harness, Docker-sandboxed runtime, and MCP Gateway with a clean ChatGPT-inspired Web UI and Hat brand identity — putting all AI operations under one umbrella.

---

## Core Architecture

```mermaid
flowchart LR
  UI["Web UI (React + Hono RPC + shadcn)"] <--> Server["Erneste Server (Bun + Hono)"]
  Server <--> DB["bun:sqlite + Drizzle + Better Auth"]
  Server -- "ACP Bridge (In) / Direct (fx)" --> Sandbox["Docker Harness Instance (Persistent Auth Vol + Internal Net)"]
  Sandbox -- "MCP Bridge (Out)" --> Perm["Permission Layer (allow / ask / deny)"]
  Sandbox -- "HTTP_PROXY / HTTPS_PROXY" --> Proxy["Allowlist Egress Proxy (Model APIs + Gateway)"]
  Perm --> GW["MCP Gateway (3-Tool Facade)"]
  GW --> Remote["Remote MCPs"]
  GW --> Plugins["Host-Process Plugins (catalog.json + Bun/TS)"]
  GW <--> Connector["MCP Connector (Outbound WS Proxy)"]
  GW --> Search["Web Search (SearXNG / Firecrawl / Exa)"]
  Ext["External Agents (Bearer Token)"] --> Perm
```

### Monorepo Layout (Bun Workspaces)
- `apps/web` — React + Vite + Tailwind + shadcn/ui + Hono RPC (`hc`) client
- `apps/server` — Bun + Hono API server, SSE/WebSocket streaming, Better Auth, Drizzle/SQLite
- `packages/shared` — Shared types, Zod schemas, `GLOSSARY` domain models
- `packages/acp-bridge` — ACP client/bridge + `HarnessAdapter` interface (OpenCode, Antigravity, Codex, embedded `fx`)
- `packages/sandbox` — Docker container lifecycle, egress-restricted networking, copy-on-write harness auth mounting, Identity Layer injection
- `packages/mcp-gateway` — 3-tool facade (`search_tools`, `execute`, `web_search`), Remote MCP client, Host-process Plugin host, Permission Layer, external Bearer-token MCP endpoint
- `packages/connector` — Standalone CLI/daemon (`erneste-connector`) that dials out to the Gateway over WebSocket to expose local personal-machine MCP servers

---

## Requirements

### Functional Requirements
1. **Branding & Web UI**
   - **Logo**: Warm retro terracotta / burnt orange hat with cream/white mustache near the brim + classic editorial serif wordmark (`Instrument Serif` / `Fraunces`).
   - **Agent Icons**: Hat silhouette with a custom white center icon replacing the mustache per **Agent Profile**.
   - **Layout**: ChatGPT-style chat workspace with left sidebar:
     - Top: Erneste branding
     - Pinned **Agent Profiles**
     - Most recent **Sessions**
     - Bottom: Global Raycast-style search trigger (`Cmd+K`) + profile picture & username opening Settings
   - **Settings Tabs**:
     - **Account** (Better Auth profile, sessions, external MCP Gateway Bearer tokens)
     - **Appearance** (theme, light/dark/system)
     - **Tools** (Remote MCP servers, Host-process Plugins, Web Search providers)
     - **Connectors** (Connected personal-machine **MCP Connectors**, online status, exposed tools)
2. **Agent Profiles & Identity Layer**
   - CRUD for **Agent Profiles** (e.g., Research, Smart Home, Knowledge Base) with default Harness Adapter, model, Hat icon, additive **Agent Instructions**, and **Context Tier** (`compact` / `standard` / `full`).
   - **Zero-ToS-Violation Guarantee**: Agent Instructions are strictly additive (mounted via Identity Layer `AGENTS.md` / skills / tool hints); never modify or patch a harness's native system prompt.
   - **Context Tiers**: `compact` (for local models) trims skills, verbose tool hints, and schema descriptions; `standard` and `full` scale up for cloud models.
3. **Sandboxed Harness Execution (On-Demand Harness Instances)**
   - Run one on-demand Docker **Harness Instance** per Harness / upstream provider (started on demand, stopped when idle), mounting the active **Agent Profile**'s workspace folder (`/agents/<agent-id>/`).
   - **ToS-Compliant Native Auth**: Never extract or copy host OAuth tokens into containers. Expose an interactive **Harness Login** flow in Settings that runs each unmodified CLI's official no-browser login (e.g., `agy auth login --no-browser` with gnome-keyring/secret-service, `codex login`, or API key) directly inside its container and persists it on a dedicated per-harness Docker volume.
   - **Uniform Egress Enforcement**: Attach Harness Instances to a `docker network --internal` and route outbound traffic through a lightweight HTTP/HTTPS allowlist proxy inside `apps/server` (`HTTP_PROXY`/`HTTPS_PROXY`) permitting only the Erneste MCP Gateway and configured model API domains.
   - **Harness Adapter** abstraction supporting ACP-based adapters (**OpenCode**, **Antigravity**, **Codex**) and a direct/stdio adapter for **`fx`** (still running inside its own Docker Harness Instance).
   - **Mid-Thread Switching & Handoff (T3 Code Style)**: Users can switch the active **Model**, **Sandbox / Harness Instance**, or **Context Tier** mid-thread directly from the combined composer picker (left rail picks the Sandbox). Changing Sandbox mid-thread triggers a **Handoff**: Erneste compacts the origin session context into a structured summary sized for the target **Context Tier** and hands it to the new Sandbox/Harness so the session continues seamlessly.
   - **Identity Layer**: Mount generated `/agents/<agent-id>/AGENTS.md` + `.skills/` filtered by **Context Tier**, with an additive turn-1 `<agent-instructions>` preamble fallback for harnesses that don't auto-discover `AGENTS.md`.
4. **MCP Gateway & Permission Layer**
   - **3-Tool Facade**: Expose `search_tools`, `execute`, and `web_search` by default. `search_tools` hides `deny` tools and scales schema verbosity by **Context Tier** (`compact` vs. `full`).
   - **Web Search Providers (MVP)**: **SearXNG** (self-hosted), **Firecrawl free MCP**, and **Exa free MCP** behind a unified `WebSearchProvider` interface.
   - **Permission Layer**: Per-Agent Profile rules (`allow` / `ask` / `deny`) with audit logging. `ask` pauses tool execution, renders an inline approval card in the chat stream (*Approve Once* / *Approve for Session* / *Deny*) synced across tabs via SSE, and fails closed after a configurable timeout (default 5 min).
   - **Host-Process Plugins**: Adopt the guided plugin & `catalog.json` registry model proven in `subpolar-tools`, with strict separation between non-secret config fields and encrypted secrets.
   - **MCP Connector**: `erneste-connector` pairs with a per-connector token generated in **Settings → Connectors** and dials outbound over persistent WebSocket (`wss://<erneste>/api/connector/ws`) with auto-reconnect, heartbeats, and live tool-catalog sync.
   - **External Agent Exposure**: Expose the MCP Gateway over Streamable HTTP MCP authenticated by per-profile scoped Bearer tokens.

### Non-Goals (MVP)
- Code Mode inside `execute` (tracked in `ARCHITECTURE-TODO.md`)
- OAuth 2.1 for external MCP clients (tracked in `ARCHITECTURE-TODO.md`)
- Remote dictation (Parakeet) & full voice prompting (tracked in `ARCHITECTURE-TODO.md`)
- Multi-tenant hostile isolation

---

## Implementation, Design & Testing Decisions
- **Stack**: Bun + Hono + React + Hono RPC + shadcn/ui + `bun:sqlite` + Drizzle ORM + Better Auth.
- **Design First**: Before production UI implementation, draft the Hat logo, Agent Hat icon system, ChatGPT-style shell, inline approval cards, and Settings tabs in **OpenPencil** (`open-pencil` MCP).
- **Testing**:
  - Unit tests (`bun test`) for Permission Layer policy evaluation, Context Tier trimming, and 3-tool facade routing.
  - Integration tests for Hono RPC routes, MCP Gateway <-> Plugin/Connector dispatch, and ACP Bridge mock harness streaming.
  - Real Docker smoke test verifying sandbox egress restriction and end-to-end tool execution.

---

## Vertical Implementation Slices

1. **Slice 1: Monorepo, Auth, DB & App Shell**
   - Bun workspace setup, `bun:sqlite` + Drizzle schema, Better Auth, Hono RPC contract, ChatGPT-style React/shadcn shell with Hat branding, sidebar, and Settings tabs skeleton.
2. **Slice 2: MCP Gateway Core + 3-Tool Facade + Permission Layer**
   - Remote MCP registry, provider-agnostic `web_search`, `search_tools` / `execute` / `web_search` facade, `allow`/`ask`/`deny` policy engine, audit log, and external Bearer-token MCP endpoint.
3. **Slice 3: Host-Process Plugins & Settings → Tools UI**
   - In-process Bun/TS plugin loader + 1–2 starter plugins + Tools settings UI to configure MCPs, plugins, and web search providers.
4. **Slice 4: Docker Sandbox + Identity Layer + First ACP Harness Adapter (OpenCode)**
   - Egress-restricted Docker runner, CoW auth mounting, Context Tier (`compact`/`standard`/`full`) Identity Layer injection, ACP Bridge, and live streaming chat + inline `ask` approval cards in Web UI.
5. **Slice 5: Additional Harness Adapters (Antigravity, Codex, Embedded `fx`)**
   - Implement remaining MVP adapters and per-session/per-profile harness & model switching.
6. **Slice 6: MCP Connector (Personal-Machine Proxy) & Settings → Connectors UI**
   - `erneste-connector` outbound WebSocket tunnel daemon exposing local MCPs to the Gateway, plus Connectors settings tab with live health/tool list.
7. **Slice 7: Raycast-Style Global Search (`Cmd+K`) & Polish**
   - Global search across sessions, Agent Profiles, tools, and quick actions; end-to-end verification and deployment docs.

---

## Acceptance Criteria
- [ ] User can sign in, create an **Agent Profile** with a custom Hat icon, Context Tier, additive instructions, and tool permissions.
- [ ] User can start a **Session**, stream responses from a Docker-sandboxed **Harness** via ACP (and embedded `fx`), and switch harnesses/models.
- [ ] Sandboxed harness can call `search_tools`, `execute`, and `web_search` through the **MCP Bridge**; `ask`-gated calls pause and resume via inline UI approval cards.
- [ ] Host-process **Plugins**, **Remote MCPs**, and a connected **MCP Connector** on a personal machine are all callable through the Gateway and manageable in Settings.
- [ ] External agents can connect to Erneste's MCP Gateway using a per-profile Bearer token.
- [ ] All unit/integration tests pass and Docker sandbox egress restriction is verified.
