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

## Voice

Open **Settings → Voice** to configure dictation. For an OpenAI-compatible provider such as AIR with Parakeet Ultra, enter the server base URL, the model ID configured on that server, and an API key if required. Set `ERNESTE_SECRET_KEY` to a deployment-specific secret on the server before saving an API key. For Wyoming, enter the host and port, save, then use **Test connection** to discover models. Automatic mode selects the only advertised model when there is one. The OpenAI-compatible connection test sends a one-second silent clip. You can also record a short test clip.

The single operator manages the input provider by default. In multi-user deployments, set `ERNESTE_VOICE_ADMIN_USER_ID` on the server to the trusted operator's Better Auth user ID from the `user` table. Signed-in users can use the configured provider. The browser needs a secure context for microphone access, such as HTTPS or localhost. Erneste sends finished recordings to the configured provider for transcription and does not store the recordings.

Use **Read aloud** on an assistant reply for browser speech synthesis. Automatic voice selection uses local voices only. You can choose and preview a voice in **Settings → Voice**. Choosing a remote voice may send text to a speech service.
