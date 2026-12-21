---
title: Sidebar Revamp — Top-Level Project Scoping & Section Filter Preset Badges
status: approved
draft_completed: true
implementation_approved: true
created: 2026-12-18
---

# Sidebar Revamp — Top-Level Project Scoping & Section Filter Preset Badges

## Problem Statement
1. **Projects are buried** below Bots and Agents in `Sidebar.tsx`, and clicking a project only opens `ProjectView` without scoping the rest of the sidebar to that project.
2. **No project-scoped filtering across sidebar sections**: When working inside a project, Bots, Agents, and Recent sessions still show items from every project, creating noise.
3. **Session filters are hidden behind a toggle**: `SessionFiltersBar` is collapsed by default (`filtersOpen = false`), requiring an extra click to see or switch saved filter presets, and Bots / Agents have no preset filtering at all.

## Goal
1. **Move Projects to the top** of the sidebar (`Projects` → `Bots` → `Agents` → `Recent sessions`).
2. **Persistent, toggleable Project scoping**: Selecting a project scopes **Bots**, **Agents**, and **Recent sessions** to that project AND opens Project Overview, staying scoped as the user navigates into sessions, bots, or agents until toggled off or cleared to `All`.
3. **Always-visible filter preset badges** directly below each sidebar section sub-headline (`Bots`, `Agents`, `Recent sessions`) — always rendered (`All` + any user-created presets), while the header filter icon only opens and closes the filter popover.
4. **Settings → Sidebar toggle for `+` create buttons & Ctrl+K Command Palette rows**: Add a **Sidebar** tab in `SettingsModal.tsx` with an option to show/hide the header `+` buttons for **New Project**, **New Bot**, and **New Agent** (default: **off**). Instead, surface **New Project**, **New Bot**, and **New Agent** as rows by default in the `Ctrl+K` **CommandPalette** (`Quick Actions`).

---

## Component & UX Design

### 1. Sidebar Section Order & Project Scope (`apps/web/src/components/Sidebar.tsx`, `apps/web/src/App.tsx`)
- **New top-to-bottom section order**:
  1. **Projects** (pinned projects; clicking the **Projects** subheading opens All Projects, removing the separate `All Projects` row)
  2. **Bots**
  3. **Agents** (pinned agents; clicking the **Agents** subheading opens More Agents, removing the separate `More agents` row)
  4. **Recent sessions**
- **Project selection & persistence**:
  - Track `scopedProjectId: string | null` in `App.tsx` (separate from `activeView`, so navigating to `'chat'` or a bot does not clear the project scope).
  - Clicking an unselected project: sets `scopedProjectId = project.id`, `activeProjectId = project.id`, and `activeView = 'project'`, and renders the selected project row with the same `.sessionrow.sessionrow-selected` card styling used when an Agent is selected.
  - Clicking the already-scoped project — or the `X` clear icon rendered inside the selected project row — clears `scopedProjectId = null` (no `Clear` text button in the Projects header).
  - When a project is scoped, new sessions created from the sidebar or agent clicks default to `projectId = scopedProjectId`.
  - Collapsed sidebar mode mirrors the new section order and shows the active project dot highlight.
  - **Uniform icon column**: Wrap every sidebar row's leading icon/dot (Projects dot, `BotIcon`, `HatIcon`, `ChevronDown`) in a fixed-width centered slot (`inline-flex w-6 shrink-0 items-center justify-center`) so all icons are centered on the same column and all row labels align vertically.
  - **Collapsible sections**: Add a vertically centered circular caret (`rounded-full`, revealed on header-row hover and while collapsed) directly to the right of each section title (`Projects`, `Bots`, `Agents`, `Recent sessions`) that smoothly rotates (`rotate-0` ↔ `-rotate-90`) on click to collapse/expand each section independently (persisted in `localStorage`).
  - **Header `+` buttons hidden by default**: When the `Settings → Sidebar` toggle `showSidebarCreateButtons` is off (default), omit the `+` icons for New Project, New Bot, and New Agent from the sidebar section headers. When enabled, render them on the right of each respective header (`Projects`, `Bots`, `Agents`).

### 2. Project-Filtered Sections
- **Bots**:
  - When `scopedProjectId` is set, filter `bots` to `b.projectId === scopedProjectId`.
  - Empty state when scoped: `"No bots in this project"`.
