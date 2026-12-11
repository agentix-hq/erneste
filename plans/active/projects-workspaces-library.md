---
title: Projects, Persistent Workspaces, and Library
status: active
draft_completed: true
implementation_approved: true
issues: [9, 17]
created: 2026-12-11
---

# Projects, Persistent Workspaces, and Library

## Problem Statement
Today in Erneste, sessions only mount an agent's ephemeral/identity directory (`/agents/<agent-id>`) into the sandbox. There is no durable file storage boundary for user work, no way to group related sessions and files into a **Project**, no way to customize an Agent Profile for a specific project without mutating the global agent, and no user-facing **Library** to browse or manage files produced across sessions.

## Goal
Introduce **Projects**, **Persistent Workspaces**, and a **Library** view:
1. Every **Project** owns a dedicated persistent workspace shared by its attached sessions and Project Bots.
2. Every standalone **Session** (not attached to a Project) gets its own isolated persistent workspace.
3. Both workspace types survive sandbox restarts, remain strictly isolated from other Projects and unrelated standalone sessions, and remain separate from the read-only **Identity Layer** (`AGENTS.md`, `.skills/`).
4. Projects inherit global **Agent Profiles** by reference (symlink semantics) with local per-project overrides or hiding/removal that never mutate the global Agent Profile.
5. A **Library** view in the sidebar lets users browse and manage files across all accessible Project and standalone-session workspaces without exposing the host filesystem.

---

## Domain & Architecture

### Workspace Isolation & Mount Boundary
- **Storage root**: Host-managed data directory under `<ERNESTE_DATA_DIR>/workspaces/`:
  - Project workspaces: `<ERNESTE_DATA_DIR>/workspaces/projects/<projectId>/`
  - Standalone session workspaces: `<ERNESTE_DATA_DIR>/workspaces/sessions/<sessionId>/`
  - Keeping workspaces on the server's data directory allows the **Library** API to list, preview, upload, and delete files without requiring a running Docker container, while surviving sandbox container restarts.
- **Sandbox mounts (`packages/sandbox/src/docker-manager.ts`)**:
  - Keep the **Identity Layer** mounted separately (e.g., `/agents/<agentId>:ro` or dedicated identity path) so `AGENTS.md` and `.skills/` never leak into user files or turn an agent into an implicitly shared workspace.
  - Mount the resolved persistent workspace at `/workspace` (rw) and set container working directory (`-w /workspace`) for file operations.
  - Never mount a Project workspace into a session belonging to another Project or a standalone session.
  - Enforce canonical path resolution (`realpath` / prefix containment checks) on all server-side Library file APIs to prevent path traversal.

### Data Model (`apps/server/src/db/schema.ts` & `packages/shared`)
1. **`projects` table**:
   - `id` (text PK), `name` (text), `description` (text), `icon` / `color` (text, optional), `pinned` (boolean, default false), `archived` (boolean, default false), `createdAt`, `updatedAt`.
2. **`project_agent_overrides` table**:
   - `id` (text PK), `projectId` (FK → `projects.id`), `agentProfileId` (FK → `agent_profiles.id`), `removed` (boolean, default false), `overridesJson` (text, nullable partial overrides for `name`, `defaultHarness`, `defaultModel`, `contextTier`, `instructions`, `guardianReview`, etc.), `createdAt`, `updatedAt`.
   - Unique index on `(projectId, agentProfileId)`.
   - **Resolution semantics**: Project agent list = all global `agent_profiles` minus rows with `removed = true`, with non-null fields in `overridesJson` merged over the global profile. Global edits automatically flow through for any field not overridden locally.
- `chat_sessions` table updates:
   - Add nullable `projectId` (text, FK → `projects.id`).
   - Add `archived` (boolean, default false) so sessions from a deleted Project become read-only archived sessions.
   - `projectId != null` → uses Project's persistent workspace; `projectId == null` → uses standalone session's persistent workspace.
4. **Project Bots readiness**:
   - Reserve `projectId` (nullable) on Bots (implemented in the Bots plan, `#18`) so Project Bots inherit the Project's workspace and permission boundaries without accessing other Projects.

### API Surface (`apps/server`)
- **Projects CRUD**:
  - `GET /api/projects` (list all, including pinned state & session/file counts)
  - `POST /api/projects` (create project + initialize workspace directory)
  - `GET /api/projects/:id` (project details, resolved agent list, project sessions)
  - `PATCH /api/projects/:id` (rename, description, pin/unpin, archive)
  - `DELETE /api/projects/:id` (delete project with confirmation, remove its workspace directory, and mark all attached sessions `archived = true` / read-only)
- **Project Agent Overrides**:
  - `GET /api/projects/:id/agents` (resolved effective agent profiles with `isOverridden` metadata)
  - `PUT /api/projects/:id/agents/:agentId` (upsert local override fields or set `removed: true`)
  - `DELETE /api/projects/:id/agents/:agentId` (reset override / restore global agent)
