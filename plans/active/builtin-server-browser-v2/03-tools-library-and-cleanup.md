# Slice 03 — Expanded Browser Tools, Library Transfers & Legacy Cleanup

**Parent plan**: [plan.md](./plan.md)  
**Dependencies**: [Slice 01](./01-playwright-worker-and-profiles.md)

## Deliverable

Complete the `browser_*` tool surface behind the **MCP Gateway** and **Permission Layer**, integrate file upload/download with Session/Project Library storage, update the built-in `$browser` skill, and remove the unused `opencode-browse` starter plugin stub.

## Acceptance Criteria

- New and expanded tools registered and wired through `browserProvider` + `OUTPUT_TIER_LIMITS`:
  - `browser_open` flags: `reuseExistingTab`, `background`, `profileId`
  - `browser_snapshot` flags: `includeImage`, `save` (to Session/Project Library)
  - `browser_act` option: **human-like interaction pacing / keystroke delays** dispatching real pointer/key events
  - `browser_wait_for` (selector, text, URL/load state, timeout)
  - `browser_dialog` (accept/dismiss pending alert/confirm/prompt with optional prompt text)
  - `browser_resize` (width/height, `fill`, `freeform`, mobile/tablet presets)
  - `browser_set_appearance` (light/dark/system color-scheme emulation)
  - `browser_evaluate` (JS eval, capped by Context Tier, default Tool Policy `ask` / `deny`)
  - `browser_recording_start` / `browser_recording_stop` (capped session video saved to Session/Project Library)
  - File upload from workspace/Library and download saved to Session/Project Library (capped size, safe filename sanitization).
- **Subthread permission inheritance**: Bot subthreads only receive browser tools when the parent **Bot**'s `allowedTools` includes them (strict subset).
- **Composer switcher override**: The **Read-Only / Ask / Write** composer switcher overrides mutating browser actions per message.
- Built-in `$browser` skill documents the new tools, flags, pacing, accessibility-first perception, and **Browser Control Transfer** etiquette (including HTTP Basic/Digest Auth user-only rule; never granting permissions).
- `packages/mcp-gateway/src/starter-plugins/opencode-browse.ts` and its entry in `catalog.json` (plus dead references/tests) are removed.

## Verification Strategy

- Unit tests: Tool Policy defaults (`browser_evaluate` paused as `ask`), **subthread inheritance**, **Composer Read-Only / Ask / Write override**, fail-closed `deny` hiding tools from `search_tools`, output size capping, download filename sanitization, pacing delay validation, removal of `opencode-browse` from catalog.
- Integration tests against `browser-worker`: `reuseExistingTab`/`background`, `snapshot` `includeImage`/`save`, `act` pacing, `wait_for`, JS `confirm()` dialog handling, viewport resize (`fill`/`freeform`/presets), `set_appearance`, capped `evaluate`, `recording_start`/`stop`, upload/download round-trip.

## Ownership Boundaries

- `packages/mcp-gateway/src/browser-tools.ts`, `packages/mcp-gateway/src/gateway.ts`, `packages/mcp-gateway/test/browser-tools.test.ts`.
- Remove `packages/mcp-gateway/src/starter-plugins/opencode-browse.ts` and update `catalog.json`.
- `apps/server/src/skills.ts` (`$browser` skill update) and Library transfer hooks.
