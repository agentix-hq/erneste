# Erneste Glossary

Canonical domain terminology for **Erneste**. Use these terms consistently across specs, code, UI copy, and discussions.

## Core Entities

- **Agent Profile**: A configured agent definition (name, Hat icon + custom center glyph, additive **Agent Instructions**, default **Harness Adapter** & model, **Context Tier**, and **Permission Layer** tool policy). *(Replaces earlier informal term "agent prototype".)*
- **Session**: A single conversation/execution thread bound to an **Agent Profile**, with persisted message history, streaming tool-call events, approval records, and an associated **Harness Instance** lifecycle.
- **Project**: A passive container with a persistent workspace, extra context, and forked or overridden **Agent Profiles** for grouping related **Sessions** and/or **Bots** around a shared repository, workspace, or initiative.
- **Bot**: An active, long-lived orchestrator with a persistent main thread, proactive triggers (scheduled tasks and inbound event/webhook triggers), and interactive child subthreads. Acts as an interactive task manager for ongoing domains with an overarching goal, standard procedures, or proactive monitoring; can live inside a **Project** or stand alone.
- **Subthread**: An interactive child execution thread spawned by a **Bot** (or directly by the user) to work on a bounded task in parallel. Subthreads inherit a strict subset of the parent **Bot**'s allowed tools, post concise summaries back to the **Bot**'s main thread, and cannot spawn further subthreads.
- **Bot Trigger**: An event-driven inbound hook (such as a webhook or Git hook) bound to a **Bot** that verifies an external caller's signature or bearer secret, wraps the incoming payload in explicit untrusted-event framing, and injects it into the **Bot**'s main thread.

### Agent Profile + Session vs. Project vs. Bot

| Concept | Role | When to use |
| :--- | :--- | :--- |
| **Agent Profile + Session** | Stateless reusable config + independent conversation thread | Ad-hoc, independent threads with no shared overarching goal or where an external backend is the single source of truth (e.g., *Research agent*, *Productivity agent*). |
| **Project** | Passive container with a persistent workspace, extra context, and forked/overridden Agent Profiles | Grouping related Sessions and/or Project Bots around a shared repository, workspace, or initiative. |
| **Bot** | Active, long-lived orchestrator with a persistent main thread, proactive triggers, and interactive subthreads | Ongoing domains with an overarching goal, standard procedures, or proactive monitoring — acting as an interactive task manager (e.g., *Dashwise Bot*, *Knowledge Base*, *Self-healing Homelab*, *Omni*, *Homie*, *Content*). Can live inside a Project or stand alone. |
- **Handoff**: Switching a **Session** to a different **Harness Instance (Sandbox)** mid-thread. Erneste compacts the conversation context from the origin harness/sandbox into a structured summary (sized to the target **Context Tier**) and injects it into the new harness/sandbox so the thread continues seamlessly.
- **Harness**: An external or embedded AI agent runtime (e.g., OpenCode, Antigravity, Codex, `fx`) that runs the model loop. Treated as a zero-trust black box.
- **Harness Adapter**: A pluggable driver that connects Erneste to a specific **Harness**. Uses the **ACP Bridge** by default, or an embedded/direct transport where appropriate (e.g., `fx`).
- **Harness Instance (Sandbox)**: An on-demand, egress-restricted Docker container (attached to a `docker network --internal` + Erneste allowlist proxy) dedicated to a specific **Harness** / upstream provider, backed by a persistent per-harness auth volume (populated via native in-container login — never host token injection). Started on demand and stopped when idle.
- **Provider Proxy Profile**: A per-**Harness Instance (Sandbox)** allowlist and revocable scoped credential that exposes selected **Direct API** providers (and optional model subsets) through Erneste's internal model proxy so the sandbox never sees raw upstream provider API keys.
- **Agent Workspace**: The isolated folder (`/agents/<agent-id>/`) mounted into a **Harness Instance** for an **Agent Profile**, containing its generated `AGENTS.md` and `.skills/` filtered by **Context Tier**.

## Context & Identity

