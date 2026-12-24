---
title: Direct Integrations, Draft Proposals & GenUI View Templates
status: draft
draft_completed: true
implementation_approved: false
issues: []
created: 2026-12-23
---

# Direct Integrations, Draft Proposals & GenUI View Templates

## Problem Statement
External MCP services (such as Heaper, GitHub, Linear, or Home Assistant) currently feel second-class compared to local workspace files:
1. Users cannot `@`-mention external documents directly in the chat input bar.
2. When an agent reads external MCP resources or local files during a turn, there is no **Related Files** surface to inspect what was read.
3. Mutating MCP calls (e.g., `heper.create_document`) trigger raw JSON approval cards that are awkward to review.
4. Writing bespoke UI code for every external MCP integration does not scale, nor should the agent regenerate UI code on every turn.

## Goal
Introduce a **Unified Resource Binding** layer under **Direct Integrations** that connects external MCP services to four tightly integrated UX surfaces:
1. **Direct Integrations Configuration**: A new section in the tool server configuration modal to define and edit resource bindings.
2. **Inline `@` Mentions in Chat Input**: Typing `@` surfaces external resources from any configured server whose read/search tool the active agent has access to, attaching them directly to prompt context.
3. **"Related Files" Tab & Read-Only Viewer**: Alongside **Edited Files** below each assistant message, display a **Related Files** tab listing local files and external MCP resources read during that turn; clicking opens a read-only viewer in the right side panel.
4. **Right-Sidebar Draft Proposals**: Intercept configured mutating MCP calls as structured **Draft Proposals** rendered as proper UI components in a right-sidebar tab (not raw JSON cards and not side-by-side diffs) for user review and approval.
5. **GenUI View Templates**: Allow an agent to design a versioned workspace-default layout **once** per resource type `(connector, type, ID)`—stored in Direct Integrations—and reuse it automatically across Related Files, inline links, and Draft Proposals.

---

## Domain & Architecture

### 1. Unified Resource Binding Schema (`apps/server/src/db/`)
- Per MCP server / connector, store `direct_integration_bindings`:
  - `id`, `serverId`, `resourceType` (e.g., `document`, `pull_request`, `automation`), `displayName`, `icon`
  - `searchTool` / `readTool` (for `@` mentions and Related Files resolution)
  - `draftTools` (list of mutating tools such as `create_document`, `update_document` to intercept as Draft Proposals)
  - `urlPatterns` (optional regex/matchers to normalize recognized links to `(connector, type, ID)`)
  - `activeViewTemplateId` (nullable FK → versioned GenUI View Template; falls back to Markdown/key-value viewer)

### 2. Inline `@` Mentions — Hybrid Index + Live Search (`apps/web` + `apps/server`)
- **T3 Code-style Composer UX (`ChatInputBar`)**: Typing `@` opens an instant inline fuzzy picker above the cursor with keyboard navigation; selecting inserts a compact inline `@pill` (`(connector, type, ID)`).
- **Lightweight Metadata Table (`direct_integration_resources`)**: Stores metadata only (`connector`, `type`, `externalId`, `title`, `subtitle`, `url`, `updatedAt` — never full document bodies), filtered by `(userId, serverId)` and the active agent's Tool Policy.
  - Updated passively whenever an agent reads or creates a resource via MCP.
  - Optional staggered, low-priority background sync (e.g., every 10–15 min, capped to recent/active items) for bindings with a `listTool`.
- **Live Fallback & Fetch on Send**: Typing `@` queries local workspace files + `direct_integration_resources` immediately (<15ms) and merges debounced live `searchTool` results for unindexed/brand-new items. Full content is fetched via `readTool` on send.

### 3. "Related Files" & Read-Only Right-Panel Viewer (`apps/web` + `apps/server`)
- Track read operations per assistant turn (both `workspace_file:read` and bound MCP `readTool` calls) and persist them on the message.
- Render a **Related Files** tab alongside **Edited Files** below each assistant message with compact resource cards.
- Clicking a card opens the resource in a **read-only viewer** in the right side panel, using the active **View Template** if configured or falling back to a clean Markdown/document viewer (always keeping an **Open original** link when a URL exists).

### 4. Draft Proposals (`packages/mcp-gateway`, `apps/server`, `apps/web`)
- When an agent calls a mutating tool bound as a draft tool (and policy is `ask` or draft-gated), Erneste creates a **Draft Proposal** record instead of showing a raw JSON approval card.
- The Draft Proposal opens in a dedicated **Drafts** tab in the right sidebar, rendered as a **read-only structured UI component** in v1 (using the resource's View Template or a clean document/form preview) with **Approve & Execute** and **Reject** (with optional feedback so the agent revises). Direct inline field editing in the Draft UI is deferred to v2.

### 5. GenUI View Templates (One-Time Agent Design)
- Designing and activating a View Template are separate steps; templates are versioned workspace defaults per `(connector, type)`.
- Reuses authorized data from the turn or cache (or reads on open); without a template or access, falls back to a normal link without leaking metadata.
- First validation targets: two different GitHub PRs (including unauthorized private PR non-leakage) and Heaper/Home Assistant.

---

## Requirements

### Functional Requirements
1. Users can configure and edit Direct Integration bindings in the existing tool server configuration modal.
2. `@` mentions in chat input only surface resources from servers the active agent is permitted to read.
3. Assistant messages show a **Related Files** tab alongside **Edited Files** for both local and external read resources.
4. Mutating calls on bound draft tools render as structured right-sidebar **Draft Proposals** rather than raw JSON approval cards.
5. View Templates normalize `(connector, type, ID)` without guessing from plain names in v1 and never leak unauthorized metadata.

### Non-Goals
- Side-by-side diff UI for Draft Proposals (explicitly excluded; Draft Proposals are structured approval components).
- Regenerating UI layouts per link on every turn.

---

## Vertical Implementation Slices

1. **Slice 1 — Resource Binding Schema & Tool Server Config Modal**
   - DB schema + CRUD API for `direct_integration_bindings` and "Direct Integrations" section in the tool server modal.
2. **Slice 2 — Inline `@` Mentions & Related Files Tab**
   - Permission-checked `@` mention autocomplete in `ChatInputBar`, per-turn read tracking, **Related Files** tab below messages, and right-panel read-only Markdown viewer.
3. **Slice 3 — Right-Sidebar Draft Proposals**
   - Intercept bound mutating MCP calls into Draft Proposal records, render structured approval UI in the right sidebar, and wire Approve/Reject back to `ApprovalManager`.
4. **Slice 4 — GenUI View Templates Integration**
   - Versioned View Template storage, `(connector, type, ID)` normalization, activation flow, and rendering inside Related Files, inline previews, and Draft Proposals.

---

## Testing Decisions & Acceptance Criteria
- **Unit tests**: `(connector, type, ID)` normalization, permission filtering for `@` mentions, fail-closed non-leakage on unauthorized resources, Draft Proposal state transitions.
- **Integration tests**: End-to-end Heaper/GitHub read → Related Files card → right-panel viewer; mutating tool → right-sidebar Draft Proposal → Approve executes underlying MCP tool.
- **UI verification**: Clean visual hierarchy for Related Files cards, read-only viewer, and right-sidebar Draft Proposal component.

---

## Progress
- [ ] Slice 1: Resource Binding Schema & Tool Server Config Modal
- [ ] Slice 2: Inline `@` Mentions & Related Files Tab
- [ ] Slice 3: Right-Sidebar Draft Proposals
- [ ] Slice 4: GenUI View Templates Integration
