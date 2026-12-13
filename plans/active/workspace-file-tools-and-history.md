---
title: Workspace File MCP Tool, Unmounted Sandboxes, and Thread File Version History
status: active
draft_completed: true
implementation_approved: true
issues: []
created: 2026-12-13
---

# Workspace File MCP Tool, Unmounted Sandboxes, and Thread File Version History

## Problem Statement
Today in Erneste, workspace file access for agents is inconsistent and broken in practice:
1. `DockerHarnessManager` only mounts `/workspace` if `POST /api/sandboxes/:harness/start` is explicitly called with `sessionId`/`projectId` (which the Web UI never passes), and each harness connection shares a single container—so switching sessions or Projects never rebinds `/workspace`.
2. ACP adapters hardcode `defaultCwd = '/home/agent'`, ignoring the session workspace path.
3. Harnesses with built-in tools disabled (`claude`, `pi`) have zero workspace file access, while harnesses with native tools (`opencode`, `antigravity`, `codex`) bypass Erneste's server-side tracking, making it impossible to reliably record per-turn file edits or show diff history in the UI.

## Goal
Replace Docker workspace bind-mounts with a unified, harness-agnostic **MCP workspace file tool** and **thread-scoped file version history UI**:
1. **Unmounted Sandboxes**: Docker Harness Instances never mount session/project workspaces—only the read-only Identity Layer (`/agents/<agentId>:ro`) and persistent auth volume (`/home/agent`).
2. **Single Top-Level `workspace_file` MCP Tool**: Expose `workspace_file` alongside `search_tools`, `execute`, and `web_search` on the Erneste MCP server with `operationType`: `read | edit | new | delete | searchFilename | searchFileContents`.
3. **Session-Scoped MCP Identity**: Bind sandbox MCP calls to the active `sessionId` (and active assistant turn) so `workspace_file` operates strictly within that session's resolved workspace (`project` workspace if attached to a Project, otherwise standalone `session` workspace) and records every mutation.
4. **"Edited files" Section Below Responses**: Whenever an assistant turn performs `new`, `edit`, or `delete` via `workspace_file`, render an **Edited files** section below the assistant's response showing each touched file with its change badge (`created` / `edited` / `deleted`) and `+N / -M` line delta.
5. **Right-Sidebar File Tabs & Version History**: Clicking a file in **Edited files** opens (or focuses) a tab for that file in the right sidebar showing the latest file content, with a **Version select** dropdown at the top to view **Version history (all thread diffs)**—stacked compact hunk diffs (only relevant changed lines + 3 lines of context) across every update in that thread—or inspect any individual version (`v1`, `v2`, …).

---

## Domain & Architecture

### 1. Sandbox Mount Removal (`packages/sandbox`, `apps/server`)
- Remove `workspaceDir` bind-mounting (`-v <workspaceDir>:/workspace:rw` and `-w /workspace`) from `buildDockerRunArgs` and `DockerHarnessManager.startInstance` in `packages/sandbox/src/docker-manager.ts`.
- Containers always use `-w /agents/<agentId>` (with `/agents/<agentId>:ro` for the Identity Layer and `erneste-auth-<connectionId>:/home/agent` for auth).
- Remove `sessionId` / `projectId` workspace-mount wiring from `POST /api/sandboxes/:harness/start` in `apps/server/src/app.ts`.
- Keep `WorkspaceManager` in `packages/sandbox/src/workspace-manager.ts` as the host-side storage and path-containment engine used by both the `workspace_file` MCP tool and the Library HTTP API.

### 2. Session-Scoped MCP Identity (`apps/server`)
- Currently `/api/mcp` authenticates with a per-profile bearer token (`sandboxMcpTokens.get(agentProfileId)`) and sets `sessionId: "external-${found.id}"`.
- Introduce session-scoped MCP tokens (or signed/stored per-session bearer tokens in `runtime.sessionMcpTokens` / `bearer_tokens` with `sessionId`) passed in `mcpServers` when calling `adapter.startSession(...)`.
- Resolve `GatewayContext.sessionId` to the real `chat_sessions.id` for sandbox sessions, while external user-created profile tokens continue to resolve as `external-<tokenId>` (and receive a clear error if they call `workspace_file` without a bound chat session).
- Track the active assistant turn (`activeMessageId` or turn correlation ID per `sessionId`) while `adapter.sendPrompt(...)` is streaming so every `workspace_file` mutation is associated with the exact assistant message that produced it.

### 3. Top-Level `workspace_file` MCP Tool (`packages/mcp-gateway`, `apps/server`)
- Expose `workspace_file` in `packages/mcp-gateway/src/http-mcp.ts` (`tools/list` and `tools/call`) as a 4th top-level tool alongside `search_tools`, `execute`, and `web_search`.
- **Input schema**:
  - `operationType` (required enum): `'read' | 'edit' | 'new' | 'delete' | 'searchFilename' | 'searchFileContents'`
  - `path` (string): Relative workspace path (required for `read`, `edit`, `new`, `delete`; optional directory prefix for `searchFilename` / `searchFileContents`).
  - `content` (string): Full file content (required for `new`).
  - `oldText` (string) & `newText` (string): Targeted search-and-replace strings (required for `edit`), plus optional `replaceAll` (boolean, default `false`).
  - `query` (string): Filename glob/substring or content search pattern (required for `searchFilename` and `searchFileContents`).
  - `startLine` / `endLine` (optional integers for `read` pagination on large files).
