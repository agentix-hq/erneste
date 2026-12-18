# Tool Policy Default Context Tier

> **Status**: Draft (awaiting implementation approval)
> **Branch**: `draft/tool-policy-context-tier` (branched from `feat/agent-tool-ux-makeover`)
> **Proposal**: `/metadesign/proposals/tool-policy-context-tier`

## Goal

Move the default **Context Tier** (`compact` | `standard` | `full`) configuration into **Tool Policy** (`defaultContextTier`), positioned directly **above** the Default Permission selector in `ToolPolicyEditor`. Remove session-level `contextTierOverride` and the Context Tier control from `ComposerPicker`, while preserving Harness default and Model preference overrides.

## Decisions

1. **Unified `ContextTier`**: `ToolPolicy.defaultContextTier` governs the unified `ContextTier` (tool advertisement in turn-1 prompt, `search_tools` schema trimming, `OUTPUT_TIER_LIMITS`, and skill `minContextTier`).
2. **Resolution precedence (no session override)**:
   ```
   modelPreference > harnessDefault > toolPolicyDefault (with fork inheritance) > 'standard'
   ```
   - Switching the active Tool Policy in the Composer updates the session's baseline tier unless the active Harness or Model explicitly overrides it.
   - Session-level `contextTierOverride` is removed from `resolveEffectiveContextTier` and `ComposerPicker`.
3. **Fork inheritance**: `defaultContextTier` is nullable (`'compact' | 'standard' | 'full' | null`).
   - On a forked Tool Policy (`parentPolicyId != null`), `null` inherits the parent's resolved `defaultContextTier` (falling back to `'standard'` if the entire chain is `null`).
   - On a root Tool Policy, `null` defaults to `'standard'`.
4. **UI placement**:
   - In `ToolPolicyEditor`, **Default Context Tier** appears directly above **Default Permission** (`Fallback`).
   - In `ComposerPicker`, the **Context Tier** section is removed completely.

## Vertical Slices

### Slice 1 — Shared Schema, DB Column & Resolution Logic
- **`packages/shared/src/index.ts`**: Add `defaultContextTier: ContextTierSchema.nullable().default(null)` to `ToolPolicySchema`.
- **`apps/server/src/db/schema.ts` & `apps/server/src/db/client.ts`**: Add nullable `default_context_tier TEXT` column to `tool_policies` (with `ALTER TABLE` migration guard).
- **`packages/mcp-gateway/src/permissions.ts`**: Expose `resolveToolPolicyContextTier(policies, policyId)` walking `parentPolicyId` with cycle protection, returning `ContextTier | null`.
- **`apps/server/src/context-tier.ts`**:
  - Update `ContextTierSource` to `'model_preference' | 'harness_default' | 'tool_policy_default' | 'default'` (removing `'session_override'`).
  - Update `resolveEffectiveContextTier()` to take `{ modelPreference, harnessDefault, toolPolicyDefault }`.
- **`apps/server/src/app.ts`**:
  - Accept & persist `defaultContextTier` in `POST/PATCH /api/agents/:id/tool-policies`.
  - Pass resolved `toolPolicyDefault` into `resolveSessionContextTier()`.
  - Remove `contextTierOverride` handling from session `PATCH` routes.

### Slice 2 — `ToolPolicyEditor` & `ComposerPicker` UI
- **`apps/web/src/lib/api.ts` & `apps/web/src/lib/demo-mode.ts`**: Add `defaultContextTier?: ContextTier | null` to `ToolPolicy` types and mock data.
- **`apps/web/src/components/ToolPolicyEditor.tsx`**:
  - Add **Default Context Tier** selector (`Compact` / `Standard` / `Full`, plus `Inherit (<parent>)` when forked) directly above **Default Permission**.
- **`apps/web/src/components/ComposerPicker.tsx`**:
  - Remove the Context Tier segmented control and `contextTier` mutation from the popover.
- **`apps/web/src/metadesign/components/ComposerPickerShowcase.tsx`**: Update showcase to match.

### Slice 3 — Edit Router Modal: Per-Agent Model & Tool Policy Overrides
- **`packages/shared/src/index.ts`**: Add `agentOverrides: Record<string, { harness?: HarnessType | null; model?: string | null; toolPolicyId?: string | null }>` to `RouterConfigSchema` (default `{}`).
- **`apps/server/src/db/schema.ts` & `apps/server/src/db/client.ts`**: Add `agent_overrides_json TEXT NOT NULL DEFAULT '{}'` column to `routers` (with `ALTER TABLE` migration guard).
- **`apps/server/src/app.ts`**:
  - Persist `agentOverrides` in `POST/PATCH /api/routers` and return it in `GET /api/routers`.
  - When a router dispatches to an agent, apply the router's per-agent `model` (if set) and `toolPolicyId` (if set), which also feeds into `resolveSessionContextTier()` (`modelPreference > harnessDefault > toolPolicyDefault > 'standard'`).
- **`apps/web/src/components/RouterModal.tsx`**:
  - Add a **Per-Agent Overrides** section listing eligible agents (respecting whitelist/blacklist) with a **Model** selector (`Agent default` or specific model) and a **Tool Policy** selector (`Agent default` or any of that agent's named Tool Policies), plus a live effective Context Tier indicator.

## Testing Decisions

- **Unit tests (`apps/server/test/context-tier.test.ts` & `packages/mcp-gateway/test/tool-policy.test.ts`)**:
  - Precedence: `modelPreference` beats `harnessDefault`, `harnessDefault` beats `toolPolicyDefault`, `toolPolicyDefault` beats `'standard'`.
  - Fork inheritance: child policy with `defaultContextTier: null` inherits parent's tier; explicit child tier overrides parent; cycles fall back safely to `null` → `'standard'`.
- **Typecheck & Build**: `bun run typecheck`, `bun test`, `bun run --cwd apps/web build`.

## Acceptance Criteria

- [ ] `ToolPolicy` persists `defaultContextTier` (`compact` | `standard` | `full` | `null`) in SQLite and API responses.
- [ ] `ToolPolicyEditor` renders the Default Context Tier selector directly above Default Permission, with `Inherit` support on forked policies.
- [ ] `resolveEffectiveContextTier` follows `modelPreference > harnessDefault > toolPolicyDefault > 'standard'` with no session override.
- [ ] `ComposerPicker` no longer shows a Context Tier override control.
- [ ] `RouterModal` allows setting per-agent Model and Tool Policy overrides, persisted on `routers` and applied during routing.
- [ ] All unit tests, typecheck, and web build pass.
