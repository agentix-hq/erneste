# Erneste Agent Instructions

Project-local engineering instructions for **Erneste**.

## Project Knowledge
Consult these documents progressively as needed:
- [GLOSSARY.md](./GLOSSARY.md) — Canonical domain terminology (`Agent Profile`, `Session`, `Handoff`, `Harness`, `Harness Adapter`, `Harness Instance (Sandbox)`, `Identity Layer`, `Context Tier`, `ACP Bridge`, `MCP Bridge`, `Permission Layer`, `MCP Gateway`, `Tool Facade`, `Plugin`, `MCP Connector`). Use these terms consistently across specs, code, UI copy, and docs.
- [ARCHITECTURE.md](./ARCHITECTURE.md) — Monorepo layout, runtime data flow, Docker sandboxing & egress enforcement, MCP Gateway & Permission Layer, and storage schema.
- [plans/active/erneste-mvp.md](./plans/active/erneste-mvp.md) — MVP specification, vertical slices, and acceptance criteria.
- [ARCHITECTURE-TODO.md](./ARCHITECTURE-TODO.md) — Post-MVP roadmap (Code Mode, OAuth 2.1, Parakeet dictation, voice prompting).

## Development Commands
- `bun install` — Install workspace dependencies
- `bun test` — Run all unit, integration, and Docker smoke tests
- `bun run typecheck` — Type-check the entire monorepo
- `bun run --cwd apps/web build` — Type-check and build the React/Vite Web UI
- `bun run --cwd apps/server dev` — Run the Hono API server locally (port 3001)
- `bun run --cwd apps/web dev` — Run the Vite dev server (proxies `/api` to port 3001)

## Invariants
- **Zero-ToS-Violation Guarantee**: Never modify or patch a harness's native system prompt; Agent Instructions are strictly additive via the Identity Layer (`AGENTS.md`, `.skills/`, or turn-1 `<agent-instructions>` preamble).
- **ToS-Compliant Native Auth**: Never extract or copy host OAuth tokens into Docker containers. Use each CLI's official no-browser login inside its container backed by a persistent per-harness Docker volume.
- **Fail-Closed Permissions**: `ask`-gated tool calls must pause and fail closed on timeout; `deny` tools must be hidden from `search_tools`.
