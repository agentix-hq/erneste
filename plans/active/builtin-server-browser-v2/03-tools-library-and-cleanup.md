# Slice 03 — Expanded Browser Tools, Library Transfers & Legacy Cleanup

**Parent plan**: [plan.md](./plan.md)  
**Dependencies**: [Slice 01](./01-playwright-worker-and-profiles.md)

## Deliverable

Complete the `browser_*` tool surface behind the **MCP Gateway** and **Permission Layer**, integrate file upload/download with Session/Project Library storage, update the built-in `$browser` skill, and remove the unused `opencode-browse` starter plugin stub.

## Acceptance Criteria

- New tools registered and wired through `browserProvider` + `OUTPUT_TIER_LIMITS`:
  - `browser_wait_for` (selector, text, URL/load state, timeout)
  - `browser_dialog` (accept/dismiss pending alert/confirm/prompt with optional prompt text)
  - `browser_resize` (width/height + presets)
  - `browser_evaluate` (JS eval, capped by Context Tier, default Tool Policy `ask` / `deny`)
  - File upload from workspace/Library and download saved to Session/Project Library (capped size, safe filename sanitization).
- Built-in `$browser` skill documents the new tools, accessibility-first perception, and **Browser Control Transfer** etiquette (never granting permissions).
- `packages/mcp-gateway/src/starter-plugins/opencode-browse.ts` and its entry in `catalog.json` (plus dead references/tests) are removed.

## Verification Strategy

- Unit tests: Tool Policy defaults (`browser_evaluate` paused as `ask`), fail-closed `deny` hiding tools from `search_tools`, output size capping, download filename sanitization, removal of `opencode-browse` from catalog.
- Integration tests against `browser-worker`: `wait_for`, JS `confirm()` dialog handling, viewport resize, capped `evaluate`, upload/download round-trip.

## Ownership Boundaries

- `packages/mcp-gateway/src/browser-tools.ts`, `packages/mcp-gateway/src/gateway.ts`, `packages/mcp-gateway/test/browser-tools.test.ts`.
- Remove `packages/mcp-gateway/src/starter-plugins/opencode-browse.ts` and update `catalog.json`.
- `apps/server/src/skills.ts` (`$browser` skill update) and Library transfer hooks.
