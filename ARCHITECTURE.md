# Erneste Architecture

## Overview
**Erneste** is a unified, harness-agnostic meta-harness, Docker-sandboxed runtime, and MCP Gateway built as a Bun workspaces monorepo.

```mermaid
flowchart LR
  UI["apps/web (React + Vite + Tailwind)"] <--> Server["apps/server (Bun + Hono + Better Auth)"]
  Server <--> DB["bun:sqlite + Drizzle ORM"]
  Server -- "ACP Bridge / Direct (fx)" --> Sandbox["packages/sandbox (Docker Harness Instance + Internal Net)"]
  Sandbox -- "MCP Bridge (Out)" --> Perm["Permission Layer (allow / ask / deny)"]
  Sandbox -- "HTTP_PROXY / HTTPS_PROXY" --> Proxy["Allowlist Egress Proxy"]
  Perm --> GW["packages/mcp-gateway (3-Tool Facade)"]
  GW --> Remote["Remote MCPs"]
  GW --> Plugins["Host-Process Plugins (obsidian, smart-home)"]
  GW <--> Connector["packages/connector (Outbound WS Proxy)"]
  GW --> Search["Web Search (SearXNG / Firecrawl / Exa)"]
  Ext["External Agents (Bearer Token)"] --> Perm
```

## Monorepo Layout
- `apps/web` — React + Vite + Tailwind dark-mode workspace matching `Erneste.fig` (Hat branding, sidebar with pinned Agent Profiles & recent Sessions, inline `ask` approval cards, combined Sandbox/Model/Thinking Level/Context Tier composer popover, Settings tabs, and `⌘K` search palette).
- `apps/server` — Bun + Hono API server (`src/app.ts`, `src/index.ts`), `bun:sqlite` + Drizzle ORM (`src/db/schema.ts`, `src/db/index.ts`), Better Auth (`src/auth.ts`), SSE streaming (`/api/events`, `/api/sessions/:id/messages`), `/api/connector/ws` WebSocket hub, and `/api/mcp` external Streamable HTTP MCP endpoint.
- `packages/shared` — Shared Zod schemas and TypeScript domain types aligned with `GLOSSARY.md`.
- `packages/mcp-gateway` — 3-tool facade (`search_tools`, `execute`, `web_search`), Permission Layer (`allow`/`ask`/`deny` + fail-closed `ApprovalManager`), AES-256-GCM secret encryption, Host-process Plugin host (`obsidian`, `smart-home`), Web Search router (`SearXNG`, `Firecrawl`, `Exa`), Remote MCP client, and Streamable HTTP MCP handler.
- `packages/sandbox` — On-demand Docker Harness Instance lifecycle manager (`--internal` network, persistent per-harness auth volumes `erneste-auth-<harness>`, Agent Workspace `/agents/<agent-id>/`), HTTP/HTTPS Allowlist Egress Proxy, `ContextTier`-filtered Identity Layer (`AGENTS.md` + `.skills/` + turn-1 preamble), and ToS-compliant in-container no-browser login runner.
- `packages/acp-bridge` — JSON-RPC 2.0 ACP client, `HarnessAdapter` drivers (`opencode`, `antigravity`, `codex`, direct stdio `fx`), model catalogs, and tiered mid-thread `compactSessionForHandoff()`.
- `packages/connector` — Standalone `erneste-connector` CLI/daemon dialing outbound over WebSocket to `ConnectorHub` with heartbeats, exponential-backoff reconnect, live tool catalog sync, and stdio MCP bridging.

## Security Boundaries
1. **API Authentication**: Better Auth session middleware protects `/api/*` (exempting `/api/health`, `/api/auth/*`, and `/api/mcp` which validates per-profile scoped Bearer tokens hashed with SHA-256).
2. **Sandbox Egress**: Containers attach to a `docker network --internal` and route outbound HTTP/HTTPS traffic through `AllowlistEgressProxy`, which permits only the Erneste MCP Gateway and configured model API domains and rejects all other hosts with `403 Forbidden`.
3. **Permission Layer**: Every tool execution passes through `evaluatePolicy` + `ApprovalManager` (`allow` / `ask` / `deny`) with audit logging and fail-closed timeouts.

## Voice

The Web UI captures a finished recording and converts it to mono 16 kHz, 16-bit PCM WAV. The authenticated `/api/voice` routes validate the recording and send either a multipart OpenAI-compatible transcription request or Wyoming PCM audio events. Wyoming model discovery uses `describe` and `info`. The server applies time and size limits and keeps audio in memory for the request.

The operator controls the server-wide provider in SQLite app settings. The OpenAI-compatible API key uses the existing secret encryption and requires a deployment-specific `ERNESTE_SECRET_KEY`. Multi-user deployments identify the operator by `ERNESTE_VOICE_ADMIN_USER_ID`. Other signed-in users can transcribe through the saved provider and receive a status without endpoint or credential details. The server allows LAN providers and refuses HTTP redirects.

Read aloud uses browser speech synthesis with a browser-local voice preference. Automatic selection uses local voices.
