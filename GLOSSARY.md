# Erneste Glossary

Canonical domain terminology for **Erneste**. Use these terms consistently across specs, code, UI copy, and discussions.

## Core Entities

- **Agent Profile**: A configured agent definition (name, Hat icon + custom center glyph, additive **Agent Instructions**, default **Harness Adapter** & model, **Context Tier**, and **Permission Layer** tool policy). *(Replaces earlier informal term "agent prototype".)*
- **Session**: A single conversation/execution thread bound to an **Agent Profile**, with persisted message history, streaming tool-call events, approval records, and an associated **Harness Instance** lifecycle.
- **Handoff**: Switching a **Session** to a different **Harness Instance (Sandbox)** mid-thread. Erneste compacts the conversation context from the origin harness/sandbox into a structured summary (sized to the target **Context Tier**) and injects it into the new harness/sandbox so the thread continues seamlessly.
- **Harness**: An external or embedded AI agent runtime (e.g., OpenCode, Antigravity, Codex, `fx`) that runs the model loop. Treated as a zero-trust black box.
- **Harness Adapter**: A pluggable driver that connects Erneste to a specific **Harness**. Uses the **ACP Bridge** by default, or an embedded/direct transport where appropriate (e.g., `fx`).
- **Harness Instance (Sandbox)**: An on-demand, egress-restricted Docker container (attached to a `docker network --internal` + Erneste allowlist proxy) dedicated to a specific **Harness** / upstream provider, backed by a persistent per-harness auth volume (populated via native in-container login — never host token injection). Started on demand and stopped when idle.
- **Agent Workspace**: The isolated folder (`/agents/<agent-id>/`) mounted into a **Harness Instance** for an **Agent Profile**, containing its generated `AGENTS.md` and `.skills/` filtered by **Context Tier**.

## Context & Identity

- **Identity Layer**: The assembly layer that injects additive **Agent Instructions** (`AGENTS.md`, skills, and explicit tool-usage hints) into a **Sandbox** without modifying or overriding the underlying **Harness** system prompt.
- **Agent Instructions**: Additive behavioral and tool-routing instructions attached to an **Agent Profile**. Never a replacement for a harness's native system prompt.
- **Context Tier**: A budget profile (`compact`, `standard`, `full`) configured per **Agent Profile** or model that controls how much of the **Identity Layer** (skills, tool hints, schema detail) is injected — keeping local models lean while letting frontier models use richer context.

## Bridges & Tooling

- **ACP Bridge (In)**: The inbound Agent Client Protocol transport connecting Erneste's meta-harness server to a sandboxed **Harness** for session lifecycle, streaming output, and user prompts.
- **MCP Bridge (Out)**: The outbound Model Context Protocol channel connecting a sandboxed **Harness** back to Erneste's **MCP Gateway** through the **Permission Layer**.
- **Permission Layer**: Policy enforcement and audit middleware sitting between the **MCP Bridge** and the **MCP Gateway**. Evaluates every tool call against the active **Agent Profile**'s `allow` / `ask` / `deny` rules and pauses for inline user approval when `ask` is triggered.
- **MCP Gateway**: Erneste's central tool router that aggregates **Remote MCPs**, host-process **Plugins**, **MCP Connectors**, and provider-agnostic **Web Search**, exposing them both to sandboxed harnesses and to external agents via scoped Bearer tokens.
- **Tool Facade**: The minimal 3-tool MCP surface (`search_tools`, `execute`, `web_search`) exposed by default to keep tool definitions from bloating agent context.
- **Plugin**: A trusted MCP server running directly inside the Erneste host process (Bun/TS) for low-overhead, zero-container integrations.
- **MCP Connector**: A lightweight outbound proxy daemon running on a personal computer (e.g., macOS laptop) that tunnels locally running MCP servers to the Erneste **MCP Gateway** without requiring inbound firewall ports.