- **Operation semantics**:
  - `read`: Reads a file via `WorkspaceManager.resolveSafePath` / `readFile` (with optional line slicing).
  - `new`: Creates a new file (creating parent directories as needed). Fails if the file already exists so agents cannot silently overwrite existing work.
  - `edit`: Performs targeted search-and-replace (`oldText` → `newText`). Fails if the file does not exist, if `oldText` is not found, or if `oldText` matches multiple times when `replaceAll` is false.
  - `delete`: Deletes an existing file via `WorkspaceManager.deleteFile`. Fails if the file does not exist.
  - `searchFilename`: Lists workspace files matching `query` (case-insensitive substring or glob) using `WorkspaceManager.listFiles`.
  - `searchFileContents`: Searches text files in the workspace for `query`, returning matching `{ path, line, text }` hits (capped to protect context).
- **Permissions**:
  - Allowed by default for chat sessions (`allow`), since every operation is strictly contained within the session's own workspace (or Project workspace) via `WorkspaceManager` canonical path containment.
  - Still passes through `ApprovalManager` / `evaluatePolicy` so per-profile Permission Layer rules (e.g., `workspace_file` or `workspace_file:delete`) can override it with `ask` or `deny`.

### 4. Version History & Compact Diff Storage (`apps/server/src/db/schema.ts`)
- Add `workspace_file_versions` table in SQLite / Drizzle:
  - `id` (text PK)
  - `sessionId` (text, indexed, FK → `chat_sessions.id`)
  - `messageId` (text, nullable, indexed — links the mutation to the assistant message)
  - `path` (text — normalized relative POSIX path)
  - `versionNumber` (integer — 1-based monotonic per `(sessionId, path)`)
  - `operation` (text — `'new' | 'edit' | 'delete'`)
  - `beforeContent` (text, nullable — `null` for `new`)
  - `afterContent` (text, nullable — `null` for `delete`)
  - `diffHunksJson` (text — precomputed compact unified diff hunks with 3 lines of context, only relevant changed lines)
  - `addedLines` (integer)
  - `removedLines` (integer)
  - `createdAt` (text ISO timestamp)
- **Diff computation**:
  - Compute line-level unified diff hunks with `contextLines = 3` (no full-file dumps in diffs; unchanged regions outside the 3-line context window are omitted).
  - For `new`, show added lines (capped/truncated gracefully for very large files if needed, with full content available in snapshot view). For `delete`, show removed lines.
- **API & SSE events**:
  - Emit an SSE event (e.g., `workspace:file_edited`) during streaming so the UI can show edited files live as the turn runs and persist them on the saved message.
  - `GET /api/sessions/:id/file-history?path=<relPath>` — returns all versions for `(sessionId, path)` ordered by `versionNumber` desc/asc, including `diffHunks`, `addedLines`, `removedLines`, `operation`, `messageId`, `createdAt`, plus current file content.
  - `GET /api/sessions/:id/edited-files` (or included in `GET /api/sessions/:id` message payload) — returns per-message edited file summaries (`path`, `operation`, `addedLines`, `removedLines`, `versionNumber`) so **Edited files** renders immediately on thread load/reload.

### 5. Web UI: "Edited files" & Right-Sidebar Tabbed File Viewer (`apps/web`)
- **Below assistant responses (`EditedFilesGrid.tsx` in `ChatWorkspace.tsx`)**:
  - Render a compact **Edited files** pill strip (approved `/metadesign` Option B) directly below any assistant message (`AssistantMessage`) that created, edited, or deleted workspace files.
  - Each pill shows an operation color dot (`created` / `edited` / `deleted`), relative file path, and `+N / -M` line counts.
  - Clicking a pill opens (or activates) a tab for that file in the right sidebar.
- **Right Sidebar File Tabs (`apps/web/src/components/WorkspaceFilePanel.tsx`)**:
  - Uses Option B's compact pill tab bar (operation icon + filename + close `×`) paired with Option A's top **Version select** dropdown.
  - Co-exists cleanly with existing right-sidebar modes (e.g., Bot subthreads).
  - **Header bar**: File path + **Version select** dropdown at the top.
  - **Default view**: Shows the latest full file content (or a "File deleted in vN" notice if the latest operation was `delete`).
  - **Version select options**:
    - `Current file (vN)` — full latest file content.
    - `Version history (all diffs)` — renders Option B's stacked version diff cards (`vN` down to `v1`) powered by `@pierre/diffs`, showing **only the relevant diff hunks** (3 lines of context) across every update in that thread.
    - Individual versions (`v1`, `v2`, …) — view that specific version's compact `@pierre/diffs` card.

---

## Requirements

