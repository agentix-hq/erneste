---
title: Generative UI, React Views (Git-Tree Workspaces) & Snapshot Publishing
status: draft
draft_completed: true
implementation_approved: false
issues: []
created: 2026-12-23
updated: 2026-12-29
---

# Generative UI, React Views (Git-Tree Workspaces) & Snapshot Publishing

## Problem Statement
Chat text and static Markdown tables are often the wrong interface for interactive mini-apps, recurring personal dashboards, or shareable reports. At the same time, inventing a custom UI DSL (like A2UI or OpenUI Lang) causes LLM syntax hallucinations and limits interactivity, while copying full directories via `git worktree` for every thread draft wastes disk space and slows down parallel iteration.

## Goal
Unify Claude-style interactive Artifacts and live data-backed mini-apps under a single **View** concept:
1. **Full React Views in a Sandboxed Iframe**: Agents build Views in standard React/TSX using pre-bundled **`@erneste/ui`** components (`Erneste.Card`, `Erneste.Table`, `Erneste.Chart`, `Erneste.Metric`, `Erneste.Badge`, etc. styled with `DESIGN.md` tokens) inside a locked-down `<iframe sandbox="allow-scripts">` (zero cookies/localStorage/network access).
2. **Views Are Git-Tree Workspaces (`workspaceId = viewId`)**:
   - Created via `view_quickdraft` (scaffolds `App.tsx`, optional `query.ts` for Code Mode, `view.json`, and returns `viewId`).
   - Deeper edits reuse `workspace_file` with `workspaceId: viewId` and a new **batched edit** mode (`operations: [...]`, `commitMsg: string`) that commits atomically to a bare Git repo (`views/<viewId>.git`) and returns instant in-memory `esbuild` bundle/typecheck feedback.
   - Zero-copy parallel drafts via Git refs (`main` vs. `refs/drafts/<threadId>`) read directly from Git tree objects—no `git worktree` copying.
3. **Human-in-the-Loop Non-Blocking Approval (`Save Version`)**:
   - Agents iterate freely on `refs/drafts/<threadId>` with live right-panel preview—no blocking approval modals per edit.
   - When `refs/drafts/<threadId>` is ahead of `main`, the View's top bar shows a clear **`Draft (N edits)`** indicator (with `Live` / `Draft` toggle), **`Save Version`** (squash-merges to `main` with `threadId` + summary metadata), and **`Discard`**.
4. **Server-Side Code Mode & Frozen-Snapshot Publishing**:
   - Data refreshes re-run the saved server-side `query.ts` inside a locked-down V8/Bun worker isolate (`mcp.call()` through MCP Gateway, including `workspace_file`, with zero direct FS/shell/network) and push fresh JSON into the iframe via `postMessage` (**0 LLM calls**).
   - Publishing freezes an immutable snapshot (React bundle + frozen JSON data) with independent **Share Latest** and **Share specific versions** toggles.
5. **Skill-Injected Full Tool Schemas (`$views` / `/view`)**:
   - Turn 1 advertises skills by slug only and keeps `views` / `view_quickdraft` tool definitions compact.
   - Invoking `$views` (`/view` or `get_skill("views")`) automatically attaches the full tool schemas and `@erneste/ui` component prop reference via `associatedTools`—without granting any permissions.

---

## Domain & Architecture

### 1. Bare Git Repo & Virtual Tree FS (`packages/sandbox`, `apps/server`)
- Each View lives in a bare Git repo (`views/<viewId>.git`)—no working-tree checkout on disk:
  - `main`: Active live View shown in **Library → Views**.
  - `refs/drafts/<threadId>`: Per-thread draft branch enabling parallel edits across threads with zero worktree duplication.
- `workspace_file` supports `workspaceId?: string` and `operationType: 'batch'` (`operations`, `commitMsg`):
  - Applies all edits atomically into a new Git tree + commit on `refs/drafts/<threadId>`.
  - Runs an in-memory `esbuild` bundle (via a virtual Git-tree plugin) and returns any compile/type errors immediately in the tool result.
- **Squash-Merge Approval**: Clicking **Save Version** in the View top bar squash-merges `refs/drafts/<threadId>` onto `main` with commit metadata (`threadId`, `messageId`, summary) and clears the draft indicator.

### 2. Sandboxed React Iframe & `postMessage` Bridge (`apps/web`)
- Renders inside `<iframe sandbox="allow-scripts">` (no `allow-same-origin`, strict CSP blocking external network requests).
- Pre-bundled iframe runtime includes `react`, `react-dom`, `lucide-react`, charting library, `@erneste/ui` primitives, `DESIGN.md` CSS variables, and an `ErrorBoundary` (with a one-click "Ask agent to fix" action on runtime errors).
- `postMessage` protocol:
  - Host → Iframe: `{ type: 'init' | 'data', data, inputs, theme }`
  - Iframe → Host: `{ type: 'setInput', key, value } | { type: 'refresh' } | { type: 'resize', height }`

