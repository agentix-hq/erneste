---
title: Routers, Direct API (OpenAI-Compatible & Jev Decision Models), and Title Generation
status: completed
draft_completed: true
implementation_approved: true
---

# Routers, Direct API & Title Generation

## Problem Statement
Users with multiple specialized Agent Profiles (e.g., Research, Smart Home, Kleinanzeigen, GitHub Readonly, Open WebUI) currently have to manually pick the right agent before starting a session. In addition, internal utility tasks—such as routing an initial prompt or generating session titles when a harness doesn't emit `session_title`—need lightweight, direct API access to OpenAI-compatible endpoints or fast "System One" Decision Models (Jev-compatible APIs) without spinning up a full Docker harness sandbox.

## Goal
Introduce:
1. **Routers**: Specialized routing configurations that inspect an initial user prompt and route the session to the best matching **Agent Profile** (respecting optional whitelist/blacklist filters and fallback agent), using either an upstream harness/Direct API LLM or a Jev-compatible **Decision Model**.
2. **Direct API** (`Settings → Direct API`): Management of OpenAI-compatible API endpoints (with `/v1/models` auto-discovery) and Jev-compatible **Decision Model** endpoints for internal Erneste tasks.
3. **Title Generation** (`Settings → Sessions`): Configurable **Title Generation model** (e.g., `Harness Default` or a Direct API model) and **Title Generation Fallback model**, running Direct API title generation only when `Harness Default` doesn't emit a `session_title` event.

## Terminology (to add to `GLOSSARY.md`)
- **Router**: A named routing configuration that evaluates a user's initial prompt against eligible Agent Profiles and redirects the session to the chosen target Agent Profile.
- **Direct API Provider**: An OpenAI-compatible HTTP endpoint configured in Erneste for lightweight internal tasks (routing, title generation) without a Docker harness sandbox.
- **Decision Model**: A Jev-compatible classification API (`type: "choice"`) that evaluates a `state` against multiple-choice options and returns a selected option with calibrated confidence scores.

## Requirements

### 1. Settings → Direct API (under Sessions in Settings nav)
- **OpenAI-Compatible Endpoints** section:
  - List rows matching the Tools settings subgrid + hover `⋯` dropdown pattern (`Switch` toggle, name + base URL + discovered model count badge, hover `⋯` with **Discover models**, **Edit**, **Enable/Disable**, **Delete**).
  - `+` button opens **Add / Edit OpenAI-Compatible Endpoint** modal: `Name`, `Base URL`, optional encrypted `API Key`, optional `Skip SSL/TLS verification` toggle, and auto-discovery via `GET <baseUrl>/models` (or `/v1/models`) caching discovered model IDs.
- **Decision Models (Jev-Compatible)** section:
  - List rows matching the same subgrid + hover `⋯` dropdown pattern (`Switch`, name + endpoint URL + model ID, hover `⋯` with **Test**, **Edit**, **Enable/Disable**, **Delete**).
  - `+` button opens **Add / Edit Decision Model** modal: `Name`, `Endpoint URL`, `Model ID` (e.g. `jev-latest`), optional encrypted `API Key`, optional `Skip SSL/TLS verification`.

### 2. Settings → Sessions (Title Generation)
- Add two selectors under **Settings → Sessions**:
  - **Title Generation model**: `Harness Default` (default) or any discovered Direct API OpenAI-compatible model (`direct:<providerId>:<modelId>`).
  - **Title Generation Fallback model**: `None (Truncate prompt)` or any discovered Direct API OpenAI-compatible model.
- Behavior: Only run Direct API title generation when `Harness Default` does not emit a `session_title` event (or if a Direct API model is explicitly chosen as primary, falling back to the Fallback model, then truncated user prompt).

