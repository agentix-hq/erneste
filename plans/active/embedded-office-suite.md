---
title: Embedded Office Suite (Docs, Sheets, Slides)
status: draft
draft_completed: true
implementation_approved: false
issues: []
created: 2026-12-23
---

# Embedded Office Suite (Docs, Sheets, Slides)

## Problem Statement
Existing AI platforms handle document collaboration poorly—revising a Google Doc often produces a duplicate copy or dumps raw text into chat rather than editing the document in place. Erneste's right side panel currently has a file viewer and Markdown renderer, but lacks a rich, in-place editable document/spreadsheet/presentation suite that agents and users can co-edit seamlessly.

## Goal
Provide an **Embedded Office Suite** (Docs, Sheets, Slides) directly inside Erneste's right-hand side panel using modular, modifiable web-native toolkits:
1. **In-Place Side-by-Side Editing**: Agents create and revise documents directly in place rather than duplicating files or dumping full rewrites into chat.
2. **Built-in Version History**: Track and inspect every revision over time, integrating with Erneste's existing thread/workspace version history (`workspace_file_versions`).
3. **Selective Agent Permissions**: Document creation and editing tools are **not** enabled for all agents by default; access is granted selectively via Tool Policies.

---

## Domain & Architecture

### 1. Modular Web-Native Toolkits & File Distinction (`apps/web`)
Draw a clear boundary between lightweight **Markdown files (`.md`)** (handled by `workspace_file` and the existing Markdown viewer) and full **Embedded Office Suite documents** stored in the session/Project workspace with dedicated structured extensions (so they still live in Library and `workspace_file_versions`):
- **Docs (`.edoc.json`, `.docx`/PDF export)**: Rich block/word-processor editor (e.g., **TipTap** or **BlockNote** with full formatting, tables, comments, page layout)—distinct from plain `.md` files.
- **Sheets (`.esheet.json`, `.xlsx`/`.csv` import/export)**: Web spreadsheet toolkit (e.g., **Univer** or **Luckysheet**) backed by structured workbook JSON.
- **Slides (`.eslides.json`, `.pptx`/PDF export)**: Web presentation toolkit (e.g., **Univer Slides** or **Reveal/Slidev**) backed by structured slide deck JSON.

### 2. Office MCP Tools (`packages/mcp-gateway`, `apps/server`)
- Expose structured, in-place editing operations (e.g., `office_doc`, `office_sheet`, `office_slide` or unified `office` tool with format-specific operations: section/block edit, cell/range update, formula set, slide insert/update).
- **Permissions**: Disabled (`deny`) by default on new agents unless explicitly enabled in the agent's Tool Policy.
- **Live Edit & Instant Revert**: When an agent's Tool Policy allows Office editing, in-place edits apply immediately in real time (with live SSE highlight and one-click revert in Version History); agents with `ask` policy pause for approval first.

### 3. Version History (`apps/server/src/db/`)
- Reuse/extend `workspace_file_versions` so every user save or agent edit records a monotonic version (`v1`, `v2`, …) with compact diffs and one-click version inspection/restore in the right-panel header.

---

## Requirements

### Functional Requirements
1. Users can create, view, and edit Docs, Sheets, and Slides in the right side panel alongside chat.
2. Agents with permission can edit the active document **in place** without creating duplicate files.
3. Every revision is tracked in version history with inspect/restore support.
4. Office creation/editing capabilities are opt-in per agent via Tool Policies.

### Non-Goals
- Building a spreadsheet/document engine from scratch.
- Hosting heavy server-side office suites (OnlyOffice/Collabora) in v1.
- Real-time multi-user Google Docs CRDT collaboration across different users in v1.

---

## Vertical Implementation Slices

1. **Slice 1 — Rich Docs (TipTap/BlockNote) + In-Place Agent Edits**
   - Embed rich Docs editor in the right panel, wire structured in-place agent editing MCP tool, live SSE updates, and version history.
2. **Slice 2 — Sheets (Univer/Luckysheet) + Cell/Formula MCP Tools**
   - Embed Sheets editor in the right panel, wire cell/range/formula MCP tools, version snapshots, and CSV/XLSX import/export.
3. **Slice 3 — Slides + Export & Selective Permission Presets**
   - Embed Slides editor/previewer, wire slide-level MCP tools, and verify opt-in permission defaults across default Agent Profiles.

---

## Testing Decisions & Acceptance Criteria
- **Unit tests**: In-place patch/edit semantics for Docs blocks, Sheet cells/ranges, and Slide items; default `deny` permission enforcement for agents without Office access.
- **Integration tests**: Agent edits an open document in place → version increments → UI reflects update without duplicating the file.
- **UI verification**: Side-by-side chat + Office panel layout is responsive, version dropdown switches cleanly, and visual hierarchy matches `DESIGN.md`.

---

## Progress
- [ ] Slice 1: Rich Docs (TipTap/BlockNote) + In-Place Agent Edits
- [ ] Slice 2: Sheets (Univer/Luckysheet) + Cell/Formula MCP Tools
- [ ] Slice 3: Slides + Export & Selective Permission Presets
