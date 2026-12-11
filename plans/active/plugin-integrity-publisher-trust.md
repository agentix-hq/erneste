---
title: Plugin Integrity and Publisher Trust
status: approved
draft_completed: true
implementation_approved: true
issues: [8]
created: 2026-12-11
---

# Plugin Integrity and Publisher Trust

## Problem Statement
Erneste's host-process **Plugins** run directly inside the Bun/TS server process. Without cryptographic integrity and publisher verification before installation, activation, and updates, a tampered registry, compromised artifact, or unreviewed update could execute arbitrary code inside Erneste's host process.

## Goal
Enforce strict, fail-closed **artifact integrity** (SHA-256) and **publisher trust** (cryptographic signature verification + explicit per-artifact unsigned approval) for all native plugins:
1. Clearly separate **integrity** ("are these the exact bytes expected?" → SHA-256) from **publisher attestation** ("did a trusted publisher sign these bytes?" → signature verification).
2. Verify before **installation**, **activation**, and **every update**.
3. Fail closed on any hash mismatch or invalid/broken signature — never downgrade a broken signature to "unsigned".
4. Allow unsigned third-party plugins **only** after explicit operator approval of the exact `(registry/source, pluginId, version, sha256)` tuple, with a clear warning that host-process plugins are not sandboxed.
5. Scope every unsigned approval strictly to that single artifact hash — never a blanket exception for a publisher, registry, or future release.

---

## Domain & Architecture

### Verification States & Rules (`packages/mcp-gateway`)
Every plugin artifact evaluation produces one of four deterministic outcomes:
1. **`verified`** — SHA-256 matches manifest AND signature verifies against a configured trusted publisher public key.
2. **`unsigned_requires_approval`** — SHA-256 matches manifest AND artifact is explicitly unsigned (no signature present). Requires operator approval of the exact `(source, pluginId, version, sha256)` before install/activation.
3. **`blocked_hash_mismatch`** — Computed SHA-256 does not match expected manifest hash. **Always blocks.**
4. **`blocked_invalid_signature`** — Signature is present but invalid, corrupted, expired, or signed by an untrusted/revoked key. **Always blocks; never reinterpreted as `unsigned_requires_approval`.**

### Data Model (`apps/server/src/db/schema.ts`)
1. **`trusted_publisher_keys` table**:
   - `id` (text PK), `publisherName` (text), `keyId` (text), `algorithm` (text, e.g., `ed25519`), `publicKeyPem` (text), `enabled` (boolean, default true), `createdAt`
2. **`approved_plugin_artifacts` table**:
   - `id` (text PK), `registrySource` (text), `pluginId` (text), `version` (text), `sha256` (text)
   - `approvedByUserId` (text, FK → `user.id`), `approvedAt` (text)
   - Unique index on `(registrySource, pluginId, version, sha256)`.
3. **`plugins` table updates**:
   - Add `version` (text), `sha256` (text), `registryId` (text, nullable), `trustState` (`verified` | `approved_unsigned`), `publisherKeyId` (text, nullable).

### Enforcement Points
- **Pre-Install**: Fetch artifact bytes, compute SHA-256, verify signature if present. Reject immediately on `blocked_hash_mismatch` or `blocked_invalid_signature`. Return approval payload on `unsigned_requires_approval`.
- **Pre-Activation (Server Boot & Enable)**: Re-hash the installed artifact on disk before importing/loading it into the Bun host process. If the on-disk hash differs from the stored `plugins.sha256`, refuse to load and mark the plugin blocked.
- **Updates**: Treat any new version as a brand-new artifact; previous approvals do not carry over.

### Operator Approval Payload & Warning
When `unsigned_requires_approval` is returned, the UI must display:
- Registry / source URL
- Plugin ID and exact version
- Exact SHA-256 hash
- Requested access / permissions / config fields
- Explicit warning: *"Native plugins run inside Erneste's host process. A valid signature or manual approval is not a sandbox or proof that the code is safe."*

---

## Requirements

### Functional Requirements
1. Separate SHA-256 integrity verification from publisher signature verification.
2. Verify before install, activation (boot/enable), and updates.
3. Fail closed on hash mismatch or invalid signature; never treat an invalid signature as unsigned.
4. Require explicit per-artifact `(source, pluginId, version, sha256)` approval for unsigned plugins, with full metadata and host-process warning.
5. Never grant blanket approval for a publisher, registry, or future versions.

### Non-Goals
- OS-level sandboxing of native host-process plugins (plugins remain trusted host-process Bun modules by architecture).
- Composio hosted app catalog verification (separate integration).

---

## Implementation & Testing Decisions
- **Crypto**: Use Node/Bun native `crypto` (`createHash('sha256')` and `verify` with Ed25519) — zero external crypto dependencies.
- **Testing**:
  - Unit tests covering all 4 states: valid signed artifact (`verified`), unsigned artifact (`unsigned_requires_approval`), tampered bytes (`blocked_hash_mismatch`), tampered/untrusted signature (`blocked_invalid_signature`, asserting it is NEVER downgraded to unsigned).
  - Integration tests verifying that an approved v1.0.0 hash does NOT auto-approve v1.0.1, and that modifying a plugin file on disk after install blocks activation on reload.

---

## Vertical Implementation Slices

1. **Slice 1 — Artifact Verifier Core (`packages/mcp-gateway`)**
   - Implement `verifyPluginArtifact()` with SHA-256 hashing and Ed25519 signature verification + exhaustive unit tests.
2. **Slice 2 — Schema, Trust Store & Pre-Activation Guard (`apps/server`)**
   - Add `trusted_publisher_keys`, `approved_plugin_artifacts`, and `plugins` trust columns.
   - Enforce verification in install, update, and server-boot plugin loader.
3. **Slice 3 — Trust Management & Unsigned Approval UI (`apps/web`)**
   - Build the unsigned-artifact approval step (showing source, version, SHA-256, requested access, and host-process warning) and trusted-key/approval management under **Settings → Plugins → Registries & Trust** (paired with Plan 7 `#19`).

---

## Acceptance Criteria
- [x] A signed plugin from a trusted publisher key verifies and installs without an unsigned-approval prompt.
- [x] An unsigned plugin prompts for explicit approval showing registry/source, plugin, version, SHA-256, requested access, and host-process warning; approving records that exact artifact only.
- [x] Updating an approved unsigned plugin to a new version requires a fresh approval.
- [x] A hash mismatch or broken/untrusted signature always blocks installation and activation (never downgraded to unsigned).
- [x] Modifying an installed plugin's bytes on disk causes activation to fail closed on next load.

---

## Progress
- [x] Slice 1: Artifact Verifier Core
- [x] Slice 2: Schema, Trust Store & Pre-Activation Guard
- [x] Slice 3: Trust Management & Unsigned Approval UI
