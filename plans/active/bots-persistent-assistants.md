---
title: Bots — Persistent Assistants
status: approved
draft_completed: true
implementation_approved: true
issues: [18]
created: 2026-12-11
---

# Bots: Persistent Assistants

## Problem Statement
Regular **Sessions** are ephemeral, user-initiated conversations tied to an **Agent Profile**. Users need long-lived personal assistants (**Bots**) — in the vein of Claude Duet, ChatGPT Dot, Grok Bot, or Muse — that maintain persistent identity and ongoing conversation, delegate background work to interactive subagent threads without blocking the main chat, manage their own scheduled tasks, and proactively notify the user when something needs attention.

## Goal
Build **Bots** as first-class persistent assistants in Erneste:
1. A Bot has its own instructions, allowed tools, persistent identity, and ongoing main conversation; it can live inside a **Project** (inheriting that Project's workspace and boundaries) or stand alone.
2. The Bot screen uses a two-tab top bar: **`Session | Tasks`**.
   - **Session**: Main conversation + a right-side panel listing concurrent, interactive child/subagent threads that can be opened, steered directly, and stopped independently without stopping the Bot.
   - **Tasks**: Groups work into **Needs you**, **Upcoming**, **In progress**, and **Done**, with lightweight **goal labels** (e.g., `Dashwise RC`), actionable blockers (`Approve once`, `Answer`, `Reconnect`), delivery rules (`Always notify`, `Only on change`, `Only when you need me`), and **Run test now**.
3. Bots can create, edit, pause, and remove their own scheduled tasks (built on the shared `#15` task/run model) without escalating tool permissions.
4. Bot notifications surface via unread badges, toasts, optional browser Web Notifications, and a dedicated **Notifications** tab triggered under the **Search** button in the sidebar.

---

## Domain & Architecture

### Data Model (`apps/server/src/db/schema.ts` & `packages/shared`)
1. **`bots` table**:
   - `id` (text PK), `name` (text), `description` (text), `hatColor` / `hatGlyph` (text)
   - `projectId` (text, nullable FK → `projects.id` — null for standalone Bot)
   - `agentProfileId` (text, nullable FK → `agent_profiles.id` — optional base profile)
   - `defaultHarness`, `defaultModel`, `contextTier`, `instructions` (text)
   - `mainSessionId` (text, FK → `chat_sessions.id` — the Bot's ongoing conversation)
   - `maxConcurrentSubagents` (integer, default 4)
   - `pinned` (boolean, default false), `createdAt`, `updatedAt`
2. **`bot_subagent_threads` table**:
   - `id` (text PK), `botId` (FK → `bots.id`), `sessionId` (FK → `chat_sessions.id`)
   - `title` (text), `status` (`running` | `waiting` | `completed` | `stopped` | `failed`)
   - `allowedToolsJson` (text — strict subset of parent Bot's allowed tools; never broader)
   - `summary` (text, nullable — short result posted back to main conversation)
   - `createdAt`, `updatedAt`
3. **`notifications` table**:
   - `id` (text PK), `userId` (FK → `user.id`), `botId` (nullable FK → `bots.id`), `taskId` (nullable FK → `scheduled_tasks.id`), `runId` (nullable)
   - `kind` (`info` | `change` | `needs_you` | `error`), `title` (text), `body` (text)
   - `actionType` (nullable: `approve_once` | `answer` | `reconnect`), `readAt` (text, nullable), `createdAt`
4. **Shared Task/Run Model**:
   - Uses `scheduled_tasks` and `task_runs` from Plan 4 (`plans/active/scheduled-tasks.md`) with `goalLabel` (text, nullable) and `deliveryRule` (`always` | `on_change` | `only_needs_you`).

### Security & Permission Invariants
- **No Privilege Escalation**: Managing its own scheduled tasks never grants a Bot extra tools.
- **Subagent Scoping**: A subagent thread receives only the minimal context passed by the parent Bot and an effective permission policy that is a strict subset of the parent Bot's allowed tools.
- **Workspace Boundary**: A Project Bot operates strictly within its Project's persistent workspace; a standalone Bot uses its own isolated persistent workspace. Neither can access other Projects.

### API Surface (`apps/server`)
- **Bots CRUD**: `GET/POST /api/bots`, `GET/PATCH/DELETE /api/bots/:id`
- **Subagent Threads**:
  - `GET /api/bots/:id/subagents`
  - `POST /api/bots/:id/subagents` (spawn child thread, respecting `maxConcurrentSubagents`)
  - `POST /api/bots/:id/subagents/:subagentId/messages` (steer existing child thread directly — does not spawn a new worker)
  - `POST /api/bots/:id/subagents/:subagentId/stop` (stop child without stopping the Bot)
- **Bot Tasks**:
  - `GET /api/bots/:id/tasks` (grouped by `needs_you`, `upcoming`, `in_progress`, `done`, filterable by `goalLabel`)
  - `POST /api/bots/:id/tasks/:taskId/test-run` (**Run test now**: dry-run preview without sending notifications or performing external writes)
  - `POST /api/bots/:id/tasks/:taskId/resolve` (handle `Approve once`, `Answer`, or `Reconnect` and resume the blocked run where supported)
- **Notifications**:
  - `GET /api/notifications`, `POST /api/notifications/:id/read`, `POST /api/notifications/read-all`
  - SSE events on `/api/events` for live unread counts, toast alerts, and optional browser Web Notifications.

### Web UI (`apps/web`)
- **Sidebar**:
  - Add **Notifications** trigger directly under the **Search** button (with unread badge count) opening the Notifications tab/view.
  - Surface standalone Bots and Project Bots cleanly in navigation.
- **Bot Screen (`Session | Tasks`)**:
  - **Session tab**: Main chat stream + collapsible right panel showing active and recent subagent threads. Clicking a child thread opens it in the right panel so the user can read and steer it directly while keeping the main chat usable. Parent messages show short summaries with clickable links to the child thread.
  - **Tasks tab**: Four sections — **Needs you** (explaining exact blocker + `Approve once` / `Answer` / `Reconnect` buttons), **Upcoming**, **In progress**, and **Done** — with goal-label chips, single-card recurring tasks with expandable run history (distinguishing success / failed / cancelled / silent checks), delivery rule selector, and **Run test now**.

---

## Requirements

### Functional Requirements
1. Bots persist identity, instructions, allowed tools, and an ongoing main conversation (standalone or inside a Project).
2. `Session | Tasks` top tab bar with interactive, steerable, independently stoppable concurrent child threads in the right panel.
3. Tasks grouped into `Needs you`, `Upcoming`, `In progress`, and `Done`, with goal labels and actionable blocker controls that resume runs where supported.
4. Recurring tasks render as one card with run history (returning to `Upcoming` between checks, moving to `Done` when stopped/completed, distinguishing failed/cancelled runs).
5. Delivery rules (`Always notify`, `Only on change`, `Only when you need me`) control notifications while silent checks still log to run history.
6. `Run test now` previews output without sending notifications or executing external writes.
7. Notifications surface via sidebar unread badge, dedicated Notifications tab (triggered under Search), toasts, and optional browser Web Notifications.

### Non-Goals (v1)
- Editable Bot memory UI (deferred to v2; no extra top-level Bot tab in v1).
- Project-level cross-Bot roll-up dashboard (deferred to v2).
- Full goal-management product beyond lightweight goal labels.
- External notification channels (email, push, webhooks — deferred to v2).

---

## Implementation & Testing Decisions
- **Depends on**: Plan 1 (`projects-workspaces-library.md`) for workspace isolation and Plan 4 (`scheduled-tasks.md`) for the shared task/run engine.
- **Testing**:
  - Unit tests for subagent permission subsetting, concurrency cap enforcement, delivery-rule evaluation, and `Run test now` dry-run guard.
  - Integration tests for Bot CRUD, subagent steering/stopping, blocker resolution (`Approve once` / `Answer` / `Reconnect`), and Notifications API/SSE.

---

## Vertical Implementation Slices

1. **Slice 1 — Bots Schema, Workspace Binding & CRUD API**
   - Add `bots`, `bot_subagent_threads`, and `notifications` tables + Bot CRUD routes.
   - Bind Bot main session to Project or standalone persistent workspace.
2. **Slice 2 — Interactive Subagent Threads & Steering**
   - Implement subagent spawn (with strict permission subsetting and concurrency cap), direct steering on the same thread, independent stop, and parent summary linking.
3. **Slice 3 — Bot Tasks View, Actionable Blockers & Run Test Now**
   - Wire Bot-owned task management (create/edit/pause/remove), `Needs you` blocker resolution, delivery rules, and dry-run `Run test now`.
4. **Slice 4 — Web UI: Bot Screen (`Session | Tasks`) & Notifications Tab**
   - Build the Bot `Session | Tasks` screen, right-panel subagent thread viewer/steerer, Tasks board, and the sidebar **Notifications** tab under Search.

---

## Acceptance Criteria
- [x] A Bot watches a target (e.g., a T3 Code thread), delegates a read-only check to a child thread, stays quiet on `Only on change` when nothing changes (while logging the silent check in history), and notifies once when it finishes.
- [x] User opens the child thread in the right panel and chats directly with it to steer the same thread (not spawning a new worker), and can stop a child without stopping the Bot.
- [x] The Bot can stop its own watch and move the task to `Done`.
- [x] A blocked task appears in `Needs you` with the exact blocker and working `Approve once` / `Answer` / `Reconnect` actions.
- [x] `Run test now` previews the result without sending notifications or performing external writes.
- [x] Notifications appear in the sidebar Notifications tab (under Search) with unread badge, toast, and optional browser notification.

---

## Progress
- [x] Slice 1: Bots Schema, Workspace Binding & CRUD API
- [x] Slice 2: Interactive Subagent Threads & Steering
- [x] Slice 3: Bot Tasks View, Actionable Blockers & Run Test Now
- [x] Slice 4: Web UI (Bot Screen & Notifications Tab)
