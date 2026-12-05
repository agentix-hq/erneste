# Architecture TODO (Post-MVP)

Deferred architectural topics and future capabilities intentionally kept out of the Erneste MVP scope so the core platform ships cleanly.

## 1. Code Mode (`execute` Sandbox Scripting)
- **Idea**: Extend the `execute` tool in the 3-tool **Tool Facade** so an agent can submit a short TypeScript/JavaScript snippet that chains multiple MCP tool calls in a single turn (reducing round-trips and intermediate context bloat).
- **Open Questions**:
  - Isolation boundary: Bun worker / V8 isolate vs. ephemeral Docker container?
  - Permission enforcement: How does the **Permission Layer** intercept and pause for `ask` approvals mid-script?
  - Output truncation & deterministic error reporting back to the harness.

## 2. OAuth 2.1 for External MCP Gateway Clients
- **MVP** uses per-profile scoped Bearer tokens (API keys).
- **Post-MVP**: Add full OAuth 2.1 dynamic client registration & consent flow (building on patterns proven in `subpolar-tools`) for external clients like Claude Desktop, T3 Code, and Open WebUI.

## 3. Remote Dictation (Parakeet)
- Run transcription models (e.g., NVIDIA Parakeet) remotely on homelab GPU/host and expose a low-latency dictation endpoint to the Erneste Web UI and companion clients.

## 4. Full Voice Prompting & Agent Routing
- Absorb/integrate **Agent Router** workflows (macOS Handy hook, Android Quick Assist): wake-phrase or fast-LLM intent routing straight into an Erneste **Agent Profile** session, with background execution and completion notifications.

## 5. Sandbox Runtime Evolution
- Evaluate faster/stronger isolation backends alongside Docker:
  - Apple Virtualization / microVMs (Firecracker / Kata) for sub-second cold starts
  - Persistent vs. ephemeral workspace volume snapshots per **Session**

## 6. Multi-User & Multi-Tenant Hardening
- Better Auth already sets up the user model; post-MVP add per-user Docker network/volume isolation, per-user encrypted credential vaults, and shared vs. private **Agent Profiles**.