### Functional Requirements
1. Docker sandboxes never mount session or project workspaces (`/workspace` bind mount removed).
2. All harnesses (`claude`, `pi`, `opencode`, `antigravity`, `codex`) can CRUD and search workspace files through the single top-level `workspace_file` MCP tool.
3. `workspace_file` enforces strict path containment via `WorkspaceManager` and scopes access to the calling session's resolved workspace (Project workspace if in a Project, else standalone Session workspace).
4. `new` fails if the target file already exists; `edit` uses targeted search-and-replace and fails on missing/ambiguous matches.
5. Every `new`, `edit`, and `delete` records a version entry in `workspace_file_versions` linked to `(sessionId, messageId, path)` with compact hunk diffs (3 lines context).
6. Assistant messages that mutated files render an **Edited files** section below the response with `created`/`edited`/`deleted` indicators and `+N/-M` line deltas.
7. Clicking an edited file opens a tab in the right sidebar showing the updated file, with a **Version select** at the top to switch to **Version history (all thread diffs)** or any individual version in that thread.

### Non-Goals
- Full IDE features (file tree explorer, inline code editor, embedded terminal).
- Cross-session or git-backed version history outside the current thread's `workspace_file_versions` records.
- Binary file diffing (binary files can still be managed via Library upload/download; `workspace_file` targets UTF-8 text files).

---

## Implementation & Testing Decisions
- **Diff utility**: Implement a lightweight, zero-dependency Myers/LCS line-diff helper in `packages/shared` (or `apps/server`) that produces structured hunks (`{ oldStart, oldLines, newStart, newLines, lines: Array<{ type: 'context' | 'add' | 'remove', text: string, oldLine?: number, newLine?: number }> }`) with `contextLines = 3`, so both server storage and UI rendering share one deterministic format.
- **Testing**:
  - Unit tests for `workspace_file` operations (`read`, `new`, `edit`, `delete`, `searchFilename`, `searchFileContents`), path-traversal rejection, `new`-on-existing error, `edit` ambiguity/not-found errors, and compact diff hunk generation (verifying unchanged lines outside 3-line context are excluded).
  - Unit tests verifying `buildDockerRunArgs` no longer mounts `/workspace`.
  - Server integration tests for session-scoped `/api/mcp` calling `workspace_file`, persisting `workspace_file_versions`, and serving `GET /api/sessions/:id/file-history`.
  - Web UI / component verification for **Edited files** below assistant responses, right-sidebar multi-tab switching, and **Version select** switching between latest file, stacked thread version history diffs, and individual versions.

---

## Vertical Implementation Slices

1. **Slice 1 — Remove Sandbox `/workspace` Mount & Add Session-Scoped MCP Identity**
   - Remove `workspaceDir` mount from `packages/sandbox/src/docker-manager.ts` and `POST /api/sandboxes/:harness/start`.
   - Update `apps/server` so sandbox MCP connections carry a session-scoped bearer token resolving to the real `chat_sessions.id` (and active turn `messageId`) in `GatewayContext`.
   - Update affected sandbox unit tests.
2. **Slice 2 — `workspace_file` Top-Level MCP Tool & Version History Persistence**
   - Add `workspace_file_versions` table to `apps/server/src/db/schema.ts` + migration.
   - Implement compact hunk diff utility (3-line context) and `workspace_file` handler (`read`, `edit`, `new`, `delete`, `searchFilename`, `searchFileContents`).
   - Expose `workspace_file` as a top-level tool in `packages/mcp-gateway/src/http-mcp.ts` and `McpGateway`.
   - Add `GET /api/sessions/:id/file-history` and include per-message edited file summaries in session payloads + SSE updates.
3. **Slice 3 — Web UI: "Edited files" Section & Right-Sidebar Tabbed File Viewer with Version History**
   - Render **Edited files** below assistant responses in `ChatWorkspace.tsx` (`created`/`edited`/`deleted` + `+N/-M`).
   - Build `WorkspaceFilePanel.tsx` in the right sidebar with multi-file tabs, latest file view, and **Version select** dropdown supporting **Version history (all thread diffs)** (compact hunks only) and per-version inspection.

---

## Acceptance Criteria
- [ ] Starting any sandbox container does not bind-mount `/workspace`.
- [ ] Any harness (`claude`, `pi`, `opencode`, `antigravity`, `codex`) can call `workspace_file` with `new`, `read`, `edit`, `delete`, `searchFilename`, and `searchFileContents` against its session's workspace.
- [ ] Calling `new` on an existing file or `edit` with a missing/ambiguous `oldText` returns a clear error without corrupting the file.
- [ ] After an assistant turn creates, edits, or deletes files, an **Edited files** section appears below the response with change indicators and `+N/-M` counts (and persists across page reload).
- [ ] Clicking an edited file opens a tab in the right sidebar showing the updated file.
- [ ] Clicking the **Version select** at the top lets the user view **Version history (all thread diffs)** showing only the relevant diff hunks across every update in that thread, or select an individual version.

---

## Progress
- [ ] Slice 1: Remove Sandbox `/workspace` Mount & Add Session-Scoped MCP Identity
- [ ] Slice 2: `workspace_file` Top-Level MCP Tool & Version History Persistence
- [ ] Slice 3: Web UI: "Edited files" Section & Right-Sidebar Tabbed File Viewer with Version History
