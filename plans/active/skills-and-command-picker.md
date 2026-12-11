---
title: Skills Library and Unified Command Picker
status: approved
draft_completed: true
implementation_approved: true
issues: [16]
created: 2026-12-11
---

# Skills Library and Unified Command Picker

## Problem Statement
Erneste's Identity Layer already supports injecting `.skills/` into a sandbox, but there is no user-facing **Skills Library** to import, pin, update, or assign skills to **Agent Profiles** and **Bots**, nor is there an inline composer picker to invoke commands (`/compact`) or skills (`$full-stop`) during a session.

## Goal
1. Build a **Skills Library** supporting both manual `SKILL.md` import and read-only Git sources (public HTTPS or private repos via encrypted PAT, starting with `ai-infra`), pinned to an exact Git commit revision.
2. Flag newer upstream commits and show a diff before updating — never silently replacing an installed revision.
3. Assign skills to **Agent Profiles** and **Bots** while respecting existing **Context Tier** filtering (`compact` / `standard` / `full`).
4. Add a unified command/skill popover above the prompt input (`/` for commands like `/compact`, `$` for skills available to the current session) with distinct icons/labels.
5. Implement `/compact` to compact the current session's working context without deleting the visible transcript or mutating durable Bot memory.

---

## Domain & Architecture

### Data Model (`apps/server/src/db/schema.ts` & `packages/shared`)
1. **`skill_sources` table**:
   - `id` (text PK), `name` (text), `kind` (`manual` | `git`)
   - `repoUrl` (text, nullable), `branch` (text, nullable), `encryptedToken` (text, nullable — AES-256-GCM via existing secret encryption for private repos)
   - `pinnedCommit` (text, nullable), `latestCommit` (text, nullable), `lastCheckedAt` (text, nullable)
   - `createdAt`, `updatedAt`
2. **`skills` table**:
   - `id` (text PK), `sourceId` (FK → `skill_sources.id`), `slug` (text, unique within source, e.g., `full-stop`)
   - `name` (text), `description` (text), `content` (text — raw `SKILL.md`), `sourcePath` (text, nullable)
   - `minContextTier` (`compact` | `standard` | `full`, default `standard`)
   - `pinnedCommit` (text, nullable), `createdAt`, `updatedAt`
3. **`agent_skills` / `bot_skills` join tables** (or polymorphic `skill_assignments` with `ownerType: 'agent' | 'bot'`, `ownerId`, `skillId`):
   - Controls which skills are available to an Agent Profile or Bot.

### Security & Invariants
- **Strict Revision Pinning**: Git imports always fetch and store the exact commit SHA (`pinnedCommit`). Checking for updates fetches metadata and computes a diff between `pinnedCommit` and `latestCommit`, requiring explicit operator approval to advance the pin.
- **No Privilege Escalation**: Explicitly invoking `$skill` loads that skill's instructions for the run; it never grants extra tools, changes Permission Layer rules, or bypasses `ask` approvals.
- **Honest `/compact`**: `/compact` compacts the active session's working context (via the harness adapter's compaction/handoff mechanism) without deleting messages from the visible transcript and without touching durable Bot memory. If the active harness does not support compaction, report that clearly.

### API Surface (`apps/server`)
- **Sources & Skills**:
  - `GET/POST /api/skill-sources`, `DELETE /api/skill-sources/:id`
  - `POST /api/skill-sources/:id/check-updates` (returns `hasUpdate`, `pinnedCommit`, `latestCommit`, and unified diff per changed `SKILL.md`)
  - `POST /api/skill-sources/:id/apply-update` (advances `pinnedCommit` and updates stored `SKILL.md` content)
  - `GET /api/skills`, `POST /api/skills/manual` (manual `SKILL.md` import), `DELETE /api/skills/:id`
- **Assignments**:
  - `PUT /api/agents/:id/skills` and `PUT /api/bots/:id/skills`
