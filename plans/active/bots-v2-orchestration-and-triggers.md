---
title: Bots v2 — Autonomous Subthread Orchestration & Event Triggers
status: approved
draft_completed: true
implementation_approved: true
created: 2026-12-13
---

# Bots v2: Autonomous Subthread Orchestration & Event Triggers

## Problem Statement
Bots v1 (`plans/active/bots-persistent-assistants.md`) established the data model, `Session | Tasks` UI, right-panel interactive subagent threads, and time-based scheduled tasks. However, two critical capabilities are missing for Bots to fulfill their product direction as **interactive, proactive task managers**:
1. **Autonomous subthread orchestration**: `/api/bots/:id/subagents` exists as REST/UI, but a Bot's LLM cannot yet spawn, inspect, message, or stop its own subthreads via MCP tools.
2. **Event-driven triggers**: `scheduled_tasks` only supports time-based schedules (`once` | `interval` | `cron`). External events — such as GitHub/Git webhooks (PR opened, issue created) or homelab alerts — cannot wake a Bot's main thread.

## Product Direction: Bot vs. Session vs. Project

To give Bots, Sessions, and Projects a sharp, non-overlapping role in Erneste (and to update `GLOSSARY.md`):

| Concept | Role | When to use |
| :--- | :--- | :--- |
| **Agent Profile + Session** | Stateless reusable config + independent conversation thread | Ad-hoc, independent threads with no shared overarching goal or where an external backend is the single source of truth (e.g., *Research agent*, *Productivity agent*). |
| **Project** | Passive container with a persistent workspace, extra context, and forked/overridden Agent Profiles | Grouping related Sessions and/or Project Bots around a shared repository, workspace, or initiative. |
| **Bot** | Active, long-lived orchestrator with a persistent main thread, proactive triggers, and interactive subthreads | Ongoing domains with an overarching goal, standard procedures, or proactive monitoring — acting as an interactive task manager (e.g., *Dashwise Bot*, *Knowledge Base*, *Self-healing Homelab*, *Omni*, *Homie*, *Content*). Can live inside a Project or stand alone. |

---

## Architecture & Design Decisions

### 1. Bot Meta-Tools (MCP)
Expose a Bot-scoped meta-tool set through the **MCP Gateway** whenever a session is a Bot's `mainSessionId`:
- `bot_list_subthreads` — List active and recent `bot_subagent_threads` for this Bot (id, title, status, summary, updatedAt).
- `bot_spawn_subthread` — Create a new subthread (`title`, `prompt`, optional `allowedTools` strictly intersected with the parent Bot's `allowedTools`), respecting `maxConcurrentSubagents`.
- `bot_message_subthread` — Send a follow-up instruction to an existing subthread (reusing its session, never spawning a duplicate worker).
- `bot_stop_subthread` — Stop a running subthread without stopping the Bot.
- `bot_manage_task` — Create, pause, resume, or complete a Bot-owned `scheduled_task` (preserving v1's no-privilege-escalation invariant).

**Behavioral contract**:
- When the user messages the Bot's main thread, the Bot decides autonomously whether to answer inline or dispatch/steer a subthread via meta-tools.
- Subthreads post concise summaries back to the Bot's main thread on completion or failure, linked to the child thread in the right panel.
- Subthreads themselves do **not** receive `bot_spawn_subthread` (no recursive subthread trees in v2).

### 2. Event & Webhook Triggers
Add a `bot_triggers` table and inbound webhook endpoint so external systems (GitHub/Gitea webhooks, homelab alertmanagers, custom HTTP hooks) can wake a Bot:

- **`bot_triggers` table** (`apps/server/src/db/schema.ts`):
  - `id` (text PK), `botId` (FK → `bots.id`), `name` (text)
  - `kind` (`webhook` | `git_hook`), `eventFilter` (text, nullable — e.g., `pull_request.opened`, `issues.opened`)
  - `secretHash` (text — per-trigger HMAC/Bearer verification secret, never stored plaintext)
  - `promptTemplate` (text — instructions prepended when formatting the event)
  - `enabled` (boolean, default true), `lastTriggeredAt` (text, nullable), `createdAt`, `updatedAt`
- **Inbound endpoint**: `POST /api/hooks/bots/:triggerId`
  - Verifies signature/token (`X-Hub-Signature-256` or `Authorization: Bearer <secret>`).
  - Wraps the raw external payload in explicit **untrusted-event framing** (e.g., `<external-event source="webhook" trigger="..." trust="untrusted">...</external-event>`) before injecting it as a message into the Bot's `mainSessionId`.
  - Records an audit/run entry so the user can inspect trigger history and delivery status.

### 3. Tool Access & Security Boundaries
- **Full-tool main thread + Permission Layer**: The Bot's main thread retains access to the Bot's `allowedTools` alongside its meta-tools.
- **Hard security boundary**: Every tool call — whether from the main thread or a subthread — passes through Erneste's **Permission Layer** (`allow` / `ask` / `deny`, fail-closed on timeout).
- **Strict subagent tool subsetting**: `bot_spawn_subthread` always enforces `intersectAllowedTools(parentTools, requestedTools)`.

---

## Non-Goals (v2)
- `bot + app` custom UI surfaces — deferred to a separate future spec.
- Recursive subthread spawning.
- External outbound notification channels.

---

## Testing Decisions
- **Unit tests**:
  - Bot meta-tool scoping (only exposed to `mainSessionId`, never to subthreads or plain Agent Sessions).
  - `bot_spawn_subthread` tool intersection and `maxConcurrentSubagents` enforcement.
  - Webhook HMAC/Bearer verification, `eventFilter` matching, and untrusted-event framing.
- **Integration tests**:
  - End-to-end flow: inbound webhook → untrusted-framed message in Bot's `mainSessionId` → Bot invokes `bot_spawn_subthread` → subthread runs with restricted tools → `ask` gate blocks sensitive tool call and surfaces `Needs you` approval → summary posted back to main thread.

---

## Vertical Implementation Slices
1. **Slice 1 — Glossary & Domain Direction Update**
2. **Slice 2 — Bot Meta-Tools in MCP Gateway**
3. **Slice 3 — Event & Webhook Triggers (`bot_triggers`)**
4. **Slice 4 — Web UI: Triggers Management & Event Feed**

## Acceptance Criteria
- [x] `GLOSSARY.md` clearly distinguishes `Agent Profile` / `Session`, `Project`, and `Bot` with concrete guidance.
- [x] Messaging a Bot's main thread allows the Bot to autonomously spawn, list, message, and stop subthreads via MCP meta-tools, while subthreads cannot spawn further subthreads or exceed the Bot's `allowedTools`.
- [x] An inbound webhook to `/api/hooks/bots/:triggerId` with a valid signature injects an untrusted-framed event into the Bot's main thread; invalid signatures are rejected with `401`.
- [x] A triggered PR/issue flow can spawn a restricted subthread and fail closed on `ask`-gated actions until approved by the user.
- [x] Users can create, copy the secret for, pause, and delete Bot triggers in the Web UI.