- **Agents**:
  - When `scopedProjectId` is set, load `getProjectAgents(scopedProjectId)` (`ResolvedProjectAgent[]`) in `App.tsx` (cached/refreshed when `scopedProjectId` or project agent overrides change).
  - Show all pinned agents where `!agent.removed`, with project overrides applied.
  - Display a subtle indicator (e.g., small accent dot or tooltip `"Project override"`) on agents where `agent.isOverridden === true`.
- **Recent sessions**:
  - When `scopedProjectId` is set, merge `projectIds: [scopedProjectId]` into the effective session filter criteria sent to `ernesteApi.sessions.list(...)`.
  - Inside the Sessions filter builder popover, pass `hideProjectPicker={Boolean(scopedProjectId)}` so the redundant project selector is hidden while a project is already scoped.
  - **All sessions tab**: Clicking the **Recent sessions** subheading opens the **All sessions** view/tab (`activeView = 'sessions'`) listing all sessions (active, idle, waiting_approval, archived) with keyword search, project/agent/status filters, sort order selector, archive/unarchive, and delete actions.
  - **Archive icon in header**: To the left of the filter/add control in the **Recent sessions** header, render an `Archive` icon button. Clicking it opens the **Archived sessions** view/tab (`activeView = 'archived'`) listing all archived sessions (reusing the same filterable/sortable sessions list component).
  - **Archive action on sessions**: Add **Archive** / **Unarchive** to `SessionActions.tsx` (and backend `PATCH /api/sessions/:id` supporting `{ archived: boolean }`). Archived sessions are excluded from the default **Recent sessions** list unless explicitly filtered for `status: 'archived'`.
  - **Unified labels across Projects, Bots, Agents, and Sessions**: Allow creating, renaming, recoloring, and deleting color-coded labels from a shared catalog, assigning them via a per-row `Tag` label dropdown, and filtering by `labelIds` in each section's filter popover. Do **not** render label dots on sidebar rows.
  - **Session row dot**: Show the trailing **status dot** (`Marker`, hidden on hover in favor of row actions) on session rows — no label dots on any sidebar row.
  - **Archived sessions tab/view**: Lists all archived sessions with:
    - Keyword search input
    - Project and Agent filters
    - Sort order selector (`updated_desc`, `created_desc`, `created_asc`, `title_asc`)
    - Per-row **Restore / Unarchive** and **Delete** actions

### 3. Section Filter Preset Badges (`apps/web/src/components/SectionFilterBadges.tsx`, evolving `SessionFiltersBar.tsx`)
- **Placement & Visibility Rule**:
  - Each section sub-headline (`Bots`, `Agents`, `Recent sessions`) includes a compact filter trigger button (`Filter` icon with active-dot indicator when an ad-hoc filter or preset is active). **Clicking the filter icon only opens and closes the popover.**
  - Directly below each section sub-headline, render the horizontal scrollable **preset badge row** (`All` + any user-created preset badges) **always visible — with no collapse toggle** — even when `presets.length === 0`.
- **Filter Builder Popover**:
  - **Anchored to the right side of the sidebar** (`side="right"`, `align="start"`, with sufficient `sideOffset` so it never overlaps the sidebar).
  - **Live local editing**: Changing any filter field in the popover immediately applies the filter for the local session (no separate Apply step required).
  - **Preset actions at the bottom**:
    - **Save as preset** button — opens inline name input + optional `Set as default` checkbox + `Save`.
    - **Overwrite preset** button — reveals a dropdown to select an existing preset and an explicit `Overwrite` button; the existing preset is overwritten **only when clicking `Overwrite`** (never on dropdown selection alone).
- **Badge interactions**:
  - Clicking `All` clears the active preset/ad-hoc filter for that section.
  - Clicking a preset badge toggles it active/inactive (matching existing `selectSessionFilterPreset` behavior).
  - Hover actions on each badge allow toggling default (`Star`) or deleting (`Trash2`), matching the existing `SessionFiltersBar` UX.
