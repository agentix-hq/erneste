# Erneste Release & Update Runbook (`UPDATE.md`)

Procedure for cutting a new Erneste release (`stable` or `-dev`) and safely upgrading or rolling back a running instance.

## 1. Cutting a Release

1. **Ensure `main` is green**:
   ```bash
   bun run typecheck
   bun test
   bun run --cwd apps/web build
   ```
2. **Bump `VERSION`** in the repository root:
   - Stable release: `0.2.0`
   - Dev / prerelease: `0.2.0-dev` (or `0.2.0-dev.1`)
3. **Commit and push**:
   ```bash
   git add VERSION
   git commit -m "chore(release): bump VERSION to $(cat VERSION)"
   git push origin main
   ```
4. **Create a Git tag & GitHub Release**:
   - Include a concise Markdown changelog (this is rendered directly inside Erneste's in-app **Update & Changelog** modal).
   - Mark `-dev` releases with `--prerelease` so users on the `stable` channel are not prompted for dev builds:
     ```bash
     VERSION=$(tr -d '[:space:]' < VERSION)
     gh release create "v${VERSION}" --title "v${VERSION}" --prerelease --generate-notes
     ```
5. **Verify GHCR images**:
   - Confirm `.github/workflows/docker-publish.yml` finishes green and publishes `ghcr.io/agentix-hq/erneste:${VERSION}`.

## 2. Upgrading a Running Instance

- **In-App**: Click the circular `CircleArrowUp` icon on the outer right of the bottom sidebar toolbar (or open **Settings → More** → **Check for updates**) to inspect the changelog and click **Update now** (or copy the host command).
- **CLI (Docker Compose)**:
  ```bash
  docker compose pull && docker compose up -d
  ```

## 3. Rolling Back

Before applying an update, Erneste snapshots the SQLite database to `<db-path>.bak-<previous-version>-<timestamp>` (retaining the 3 most recent backups).

To roll back:
1. Stop the Erneste container (`docker compose stop erneste`).
2. Restore the desired backup file over the active SQLite DB path.
3. Pin the previous image tag in `docker-compose.yml` and run `docker compose up -d`.
