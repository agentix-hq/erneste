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
