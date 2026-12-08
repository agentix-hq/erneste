---
title: Tool Proxies & Proxy Groups
status: completed
draft_completed: true
implementation_approved: true
---

# Tool Proxies & Proxy Groups

## Problem Statement
Erneste's host-side tools (Remote MCP servers, Web Search providers, and Host-Process Plugins) currently make direct outbound HTTP(S) requests from the Erneste server. Users running Erneste in homelabs, behind VPNs/Tailscale, or accessing geo-restricted or private-network endpoints need a way to route specific tool traffic through HTTP(S) or SOCKS5 proxies—and to group multiple proxies for failover or round-robin load balancing—without forcing all server traffic through a single global proxy.

## Goal
Add a **Tool Proxies** section under **Settings → Tools → Plugin registries** where users can create, test, edit, enable/disable, and delete individual **Tool Proxies** (`http://`, `https://`, `socks5://`, `socks5h://` with optional encrypted username/password auth) and **Proxy Groups** (`failover` or `round-robin` over multiple proxies), and assign any proxy or proxy group to individual Remote MCP servers, Web Search providers, and Plugins via a **Use proxy** selector.

## Requirements

### Protocols & Credentials
- Support `http://`, `https://`, `socks5://`, and `socks5h://` proxy URLs.
- Support optional `username` and `password` authentication fields, stored encrypted at rest using Erneste's existing `encryptSecret` / `decryptSecret` (`getOAuthSecretKey()`) and never returned in plaintext by API responses (`hasAuth: boolean` only).
- Support an `enabled` toggle per proxy (disabled proxies are skipped by proxy groups and ignored/rejected if directly assigned).

### Proxy Groups
- A **Proxy Group** selects multiple existing Tool Proxies (multi-select) and a routing strategy:
  - `failover`: tries enabled member proxies in configured order; on network/connection error, falls through to the next enabled proxy.
  - `round-robin`: rotates across enabled member proxies per request; on failure, retries the next enabled proxy once before returning an error.
- Disabled member proxies are skipped automatically.
- If a group has no enabled member proxies, requests fail closed with a clear error (`Proxy group "<name>" has no enabled proxies`).

### Per-Tool Assignment (`Use proxy`)
- Add a **Use proxy** section/selector to:
  - **Add / Edit MCP server** modals (`remote_mcps.proxy_ref`)
  - **Add / Edit Web search provider** forms (`web_search_providers.proxy_ref`)
  - **Add / Edit Plugin** forms (`plugins.proxy_ref`)
- Options in **Use proxy**:
  - `None (Direct)` (default)
  - Individual Tool Proxies (`proxy:<id>`)
  - Proxy Groups (`group:<id>`)

### Settings → Tools UI
- Add a **Tool Proxies** section directly below **Plugin registries** in **Settings → Tools**.
- The `+` icon button in the **Tool Proxies** heading opens a **Popover** with two choices:
  - **Add proxy** → opens dedicated **Add Tool Proxy** modal (`Name`, `Protocol / URL`, optional `Username`, optional `Password`).
  - **Add proxy group** → opens dedicated **Add Proxy Group** modal (`Name`, `Strategy: Failover | Round-robin`, multi-select checklist of existing proxies).
- Each proxy and proxy group row uses the same subgrid layout as **MCP servers**:
  - Left: On/off `Switch` toggle (`enabled`).
  - Middle: Name, protocol/URL (or strategy + member count badge for groups), and last test status/latency badge if tested.
  - Right: Hover-revealed `⋯` (`MoreHorizontal`) `Popover` dropdown with:
    - **Test** (runs live connectivity/latency check and displays result)
    - **Edit** (opens dedicated **Edit Tool Proxy** or **Edit Proxy Group** modal)
    - **Enable / Disable**
    - **Delete**

### Connectivity Test
- `POST /api/tools/proxies/:id/test` tests connectivity through the proxy (and for a proxy group, tests each enabled member proxy and reports overall reachability + latency in ms).

## Non-Goals
- Replacing or altering the Docker container `AllowlistEgressProxy` (`packages/sandbox/src/egress-proxy.ts`) used by sandboxed harnesses.
- PAC file parsing or system-level OS proxy auto-discovery.
- Per-session or per-agent proxy overrides (proxies are configured per tool).

## Data Model & API Decisions

### SQLite Schema (`apps/server/src/db/schema.ts` & `index.ts`)
- New table `tool_proxies`:
  - `id TEXT PRIMARY KEY` (`proxy-...`)
  - `name TEXT NOT NULL`
  - `url TEXT NOT NULL` (validated `http:`, `https:`, `socks5:`, `socks5h:`)
  - `usernameEnc TEXT` (nullable encrypted)
  - `passwordEnc TEXT` (nullable encrypted)
  - `enabled INTEGER NOT NULL DEFAULT 1`
  - `createdAt TEXT NOT NULL`
- New table `tool_proxy_groups`:
  - `id TEXT PRIMARY KEY` (`pgroup-...`)
  - `name TEXT NOT NULL`
  - `strategy TEXT NOT NULL DEFAULT 'failover'` (`'failover' | 'round-robin'`)
  - `proxyIdsJson TEXT NOT NULL DEFAULT '[]'` (ordered JSON array of `tool_proxies.id`)
  - `enabled INTEGER NOT NULL DEFAULT 1`
  - `createdAt TEXT NOT NULL`
