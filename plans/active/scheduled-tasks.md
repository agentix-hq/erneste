---
title: Scheduled Tasks
status: approved
draft_completed: true
implementation_approved: true
issues: [15]
created: 2026-12-11
---

# Scheduled Tasks

## Problem Statement
Erneste currently has no built-in scheduler to wake a **Bot** or **Agent Profile** on a one-time or recurring schedule. Without a shared task/run engine, Bots cannot run periodic checks, users cannot inspect run history or missed runs after downtime, and recurring work cannot be isolated from a Bot's main conversation.

## Goal
Build a unified **Scheduled Tasks** engine that wakes either a **Bot** or an **Agent Profile** on time-based schedules:
1. Support one-time and recurring (cron / interval) schedules with explicit time zones, instructions, delivery rules, and full run history.
2. Default to **fresh sessions** per run, with an option for a **dedicated reused session** (separate from the Bot's main chat) that compacts after every run when the harness supports compaction — never claiming compaction occurred if unsupported.
3. Enforce the decided **downtime policy**: if an enabled task misses one or more runs while Erneste is offline, run it **once** on startup/recovery, record `missedCount`, and resume the normal schedule (no backlog replay).
4. Expose scheduled tasks both inside each Bot's `Tasks` tab and in a global Scheduled Tasks management view.

---

## Domain & Architecture

### Data Model (`apps/server/src/db/schema.ts` & `packages/shared`)
1. **`scheduled_tasks` table**:
   - `id` (text PK), `title` (text)
   - `targetType` (`bot` | `agent`), `targetId` (text — FK to `bots.id` or `agent_profiles.id`)
   - `projectId` (text, nullable — inherited if target is a Project Bot)
   - `scheduleKind` (`once` | `interval` | `cron`), `scheduleExpr` (text — ISO timestamp, ms interval, or 5-field cron), `timezone` (text — IANA timezone, e.g., `Europe/Berlin`)
   - `instructions` (text), `goalLabel` (text, nullable)
   - `sessionMode` (`fresh` | `reused`, default `fresh`), `reusedSessionId` (text, nullable FK → `chat_sessions.id`)
   - `deliveryRule` (`always` | `on_change` | `only_needs_you`, default `on_change`)
   - `enabled` (boolean, default true), `state` (`upcoming` | `in_progress` | `needs_you` | `done` | `paused`)
   - `nextRunAt` (text, nullable), `lastRunAt` (text, nullable), `lastOutputHash` (text, nullable — for `on_change` comparison)
   - `createdBy` (`user` | `bot`), `createdAt`, `updatedAt`
2. **`task_runs` table**:
   - `id` (text PK), `taskId` (FK → `scheduled_tasks.id`), `sessionId` (nullable FK → `chat_sessions.id`)
   - `status` (`running` | `succeeded` | `failed` | `cancelled` | `needs_you` | `dry_run`)
   - `missedCount` (integer, default 0 — number of occurrences missed during downtime before this recovery run)
   - `notified` (boolean, default false), `compacted` (`yes` | `unsupported` | `skipped` | `failed`, default `skipped`)
   - `outputSummary` (text, nullable), `errorMessage` (text, nullable)
   - `startedAt` (text), `finishedAt` (text, nullable)

### Scheduler Runtime (`apps/server/src/scheduler.ts`)
- **Tick Loop**: Lightweight in-process scheduler in `apps/server` polling due `scheduled_tasks` (`enabled = true AND nextRunAt <= now`).
- **Downtime Recovery**:
  - On server boot, compute how many scheduled occurrences fell between `nextRunAt` and `now` for each enabled task.
  - If `missed >= 1`: execute **exactly one** recovery run with `missedCount = missed`, then advance `nextRunAt` to the next future occurrence after `now`. Never replay a backlog of missed runs.
- **Session Execution & Compaction**:
  - `fresh`: Create a new isolated session for the run.
  - `reused`: Reuse `reusedSessionId` (never the Bot's `mainSessionId`). After the run finishes, check if the active harness adapter supports compaction (`compactSession`); if yes, compact and record `compacted = 'yes'`; if not, record `compacted = 'unsupported'` and surface that honestly in run history.
- **Recurring Card Semantics**:
  - After a recurring run completes, keep the task as one card, append to `task_runs`, and return `state` to `upcoming` (unless the task is one-time or explicitly stopped/completed, which moves it to `done`).

### API Surface (`apps/server`)
- `GET /api/scheduled-tasks` (filterable by `targetType`, `targetId`, `state`, `goalLabel`)
- `POST /api/scheduled-tasks` (create task; validates timezone & schedule expression)
- `PATCH /api/scheduled-tasks/:id` (edit schedule, instructions, delivery rule, pause/resume, stop)
- `DELETE /api/scheduled-tasks/:id`
- `GET /api/scheduled-tasks/:id/runs` (paginated run history with `status`, `missedCount`, `notified`, `compacted`)
- `POST /api/scheduled-tasks/:id/run-now` (manual trigger or `dryRun: true` preview)

---

## Requirements

### Functional Requirements
1. Time-based one-time and recurring schedules with IANA timezone support, targeting either a Bot or an Agent Profile.
2. Fresh sessions by default; optional dedicated reused session (separate from main Bot chat) with honest compaction reporting.
3. Downtime policy: run once on recovery, record missed occurrence count, resume normal schedule without backlog replay.
4. Full run history distinguishing `succeeded`, `failed`, `cancelled`, `needs_you`, and silent (`notified = false`) runs.
5. Users can inspect, pause, resume, edit, and delete any scheduled task (including those created by Bots).

### Non-Goals (v1)
- Event/webhook triggers (architecture leaves room for future trigger kinds without changing Bot or run models).
- Complex exponential backoff / custom retry policies.
- External notification channels.

---

## Implementation & Testing Decisions
- **Clock injection**: Inject a `Clock` interface into `TaskScheduler` so unit tests can deterministically test timezone DST transitions, downtime recovery (`missedCount`), and `nextRunAt` calculation without real timers.
- **Testing**:
  - Unit tests for cron/interval/once `nextRunAt` calculation across timezones, downtime recovery (5 missed runs → 1 execution with `missedCount = 5`), and compaction status reporting (`yes` vs `unsupported`).
  - Integration tests for `/api/scheduled-tasks` CRUD, fresh vs reused session isolation, and run history persistence.

---

## Vertical Implementation Slices

1. **Slice 1 — Schema & Schedule Calculator**
   - Add `scheduled_tasks` and `task_runs` tables.
   - Implement timezone-aware next-run calculator and downtime missed-count calculator with unit tests.
2. **Slice 2 — Scheduler Engine & Session/Compaction Runner**
   - Implement `TaskScheduler` boot recovery, due-task execution, fresh/reused session dispatch, honest compaction tracking, and delivery-rule evaluation.
3. **Slice 3 — Scheduled Tasks API & Global Management UI**
   - Implement `/api/scheduled-tasks` routes and a global Scheduled Tasks list/editor (for both Agent Profiles and Bots), reusing the same task card component used in the Bot `Tasks` tab.

---

## Acceptance Criteria
- [ ] A recurring task with an explicit timezone fires on schedule, logs each run in `task_runs`, and returns to `upcoming` between runs.
- [ ] Stopping Erneste across 3 scheduled occurrences and restarting triggers exactly 1 recovery run with `missedCount = 3` and resumes the normal future schedule.
- [ ] Fresh-session mode creates a new session per run; reused-session mode reuses a dedicated session separate from the Bot's main chat and records `compacted = 'unsupported'` when the harness does not support compaction.
- [ ] Both Bots and Agent Profiles can be targeted by Scheduled Tasks, and users can pause, edit, or delete Bot-created tasks.

---

## Progress
- [ ] Slice 1: Schema & Schedule Calculator
- [ ] Slice 2: Scheduler Engine & Session/Compaction Runner
- [ ] Slice 3: Scheduled Tasks API & Global Management UI
