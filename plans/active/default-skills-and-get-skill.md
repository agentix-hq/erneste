---
title: Built-in Default Skills ($create_document / /document) and get_skill MCP Tool
status: approved
draft_completed: true
implementation_approved: true
created: 2026-12-18
---

# Built-in Default Skills (`$create_document` / `/document`) and `get_skill` MCP Tool

## Problem Statement
Agents can already create and edit files in the session workspace via the `workspace_file` MCP tool (`new`, `edit`, `read`, `delete`, `searchFilename`, `searchFileContents`), but:
1. There is no built-in default skill instructing agents to create workspace Markdown files for documents.
2. There is no name-only skill advertisement in the turn-1 prompt, nor an on-demand `get_skill` MCP tool for harnesses that do not auto-discover `/agents/<agent-id>/.skills/<slug>.md` or when a skill is not explicitly invoked via `$slug` in chat.

## Goal
1. Introduce **code-defined built-in skills** that are automatically enabled for all **Agent Profiles** and **Bots** by default, with per-agent/bot opt-out.
2. Add the **`create_document`** built-in skill instructing agents to create a Markdown (`.md`) file in the session workspace for each document using `workspace_file` (`new`, `edit`, `read`, `searchFilename`, `searchFileContents`).
3. Advertise available skills **by slug/name only** in the turn-1 / handoff prompt across all **Context Tiers** (`compact`, `standard`, `full`).
4. Expose a **`get_skill`** MCP tool on the **MCP Gateway** so any harness can fetch a skill's full content by `slug` on demand (covering both built-in and assigned Skills Library skills).
5. Surface `create_document` in **Skills Settings** (read-only `Built-in` badge), in the **`$` skill picker** (`$create_document`), and as **`/document`** in the **`/` command picker**.

---

## Domain & Architecture

### 1. Built-in Skills & Per-Agent/Bot Opt-Out (`apps/server/src/skills.ts`, `apps/server/src/db/schema.ts`, `packages/shared`)
- **Code-defined built-in registry**:
  - Define built-in skills (starting with `create_document`) in code (e.g. `BUILTIN_SKILLS` in `apps/server/src/skills.ts`), with `sourceKind: 'builtin'`, `id: 'builtin:create_document'`, `slug: 'create_document'`, `minContextTier: 'compact'`.
  - Built-in skills are read-only in Skills Settings (`isBuiltin: true`) and cannot be deleted or edited via `/api/skills/:id`.
- **Default-enabled with opt-out**:
  - Rather than requiring manual assignment for every new agent/bot, built-in skills are included by default in `skillsService.getAssignedSkills(ownerType, ownerId)` unless explicitly opted out.
  - Persist opt-outs in `skill_assignments` (e.g. `disabled` boolean or a `skill_opt_outs` table keyed by `(ownerType, ownerId, skillId)`), and expose them in `GET/PUT /api/agents/:id/skills` and `GET/PUT /api/bots/:id/skills` so the Agent Profile / Bot modal can toggle them off/on cleanly.
- **`create_document` skill content**:
  - Instructs the agent to:
    - Create one Markdown (`.md`) file in the session workspace per document using `workspace_file` (`operationType: "new"`), rather than dumping long standalone documents only in chat.
    - Use descriptive, kebab-case filenames (e.g. `architecture-overview.md`, `meeting-notes.md`) and clear Markdown headings.
    - Use `workspace_file` (`operationType: "edit"` or `"read"` / `"searchFilename"` / `"searchFileContents"`) when updating or referencing existing workspace documents.
    - Briefly summarize or link the created/updated workspace file(s) in the chat reply.

### 2. Name-Only Turn-1 Advertisement (`apps/server/src/context-tier.ts`, `apps/server/src/app.ts`)
- Add a helper (e.g. `buildAvailableSkillsBlock({ slugs })` in `apps/server/src/context-tier.ts`) that renders strictly the **skill slugs/names only** across all **Context Tiers** (`compact`, `standard`, `full`):
  ```text
  Available skills (call `get_skill` with a `slug` to load instructions when needed):
  create_document, ...
  ```
- Filter the advertised slugs by `ContextTier` (matching `generateIdentityLayer` tier eligibility) and inject this block on turn 1 / handoff alongside `availableToolsBlock` in `apps/server/src/app.ts`.
- Keep `generateIdentityLayer` writing `.skills/<slug>.md` and keep `<invoked-skill slug="...">` injection for explicit `$slug` / `/document` user invocations.

### 3. `get_skill` MCP Tool (`packages/mcp-gateway`)
- Add a `SkillLookupProvider` interface (mirroring `WorkspaceFileProvider` in `packages/mcp-gateway/src/workspace-file-tools.ts`):
  - `getSkill(ctx: { profileId: string; sessionId: string; tier: ContextTier }, slug: string): Promise<{ slug: string; name: string; content: string } | null>`
- Register `get_skill` in `packages/mcp-gateway/src/http-mcp.ts` (`tools/list` and `tools/call`) and `McpGateway` (`packages/mcp-gateway/src/gateway.ts`):
  - Input schema: `{ slug: string }` (required).
  - **Fail-closed & scoped**: Only returns skills that are currently enabled for `ctx.profileId` (built-in non-opted-out + assigned Skills Library skills) AND eligible under `ctx.tier`.
  - Respects `Permission Layer`: if a `deny` rule matches `get_skill` (or `get_skill:<slug>`), fail closed; `ask` routes through `ApprovalManager`; default decision is `allow` (like `workspace_file` when no explicit rule overrides it).
  - Returns `{ error: "Skill not found or not available for this agent" }` (or throws a clean MCP error) if the slug is unassigned or filtered out by tier.
- Wire `skillsService` into `McpGateway` in `apps/server/src/runtime.ts`.

