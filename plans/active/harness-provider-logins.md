---
title: Harness Provider Logins (FX, Pi, and OpenCode)
status: in_progress
draft_completed: true
implementation_approved: true
issues: []
created: 2026-12-11
---

# Harness Provider Logins (FX, Pi, and OpenCode)

## Problem Statement
Each harness (`fx`, `pi`, `opencode`) can authenticate against upstream model providers, but Erneste lacks a consistent per-harness **Provider Logins** UI to view configured logins with labels and connection status, add or edit logins via supported sign-in/reconnect flows, keep existing secrets redacted, and warn before removing a login that Agents or Bots depend on.

## Goal
Add a dedicated **Provider Logins** section inside each harness's settings (`FX`, `Pi`, and `OpenCode`), strictly separate from OpenAI-compatible provider config and model warm-up (`#14`):
1. List configured provider logins with a user-friendly label, provider name, and live connection status.
2. Provide **New provider login** and **Edit provider login** dialogs using each harness's supported sign-in / reconnect flow (preserving Erneste's ToS-compliant native auth invariant).
3. Never display or return existing secrets/tokens after save (write-only secret inputs with masked/redacted state).
4. Before removing a provider login, check and flag any dependent **Agent Profiles** or **Bots** that reference it.

---

## Domain & Architecture

### Data Model (`apps/server/src/db/schema.ts`)
- **`harness_provider_logins` table**:
  - `id` (text PK), `harness` (`fx` | `pi` | `opencode`), `provider` (text), `label` (text)
  - `authKind` (`oauth_native` | `api_key`), `encryptedSecret` (text, nullable — AES-256-GCM; never returned in API responses)
  - `status` (`connected` | `disconnected` | `expired` | `error`), `lastCheckedAt` (text, nullable)
  - `createdAt`, `updatedAt`

### API Surface (`apps/server`)
- `GET /api/harnesses/:harness/provider-logins` (returns metadata + status + `hasSecret: boolean`, NEVER plaintext secrets)
- `POST /api/harnesses/:harness/provider-logins` (create new login; initiates native sign-in flow or stores encrypted key)
- `PATCH /api/harnesses/:harness/provider-logins/:id` (edit label, trigger reconnect/re-auth, or replace secret)
- `GET /api/harnesses/:harness/provider-logins/:id/dependents` (returns list of Agent Profiles and Bots referencing this login)
- `DELETE /api/harnesses/:harness/provider-logins/:id` (requires confirmation when dependents exist)

### Web UI (`apps/web`)
- Inside **Settings → Harnesses → FX / Pi / OpenCode**:
  - **Provider Logins** list showing label, provider, and status pill (`Connected` / `Reconnect needed` / `Error`).
  - **New provider login** and **Edit provider login** dialogs with supported sign-in/reconnect actions and write-only secret fields (showing "Configured — leave blank to keep existing" on edit).
  - **Remove** confirmation dialog listing any dependent Agents or Bots before deleting.

---

## Requirements

### Functional Requirements
1. Per-harness Provider Logins list for `FX`, `Pi`, and `OpenCode` showing label and connection status.
2. `New provider login` and `Edit provider login` dialogs using supported sign-in/reconnect flows.
3. Existing secrets are never exposed in API responses or UI inputs.
4. Deleting a login flags all dependent Agents and Bots before proceeding.
5. Strictly separate from OpenAI-compatible provider config and warm-up (`#14`).

### Non-Goals
- Extracting or copying host OAuth tokens into Docker containers (prohibited by Erneste's ToS-compliant native auth invariant).

---

## Vertical Implementation Slices

1. **Slice 1 — Schema, Redacted API & Dependency Check**
   - Add `harness_provider_logins` table, CRUD routes with strict secret redaction, and dependent Agent/Bot lookup.
2. **Slice 2 — Native Sign-In / Reconnect Integration**
   - Wire `fx`, `pi`, and `opencode` supported login/reconnect flows and status checks.
3. **Slice 3 — Web UI: Per-Harness Provider Logins & Dialogs**
   - Add Provider Logins list, New/Edit dialogs, and dependent-warning delete modal to FX, Pi, and OpenCode settings.

---

## Acceptance Criteria
- [x] FX, Pi, and OpenCode settings each list their configured provider logins with label and connection status.
- [x] New and Edit dialogs support sign-in/reconnect and never display existing secrets.
- [x] Attempting to delete a login used by an Agent or Bot flags those dependents before confirming removal.
- [x] Configuration remains separate from OpenAI-compatible provider setup and warm-up.

---

## Progress
- [x] Slice 1: Schema, Redacted API & Dependency Check
- [x] Slice 2: Native Sign-In / Reconnect Integration
- [x] Slice 3: Web UI (Per-Harness Provider Logins & Dialogs)
