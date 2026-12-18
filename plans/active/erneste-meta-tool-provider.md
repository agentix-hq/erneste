# Erneste-Meta in Tool Provider Display & Legacy Tool Policy Upgrade Migration

- **Status**: Draft (awaiting approval to implement)
- **Feature Branch**: `feat/erneste-meta-tool-provider`
- **Metadesign Proposal**: `/metadesign/proposals/erneste-meta-tool-provider`
- **Scope**:
  1. Move the standalone **Erneste-Meta capabilities** section out of `AgentProfileModal.tsx` and into the unified **Tool Provider display** inside `ToolPolicyEditor.tsx` as a built-in Plugin provider (`Erneste Meta`).
  2. Automatically migrate pre-Tool-Policy agents (legacy `permission_rules` + `meta_capabilities_json`) into a default Tool Policy named **`Default`** on database upgrade/startup.

## 1. Domain Model & Capability-to-Tool Mapping

`erneste-meta` is already a built-in **Plugin** (`packages/mcp-gateway/src/starter-plugins/erneste-meta.ts`), so its capabilities should be governed by the same **Tool Policy** mechanism as every other MCP server and Plugin rather than a separate per-profile capability picker.

| Legacy `MetaCapability` | Tool Pattern (`erneste-meta.*`) | Access |
| --- | --- | --- |
| `profiles.read` | `erneste-meta.list_profiles` | `read` |
| `profiles.write` | `erneste-meta.upsert_profile` | `write` |
| `tools.read` | `erneste-meta.list_tools` | `read` |
| `tools.write` | `erneste-meta.manage_tools` (or reserved capability tool) | `write` |
| `connectors.read` | `erneste-meta.list_connectors` | `read` |
| `permissions.read` | `erneste-meta.list_permissions` (or reserved capability tool) | `read` |
| `permissions.write` | `erneste-meta.manage_permissions` (or reserved capability tool) | `write` |

## 2. Target UX

### `AgentProfileModal.tsx`
- Remove the standalone `<h3>Erneste-Meta capabilities</h3>` pill grid and `None` / `Read-only` / `All (Omni)` header from the modal body.
- All tool and meta-capability permissions are now configured in one place: **Tool Policies** (`ToolPolicyEditor`).

### `ToolPolicyEditor.tsx` (Tool Provider Display)
- Include **`Erneste Meta`** (`id: 'erneste-meta'`, `kind: 'Built-in'` / `'Plugin'`) in the `/api/tools/catalog` response so it renders as a collapsible provider section alongside MCP servers and Plugins.
- Keep `None`, `Read-only`, and `All (Omni)` quick-select preset buttons in the `Erneste Meta` provider header (right-aligned) for fast selection.
- Each tool row displays the short tool name, legacy capability tag (e.g. `profiles.read`), description, and read/write access icon.

## 3. Upgrade Migration (`Default` Tool Policy)

In `apps/server/src/db/index.ts` (idempotent startup migration, running after `tool_policies` and `tool_policy_rules` tables exist):
1. Find every `agent_profiles` row that has **no** rows in `tool_policies` yet, AND has either:
   - 1+ rows in `permission_rules` for that `agent_profile_id`, OR
   - 1+ entries in `meta_capabilities_json`.
2. For each such agent, inside a transaction:
   - Insert a `tool_policies` row with `name = 'Default'`, `is_default = 1`, `fallback_action = 'deny'` (or inferred dominant action if all legacy rules share one, with explicit per-rule `action_override`s preserving exact legacy `allow` / `ask` / `deny` behavior).
   - Insert a `tool_policy_rules` row for every legacy `permission_rules` entry (`tool_pattern`, `action_override = rule.action`).
   - Map each legacy `meta_capabilities_json` entry via the table above to a `tool_policy_rules` row (`tool_pattern = 'erneste-meta.<tool>'`, `action_override = 'allow'`), skipping duplicates.
3. Keep the migration strictly idempotent: if an agent already has any `tool_policies` row, skip it so user edits are never overwritten on subsequent restarts.

## 4. Runtime Enforcement Alignment

- `packages/mcp-gateway/src/starter-plugins/erneste-meta.ts` and `apps/server/src/runtime.ts`:
  - Derive effective Erneste-Meta authorization from the active **Tool Policy** (falling back to `meta_capabilities_json` only if a caller explicitly passes legacy capabilities during transition, or retiring the duplicate check once migrated).
  - Ensure `erneste-meta` tools appear in `/api/tools/catalog` with descriptions and `accessKind` (`read` / `write`).

## 5. Vertical Implementation Slices

1. **Slice 1 — Legacy Upgrade Migration (`Default` Tool Policy)**: Implement idempotent startup migration converting `permission_rules` + `meta_capabilities_json` into a default `"Default"` Tool Policy + unit/integration tests covering empty agents, rules-only agents, meta-only agents, combined agents, and re-run idempotency.
2. **Slice 2 — `Erneste Meta` in Tool Catalog & Gateway Enforcement**: Expose `Erneste Meta` in `/api/tools/catalog` with tool metadata and enforce via active Tool Policy in `mcp-gateway` / `runtime.ts`.
3. **Slice 3 — UI Consolidation (`AgentProfileModal` + `ToolPolicyEditor`)**: Remove the standalone `Erneste-Meta capabilities` section from `AgentProfileModal.tsx`, add provider-header presets (`None` / `Read-only` / `All (Omni)`) for `Erneste Meta` in `ToolPolicyEditor.tsx`, and verify with `bun run --cwd apps/web build`.

## 6. Testing Decisions & Acceptance Criteria

- **Migration tests**: Upgrading a DB with legacy `permission_rules` and/or `meta_capabilities_json` creates a single `Default` (`is_default = 1`) policy preserving exact allow/ask/deny semantics; running startup a second time is a no-op.
- **Gateway tests**: An agent whose active Tool Policy allows `erneste-meta.list_profiles` can call it; an agent without it is denied (fail-closed).
- **UI verification**: `Erneste Meta` appears inside `ToolPolicyEditor`'s provider list with working presets; the old standalone section is gone from `AgentProfileModal.tsx`; `bun run --cwd apps/web build` and `bun test` pass.
