# Update Support (0.2.0-dev+)

- **Status**: Draft (planning phase — awaiting approval to implement)
- **Target**: In-app update detection, changelog modal, Settings → More version/channel controls, and one-click self-update via Docker socket (with automatic pre-update SQLite backup and CLI fallback).

## 1. User Experience

1. **Settings → More** (`SettingsModal.tsx`):
   - Displays current **Version** (e.g., `v0.2.0-dev` + short git SHA).
   - **Update channel** selector: `stable` (only `X.Y.Z` releases) vs. `dev` (includes `-dev` / prerelease tags).
   - **Check for updates** button showing last-checked time and status (`Up to date` or `Update available: vX.Y.Z`).
2. **Bottom Sidebar Toolbar** (`Sidebar.tsx`):
   - When `updateAvailable === true`, renders a circular `CircleArrowUp` icon button on the **outer right** of the bottom sidebar toolbar (with tooltip `Update available: vX.Y.Z`).
3. **Update & Changelog Modal** (`UpdateModal.tsx`):
   - Triggered by clicking the sidebar `CircleArrowUp` icon or the update banner in Settings → More.
   - Header shows `currentVersion → latestVersion` badge + release date + link to GitHub Release.
   - Body renders the GitHub Release Markdown changelog (`MarkdownRenderer`).
   - Footer:
     - **If Docker socket self-update is available**: Primary **`Update now`** button (triggers DB backup → pulls target image → spawns short-lived updater helper container to recreate Erneste cleanly → shows reconnecting/reloading state until the new version responds on `/api/system/version`).
     - **If running without Docker socket (e.g., local dev / non-Docker)**: Shows a copyable update command (`docker compose pull && docker compose up -d` or `stacks update erneste`) + link to release.

## 2. Backend & Self-Update Architecture

1. **Build Metadata & Version Endpoint** (`apps/server/src/app.ts`):
   - Bake `VERSION` (from root `VERSION` file) and `GIT_SHA` into the Docker image / server env.
   - `GET /api/system/version` — returns `{ currentVersion, gitSha, channel, latestVersion, updateAvailable, releaseNotes, releaseUrl, publishedAt, canSelfUpdate, checkedAt }`.
   - `POST /api/system/check-update` — forces a fresh GitHub Releases check (respecting `stable` vs. `dev` channel; cached for 4h by default).
   - `PATCH /api/system/update-channel` — persists `stable` | `dev` in SQLite settings.
2. **Pre-Update SQLite Backup**:
   - Before triggering an update (and on startup whenever `currentVersion !== lastSeenDbVersion`), copy the SQLite DB file to `<db-path>.bak-<old-version>` (keeping the last 3 backups) so rolling back from `-dev` builds is always safe.
3. **One-Click Docker Self-Update** (`POST /api/system/apply-update`):
   - Inspects the current Erneste container via the Docker socket (image repo, binds/mounts, env, networks, labels, restart policy).
   - Pulls `<imageRepo>:<targetVersion>` (and optionally pulls matching harness sandbox images).
   - Spawns a short-lived helper container (`--rm`, same Docker socket) that stops the current container, starts the new container with the exact same mounts/env/networks/ports, and removes the old container.
   - Frontend polls `/api/system/version` until the new version is live, then reloads.

## 3. Vertical Implementation Slices

1. **Slice 1 — Version Metadata, GitHub Release Checker & Auto-Backup**: `/api/system/version`, `/api/system/check-update`, `/api/system/update-channel`, semver comparison (`stable` vs. `dev`), and pre-migration SQLite backup + unit tests.
2. **Slice 2 — Settings → More + Sidebar Update Icon + Changelog Modal**: Show version & channel in Settings → More, `CircleArrowUp` icon on the outer right of the bottom sidebar toolbar, and `UpdateModal` rendering `old → new` version + Markdown changelog.
3. **Slice 3 — One-Click Docker Self-Update & Reconnect Flow**: `POST /api/system/apply-update` helper-container handoff (with graceful fallback to copyable CLI command when Docker socket is unavailable) + integration tests.
4. **Slice 4 — Release & Update Skill (`UPDATE.md`)**: Create a project-local `UPDATE.md` skill/runbook documenting how to cut a release (`VERSION` bump, changelog generation, Git tag / GitHub Release creation for `stable` vs. `-dev`, GHCR image verification, and rollback procedure).

## 4. Open Questions (Deferred)

- Exact GitHub Actions publishing strategy for `0.2.0-dev` (e.g., separate `:dev` tag vs. `:latest`) — to be finalized before cutting `0.2.0-dev`.