- **Identity Layer**: The assembly layer that injects additive **Agent Instructions** (`AGENTS.md`, skills, and explicit tool-usage hints) into a **Sandbox** without modifying or overriding the underlying **Harness** system prompt.
- **Agent Instructions**: Additive behavioral and tool-routing instructions attached to an **Agent Profile**. Never a replacement for a harness's native system prompt.
- **Context Tier**: A budget profile (`compact`, `standard`, `full`) configured per **Agent Profile** or model that controls how much of the **Identity Layer** (skills, tool hints, schema detail) is injected — keeping local models lean while letting frontier models use richer context.

## Bridges & Tooling

- **ACP Bridge (In)**: The inbound Agent Client Protocol transport connecting Erneste's meta-harness server to a sandboxed **Harness** for session lifecycle, streaming output, and user prompts.
- **MCP Bridge (Out)**: The outbound Model Context Protocol channel connecting a sandboxed **Harness** back to Erneste's **MCP Gateway** through the **Permission Layer**.
- **Permission Layer**: Policy enforcement and audit middleware sitting between the **MCP Bridge** and the **MCP Gateway**. Evaluates every tool call against the active **Tool Policy**'s `allow` / `ask` / `deny` rules and pauses for inline user approval when `ask` is triggered.
- **Tool Policy**: A named, per-**Agent Profile** permission preset (with optional custom icon, `fallbackAction`, per-tool overrides, and optional fork inheritance from another Tool Policy on the same agent). Only one Tool Policy is active per user message, switchable per **Session** from the composer.
- **MCP Gateway**: Erneste's central tool router that aggregates **Remote MCPs**, host-process **Plugins**, **MCP Connectors**, and provider-agnostic **Web Search**, exposing them both to sandboxed harnesses and to external agents via scoped Bearer tokens.
- **Tool Facade**: The minimal 3-tool MCP surface (`search_tools`, `execute`, `web_search`) exposed by default to keep tool definitions from bloating agent context.
- **Plugin**: A trusted MCP server running directly inside the Erneste host process (Bun/TS) for low-overhead, zero-container integrations.
- **MCP Connector**: A lightweight outbound proxy daemon running on a personal computer (e.g., macOS laptop) that tunnels locally running MCP servers to the Erneste **MCP Gateway** without requiring inbound firewall ports.
- **Erneste Bridge**: A manually launched companion app/daemon on a personal machine (e.g., native macOS menu-bar app) that connects outbound to Erneste over WebSocket to execute allowlisted **Plugin** commands remotely, enforcing its own local per-plugin command grants.
- **Skill-Only Tool**: A tool or **Plugin** configured in an **Agent Profile**'s permissions to remain hidden from default context and unavailable to autonomous agent turns, activated only when the user manually invokes a skill that declares it.
- **Static Pipeline**: A fast-path, multi-step voice command handler exposed by a **Plugin** that matches spoken patterns and extracts slots, runs plugin-owned resolution logic (such as fuzzy entity lookup), invokes tools through the **MCP Gateway** and **Permission Layer**, and returns a concise spoken reply without starting a full **Harness** turn.

## Built-in Browser

- **Browser Worker**: A dedicated, server-side browser runtime isolated from **Harness Instance (Sandbox)** containers that executes page navigation, perception, interaction, and live streaming on behalf of **Sessions** and **Bots**.
- **Browser Profile**: A user-owned, named persistent browser state (cookies, local storage, logins) that can be bound to a **Bot**, **Project**, or **Session**; ad-hoc **Sessions** without a bound profile run ephemerally. Not shared across users.
- **Browser Tab**: A single isolated page tracked within a **Session** or **Bot**, carrying an ownership state (`agent`, `user`, or `unclaimed`), an optional **Browser Profile**, and ephemeral accessibility locators invalidated on navigation, new snapshot, or control transfer.
- **Browser Control Transfer**: Temporarily transferring interactive control of a **Browser Tab** between the agent and the user (**Take Over** / **Hand Back**)—for example, to complete logins, 2FA, or CAPTCHAs. Distinct from **Handoff**, which switches a **Session** to a different **Harness Instance (Sandbox)** mid-thread.