### 3. Settings → Routers (under Sessions in Settings nav)
- **Routers** section (none configured by default), with `+` button on the right of the section heading opening **Add / Edit Router** modal.
- List rows match the Tools settings subgrid + hover `⋯` dropdown pattern (`Switch` toggle, name + description + engine badge, hover `⋯` with **Edit**, **Enable/Disable**, **Delete**).
- **Add / Edit Router** modal fields:
  - **Name**
  - **Description** (`Textarea`)
  - **Extra Instructions** (`Textarea`, injected into routing prompt / Jev `instructions`)
  - **Routing Engine**:
    - **Upstream Model**: Uses the existing `ComposerPicker` (harness/model) or a Direct API OpenAI-compatible model.
    - **Decision Model**: Select a configured Jev-compatible Decision Model from **Direct API → Decision Models**.
  - **Agent Filtering**:
    - **Allowed Agents (Whitelist)** (multi-select): When non-empty, only these agents are visible to the router.
    - **Excluded Agents (Blacklist)** (multi-select): Recommended — agents that will never be passed to the router.
  - **Fallback Agent** (select): Target agent used if the router returns an invalid ID, times out, or errors (defaults to first eligible agent).

### 4. Agents Page & Composer Model Picker
- **Agents Page** (`showAgents` directory in `App.tsx`):
  - Add a **Routers** section below Agents showing configured routers (same info/actions as Settings: click to start a routed session, or Edit/Delete).
- **Composer Model Picker** (`ComposerPicker.tsx`):
  - At the top of the left column (with a routing icon, e.g. `GitFork` / `Route`), list configured enabled **Routers** so users can pick a router directly from the composer.

### 5. Backend Routing Flow & Live Session Markers
- **Prompt / API format**:
  - **LLM Router**: Sends `"${extraInstructions}\n\nRoute this request: ${query}\n\nTo one of these agents:\n[agentId: agentName — description, ...]\n\nOutput ONLY the agentId to route to."` to the configured upstream/Direct API model and parses the returned `agentId`.
  - **Jev Decision Model Router**: Sends `POST <endpoint>` with:
    ```json
    {
      "model": "<modelId>",
      "state": "<user query>",
      "questions": {
        "route": {
          "type": "choice",
          "instructions": "<extraInstructions> Select the best agent to handle this request.",
          "options": ["<agentId1>", "<agentId2>"]
        }
      }
    }
    ```
    and reads `choices.route.selected` (falling back to `fallbackAgentId` or first eligible agent on invalid/failed response).
- **Session Locking**: Once routed on turn 1, the session's `agentProfileId` is updated to the chosen target agent and locked for follow-up turns (user can still switch manually or start a new routed session).
- **Live Routing Markers in `ChatWorkspace.tsx`** (using shadcn `Marker` styled like `.tool-activity`):
  - While routing is in progress: **`Routing using $ROUTER_NAME`** (pulsing waiting `Marker`)
  - After routing resolves, before target agent streams text: **`Routing to Agent $TARGET`** (pulsing waiting `Marker`, noting fallback if fallback was used)
  - Once target agent has responded: **`Routed to $TARGET`** (completed `Marker` badge above the response)

## Non-Goals
- Multi-turn automatic re-routing on every message (sessions lock to the routed agent after turn 1).
- Fine-tuning or hosting Jev/LLM weights inside Erneste.

## Data Model & API Contracts

### SQLite Schema (`apps/server/src/db/schema.ts` & `index.ts`)
- `direct_api_providers`: `id`, `kind` (`'openai' | 'jev'`), `name`, `base_url`, `model_id` (nullable, used for Jev), `api_key_enc` (nullable), `allow_insecure_tls` (bool), `models_json` (`'[]'`), `enabled` (bool), `created_at`.
- `routers`: `id`, `name`, `description`, `instructions`, `engine_type` (`'harness' | 'direct-openai' | 'jev'`), `harness`, `model`, `direct_provider_id`, `whitelist_agent_ids_json`, `blacklist_agent_ids_json`, `fallback_agent_id`, `enabled`, `created_at`, `updated_at`.
- `chat_sessions`: add nullable `router_id TEXT`, `routed_to_agent_id TEXT` (via safe `ALTER TABLE`).