### 3. Server-Side Code Mode & Per-View Permissions (`packages/mcp-gateway`, `apps/server`)
- Static, versioned `query.ts` runs in a **locked-down V8/Bun worker isolate** (strict CPU/memory/timeout limits; zero direct FS/shell/network).
- Only injected capability is `mcp.call(toolName, args)` routed through Erneste's MCP Gateway (covering external MCP tools and `workspace_file`).
- Inherits creator agent's tool permissions by default, with per-View / per-Tool overrides (`Inherit` / `Allow` / `Ask` / `Block`) bounded by workspace rules. Automatic refreshes are read-only in v1 and never bypass `Ask`.
- Input-keyed timestamped cache prevents stale cross-input data display; private Views support refresh intervals, timezone, recurring quiet hours, and single catch-up runs.

### 4. Publishing Views (Frozen Snapshots)
- Explicit workflow: Save Version → preview exact visitor view → **Publish**.
- Publishing freezes both the compiled React bundle and its JSON data; private refreshes and new drafts never modify published snapshots.
- Independent toggles for **Share Latest** and **Share specific versions**; visitors get full local React interactivity (sort/filter/tabs) with zero MCP calls, zero credentials, separate rate limiting, and instant revocation.

---

## Requirements

### Functional Requirements
1. `view_quickdraft` creates a View workspace (`workspaceId = viewId`) in a bare Git repo and renders it in the right panel.
2. `workspace_file` supports `workspaceId` and batched atomic commits with `commitMsg` and immediate `esbuild` feedback.
3. Parallel thread drafts run on `refs/drafts/<threadId>` without `git worktree` copying.
4. Non-blocking top-bar **Save Version** squash-merges `refs/drafts/<threadId>` onto `main` with `threadId` metadata; **Discard** drops the draft.
5. Code Mode refreshes execute server-side in a V8/Bun isolate via `mcp.call()` with per-View permissions and input-keyed caching.
6. Published Views are immutable frozen snapshots with independent Latest vs. specific-version toggles.

### Non-Goals
- Custom UI DSLs (A2UI / OpenUI Lang) or arbitrary `<script>` injection into the main Erneste DOM.
- Copying full directories via `git worktree` for View drafts.
- Public View directory or automatic LAN exposure.

---

## Vertical Implementation Slices

1. **Slice 1 — Bare Git-Tree Virtual FS & Batched `workspace_file`**
   - Bare repo storage, Git-tree read/write/commit helpers, `workspace_file` `workspaceId` + `batch` + `commitMsg`, and in-memory `esbuild` virtual plugin.
2. **Slice 2 — `view_quickdraft`, Sandboxed React Iframe & Top-Bar `Save Version`**
   - Pre-bundled `@erneste/ui` iframe shell, `ErrorBoundary`, `postMessage` bridge, `$views` skill with `associatedTools` full-schema injection, and non-blocking top-bar `Draft (N edits)` / `Save Version` (squash-merge) / `Discard`.
3. **Slice 3 — Server-Side Code Mode Runner, Input-Keyed Cache & Schedules**
   - Locked-down V8/Bun worker isolate with `mcp.call()` gateway bridge, per-View permission overrides, input-keyed cache, **Library → Views**, and quiet-hours scheduler.
4. **Slice 4 — Frozen Snapshot Publishing**
   - Visitor preview, immutable bundle+data snapshots, **Share Latest** / **Share specific versions** toggles, and rate-limited public viewer.

---

## Testing Decisions & Acceptance Criteria
- **Unit tests**: Bare Git-tree batch commits, zero-copy parallel draft isolation (`refs/drafts/<t1>` vs. `refs/drafts/<t2>`), squash-merge commit metadata (`threadId`), permission inheritance/override precedence, input-keyed cache isolation.
- **Integration tests**: `view_quickdraft` → `workspace_file(batch)` returns `esbuild` errors on broken TSX and succeeds on valid TSX → `Save Version` squash-merges to `main`; Code Mode `Refresh` respects `Ask`/`Block`; published snapshot stays frozen across drafts and refreshes.
- **UI verification**: Sandboxed iframe renders `@erneste/ui` components matching `DESIGN.md`, top-bar `Save Version` / `Live vs. Draft` toggle is clear and non-blocking, and `ErrorBoundary` catches runtime crashes cleanly.

---

## Progress
- [ ] Slice 1: Bare Git-Tree Virtual FS & Batched `workspace_file`
- [ ] Slice 2: `view_quickdraft`, Sandboxed React Iframe & Top-Bar `Save Version`
- [ ] Slice 3: Server-Side Code Mode Runner, Input-Keyed Cache & Schedules
- [ ] Slice 4: Frozen Snapshot Publishing