- **Per-section filter criteria**:
  - **Sessions (`scope: 'sessions'`)**:
    - `keyword` (text search against session titles; savable in presets)
    - `projectIds` (multi-select; hidden/scoped when `scopedProjectId` is active)
    - `agentProfileIds` (multi-select)
    - `statuses` (multi-select: `active`, `idle`, `waiting_approval`, `archived`)
    - `labelIds` (dropdown multi-select with an inline **Add / configure labels** section to create, rename, recolor, and delete labels; savable in presets)
    - `sortOrder` (`updated_desc`, `created_desc`, `created_asc`, `title_asc`; savable in presets)
  - **Bots (`scope: 'bots'`)**: `statuses` / enabled state, `projectIds` (hidden when `scopedProjectId` is active), `harnesses`, `labelIds`.
  - **Agents (`scope: 'agents'`)**: `harnesses` (`defaultHarness`), `contextTiers`, `overriddenOnly` (shown when `scopedProjectId` is active), `labelIds`.
  - **Projects (`scope: 'projects'`)**: `labelIds`.

### 4. Settings → Sidebar & Ctrl+K Command Palette (`apps/web/src/components/SettingsModal.tsx`, `apps/web/src/components/CommandPalette.tsx`)
- **Settings → Sidebar tab**:
  - Add a `'Sidebar'` entry (`PanelLeft` icon) to the tabs list in `SettingsModal.tsx`.
  - Include a toggle: **"Show `+` create buttons in sidebar headers"** (controls visibility of the `+` icons for New Project, New Bot, and New Agent; persisted in `localStorage` under `erneste:sidebar-show-create-buttons`, defaulting to `false` / off).
  - Dispatch a lightweight window event (or lift state in `App.tsx`) so toggling updates the live sidebar immediately without a reload.
- **Ctrl+K Command Palette (`CommandPalette.tsx`)**:
  - Always show **New Project**, **New Bot**, and **New Agent** as rows in the `Quick Actions` group by default (alongside `New Session`, `Open Settings`, `Toggle Theme`).
  - Wire direct optional callbacks (`onNewProject`, `onNewBot`, `onNewAgent`) from `App.tsx` into `CommandPalette` so triggering them works even when the sidebar `+` icons are hidden or the sidebar is collapsed.

### 5. Backend & Persistence (`apps/server/src/db/schema.ts`, `apps/server/src/routes/session-filters.ts`)
- Extend `session_filter_presets` with a `scope` text column defaulting to `'sessions'` (`'sessions' | 'bots' | 'agents'`) via a non-destructive `ALTER TABLE` migration in `apps/server/src/db/index.ts`.
- Keep existing `/api/session-filters` endpoints backward-compatible:
  - `GET /api/session-filters` accepts optional `?scope=sessions|bots|agents` (or returns all scopes with `scope` field so `App.tsx` can load all presets in one request and partition by `scope`).
  - `POST /api/session-filters` accepts `scope` (default `'sessions'`) and validates `criteria` according to `scope`.
  - `isDefault` uniqueness is enforced per `(userId, scope)` rather than globally across all scopes.

---

## Vertical Implementation Slices

### Slice 1: Scoped Filter Presets Backend & Shared Types
- Add `scope` column (`'sessions' | 'bots' | 'agents'`, default `'sessions'`) to `session_filter_presets` in `apps/server/src/db/schema.ts` and migration in `apps/server/src/db/index.ts`.
- Update `apps/server/src/routes/session-filters.ts` to support `scope`, validate per-scope criteria, and scope `isDefault` uniqueness per `(userId, scope)`.
- Update `apps/web/src/lib/api.ts` types (`FilterPresetScope`, `SidebarFilterCriteria`, `SessionFilterPreset`).

### Slice 2: Top-Level Projects & Persistent Project Scoping
- Reorder `Sidebar.tsx` sections: **Projects** → **Bots** → **Agents** → **Recent sessions** (both expanded and collapsed modes).
- Add `scopedProjectId` state in `App.tsx`: clicking a project scopes the sidebar + opens `ProjectView`, persists across chat/bot/session navigation, and toggles off on re-click or `Clear`.
- Wire project-filtered **Bots** (`b.projectId === scopedProjectId`), **Agents** (`getProjectAgents(scopedProjectId)` excluding `removed`, with `isOverridden` indicator), and **Recent sessions** (`projectIds: [scopedProjectId]`).

