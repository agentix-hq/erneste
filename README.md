# Erneste

A harness-agnostic meta-harness, Docker-sandboxed runtime, and MCP Gateway putting all AI operations under one umbrella.

## Brand & UI
- **Logo**: 2.5D retro terracotta cylinder top hat with a cream/white mustache on the lower crown + editorial serif wordmark.
- **Agent Icons**: Each **Agent Profile** inherits the 2.5D cylinder hat with a custom white role pin replacing the mustache.
- **Web UI**: ChatGPT-style workspace with sidebar (branding, pinned agents, recent sessions, Raycast-style `⌘K` search, and profile → Settings: Account, Appearance, Tools, Connectors), collapsible tool accordions, inline `ask` approval cards, and a T3 Code–style composer picker for mid-thread model switching and Sandbox **Handoff**.

## Core Architecture
- **On-Demand Docker Harness Instances**: One egress-restricted Docker container per Harness/provider (`OpenCode`, `Antigravity`, `Codex`, direct `fx`), backed by a persistent per-harness auth volume populated via native in-container no-browser login (ToS-compliant, zero host token injection).
- **Uniform Egress Enforcement**: Sandboxes run on a `docker network --internal` routed through Erneste's built-in HTTP/HTTPS allowlist proxy (permitting only the MCP Gateway and configured model APIs).
- **Additive Identity Layer & Context Tiers**: Mounts `/agents/<agent-id>/AGENTS.md` + `.skills/` filtered by **Context Tier** (`compact` / `standard` / `full`) without ever modifying a harness's built-in system prompt.
- **MCP Gateway & Permission Layer**: 3-tool facade (`search_tools`, `execute`, `web_search` backed by SearXNG, Firecrawl free MCP, and Exa free MCP), per-profile `allow` / `ask` / `deny` policy enforcement, guided host-process Bun/TS **Plugins** (`catalog.json`), outbound WebSocket **MCP Connectors** for personal machines, and Bearer-token external agent access.

## Tech Stack
- **Runtime & Backend**: Bun + Hono + `bun:sqlite` + Drizzle ORM + Better Auth
- **Frontend**: React + Vite + Hono RPC + shadcn/ui
- **Sandboxing**: Docker

## Project Docs
- [GLOSSARY.md](./GLOSSARY.md) — Canonical domain terminology
- [plans/active/erneste-mvp.md](./plans/active/erneste-mvp.md) — MVP specification & vertical implementation slices
- [ARCHITECTURE-TODO.md](./ARCHITECTURE-TODO.md) — Post-MVP roadmap (Code Mode, OAuth 2.1, Parakeet dictation, voice prompting)


## Composio Apps (optional)

In a single-operator deployment, set `COMPOSIO_API_KEY` on the Erneste server
and restart it. In **Settings → Tools → Composio Apps**, choose **Add Composio app**
and search the live catalog available to the project. Open the hosted sign-in
link and use **Check connection** after completing it. Apps without
authentication can be added directly. If an app has no managed authentication,
create an auth configuration for it in Composio and enter its auth config ID.
Local-only toolkits require a separate local runner.

A connected app exposes no actions until you use **Choose actions**. The
selected actions appear in the existing Agent Profile tool permissions, which
still decide whether discovery and execution are allowed. **Disconnect** removes
the app's actions from Erneste. To revoke the external OAuth connection as well,
remove it in Composio or in the provider account.
