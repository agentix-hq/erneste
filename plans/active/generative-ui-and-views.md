---
title: Generative UI, Personal Views & Snapshot Publishing
status: draft
draft_completed: true
implementation_approved: false
issues: []
created: 2026-12-23
---

# Generative UI, Personal Views & Snapshot Publishing

## Problem Statement
Chat text and static Markdown tables are often the wrong interface for structured data, recurring personal dashboards, or shareable reports. At the same time, treating "generative UI" as one catch-all feature leads to security risks (arbitrary JS in chat), broken permissions, and flaky model-regenerated layouts.

## Goal
Implement Erneste's generative UI architecture as three cleanly separated mechanisms (alongside View Templates in [`direct-integrations-and-draft-proposals.md`](./direct-integrations-and-draft-proposals.md)):
1. **One-Off In-Chat Visualizations**: Declarative **OpenUI Lang** (piloted against typed JSON/tool calls) triggered via `$generate-ui` and `show_visual`, rendered with Erneste's own React components, persisted per message with Markdown fallback and zero generated JS in chat.
2. **Views (Personal Mini-Apps)**: Agent-built mini-apps backed by static, versioned server-side **Code Mode** JS queries over MCP, allowed component layouts, typed inputs, timestamped caches, and per-View/per-Tool permissions via a shared `views` tool.
3. **Publishing Views**: Explicit frozen snapshots with independent **Share Latest** and **Share specific versions** links, allowing visitors local sort/filter without triggering queries or accessing credentials.

---

## Domain & Architecture

### 1. One-Off In-Chat Visualizations (`show_visual`)
- **Skill & Trigger**: `$generate-ui` skill documents available components, when to call `show_visual`, and Markdown fallback rules (skills never grant tool permissions).
- **Declarative Renderer (`apps/web`)**: Validates declarative OpenUI Lang (or typed JSON) and renders using Erneste's own React component library styled with `DESIGN.md` tokens. No generated JS execution in chat.
  - **v1 Component Primitives**: Layout (`Stack`, `Grid`, `Card`), Data (`Table`, `KeyValue`, `Metric`/`Stat`), Charts (`Bar`, `Line`, `Pie`/`Donut`), and Content (`Markdown`, `Badge`, `Callout`, `Link`).
- **Persistence & Streaming**: Persisted on the chat message so reloads never re-query the model; streams preview incrementally when the harness streams tool arguments.
- **Pilot Benchmark**: Compare OpenUI Lang vs. typed JSON/tool call on the same research response (input/output tokens, time to first render, render errors, retries, fallback quality).

### 2. Views (Server-Side Code Mode Mini-Apps)
- **Placement**: Inline in chat, expanded in the right-hand side panel, or permanently in **Library → Views**.
- **Code Mode Isolation Runtime**: Runs in a **locked-down V8/Bun worker isolate** (strict CPU/memory/timeout limits; zero direct filesystem, shell, or raw network access—distinct from coding Execution Sandboxes). Its only capability is an injected `mcp.call(toolName, args)` bridge routed through Erneste's MCP Gateway (which can call external MCP tools as well as `workspace_file`, all governed by the Permission Layer).
- **Anatomy of a View**:
  1. Static, versioned server-side **Code Mode** JS query calling prepared MCP read tools (not rewritten by the model on every call; tool names statically identifiable).
  2. Layout composed from allowed UI components.
  3. Typed inputs + timestamped cache keyed to exact input combinations (never showing stale data for a different input under a new heading).
- **Permissions**: Inherits creator agent's tool permissions by default, with per-View / per-Tool overrides (`Inherit` / `Allow` / `Ask` / `Block`) bounded by workspace rules. View overrides never grant the agent new general permissions. Automatic refreshes are read-only in v1 and never bypass `Ask`.
- **Shared `views` Tool**: Single shared MCP tool (`Create` / `List` / `Read` / `Update` / `Delete` + `Refresh`). `Read` returns cached data + timestamp without executing underlying tools; `Refresh` runs under the View's permission rules.
- **Scheduling**: Private Views support refresh intervals, timezone, recurring quiet hours, and exception days; after a pause, one catch-up run executes and reports real execution/errors.

### 3. Publishing Views (Frozen Snapshots)
- **Workflow**: Edit privately → preview exact visitor view → explicitly publish. Publishing freezes both presentation and data; private refreshes never mutate published snapshots.
- **Sharing Controls**: Independent toggles for **Share Latest** and **Share specific versions**. No public directory.
- **Visitor Security**: Local sort/filter on published data only; zero query execution, zero MCP calls, zero credential exposure, separate rate/access limit, and revocation stops server access immediately.

---

## Requirements

### Functional Requirements
1. In-chat visualizations render declaratively via Erneste's React components with Markdown fallback and zero client-side generated JS.
2. Views execute static Code Mode queries strictly server-side with per-View/per-Tool permission enforcement.
3. Query-input cache keys prevent cross-input stale data leakage.
4. Published Views are immutable frozen snapshots with independent Latest vs. specific-version link toggles.

### Non-Goals
- Arbitrary untrusted JavaScript execution in chat messages.
- Automatic public exposure of local LAN instances or a public View directory.
- Homelab outage/monitoring dashboards (those belong in Dashwise).

---

## Vertical Implementation Slices

1. **Slice 1 — One-Off In-Chat Visualizations & OpenUI Lang Pilot**
   - `show_visual` tool, `$generate-ui` skill, declarative React renderer, message persistence, and OpenUI vs. typed-JSON benchmark.
2. **Slice 2 — Server-Side Code Mode Runner & `views` Tool**
   - Isolated server-side JS query runner over MCP, static tool-name extraction, per-View permission overrides, input-keyed cache, and shared `views` MCP tool.
3. **Slice 3 — Views UI, Library Integration & Schedules**
   - Inline, right-panel, and **Library → Views** surfaces, pure display filters vs. input-keyed refresh, and quiet-hours/catch-up scheduler.
4. **Slice 4 — Frozen Snapshot Publishing**
   - Preview exact visitor view, publish frozen snapshots, **Share Latest** / **Share specific versions** toggles, rate-limited public viewer with local sort/filter.

---

## Testing Decisions & Acceptance Criteria
- **Unit tests**: Permission inheritance & override precedence (`Inherit`/`Allow`/`Ask`/`Block`), input-keyed cache isolation, static tool-name extraction, quiet-hours single catch-up logic.
- **Integration tests**: `views.Read` does not invoke underlying MCP tools; `views.Refresh` respects `Ask`/`Block`; revoking access blocks stale-cache bypass; published snapshot stays frozen across private refreshes.
- **UI verification**: In-chat visuals survive reload; Views render cleanly in chat, right panel, and Library; published preview matches visitor view.

---

## Progress
- [ ] Slice 1: One-Off In-Chat Visualizations & OpenUI Lang Pilot
- [ ] Slice 2: Server-Side Code Mode Runner & `views` Tool
- [ ] Slice 3: Views UI, Library Integration & Schedules
- [ ] Slice 4: Frozen Snapshot Publishing