### Slice 3: Always-Visible Section Filter Preset Badges
- Refactor `SessionFiltersBar.tsx` into a reusable `SectionFilterBadges` + `SectionFilterPopover` (or generalized `SessionFiltersBar`) used under **Bots**, **Agents**, and **Recent sessions**.
- Enforce the visibility rule: always show the badge row (`All` + any user-created presets) below each section sub-headline, with the header filter icon strictly opening/closing the popover.
- Apply active Bots and Agents filter criteria client-side in `App.tsx` / `Sidebar.tsx`, and keep Sessions filtering wired to the server query.

### Slice 4: Settings → Sidebar Toggle & Ctrl+K Command Palette Rows
- Add the `'Sidebar'` tab in `SettingsModal.tsx` with the toggle for showing/hiding `+` create buttons for New Project, New Bot, and New Agent (default `false`, persisted in `localStorage`).
- Gate the `+` buttons in `Sidebar.tsx` on that setting (default hidden).
- Add **New Project**, **New Bot**, and **New Agent** rows to `Quick Actions` in `CommandPalette.tsx` and wire callbacks from `App.tsx` so they work regardless of sidebar button visibility.

### Slice 5: Archive Sessions & Archived Sessions Tab
- Add `archived` toggle support to the server sessions update endpoint (`PATCH /api/sessions/:id`).
- Add **Archive** / **Unarchive** action to `SessionActions.tsx`.
- Add the `Archive` icon button to the left of the filter/add control in the **Recent sessions** header in `Sidebar.tsx`.
- Add the **Archived sessions** view/tab (`activeView = 'archived'`) with keyword search, project/agent filters, sort order selector, restore/unarchive, and delete actions.

### Slice 6: Tests & Verification
- Add/update server tests for scoped filter presets (`scope` CRUD, per-scope `isDefault` toggling).
- Add unit tests for sidebar project scoping helpers (bots filtering, project agents excluding `removed`, session criteria merging), badge row visibility (`presets.length === 0` vs `> 0`), and `CommandPalette` create action rows.
- Run `bun test`, `bun run typecheck`, and `bun run --cwd apps/web build`.

---

## Testing Decisions
- **Backend**: Test `GET/POST/PATCH/DELETE /api/session-filters` with `scope: 'sessions' | 'bots' | 'agents'`, verifying default-preset isolation per scope and backward compatibility when `scope` is omitted.
- **Frontend**: Test pure helper functions for:
  - Project scope toggle & persistence
  - Filtering bots by `scopedProjectId` + bot criteria
  - Filtering resolved project agents (pinned, `!removed`, `isOverridden`) + agent criteria
  - Merging `scopedProjectId` with session filter criteria
  - Rendering preset badge row only when `presets.length > 0`

## Acceptance Criteria
1. Projects appear at the top of the sidebar (above Bots, Agents, and Recent sessions).
2. Clicking a project scopes Bots, Agents, and Recent sessions to that project and opens Project Overview; navigating to a session or bot keeps the project scope active until cleared or toggled off.
3. Scoped Agents reflect project overrides (`!removed` pinned agents, with an indicator for overridden agents).
4. Each sidebar section (`Bots`, `Agents`, `Recent sessions`) has a filter builder button in its sub-headline that only opens/closes the popover, and renders an always-visible badge row (`All` + any user-created presets) directly below the sub-headline.
5. `Settings → Sidebar` provides a toggle to show/hide the `+` buttons for New Project, New Bot, and New Agent (default: **off**), and `Ctrl+K` (`CommandPalette`) lists **New Project**, **New Bot**, and **New Agent** as rows by default.
6. Sessions can be archived/unarchived from session actions; the **Recent sessions** header displays an `Archive` icon to the left of the filter/add control that opens an **Archived sessions** tab supporting keyword search, project/agent filtering, sort order, restore, and delete.
7. `bun test`, `bun run typecheck`, and `bun run --cwd apps/web build` pass.

---

## Progress
- [x] Slice 1: Scoped Filter Presets Backend & Shared Types
- [x] Slice 2: Top-Level Projects & Persistent Project Scoping
- [x] Slice 3: Always-Visible Section Filter Preset Badges
- [x] Slice 4: Settings → Sidebar Toggle & Ctrl+K Command Palette Rows
- [x] Slice 5: Archive Sessions & Archived Sessions Tab
- [x] Slice 6: Tests & Verification

## Delivery
- Status: Implemented, verified locally (`bun test`, `bun run typecheck`, `bun run --cwd apps/web build`). Opening PR for merge and deployment.
