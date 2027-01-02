# Slice 01 — Playwright Browser Worker, Persistent Profiles & Dual-Layer SSRF

**Parent plan**: [plan.md](./plan.md)  
**Dependencies**: None (foundation slice)

## Deliverable

Replace the `chromedp/headless-shell` worker with a dedicated **Playwright + Chromium** `browser-worker` sidecar that provides:
- Isolated, persistent **Browser Profiles** (`launchPersistentContext` under `/data/browser-profiles/<userId>/<profileId>`) with single-writer locking and graceful idle GC.
- Ephemeral `browser.newContext()` for unbound **Sessions**.
- Internal HTTP/WS RPC API consumed by `BrowserManager` in `apps/server` (no raw CDP exposed to harness sandboxes or outside the Docker network).
- Dual-layer SSRF/egress enforcement: existing JS `validateBrowserUrl` pre-check **plus** a DNS-resolving network/Playwright route filter blocking loopback, RFC1918/private, link-local, and metadata IPs on all navigations, redirects, subresources, and WebSockets unless matched by the deployment hostname allowlist.

## Acceptance Criteria

- Two distinct **Browser Profiles** have fully isolated cookies/localStorage/IndexedDB.
- Cookies set in a named profile persist across `browser-worker` container restarts; unbound sessions start clean.
- Path traversal or cross-user `profileId` access is rejected.
- HTTP redirects and subresource fetches targeting `127.0.0.1`, `10.0.0.0/8`, `192.168.0.0/16`, `169.254.169.254`, or IPv6 equivalents are blocked even if the initial URL was public; explicitly allowlisted hostnames succeed.
- `docker-compose.yaml` isolates `browser-worker` from harness sandbox networks.

## Verification Strategy

- Unit tests: profile path sanitization, single-writer locking, ephemeral vs. persistent selection, DNS/IP CIDR SSRF blocking (IPv4 & IPv6 + redirect cases).
- Integration tests against running `browser-worker`: dual-profile isolation, restart persistence, redirect SSRF block.

## Ownership Boundaries

- New/updated `browser-worker` service definition and image (`docker-compose.yaml`, `packages/browser-worker/` or equivalent worker package).
- `apps/server/src/browser-manager.ts` driver adapter and profile lifecycle.
- `packages/mcp-gateway/src/browser-tools.ts` (`validateBrowserUrl` shared CIDR/allowlist helpers).
