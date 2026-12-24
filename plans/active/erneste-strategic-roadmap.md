---
title: Erneste Strategic Roadmap — Modular AI Desktop Workspace
status: draft
draft_completed: true
implementation_approved: false
issues: [46, 79, 81]
created: 2026-12-23
---

# Erneste Strategic Roadmap — Modular AI Desktop Workspace

## Problem Statement
Erneste has a working multi-harness ACP + MCP core, Docker-sandboxed harness instances, a Permission Layer, and an initial right-hand side panel (workspace file viewer, Markdown renderer, version history). However, to replace standalone single-vendor desktop/web apps (Claude Desktop, ChatGPT Desktop, Gemini) for everyday work without sacrificing provider/harness modularity, Erneste needs first-class integrated surfaces: a server-side browser, direct MCP resource integrations with structured draft approvals, generative UI & personal Views, an embedded office suite, and dedicated execution terminals/sandboxes.

## Goal
Coordinate the next wave of Erneste capabilities under a single coherent architecture where each major feature can be implemented and shipped independently as its own plan:

1. **Built-in Server Browser** — [`plans/active/builtin-server-browser.md`](./builtin-server-browser.md) (`#81`)
2. **Direct Integrations, Draft Proposals & View Templates** — [`plans/active/direct-integrations-and-draft-proposals.md`](./direct-integrations-and-draft-proposals.md)
3. **Generative UI & Personal Views** — [`plans/active/generative-ui-and-views.md`](./generative-ui-and-views.md)
4. **Embedded Office Suite (Docs, Sheets, Slides)** — [`plans/active/embedded-office-suite.md`](./embedded-office-suite.md)
5. **Integrated Terminals & Execution Sandboxes** — [`plans/active/integrated-terminals-and-sandboxes.md`](./integrated-terminals-and-sandboxes.md) (`#79`)

---

## Locked Architectural Decisions

1. **Harness Containers Stay Unmounted; Execution Sandboxes Are Separate**
   - Harness containers (`claude`, `pi`, `opencode`, `antigravity`, `codex`) remain unmounted (read-only Identity Layer + persistent auth volume) and use `workspace_file` MCP for file operations and version history.
   - Coding/terminal workloads run in a **separate execution sandbox** (Docker container or bare-metal host backend, Open Terminal-style) that mounts/binds the session or Project workspace and syncs file diffs/history back to Erneste.
2. **Right Side Panel as Unified Multi-Surface Host**
   - The right-hand side panel hosts tabbed, mutually clean surfaces: **Workspace Files & Version History**, **Embedded Office Suite**, **Built-in Browser**, **Read-Only External Resource Viewer ("Related Files")**, **Draft Proposals**, **Views / Artifacts**, and **Bot Subthreads**.
3. **Unified Resource Binding Model for External MCP Services**
   - Inside a tool server's **Direct Integrations** config, each resource type maps:
     - Read/search tools → `@` mentions in chat input + **Related Files** cards below messages + right-panel read-only viewer.
     - Mutating tools → intercepted as **Draft Proposals** (structured UI approval in the right sidebar, never raw JSON or side-by-side diffs).
     - Optional agent-generated **GenUI View Template** keyed by `(connector, type, ID)` with permission-safe Markdown/key-value fallback.
4. **Remote Server-Side Browser Only**
   - The built-in browser targets a **server-side Chromium worker with streaming support** (CDP screencast + optional noVNC, persistent profiles, tab ownership/handoff). Local browser extension bridging is out of scope (users can already use existing external browser extensions for that).
5. **Modular Web-Native Office Toolkits**
   - Docs, Sheets, and Slides are built on modifiable web-native toolkits (e.g., TipTap/BlockNote for Docs, Univer/Luckysheet for Sheets, Reveal/Slidev/Univer for Slides) so agents edit structured text/JSON **in place** with clean version history and selective per-agent permissions.
6. **Strict Permission & Security Boundaries**
   - Skills explain how to work (Code Mode, GenUI, Views, Office) and **never** grant tool permissions.
   - All tool calls, View refreshes, browser actions, and terminal commands remain governed by Erneste's fail-closed Permission Layer and named Tool Policies ([`agent-tool-ux-makeover.md`](./agent-tool-ux-makeover.md)).

---

## Shared Foundations & Dependencies

| Feature Plan | Depends On | Independent? |
| :--- | :--- | :--- |
| **Built-in Server Browser** (`#81`) | Right-panel tab host, Permission Layer | Yes — fully independent |
| **Direct Integrations & Draft Proposals** | [`agent-tool-ux-makeover.md`](./agent-tool-ux-makeover.md) (`ToolAnnotations`), Right-panel tab host | Yes — ships with Markdown/structured fallback before GenUI templates |
| **Generative UI & Views** | Code Mode (`execute` sandbox scripting) for Views; Right-panel host | Yes — In-Chat Visuals & Views can ship independently |
| **Embedded Office Suite** | [`workspace-file-tools-and-history.md`](./workspace-file-tools-and-history.md) (`workspace_file_versions`), Right-panel host | Yes — Docs, Sheets, Slides can ship incrementally |
| **Integrated Terminals & Sandboxes** (`#79`) | `WorkspaceManager`, Permission Layer | Yes — separate from harness containers |

---

## Recommended Delivery Sequence

1. **Wave 1 (Foundations + High-Leverage Everyday Utility)**
   - Complete [`agent-tool-ux-makeover.md`](./agent-tool-ux-makeover.md) (Tool Policies + `ToolAnnotations`) and `#46` (default agents).
   - Ship **Built-in Server Browser** (`#81`) and **Direct Integrations + Draft Proposals** (v1 with Markdown/structured cards).
2. **Wave 2 (Generative UI & Rich Documents)**
   - Ship **Generative UI & Views** (OpenUI Lang pilot for in-chat visuals, Code Mode Views + Publishing, and plug GenUI View Templates into Direct Integrations).
   - Ship **Embedded Office Suite** (Docs first, then Sheets & Slides).
3. **Wave 3 (Execution & Coding Workspaces)**
   - Ship **Integrated Terminals & Sandboxes** (`#79`: `SandboxProvider`, Docker + bare-metal execution sandboxes, workspace binding & diff sync).

---

## Progress
- [ ] Wave 1: Foundations, Built-in Server Browser, Direct Integrations & Draft Proposals
- [ ] Wave 2: Generative UI & Views, Embedded Office Suite
- [ ] Wave 3: Integrated Terminals & Execution Sandboxes
