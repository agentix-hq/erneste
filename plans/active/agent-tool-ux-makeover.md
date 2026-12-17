# Agent Tool UX Makeover

- **Status**: Draft (awaiting approval to implement)
- **Metadesign Proposal**: `/metadesign/proposals/agent-tool-ux-makeover` (Variant A)
- **Scope**: Named per-agent **Tool Policies** with forking/inheritance, fallback + per-tool permission overrides, inline-expanding policy cards in `AgentProfileModal`, session-sticky Tool Policy switcher in `ChatInputBar`, MCP `ToolAnnotations` (read/write/destructive hints), and batch `search_tools`.

## 1. Domain Model & Glossary Alignment

Add **Tool Policy** to `GLOSSARY.md`:
- **Tool Policy**: A named, per-**Agent Profile** permission preset defining which tools an agent may use and under what action (`allow` / `ask` / `deny`). An Agent Profile can have multiple Tool Policies (with one marked as default), but **only one Tool Policy is active per user message**.
- **Forked Tool Policy**: A Tool Policy that inherits all tool rules and overrides from a parent Tool Policy (`parentPolicyId`) on the same Agent Profile, adding new tools or overriding conflicting rules (child wins over parent). Cycles are rejected at validation time.
- **Fallback Permission & Local Overrides**: Each Tool Policy has a `fallbackAction` (`allow` | `ask` | `deny`) applied to all tools included in that policy unless a specific tool/pattern has a local permission override. Any tool not matched by the active Tool Policy (or its ancestor chain) defaults to `deny` (fail-closed).
- **Session Active Tool Policy**: Each **Session** starts with its Agent Profile's default Tool Policy and persists whichever Tool Policy the user selects in the **Composer (`ChatInputBar`)** for subsequent messages in that Session.

## 2. Target UX (Locked to Proposal A)

### Agent Profile Modal → Tool Policies
- **Closed policy card**: One unified card per policy showing:
  - Left: **Bold policy name**, optional `GitFork` icon to the right of the name if forked, and up to 2–3 tool pattern chips (with local override icon if set) + `+N more`.
  - Right: Fallback permission badge (with action icon), **Edit** (`Pencil`) icon button, and **`⋮` (`MoreVertical`)** dropdown (`Edit`, `Delete`).