- Add nullable `proxy_ref TEXT` column (via safe `ALTER TABLE ... ADD COLUMN` migration if missing) to:
  - `remote_mcps`
  - `web_search_providers`
  - `plugins`
  - Value format: `null` (direct), `proxy:<id>`, or `group:<id>`.

### REST / Hono RPC Endpoints (`apps/server/src/app.ts`)
- `GET /api/tools/proxies` — returns `{ proxies, groups }` (credentials redacted, `hasAuth: boolean`).
- `POST /api/tools/proxies` / `PATCH /api/tools/proxies/:id` / `DELETE /api/tools/proxies/:id`
- `POST /api/tools/proxies/:id/test` — returns `{ ok, latencyMs, error? }`.
- `POST /api/tools/proxy-groups` / `PATCH /api/tools/proxy-groups/:id` / `DELETE /api/tools/proxy-groups/:id`
- `POST /api/tools/proxy-groups/:id/test` — tests enabled members and returns `{ ok, results: Array<{ proxyId, name, ok, latencyMs, error? }> }`.
- Update `POST`/`PATCH` for `/api/tools/remote-mcps`, `/api/tools/web-search`, and `/api/tools/plugins` to accept `proxyRef?: string | null`.

### Outbound Proxy Transport (`packages/mcp-gateway/src/proxy-fetch.ts`)
- Unified `createProxiedFetch(resolver)` helper:
  - For `http://` and `https://`: uses Bun's native `fetch(url, { ...init, proxy: proxyUrlWithAuth })`.
  - For `socks5://` and `socks5h://`: uses a SOCKS5 TCP tunnel dispatcher (e.g., `socks` / `socks-proxy-agent` or lightweight RFC 1928 client) supporting remote DNS (`ATYP 0x03`) for `socks5h://` and local DNS (`ATYP 0x01`/`0x04`) for `socks5://`, plus username/password sub-negotiation (RFC 1929).
  - For `group:<id>`: resolves enabled member proxies in order; implements `failover` (sequential fallback) and `round-robin` (rotating index with 1 retry on next enabled member).
- Pass the resolved `fetch` implementation into `RemoteMcpRegistry`, `WebSearchProvider`, and `PluginHost` runtime context.

## Testing Decisions
- **Unit tests (`packages/mcp-gateway/test/proxy-fetch.test.ts`)**:
  - URL protocol validation (`http:`, `https:`, `socks5:`, `socks5h:`, reject invalid schemes).
  - `failover` strategy falls back to next enabled proxy and skips disabled proxies.
  - `round-robin` strategy rotates across enabled proxies and retries next proxy once on failure.
  - Fail-closed error when a group has zero enabled proxies.
  - Local HTTP proxy integration test verifying traffic routes through the proxy.
- **API tests (`apps/server/test/`)**:
  - CRUD for `tool_proxies` and `tool_proxy_groups`, verifying credentials are encrypted at rest and never leaked in `GET /api/tools/proxies`.
  - Assigning `proxyRef` to Remote MCPs, Web Search providers, and Plugins.
- **UI verification**:
  - `bun run typecheck` and `bun run --cwd apps/web build`.

## Vertical Implementation Slices
1. **Slice 1: Schema, Proxy Transport & Group Routing**
   - Add `tool_proxies`, `tool_proxy_groups`, and `proxy_ref` columns in `apps/server/src/db/`.
   - Implement `packages/mcp-gateway/src/proxy-fetch.ts` (HTTP/HTTPS + SOCKS5/SOCKS5h + failover/round-robin) with unit tests.
2. **Slice 2: Server API & Tool Runtime Wiring**
   - Add `/api/tools/proxies`, `/api/tools/proxy-groups`, and `/test` endpoints in `apps/server/src/app.ts` and client helpers in `apps/web/src/lib/api.ts`.
   - Wire `proxyRef` resolution into `RemoteMcpRegistry`, `WebSearchProvider`, and `PluginHost` in `apps/server/src/runtime.ts`.
3. **Slice 3: Settings → Tools UI (Tool Proxies Section & Per-Tool `Use proxy`)**
   - Add **Tool Proxies** section under **Plugin registries** in `SettingsModal.tsx` with `+` Popover (**Add proxy** / **Add proxy group**), subgrid rows, `⋯` dropdown (**Test**, **Edit**, **Enable/Disable**, **Delete**), and dedicated Add/Edit modals for both proxies and proxy groups.
   - Add **Use proxy** selector to Add/Edit MCP server, Web search provider, and Plugin forms.

## Acceptance Criteria
- [x] Users can add, edit, enable/disable, test, and delete `http://`, `https://`, `socks5://`, and `socks5h://` proxies with optional encrypted username/password auth under **Settings → Tools → Tool Proxies**.
- [x] Clicking `+` in **Tool Proxies** opens a popover to choose **Add proxy** or **Add proxy group**.
- [x] Users can create and edit **Proxy Groups** with multi-select member proxies and `failover` or `round-robin` strategy.
- [x] **Use proxy** selector appears in Add/Edit MCP server, Web search provider, and Plugin forms, and routes outbound tool traffic through the selected proxy or proxy group.
- [x] All unit/API tests, `bun run typecheck`, and `bun run --cwd apps/web build` pass.

## Progress
- [x] Draft specification completed (`plans/active/tool-proxies.md`)
- [x] Slice 1: Schema, Proxy Transport & Group Routing
- [x] Slice 2: Server API & Tool Runtime Wiring
- [x] Slice 3: Settings → Tools UI & Per-Tool `Use proxy`
