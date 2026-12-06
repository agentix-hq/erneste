---
title: Erneste Production Micro-Task Plan
status: active
parent_plan: plans/active/erneste-mvp.md
---

# Erneste Production Micro-Task Plan

Breaks the remaining production buildout into small, single-responsibility micro-tasks sized for `gpt-6.1-terra` (`reasoningEffort: high`) with strict non-overlapping file ownership.

## Batch 1 (Parallel)
- [x] **M1**: Rich `ChatWorkspace.tsx` + `ApprovalCard.tsx` (Markdown rendering, collapsible shadcn `Accordion` tool cards, live `mm:ss` approval countdown, Handoff banners)
- [x] **M2**: Pixel-faithful 3-pane `ComposerPicker.tsx` (Radix `Popover`, Sandboxes rail, searchable models, Thinking Level + Context Tier segmented control, Docker status footer)
- [x] **M3**: Full 4-tab `SettingsModal.tsx` (Account + Better Auth + Bearer tokens + Harness Login, Appearance, Tools + Audit Logs, Connectors + CLI snippet)
- [x] **M4**: Production Streamable HTTP MCP (`http-mcp.ts` session TTL/termination + `remote-mcp.ts` incremental SSE parsing + tests)

## Batch 2 (Parallel)
- [x] **M5**: Polished `Sidebar.tsx` + `AgentProfileModal.tsx` (create/edit + multi-rule permissions) + `CommandPalette.tsx` (`cmdk`)
- [x] **M6**: Hardened `packages/sandbox` (`docker-manager.ts` + `egress-proxy.ts` + tests)
- [x] **M7**: `apps/server` live PTY login endpoint + expanded end-to-end integration tests