### 4. Web UI: Skills Settings, `$create_document`, and `/document` (`apps/web`)
- **Skills Settings (`apps/web/src/components/SkillsSettings.tsx`)**:
  - Display built-in skills with a `Built-in` badge and no delete button.
- **Agent Profile / Bot Skill Assignment (`apps/web/src/components/AgentProfileModal.tsx`)**:
  - Show built-in skills checked by default; unchecking persists the opt-out.
- **Unified Command & Skill Popover (`apps/web/src/lib/command-picker.ts`, `apps/web/src/components/ChatWorkspace.tsx`)**:
  - `$create_document` appears in the `$` skill picker whenever enabled for the active agent.
  - Add `/document` to `DEFAULT_SLASH_COMMANDS` in `command-picker.ts` (description: e.g. `Create or update a Markdown document in the workspace`).
  - When `/document` is submitted in `ChatWorkspace.tsx`, attach `builtin:create_document` to `invokedSkillIds` (if enabled for the agent) so the full `create_document` skill is injected immediately on that turn via `<invoked-skill>`, just like `$create_document`.

---

## Requirements

### Functional Requirements
1. `create_document` is available by default to all Agent Profiles and Bots, including newly created ones, unless explicitly opted out.
2. Turn-1 / handoff prompts list available skill slugs by name only across all Context Tiers (`compact`, `standard`, `full`).
3. `get_skill(slug)` is exposed via the Erneste MCP Gateway and returns the skill's `slug`, `name`, and `content` only if it is enabled for the session's agent and eligible for the session's Context Tier.
4. `create_document` instructs agents to create one `.md` file per document in the workspace using `workspace_file` (`new`, `edit`, `read`, `searchFilename`, `searchFileContents`).
5. `/document` appears in the `/` command picker and `$create_document` appears in the `$` skill picker; both work in `ChatWorkspace` and Skills Settings shows built-in skills as read-only.

### Non-Goals
- Adding a separate `search_skills` MCP tool (turn-1 already advertises available slugs).
- Supporting user editing/deletion of built-in skill markdown via the UI.
- Changing how explicit `$slug` `<invoked-skill>` injection or `.skills/<slug>.md` generation works.

---

## Implementation & Testing Decisions
- **Unit & Integration Tests**:
  - `apps/server/test/skills.test.ts`: Test built-in skill listing, default inclusion on new agents/bots, per-agent opt-out/re-enable, and protection against deleting built-in skills.
  - `packages/mcp-gateway/test/`: Test `get_skill` returns enabled + tier-eligible skills, rejects unassigned/tier-ineligible/unknown slugs, and respects `Permission Layer` `deny`/`ask`/`allow` rules.
  - `apps/server/test/skills-api.test.ts`: Test turn-1 prompt includes name-only `Available skills` block (without full skill body), `/api/agents/:id/skills` opt-out round-trip, and `get_skill` end-to-end through `McpGateway`.
  - `apps/web/test/unified-command-popover.test.ts`: Test `/document` command filtering/selection alongside `/compact` and `$create_document`.
- **Typecheck & Build**:
  - Run `bun test`, `bun run typecheck`, and `bun run --cwd apps/web build`.

---

## Vertical Implementation Slices

1. **Slice 1 — Built-in Skills Registry & Per-Agent/Bot Opt-Out (`packages/shared`, `apps/server`)**
   - Add `isBuiltin` flag to shared `Skill` type and `BUILTIN_SKILLS` (`create_document`) in `skills.ts`.
   - Persist opt-outs in SQLite and update `getAssignedSkills` / `setAssignedSkills` + API routes so built-ins are enabled by default and can be toggled per agent/bot.
2. **Slice 2 — `get_skill` MCP Tool & Name-Only Turn-1 Advertisement (`packages/mcp-gateway`, `apps/server`)**
   - Add `get_skill` to `McpGateway` and `http-mcp.ts` with `SkillLookupProvider` and Permission Layer checks.
   - Add `buildAvailableSkillsBlock` in `context-tier.ts` (slugs only on all tiers) and inject it in `app.ts` on turn 1 / handoff; wire `skillsService` into `McpGateway` in `runtime.ts`.
3. **Slice 3 — Web UI: Built-in Badge, `$create_document`, and `/document` (`apps/web`)**
   - Update `SkillsSettings.tsx` for read-only `Built-in` skills.
   - Add `/document` to `DEFAULT_SLASH_COMMANDS` in `command-picker.ts` and handle `/document` invocation in `ChatWorkspace.tsx`.

---

## Acceptance Criteria
- [ ] New and existing agents receive `create_document` by default without manual assignment, and can opt out per agent/bot.
- [ ] Turn-1 / handoff prompt includes only skill slugs (no skill bodies or descriptions) for all context tiers.
- [ ] Any harness can call `get_skill({ slug: "create_document" })` over MCP and receive the full skill markdown; unassigned or tier-excluded slugs are rejected.
- [ ] `create_document` clearly directs agents to use `workspace_file` (`new`, `edit`, `read`, etc.) to create/update `.md` files in the workspace.
- [ ] `/document` works from the `/` command picker and `$create_document` works from the `$` skill picker; Skills Settings shows `Built-in` read-only state.
- [ ] `bun test`, `bun run typecheck`, and `bun run --cwd apps/web build` pass.

## Progress
- [x] Draft specification created (`plans/active/default-skills-and-get-skill.md`)
- [x] User approval for implementation
- [ ] Slice 1 — Built-in Skills Registry & Opt-Out
- [ ] Slice 2 — `get_skill` MCP Tool & Name-Only Turn-1 Advertisement
- [ ] Slice 3 — Web UI (`Built-in` badge, `$create_document`, `/document`)
