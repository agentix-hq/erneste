---
title: Chat Artifact Panel
status: draft
draft_completed: true
implementation_approved: false
issues: []
created: 2026-12-11
---

# Chat Artifact Panel

## Problem Statement
When an assistant returns a substantial code block, Markdown document, or HTML snippet in a chat message, reading it inline inside the narrow message column is cramped, and there is no quick way to preview rendered Markdown/HTML or explicitly save it into the session's or Project's persistent workspace files.

## Goal
Add a lightweight **Chat Artifact Panel** in the right-hand workspace pane:
1. Allow opening any code block from a chat message in the right panel.
2. Provide a clean **Preview** mode for Markdown and HTML (sandboxed iframe for HTML) alongside raw code view with copy support.
3. Provide an explicit **Save to Files** action that writes the artifact to the active Project workspace or standalone Session workspace (integrating with Plan 1 `#9/#17`).
4. Keep the right-panel Artifact view strictly separate from the Bot's right-panel child-thread view (`#18`), and keep scope focused (no terminal, no full coding-agent IDE).

---

## Domain & Architecture

### Web UI (`apps/web`)
- **Code Block Trigger (`MarkdownRenderer.tsx`)**:
  - Add an **Open in panel** button on fenced code blocks in assistant messages.
- **Right Panel Host (`ChatWorkspace.tsx`)**:
  - Support mutually exclusive right-panel modes: `closed` | `artifact` | `bot_subagent` (ensuring Artifact preview and Bot child-thread surfaces are distinct views).
- **Artifact Panel Component (`apps/web/src/components/ArtifactPanel.tsx`)**:
  - Header: filename/language badge, **Code | Preview** toggle (for `markdown` / `md` / `html`), **Copy**, **Save to Files**, and **Close**.
  - **HTML Preview**: Render inside a sandboxed `<iframe sandbox="allow-scripts">` (no `allow-same-origin`) so previewed HTML cannot access Erneste's cookies, localStorage, or API.
  - **Markdown Preview**: Render using Erneste's existing `MarkdownRenderer`.
  - **Save to Files**: Prompts for a relative filename (e.g., `report.md` or `mockup.html`) and uploads via Plan 1's `POST /api/library/files/upload` into the current session's owning workspace (Project or standalone Session).

---

## Requirements

### Functional Requirements
1. Open any message code block in the right panel.
2. Preview Markdown and HTML safely (sandboxed iframe for HTML) and toggle back to raw code.
3. Explicitly save the artifact into the active Project or standalone Session workspace via **Save to Files**.
4. Distinct right-panel view from Bot child-thread steering (`#18`).

### Non-Goals
- Embedded terminal, file tree browser, or full coding-agent IDE.
- Automatic background saving of every code block without user action.

---

## Vertical Implementation Slices

1. **Slice 1 — Artifact Panel Component & Safe HTML/Markdown Preview**
   - Build `ArtifactPanel.tsx` with Code/Preview toggle, sandboxed HTML iframe, Markdown preview, and Copy.
2. **Slice 2 — Message Code Block Trigger & Save to Files Integration**
   - Add **Open in panel** button to `MarkdownRenderer.tsx`, wire right-panel mode switching in `ChatWorkspace.tsx`, and connect **Save to Files** to the workspace/Library upload API.

---

## Acceptance Criteria
- [ ] Clicking **Open in panel** on a code block opens it in the right panel without disrupting the chat stream.
- [ ] Markdown and HTML blocks render in Preview mode (with HTML isolated in a sandboxed iframe).
- [ ] Clicking **Save to Files** saves the artifact into the active Project or standalone Session workspace and makes it visible in the Library.
- [ ] No terminal or IDE chrome is added; the view remains distinct from the Bot child-thread panel.

---

## Progress
- [ ] Slice 1: Artifact Panel Component & Safe HTML/Markdown Preview
- [ ] Slice 2: Message Code Block Trigger & Save to Files Integration
