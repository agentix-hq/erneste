---
title: Native Plugin Registry and Install Dialog
status: approved
draft_completed: true
implementation_approved: true
issues: [19]
created: 2026-12-11
---

# Native Plugin Registry and Install Dialog

## Problem Statement
Erneste already has a guided native host-process plugin host and `catalog.json` model, but installing native plugins (such as IMAP, CalDAV, and OpenCode Browse) lacks a unified discovery and installation flow that supports multiple configured registries and enforces the `#8` integrity/trust gate before execution.

## Goal
Build a unified native plugin install experience under **Settings → Plugins** on top of Erneste's existing guided native plugin host:
1. Add a **Registries & Trust** section inside **Settings → Plugins** to manage configured registry URLs, trusted publisher public keys, and approved unsigned artifact hashes.
2. Clicking **Settings → Plugins → `+`** opens a single two-tab dialog: **Browse** and **Configure**.
3. **Browse** displays a card grid of available plugins grouped by configured registry; clicking a card switches to **Configure** with that exact `(registryId, pluginId)` preselected.
4. **Configure** lets the user change registry/plugin, enter plugin-specific settings and encrypted credentials, and complete the `#8` trust/integrity review before installation and execution.
5. Support the initial native plugins named in `#19`: **IMAP**, **CalDAV**, and **OpenCode Browse**, while keeping Composio's hosted app catalog separate.

---

## Domain & Architecture

### Registry & Catalog Sync (`apps/server` & `packages/mcp-gateway`)
- Build on the existing `plugin_registries` table (`id`, `name`, `source`, `lastSyncedAt`, `pluginCount`, `createdAt`) and `catalog.json` schema.
- Extend `catalog.json` entries to carry `version`, `sha256`, optional `signature` + `publisherKeyId`, `description`, `requestedAccess` summary, and guided `configSchema` (separating non-secret config fields from encrypted secret fields).
- **Disambiguation**: Always key catalog items by `(registryId, pluginId)` so two registries offering the same plugin name never collide.

### API Surface (`apps/server`)
- **Registries & Trust Management** (under Settings → Plugins → Registries & Trust):
  - `GET/POST/DELETE /api/plugin-registries` + `POST /api/plugin-registries/:id/sync`
  - `GET/POST/DELETE /api/plugin-trust/keys` (trusted publisher public keys)
  - `GET/DELETE /api/plugin-trust/approvals` (view/revoke approved unsigned artifact hashes)
- **Catalog & Guided Install**:
  - `GET /api/plugin-catalog` (returns plugins grouped by configured registry, with `registryId`, `pluginId`, `version`, `sha256`, `signed`, `configSchema`)
  - `POST /api/plugins/install/preview` (runs `#8` `verifyPluginArtifact()` for `(registryId, pluginId, version)` and returns `verified`, `unsigned_requires_approval`, `blocked_hash_mismatch`, or `blocked_invalid_signature`)
  - `POST /api/plugins/install` (validates config, encrypts secret fields, enforces `#8` verification/approval, installs & activates plugin)

### Web UI (`apps/web/src/components/SettingsModal.tsx`)
- **Settings → Plugins**:
  - Installed plugins list + **`+`** button + **Registries & Trust** collapsible/sub-section (manage registry URLs, sync button, trusted publisher keys, and approved unsigned hashes).
- **Install Plugin Dialog (`Browse` | `Configure`)**:
  - **Browse tab**: Card grid grouped by configured registry (showing plugin name, description, version, signed/unsigned badge, registry badge). Clicking a card switches to **Configure** with that exact `(registryId, pluginId)` preselected.
  - **Configure tab**: Registry selector + Plugin selector (preselected from Browse, changeable), dynamically rendered plugin-specific settings & secret inputs, followed by the **Review & Install** step (running `#8` trust verification — blocking on hash mismatch/bad signature, showing explicit unsigned approval card when unsigned).

---

## Requirements

### Functional Requirements
1. Single two-tab dialog (`Browse` | `Configure`) opened from `Settings → Plugins → +`.
2. `Browse` groups plugin cards by configured registry and carries the exact selected `(registryId, pluginId)` into `Configure`.
3. `Configure` renders plugin-specific config & encrypted secret fields and enforces `#8` trust/integrity verification before execution.
4. Registry URLs, trusted publisher keys, and approved unsigned hashes are managed in a **Registries & Trust** section inside **Settings → Plugins**.
5. Builds on Erneste's existing guided native plugin host (no second plugin system); keeps Composio separate.
6. Supports IMAP, CalDAV, and OpenCode Browse catalog entries.

### Non-Goals
- Replacing or merging Composio's hosted app catalog.
- Building a public hosted plugin marketplace service.

---

## Implementation & Testing Decisions
- **Depends on**: Plan 6 (`plugin-integrity-publisher-trust.md`) so `Browse` can never install an unverified artifact by accident.
- **Testing**:
  - Integration tests with two mock registries exposing the same plugin name, verifying `(registryId, pluginId)` disambiguation, unsigned approval flow, and hash-mismatch rejection.
  - Web component tests verifying Browse → Configure preselection carries the exact registry and plugin, and that a hash mismatch disables/blocks installation.

---

## Vertical Implementation Slices

1. **Slice 1 — Registry Sync, Catalog Disambiguation & Trust Management API**
   - Extend `catalog.json` parsing for `version`, `sha256`, `signature`, `requestedAccess`, and `configSchema`.
   - Implement `/api/plugin-catalog`, `/api/plugin-trust/*`, and `/api/plugins/install/preview` wired to `#8` verifier.
2. **Slice 2 — Initial Plugin Definitions (IMAP, CalDAV, OpenCode Browse)**
   - Ensure catalog manifests and guided config schemas exist for IMAP, CalDAV, and OpenCode Browse on the existing native plugin host.
3. **Slice 3 — Web UI: Registries & Trust + Two-Tab Install Dialog**
   - Add **Registries & Trust** section in **Settings → Plugins**.
   - Build the `Settings → Plugins → +` two-tab (`Browse` | `Configure`) dialog with `#8` trust review step.

---

## Acceptance Criteria
- [ ] Picking the same plugin name from two different configured registries carries the exact chosen registry through from `Browse` to `Configure`.
- [ ] An unsigned package displays the `#8` approval step (source, plugin, version, SHA-256, requested access, host-process warning) before execution.
- [ ] A hash mismatch or broken signature blocks installation and cannot proceed.
- [ ] Registry URLs and trusted publisher keys can be added, synced, and removed in **Settings → Plugins → Registries & Trust**.
- [ ] IMAP, CalDAV, and OpenCode Browse can be discovered, configured, verified, and installed through the dialog.

---

## Progress
- [ ] Slice 1: Registry Sync, Catalog Disambiguation & Trust Management API
- [ ] Slice 2: Initial Plugin Definitions (IMAP, CalDAV, OpenCode Browse)
- [ ] Slice 3: Web UI (Registries & Trust + Two-Tab Install Dialog)
