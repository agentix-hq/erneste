---
title: Erneste First-Run Onboarding Flow
status: in_progress
draft_completed: true
implementation_approved: true
created: 2026-12-06
---

# Erneste First-Run Onboarding Flow

## Problem Statement
Currently, visiting a fresh Erneste instance drops directly into the main workspace (or shows an offline/unauthenticated banner) without guiding the operator through creating their single-operator account, connecting their first Harness Instance, or configuring search/tools/Open WebUI migration.

## Goal
Add a crisp, full-screen centered **3-Step Onboarding Wizard** with Erneste's 2.5D terracotta Hat branding that automatically guides first-time setup and can be skipped after Step 1.

---

## Requirements

1. **Onboarding State & Trigger (`apps/server`)**
   - Add an `app_settings` key-value table (or `onboarding_completed` flag) in SQLite.
   - Expose `GET /api/onboarding/status` (unauthenticated-safe, returning `{ hasOwner: boolean, completed: boolean }`) and `POST /api/onboarding/complete` (authenticated, sets `onboarding_completed = true`).
   - When `hasOwner === false` or (`signedIn && !completed`), `App.tsx` renders the full-screen centered **Onboarding Wizard** instead of the workspace.
   - When `hasOwner === true && !signedIn`, Step 1 automatically switches to **Sign In** mode (preventing duplicate owner signups).
2. **3-Step Wizard Flow (`apps/web/src/components/OnboardingWizard.tsx`)**
   - **Header**: Erneste 2.5D Cylinder Hat logo + serif wordmark + 3-step progress indicator.
   - **Step 1 — Owner Account (Required)**:
     - If `!hasOwner`: Name, Email, Password, Repeat Password (validated to match) → `ernesteApi.auth.signUp(...)` → advances to Step 2.
     - If `hasOwner && !signedIn`: Email, Password → `ernesteApi.auth.signIn(...)` → if already `completed`, enters workspace immediately; else advances to Step 2.
   - **Step 2 — Connect First Harness (Skippable)**:
     - Pick a Harness (`Antigravity`, `OpenCode`, `Codex`, or `fx`), trigger native in-container login (`ernesteApi.sandboxes.login(harness, apiKey?)`), and display live auth output/status.
     - **Additional `fx` Provider + Login Step**: When `fx` is selected, show an inline **Add `fx` Provider** form (Provider preset/name, OpenAI-compatible Base URL e.g. `http://brique-de-gaming:1234/v1` or cloud endpoint, and optional API Key / provider login) persisted for the `fx` Harness Instance before running login/verification.
     - *"Skip for now"* and *"Continue"* buttons.
   - **Step 3 — Web Search & Optional Migration (Skippable)**:
     - Choose default Web Search provider (`SearXNG`, `Firecrawl Free MCP`, or `Exa Free MCP`) + endpoint input.
     - Optional **Subpolar Plugin Registry** URL/path (`catalog.json`) with one-click Add & Sync.
     - Optional **Import Open WebUI Agents (JSON)** paste box with a **"Replace default seeded agents"** checkbox (`replaceDefaults?: boolean` on `POST /api/agents/import/openwebui`).
     - *"Finish & Open Erneste"* calls `POST /api/onboarding/complete` and enters the workspace.

---

## Vertical Implementation Slices

1. **Slice 1: Onboarding Status & Completion API + `replaceDefaults` on Open WebUI Import**
   - Add `app_settings` table in `schema.ts` & `db/index.ts`, `GET /api/onboarding/status` (public), `POST /api/onboarding/complete` (auth-gated), and optional `replaceDefaults` support on `POST /api/agents/import/openwebui`.
2. **Slice 2: `OnboardingWizard.tsx` & `App.tsx` Integration**
   - Add typed Hono RPC calls in `apps/web/src/lib/api.ts`, build the 3-step `OnboardingWizard` component, and wire it into `App.tsx` so unauthenticated / uncompleted first runs show the wizard cleanly.
3. **Slice 3: Verification & Tests**
   - Server integration tests for `/api/onboarding/status`, `/api/onboarding/complete`, and `replaceDefaults` import; `bun run typecheck`, `bun run --cwd apps/web build`, and `bun test`.

---

## Acceptance Criteria
- [ ] Fresh database (`hasOwner: false`) opens the full-screen centered Onboarding Wizard at Step 1 (Create Owner Account).
- [ ] Existing database with owner signed out opens Step 1 in Sign In mode.
- [ ] Steps 2 and 3 can be completed or skipped; finishing calls `/api/onboarding/complete` and loads the main workspace.
- [ ] Optional Open WebUI import in Step 3 can replace the seeded default agents when checked.
- [ ] `bun run typecheck`, `bun run --cwd apps/web build`, and `bun test` all pass.