- **Inline downward-only expansion**: Clicking a policy card (or `+ Add tool policy...`) keeps the top row pinned and smoothly expands downwards (`200ms ease-out`) into the edit card:
  - **Top header**: `IconPickerPopover` (`hatMode="none"`, optional custom icon falling back to the policy's fallback permission icon) to the left of the inline `Policy name` input + `[GitFork] Forked from [Select]` on the right.
  - **Unified selection + search area** (no divider line between them):
    - Selected tool badges on top; clicking a badge focuses it (accent border) for per-tool permission override.
    - Each badge with a local override shows its permission icon to the left of `×`.
    - Dedicated full-width `Search servers, plugins, or tools...` input directly below.
  - **Collapsible provider sections**:
    - Sticky provider headers (`top-0`, solid background, zero gap above) showing `> Provider (selected/total) [MCP/PLUGIN]` on the left and smaller `Select all` (hover-only when 0 selected) / `Deselect all` (always visible when >0 selected) on the right.
    - Flush tool rows (no left indent) with checkbox, monospace short tool name, normal-font description on a second line, and right-aligned MCP access-kind icon (`Eye` read-only, amber `Pencil` write, rose `Trash2` destructive).
  - **Permission section**:
    - Label reads **`Fallback permission`** by default, switching to **`Selected tools permission (N)`** when 1+ tool badges are focused.
    - Segmented `allow` / `ask` / `deny` control with icons to the left of each option.
  - **Footer**: `Cancel`, `Clear (N)`, and **`Save tool policy`** (saves and collapses back into the card).
- **Modal footer**: **`Save changes`** on the right (disabled when there are no unsaved modal changes).

### Tool Provider Icons (`SettingsModal`)
- Add an optional `icon` field to Tool Providers (MCP servers & Plugins) in the Add/Edit dialog, with a live avatar preview.
- When no icon is configured, automatically render a 1–2 letter **initials avatar** (e.g., `LI` for Linear, `HA` for Home Assistant).
- In Tool Policy cards and edit-card tool chips, render `[ProviderAvatar]` on the left + the short tool name (stripping the `Provider.` prefix) on the right, keeping multi-tool badges compact and scannable.

### Composer (`ChatInputBar`)
- Add an icon-only **Tool Policy switcher** trigger to the **right of the model selector** in `.composer-actions`, showing the active policy's icon (with a hover tooltip for the policy name).
- Clicking opens a portaled popover:
  1. The agent's **default Tool Policy** is pinned at the top (with a star indicator).
  2. Directly nested underneath it in a tree branch: **Read-Only**, **Ask**, and **Write** quick overrides (layered on top of the default policy) — **hidden if the default policy only contains read-only tools**.
  3. Below a divider: the agent's other named Tool Policies (with fork icon indicators).
- Selecting an entry updates the Session's active Tool Policy / quick-override mode (sticky for that Session).

## 3. Backend, Storage & MCP Gateway Changes

1. **SQLite Schema & Migration** (`apps/server/src/db/`):
   - Add `tool_policies` (`id`, `agent_profile_id`, `name`, `parent_policy_id`, `fallback_action`, `is_default`, `created_at`, `updated_at`).
   - Add `tool_policy_rules` (`id`, `policy_id`, `tool_pattern`, `action_override` nullable — null means inherit policy `fallback_action`).
   - Add `active_tool_policy_id` column on `sessions` (nullable; falls back to agent's default policy).
   - Data migration: convert existing `permission_rules` per agent into a default `"Default"` Tool Policy so existing agents keep identical behavior.
2. **Effective Policy Resolution** (`packages/mcp-gateway/`):
   - Resolve `parentPolicyId` chain (root → child) with cycle detection; child rules/overrides win over parent; within a single policy, exact tool match > provider wildcard > `*`.
   - Enforce fail-closed `deny` for tools not matched by the active policy.
3. **MCP `ToolAnnotations` Forwarding** (`packages/mcp-gateway/` & tool catalog API):
   - Preserve `annotations` (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`) on `ToolDefinition` and expose `description` + derived `accessKind` (`read` | `write` | `destructive`) in the tool catalog endpoint.
4. **Batch `search_tools`** (`packages/mcp-gateway/src/http-mcp.ts`, `gateway.ts`, `apps/server/src/context-tier.ts`):
   - Support `names?: string[]` alongside `query?: string` in `search_tools` and update the `context-tier.ts` prompt hint so agents can inspect multiple tools in a single call.

## 4. Vertical Implementation Slices

1. **Slice 1 — DB Schema, Migration & Policy Resolver**: `tool_policies` + `tool_policy_rules` tables, `sessions.active_tool_policy_id`, migration from `permission_rules`, effective-policy resolver with fork inheritance + unit tests.
2. **Slice 2 — MCP Annotations & Batch `search_tools`**: Preserve `ToolAnnotations` in `mcp-gateway`, expose `description` + `accessKind` in catalog API, add `names?: string[]` to `search_tools` + unit tests.
3. **Slice 3 — Agent Profile Modal Inline Tool Policy Cards**: Implement Proposal A in `AgentProfileModal.tsx` wired to CRUD endpoints for `tool_policies`, with dirty-state `Save changes` button.
4. **Slice 4 — Composer (`ChatInputBar`) Tool Policy Switcher**: Wire the session-sticky policy switcher in `ChatWorkspace.tsx` + server session-update endpoint, and verify end-to-end tool enforcement when switching policies mid-session.

## 5. Testing Decisions & Acceptance Criteria

- **Unit tests**: Fork inheritance & override precedence, cycle rejection, fail-closed default `deny`, batch `search_tools` with `names: string[]`, and `ToolAnnotations` → `accessKind` mapping.
- **Integration tests**: Migrating legacy `permission_rules` into a default Tool Policy; switching `activeToolPolicyId` on a Session changes which tools are allowed/asked/denied on the next turn.
- **UI verification**: `bun run --cwd apps/web build` passes; inline downward-only animation, sticky provider headers without top bleed, focusable tool-badge overrides, and Composer policy switcher work cleanly.
