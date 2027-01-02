# Slice 04 — Settings Browser Profiles UI, Egress Allowlist & Live Verification

**Parent plan**: [plan.md](./plan.md)  
**Dependencies**: [Slice 02](./02-screencast-and-opt-in-novnc.md), [Slice 03](./03-tools-library-and-cleanup.md)

## Deliverable

Add **Settings → Browser Profiles** UI for managing persistent **Browser Profiles**, **Bot** / **Project** / **Session** bindings, and the deployment SSRF hostname allowlist, then run full live E2E + visual screenshot verification and update `ARCHITECTURE.md`.

## Acceptance Criteria

- Users can create, rename, clear cookies/storage (with confirmation), and delete named **Browser Profiles** (with confirmation), seeing disk usage and active tab counts.
- **Bots**, **Projects**, and **Sessions** can be bound to a specific user-owned named profile (or left ephemeral).
- Deployment admins can view and edit the SSRF hostname allowlist with clear warnings about allowing private/LAN hosts.
- Live E2E test suite passes against a running `browser-worker` container.
- Rendered screenshots of `BrowserPanel` (CDP live, Take Over active, handoff alert banner, noVNC disabled/enabled state) and Settings → Browser Profiles are captured and visually inspected.
- `ARCHITECTURE.md` is updated to match the implemented Playwright worker, dual-layer SSRF, opt-in noVNC, and **Browser Control Transfer** design.

## Verification Strategy

- `bun run typecheck`, `bun test`, `bun run --cwd apps/web build`.
- Live E2E test run against `docker-compose.yaml`'s `browser-worker`.
- Visual screenshot inspection across affected views.

## Ownership Boundaries

- `apps/server/src/routes/browser.ts` (profile CRUD & allowlist endpoints).
- `apps/web/src/components/SettingsModal.tsx` (or dedicated `BrowserProfilesSettings.tsx`), Bot/Session profile picker wiring, `BrowserPanel.tsx` polish.
- `ARCHITECTURE.md`.