### Endpoints (`apps/server/src/app.ts`)
- `GET/POST/PATCH/DELETE /api/direct-api` + `POST /api/direct-api/:id/discover` (OpenAI `/models` discovery) + `POST /api/direct-api/:id/test`
- `GET/POST/PATCH/DELETE /api/routers`
- `POST /api/sessions/:id/messages`: If `session.routerId` is set and turn 1 hasn't routed yet, emit SSE events `routing_started` (`{ routerName }`) → `routing_completed` (`{ routerName, targetAgentId, targetAgentName, fallback }`), update `chat_sessions.agentProfileId`, then execute the target agent's turn.
- Title generation hook: After turn 1 completes, if no `session_title` event was emitted by the harness and a Direct API title model (or fallback) is configured, call OpenAI-compatible `/chat/completions` to generate a concise title and update `chat_sessions.title`.

## Testing Decisions
- **Unit tests (`apps/server/test/routers.test.ts`)**:
  - Whitelist + blacklist filtering logic.
  - LLM router response parsing + fallback on invalid ID or error.
  - Jev `choice` request/response parsing + fallback on error.
  - Title generation fallback chain (`Harness Default` → Direct API primary → Direct API fallback → truncated prompt).
- **Verification**: `bun test`, `bun run typecheck`, `bun run --cwd apps/web build`.

## Vertical Implementation Slices
1. **Slice 1: Schema, Direct API CRUD + OpenAI Discovery & Jev Client**
   - Add `direct_api_providers` and `routers` tables + `chat_sessions` routing columns.
   - Implement OpenAI-compatible client (discovery + chat completion) and Jev `choice` client + unit tests.
2. **Slice 2: Router Execution, SSE Routing Events & Title Generation Fallback**
   - Add `/api/direct-api` and `/api/routers` endpoints.
   - Wire turn-1 routing (`routing_started` / `routing_completed` SSE events, session locking, fallback) and Direct API title generation fallback in `apps/server/src/app.ts`.
3. **Slice 3: Settings UI (Routers, Direct API, Title Generation), Agents Page, ComposerPicker & Routing Markers**
   - Add **Routers** and **Direct API** tabs under **Settings** + Title Generation selects in **Settings → Sessions**.
   - Add **Routers** section to the Agents directory page and Router list with routing icon at the top of `ComposerPicker`.
   - Render `Routing using $ROUTER_NAME` → `Routing to Agent $TARGET` → `Routed to $TARGET` shadcn `Marker` states in `ChatWorkspace.tsx`.

## Acceptance Criteria
- [x] **Settings → Direct API** supports adding/editing/testing OpenAI-compatible endpoints (with model auto-discovery) and Jev-compatible Decision Models.
- [x] **Settings → Sessions** supports configuring **Title Generation model** and **Title Generation Fallback model**, invoking Direct API only when Harness Default doesn't emit `session_title`.
- [x] **Settings → Routers** and the **Agents** page support adding/editing/enabling/deleting Routers with upstream model or Jev Decision Model, description, extra instructions, agent whitelist, agent blacklist, and fallback agent.
- [x] **ComposerPicker** displays configured routers at the top with a routing icon.
- [x] Sending a message through a Router shows live `Marker` states (`Routing using $ROUTER_NAME` → `Routing to Agent $TARGET` → `Routed to $TARGET`), locks the session to the routed agent for follow-up turns, and falls back gracefully on invalid output.
- [x] Unit tests, `bun run typecheck`, and `bun run --cwd apps/web build` pass.

## Progress
- [x] Draft specification completed (`plans/active/routers-and-direct-api.md`)
- [x] Slice 1: Schema, Direct API CRUD + OpenAI Discovery & Jev Client
- [x] Slice 2: Router Execution, SSE Routing Events & Title Generation Fallback
- [x] Slice 3: Settings UI, Agents Page, ComposerPicker & Routing Markers