- **Library / Workspace Files**:
  - `GET /api/library/files?projectId=<id|all|standalone>&q=<search>` (list accessible files with metadata: path, size, mimeType, updatedAt, scope `project` | `session`, `projectId`/`sessionId`)
  - `GET /api/library/files/content?scope=...&ownerId=...&path=...` (download / preview file with strict containment check)
  - `POST /api/library/files/upload` (upload file into a target Project or Session workspace)
  - `DELETE /api/library/files` (delete a file from a workspace)

### Web UI (`apps/web`)
- **Sidebar (`apps/web/src/components/Sidebar.tsx`)**:
  - Add **Library** entry directly below the existing **Search** entry.
  - Add **Projects** section directly below **Agents**, displaying pinned Projects plus an **All Projects** entry to browse/create/pin Projects. Pinning affects navigation only, never permissions.
- **Project View**:
  - Project header (name, pin toggle, settings/delete), Project Sessions list (scoped to the Project), Project Agents tab (shows inherited global agents with badges for local overrides, edit-override modal, remove-from-project action, reset-to-global action), and Project Files shortcut.
- **Library View**:
  - User-facing file grid with **All** and per-**Project** (plus Standalone) filter chips at the top.
  - File cards with type icon, filename, source Project/Session badge, modified time, and v1 actions: **view/preview, download, upload, and delete** (no in-app rename, move, or file editor).

---

## Requirements

### Functional Requirements
1. **Persistent Workspaces**: Files written to `/workspace` inside a sandbox survive container stop/restart/recreation.
2. **Strict Isolation**: Project A sessions cannot read/write Project B workspaces or unrelated standalone session workspaces; standalone sessions cannot read/write other standalone session workspaces.
3. **Identity Layer Separation**: Agent identity files (`AGENTS.md`, `.skills/`) remain mounted separately from `/workspace` and do not appear as user files in the Library.
4. **Symlink-Style Project Agents**: Projects inherit global agents by reference; overriding or removing an agent in a Project never modifies or deletes the global agent; un-overridden fields reflect subsequent global updates.
5. **Sidebar & Library Navigation**: Projects section below Agents (pinned + All Projects); Library tab below Search with All + per-Project filter chips.

### Non-Goals
- Arbitrary host filesystem browsing in the Library.
- Cross-project file sharing or symlinks between Projects.
- Multi-user ACLs / sharing Projects between different Better Auth users (single-operator / owner-scoped in v1).

---

## Implementation & Testing Decisions
- **Workspace manager module**: Add a dedicated `WorkspaceManager` in `packages/sandbox` (or `apps/server/src/workspaces.ts`) responsible for deterministic path resolution, directory creation, containment validation, and cleanup.
- **Testing**:
  - Unit tests for `WorkspaceManager` path containment (rejecting `../`, symlink escapes, invalid IDs) and Project agent override merging (`removed`, partial override, global propagation).
  - Server integration tests for Projects CRUD, Project Agent Overrides, and Library file listing/filtering/isolation.
  - Docker/sandbox test verifying `/workspace` persistence across container restarts and separation from `/agents/<agentId>`.

---

## Vertical Implementation Slices

1. **Slice 1 — Schema, WorkspaceManager & Sandbox Mounts**
   - Add `projects`, `project_agent_overrides`, and `chat_sessions.project_id` to Drizzle schema + migrations.
   - Implement `WorkspaceManager` with strict path containment and update `DockerHarnessManager.startInstance` to mount `/workspace` separately from the Identity Layer.
   - Unit tests for path containment and mount args.
2. **Slice 2 — Projects & Project Agent Overrides API**
   - Implement `/api/projects` CRUD and `/api/projects/:id/agents` override/remove/reset routes.
   - Integration tests verifying global agent immutability and live propagation of non-overridden fields.
3. **Slice 3 — Library File API**
   - Implement `/api/library/files` list, read/download, upload, and delete endpoints scoped to Project and standalone Session workspaces.
   - Integration tests verifying cross-project and standalone-session isolation.
4. **Slice 4 — Web UI: Sidebar, Project View, and Library Grid**
   - Add **Library** below **Search** and **Projects** (pinned + All Projects) below **Agents** in `Sidebar.tsx`.
   - Build Project workspace view (sessions + agent override management) and Library file grid with All / per-Project filter chips.

---

## Acceptance Criteria
- [ ] Save a file in Project A, restart its sandbox, and open it from another session in Project A.
- [ ] The saved file appears in Project A's Library filter (and All) but cannot be read from Project B or a standalone session.
- [ ] A standalone session's saved file survives sandbox restart and is isolated from other standalone sessions and Projects.
- [ ] Overriding an agent's settings or removing it inside Project A leaves the global Agent Profile unchanged, and subsequent edits to un-overridden global fields still flow through to Project A.
- [ ] Identity Layer files (`AGENTS.md`, `.skills/`) remain separate from `/workspace` and do not pollute the Library.

---

## Progress
- [x] Slice 1: Schema, WorkspaceManager & Sandbox Mounts
- [x] Slice 2: Projects & Project Agent Overrides API
- [x] Slice 3: Library File API
- [x] Slice 4: Web UI (Sidebar, Project View, Library Grid)