- **Session Execution**:
  - `POST /api/sessions/:id/compact` (runs working-context compaction, preserves visible transcript, appends a subtle system compaction marker)
  - Extend `POST /api/sessions/:id/messages` to accept `invokedSkillIds?: string[]` (validated against the session's assigned skills).

### Web UI (`apps/web`)
- **Skills Library (Settings → Skills)**:
  - Add Manual `SKILL.md` or Add Git Source (URL, optional branch, optional encrypted PAT for private repos).
  - Update badge on Git sources with newer commits + diff viewer modal + explicit **Update to `<sha>`** button.
  - Multi-select skill assignment in Agent Profile and Bot editors.
- **Unified Command & Skill Popover (`apps/web/src/components/ChatWorkspace.tsx`)**:
  - Typing `/` at token start opens the popover filtered to slash commands (e.g., `/compact`, with command icon/label).
  - Typing `$` opens the same popover filtered to skills assigned to the current session's Agent/Bot (e.g., `$full-stop`, with skill icon/label).
  - Keyboard navigation (↑/↓/Enter/Tab/Esc); selecting inserts the command or skill token.

---

## Requirements

### Functional Requirements
1. Manual `SKILL.md` import and read-only Git source import (public HTTPS + private repo via encrypted PAT).
2. Pin every Git import to an exact commit SHA; flag newer commits with a diff preview and require explicit user confirmation to update.
3. Assign skills to Agents and Bots; respect Context Tier filtering in the Identity Layer.
4. One unified popover above the prompt input for both `/` commands and `$` skills, showing only skills available to the current session.
5. Explicit `$skill` invocation injects instructions only (no tool/permission escalation).
6. `/compact` compacts working context without deleting visible transcript or altering Bot memory.

### Non-Goals
- Writable Git sync / pushing skill edits back to upstream repos.
- Executing arbitrary scripts bundled inside untrusted skill directories.

---

## Implementation & Testing Decisions
- **Testing**:
  - Unit tests for `SKILL.md` frontmatter/slug parsing, Git pin/diff/update state transitions, Context Tier filtering, and verifying `$skill` invocation does not alter Permission Layer decisions.
  - Integration tests for `/api/skill-sources`, `/api/skills`, `/api/sessions/:id/compact` (verifying transcript rows remain intact), and rejecting unassigned skill IDs.
  - Web component tests for unified `/` and `$` popover filtering and keyboard selection.

---

## Vertical Implementation Slices

1. **Slice 1 — Schema, Manual Import & Git Pinned Source Service**
   - Add `skill_sources`, `skills`, and `skill_assignments` tables.
   - Implement manual `SKILL.md` import, read-only Git clone/fetch (with optional encrypted PAT), SHA pinning, update check, and diff generation.
2. **Slice 2 — Identity Layer Integration & `/compact` Endpoint**
   - Wire assigned skills into `generateIdentityLayer` respecting `ContextTier`.
   - Implement `POST /api/sessions/:id/compact` and `invokedSkillIds` validation on message send.
3. **Slice 3 — Web UI: Skills Library & Unified `/` / `$` Composer Popover**
   - Build Settings → Skills (import, diff preview, update approval) and Agent/Bot skill assignment pickers.
   - Build the unified composer popover above the prompt input for `/` commands and `$` skills.

---

## Acceptance Criteria
- [x] Import a skill manually via `SKILL.md` and import a read-only Git repo (e.g., `ai-infra`) pinned to a specific commit SHA.
- [x] When upstream advances, Erneste flags the update and displays a diff without auto-updating until approved.
- [x] Typing `/` surfaces `/compact` and typing `$` surfaces only skills assigned to the current session's Agent/Bot in the same popover.
- [x] Invoking `$skill` loads its instructions without granting extra tools or bypassing `ask` approvals.
- [x] Running `/compact` compacts working context while preserving the full visible transcript.

---

## Progress
- [x] Slice 1: Schema, Manual Import & Git Pinned Source Service
- [x] Slice 2: Identity Layer Integration & `/compact` Endpoint
- [x] Slice 3: Web UI (Skills Library & Unified Composer Popover)
