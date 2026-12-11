---
title: Recent Sessions Filters
status: active
draft_completed: true
implementation_approved: true
issues: [11]
created: 2026-12-11
---

# Recent Sessions Filters

## Problem Statement
As the number of **Sessions** grows across multiple **Projects** and **Agent Profiles**, the flat Recent Sessions list in the left sidebar becomes noisy and hard to scan. Users need a lightweight, low-chrome way to filter sessions and reuse common filter combinations without adding a permanently visible filter bar.

## Goal
Add a collapsible **Recent Sessions** filter system to the sidebar:
1. A compact filter toggle button to the right of the **Recent Sessions** heading reveals a row of filter badges underneath (hidden by default when no filter is active).
2. Users can click any saved filter preset badge to apply it in one click, or click **Custom** to combine **Project**, **Agent**, and **Status** filters and optionally save the combination as a named preset.
3. Active filter badges are visually highlighted so it is always obvious why some sessions are hidden.
4. A saved preset can be marked as the **default filter**; on page reload, only a preset marked as default is automatically reapplied (otherwise the list starts unfiltered).

---

## Domain & Architecture

### Filter Model (`packages/shared`)
- **Filter Criteria**:
  ```ts
  export interface SessionFilterCriteria {
    projectIds?: string[]; // omitted in Project-scoped views
    agentProfileIds?: string[];
    statuses?: Array<"active" | "idle" | "waiting_approval" | "archived">;
  }
  ```
- **Saved Filter Preset (`session_filter_presets` table in `apps/server/src/db/schema.ts`)**:
  - `id` (text PK)
  - `userId` (text, FK → `user.id`)
  - `name` (text)
  - `criteriaJson` (text — serialized `SessionFilterCriteria`)
  - `isDefault` (boolean, default false — at most one default preset per user)
  - `sortOrder` (integer, default 0)
  - `createdAt`, `updatedAt`

### API Surface (`apps/server`)
- **Filtered Sessions Query**:
  - Extend `GET /api/sessions` with optional query parameters: `projectId` (repeatable or comma-separated), `agentProfileId`, `status` (including `archived` / `waiting_approval`).
- **Filter Presets CRUD**:
  - `GET /api/session-filters` — list current user's saved presets.
  - `POST /api/session-filters` — create a named preset (if `isDefault: true`, clear `isDefault` on user's other presets in a transaction).
  - `PATCH /api/session-filters/:id` — rename, update criteria, or toggle `isDefault`.
  - `DELETE /api/session-filters/:id` — delete a preset.

### Web UI (`apps/web/src/components/Sidebar.tsx`)
- **Header Toggle**: Small filter icon button to the right of the **Recent Sessions** heading. Shows an active dot/badge when a filter is applied even if the badge row is collapsed.
- **Collapsible Badge Row**:
  - Clicking the filter button toggles a compact horizontal/wrapping row of badges directly under the **Recent Sessions** heading.
  - Shows each saved preset badge (with a subtle star/pin indicator if it is the default filter) plus a **Custom** badge.
  - Clicking an active preset badge toggles it off (clears filter); clicking another preset switches to it immediately.
- **Custom Filter Builder Popover**:
  - Multi-select pickers for **Project**, **Agent**, and **Status** (combinable with AND across fields, OR within a field).
  - Actions: **Apply**, **Save as Preset** (prompts for name + optional "Set as default" checkbox), and **Clear**.
- **Project-Scoped Session View**:
  - Inside a Project's own session list, omit the redundant **Project** picker from the Custom filter builder (only **Agent** and **Status** apply).
- **Reload Behavior**:
  - On app load, check if the user has a preset with `isDefault: true`. If so, apply it automatically and highlight its badge; otherwise start unfiltered.

---

## Requirements

### Functional Requirements
1. Filter controls stay tucked behind the toggle button next to **Recent Sessions** (no permanently visible filter bar).
2. Saved presets appear as one-click badges with clear active highlighting.
3. Custom builder supports combining **Project**, **Agent**, and **Status**, and saving combinations as named presets.
4. Project-scoped session views hide the redundant Project picker.
5. Reload only auto-applies a filter if it is explicitly marked as the default filter.

### Non-Goals
- Full-text message search inside the filter bar (handled by `⌘K` Command Palette).
- Shared/team-wide filter presets across different users.

---

## Implementation & Testing Decisions
- **Depends on**: Plan 1 (`plans/active/projects-workspaces-library.md`) for `chat_sessions.projectId` and `archived` status.
- **Testing**:
  - Server unit/integration tests for `GET /api/sessions` filter combinations (Project + Agent + Status) and preset CRUD (including single-default-per-user invariant).
  - Web component tests for badge toggle, active highlight, default-preset-on-reload behavior, and hiding the Project picker in Project-scoped views.

---

## Vertical Implementation Slices

1. **Slice 1 — Schema & Filter Presets API**
   - Add `session_filter_presets` table and `GET/POST/PATCH/DELETE /api/session-filters` routes with single-default transaction logic.
   - Extend `GET /api/sessions` to filter by `projectId`, `agentProfileId`, and `status`.
2. **Slice 2 — Sidebar Filter UI & Custom Builder**
   - Add the filter toggle button, collapsible preset badge row, active highlight, and Custom filter builder popover (Project, Agent, Status + Save as Preset / Set as Default).
   - Wire Project-scoped views to omit the Project picker.
   - Wire initial load to apply only the default preset (if one exists).

---

## Acceptance Criteria
- [ ] Clicking the filter button next to **Recent Sessions** reveals the preset badge row; it is hidden by default when no filter is active.
- [ ] Combining Project + Agent + Status in **Custom** filters the list accurately and can be saved as a named preset badge.
- [ ] Active filter badge is clearly highlighted; clicking it again clears the filter.
- [ ] Reloading the page starts unfiltered unless a preset is explicitly set as the default filter, in which case that preset is automatically applied.
- [ ] Opening a Project's own session view omits the redundant Project picker.

---

## Progress
- [x] Slice 1: Schema & Filter Presets API
- [x] Slice 2: Sidebar Filter UI & Custom Builder
