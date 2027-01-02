---
title: Built-in Server Browser v2 (Hardened Playwright Worker & Full UX)
status: in-progress
created: 2027-01-02
updated: 2027-01-02
draft_completed: true
implementation_approved: true
issues: [81]
supersedes: plans/active/builtin-server-browser.md
---

# Built-in Server Browser v2 (Hardened Playwright Worker & Full UX)

## TL;DR

Upgrade the merged v1 built-in server browser (PR `#118`) from a lightweight `chromedp/headless-shell` MVP into a hardened, production-verified **Browser Worker** powered by Playwright + Chromium: true per-**Browser Profile** persistent isolation, real CDP `Page.startScreencast`, opt-in Better Auth-proxied noVNC, dual-layer SSRF/egress enforcement, complete `browser_*` tooling (`wait_for`, `dialog`, `resize`, `evaluate`, upload/download to Library), Settings → Browser Profiles management UI, **Browser Control Transfer** terminology alignment, and removal of the legacy `opencode-browse` starter plugin stub.

## Problem Statement

PR `#118` delivered the v1 vertical scaffold (`plans/active/builtin-server-browser.md`) across `packages/mcp-gateway`, `apps/server`, `apps/web`, and `docker-compose.yaml`, and passed typecheck/unit tests/web build. Auditing `origin/main` revealed concrete gaps blocking reliable, secure everyday use for **Bots** and interactive **Sessions**:

1. **No real Browser Profile isolation**: `docker-compose.yaml` mounts `/data/browser-profiles` and `BrowserManager` tracks `profileId` metadata, but `CdpBrowserDriver.openTab()` calls `PUT /json/new?<url>` on a single shared `chromedp/headless-shell` instance with no persistent per-profile contexts or cookie separation.
2. **Polling screencast & per-command WS overhead**: `startScreencast()` polls `Page.captureScreenshot` every 500 ms and opens a fresh WebSocket per CDP command instead of holding a persistent session with `Page.startScreencast`.
3. **noVNC mode is unbacked**: `BrowserPanel.tsx` exposes a CDP/noVNC toggle that renders an `<iframe>` only when `BROWSER_WORKER_NOVNC_URL` is configured, while `docker-compose.yaml` ships `chromedp/headless-shell` with no Xvfb/noVNC stack or auth proxy.
4. **JS-only SSRF check**: `validateBrowserUrl` checks URLs before initial navigation, but the **Browser Worker** is not placed on an isolated egress network and does not enforce DNS-resolved private/LAN/metadata blocking on redirects, subresources, or WebSockets.
5. **Incomplete tool & UI surface**: Missing `browser_wait_for`, `browser_dialog`, `browser_resize`, `browser_evaluate`, upload/download to the Session/Project Library, and a Browser Profiles + hostname allowlist management UI.
6. **Legacy overlap & terminology clash**: The unused `opencode-browse` starter plugin stub remains in `packages/mcp-gateway/src/starter-plugins/`, and **Handoff** in docs/UI collides with `GLOSSARY.md`'s definition of switching a **Session** to another **Harness Instance**.
7. **Unverified live runtime**: PR `#118` has not yet been verified end-to-end against a running `browser-worker` container or visually inspected in the live right panel.

## Goal

Deliver a secure, isolated, live-verified **Built-in Server Browser v2** where:
- Autonomous **Bots** and interactive **Sessions** reliably access JS-rendered and authenticated web portals using isolated, persistent **Browser Profiles**.
- Users watch smooth, low-latency live sessions in the right panel (CDP screencast by default, opt-in Better Auth-proxied noVNC when needed) and perform **Browser Control Transfer** (*Take Over* / *Hand Back*) seamlessly for logins, 2FA, or CAPTCHAs.
- All navigation, redirects, and subresource requests obey dual-layer SSRF/egress enforcement with an explicit homelab hostname allowlist.

## Requirements

### Functional Requirements
1. **Dedicated Playwright + Chromium Browser Worker**: Server-managed sidecar exposing an internal HTTP/WS RPC API to `apps/server` (never to **Harness Instance** containers or the public internet).
2. **True Persistent Browser Profiles**: Named user-owned profiles backed by persistent Chromium user-data directories on a Docker volume, isolated per profile/user and bindable to a **Bot**, **Project**, or **Session**. Ephemeral contexts when no profile is bound.
3. **Real CDP Screencast (default) + Opt-in noVNC**:
   - Persistent CDP session per active tab streaming `Page.startScreencast` frames over Better Auth-gated `/api/browser/ws`, with mouse, keyboard, scroll, and viewport resize forwarding (`fill`, `freeform`, mobile/tablet presets).
   - Opt-in Xvfb + noVNC enabled via a Docker Compose profile / env flag, reachable only through a Better Auth-authenticated proxy route in `apps/server` (never exposed directly). Enforce **concurrent noVNC isolation** via an exclusive per-display session lock (or on-demand per-session Xvfb display when multiple concurrent noVNC viewers are configured) so users/Bots never see each other's desktop.
4. **Dual-Layer SSRF & Egress Enforcement**:
   - Keep pre-navigation `validateBrowserUrl` checks in the **MCP Gateway** / server.
   - Put `browser-worker` on an isolated network and enforce DNS-resolving blocking of loopback, RFC1918/private, link-local, and cloud metadata IPs (`169.254.169.254`, `::1`, `fc00::/7`, etc.) on **all** navigations, redirects, subresource requests, and WebSockets—with an explicit per-deployment hostname allowlist managed in Settings.
   - **HTTP Basic/Digest Auth is user-only**: HTTP auth challenges must never be handled or guessed by agents; they immediately pause and trigger **Browser Control Transfer** for the user.
5. **Expanded `browser_*` Tool Surface** (still behind the 3-tool facade + fail-closed **Permission Layer**):
   - Existing: `browser_open` (with `reuseExistingTab`, `background`, `profileId`), `browser_status`, `browser_navigate`, `browser_snapshot` (with `includeImage` and `save` to Library), `browser_act` (with optional **human-like interaction pacing / keystroke delays** dispatching real pointer/key events), `browser_screenshot`, `browser_request_handoff` *(keep wire name or alias for compatibility; UI/docs use **Browser Control Transfer**)*, `browser_close`.
   - New: `browser_wait_for`, `browser_dialog`, `browser_resize` (`fill`, `freeform`, presets), `browser_set_appearance` (light/dark/system color-scheme emulation), `browser_evaluate` (default `ask`/`deny`), `browser_recording_start` / `browser_recording_stop` (capped session video saved to Session/Project Library), and file upload/download integrated with Session/Project Library storage.
   - **Permission inheritance & Composer override**: Subthreads only receive browser tools if the parent **Bot**'s `allowedTools` includes them (strict subset). The Composer **Read-Only / Ask / Write** switcher overrides mutating browser actions per message (carried over from v1).
6. **Settings → Browser Profiles UI**: Create, rename, clear cookies/storage, delete named **Browser Profiles**, view disk usage/active tabs, bind a profile to a **Bot**, **Project**, or **Session**, and manage the deployment SSRF hostname allowlist.
7. **Legacy Cleanup**: Deprecate and remove the unused `opencode-browse` starter plugin stub (and its catalog entry) so there is a single built-in browser concept.
8. **Terminology Alignment**: Use **Browser Control Transfer** (*Take Over* / *Hand Back*) in `GLOSSARY.md`, UI copy, and docs so it does not collide with **Handoff** (switching a **Session** across **Harness Instances**).

### Non-Goals
- Local user browser / Chrome extension bridging.
- WebRTC streaming in v2 (defer until CDP screencast + opt-in noVNC prove insufficient).
- Cross-user shared/team **Browser Profiles** with ACLs in v2.
- Defeating, solving, or bypassing CAPTCHAs / anti-bot challenges (always trigger **Browser Control Transfer** for the user).
- Exposing raw CDP or VNC/RFB ports to harness sandboxes or outside the Docker network.

## User Stories

1. **Bot accessing an authenticated dashboard**: As a user, I bind a named **Browser Profile** to a scheduled **Bot**, log in once via **Take Over**, and click **Hand Back**. Subsequent scheduled runs reuse that profile's session without leaking cookies into other Bots or ad-hoc **Sessions**.
2. **CAPTCHA / 2FA pause**: When a **Bot** hits a login wall or CAPTCHA, it calls `browser_request_handoff`, pauses the tab, and surfaces a notification linking to the live right panel so I can complete the challenge and hand control back.
3. **Interactive debugging**: As a user watching a **Session**, I view crisp real-time CDP screencast frames in the right panel; if a page uses heavy video/WebGL/drag-and-drop and the opt-in noVNC profile is enabled, I switch to noVNC behind Better Auth.
4. **Homelab internal portal**: As a homelab operator, I explicitly allowlist `homeassistant.local` in Settings → Browser Profiles → Egress Allowlist so my Bot can browse it while arbitrary private IPs and `169.254.169.254` remain blocked even across HTTP redirects.
5. **Safe power tools**: When an agent wants to run `browser_evaluate`, the **Permission Layer** pauses for `ask` approval (or denies it if disabled) and caps returned output by **Context Tier**.
6. **File transfer**: An agent downloads a PDF invoice in the browser and saves it straight to the Session/Project Library, or uploads a file from the workspace into a web form.

## Implementation Decisions

- **Runtime**: Replace `chromedp/headless-shell` in `docker-compose.yaml` with a dedicated **Playwright + Chromium** `browser-worker` service (`node`/Bun sidecar with pinned Chromium). Keep `CdpBrowserDriver` only if needed for test mocking via the `BrowserDriver` interface.
- **Persistent Profiles**: Each named **Browser Profile** gets an isolated directory under `/data/browser-profiles/<userId>/<profileId>` launched via Playwright `launchPersistentContext`. Unbound sessions use ephemeral `browser.newContext()`. Enforce single-writer lock per profile directory with graceful cleanup on idle GC / server restart.
- **Viewer Modes**:
  - **CDP Screencast (default)**: Persistent CDP session per tab using `Page.startScreencast` + `Page.screencastFrameAck`, backpressure-aware frame forwarding over `/api/browser/ws`, and viewport resize sync (`fill`, `freeform`, mobile/tablet presets).
  - **noVNC (opt-in)**: Separate Docker Compose profile (`novnc`) running Xvfb + x11vnc + websockify/noVNC, reachable only through a Better Auth-gated proxy route in `apps/server`. Enforce exclusive single-desktop session locking (or on-demand per-session Xvfb display when multiple concurrent noVNC viewers are configured) so tabs from different users/Bots never collide visually.
- **Egress / SSRF & HTTP Auth**: Dual-layer enforcement — JS pre-check (`validateBrowserUrl`) plus a DNS-resolving network/Playwright route filter inside `browser-worker` that blocks private/LAN/link-local/metadata IPs on navigations, redirects, subresources, and WebSockets unless matched by the explicit hostname allowlist. HTTP Basic/Digest Auth challenges are strictly user-only and trigger **Browser Control Transfer**.
- **Tool Policy, Inheritance & `$browser` Skill**:
  - Keep fail-closed defaults (agents without `browser` permission see no browser tools in `search_tools`).
  - **Subthread inheritance**: Bot subthreads only receive browser tools when the parent **Bot**'s `allowedTools` includes them.
  - **Composer switcher**: The **Read-Only / Ask / Write** composer switcher overrides mutating browser actions per message.
  - Read-only / navigation / inspection tools (`browser_status`, `browser_snapshot`, `browser_screenshot`, `browser_wait_for`, `browser_resize`, `browser_set_appearance`, `browser_open`, `browser_navigate`, `browser_close`, `browser_request_handoff`) default to `allow` when `browser` is granted.
  - Mutating (`browser_act` with optional human-like pacing/keystroke delays, `browser_dialog`, file upload, `browser_recording_start` / `browser_recording_stop`) defaults to `allow` inside assigned profile and overridable to `ask`.
  - High-risk (`browser_evaluate`, downloads) defaults to `ask` (or `deny`).
  - Update the built-in `$browser` skill to teach `open` (`reuseExistingTab`/`background`), `snapshot` (`includeImage`/`save`), `act` pacing, `wait_for`, `dialog`, `resize`, `set_appearance`, `recording_start`/`stop`, Library upload/download, and **Browser Control Transfer** etiquette (including HTTP Auth).
- **Legacy Cleanup**: Remove `packages/mcp-gateway/src/starter-plugins/opencode-browse.ts` and its entry from `catalog.json` (plus any tests/references).
- **Terminology**: Adopt **Browser Control Transfer** (*Take Over* / *Hand Back*) in `GLOSSARY.md` and UI copy. Retain `browser_request_handoff` as the MCP tool name to avoid breaking existing policies/prompts in v2 (document clearly in tool description).

## Design Decisions

- Follow `DESIGN.md` and existing right-panel conventions established by PR `#116` / `#118` (`BrowserPanel.tsx`).
- Hide or clearly disable the noVNC toggle with a concise status tooltip when the `novnc` Compose profile is not enabled, rather than showing a raw env-var error screen during normal use.
- Place **Browser Profiles** and **Egress Allowlist** under **Settings → Browser Profiles** with clear profile scope badges (`Personal`, `Bound to <Bot>`, `Bound to <Project>`), disk usage, active tab count, and destructive-action confirmation for **Clear Data** and **Delete Profile**.
- Show **Browser Control Transfer** state prominently in the toolbar (**Take Over** / **Hand Back to Agent** + locked indicator while user owns the tab).

## Testing Decisions

- **Unit tests**:
  - Profile directory path sanitization, single-writer lock, ephemeral vs. persistent context selection, and **Project** / **Bot** / **Session** binding rules.
  - Dual-layer SSRF filter blocking IPv4/IPv6 private/loopback/link-local/metadata IPs across redirects and DNS-rebinding stubs while permitting explicitly allowlisted hostnames.
  - Tool Policy defaults for `browser_evaluate` (`ask`), `browser_wait_for`, `browser_dialog`, `browser_resize`, `browser_set_appearance`, `browser_recording_start` / `stop`, upload/download, **subthread inheritance**, **Composer Read-Only / Ask / Write override**, and fail-closed `deny`.
  - HTTP Basic/Digest Auth challenge detection triggering **Browser Control Transfer** (never agent credential entry).
  - `aria-ref` invalidation on navigation, snapshot, and **Browser Control Transfer**.
  - Screencast backpressure / frame-ack handling, clean shutdown on WS disconnect, and concurrent noVNC exclusive display locking.
- **Integration tests (against live `browser-worker` container)**:
  - Launch worker, open two distinct **Browser Profiles**, set cookies in profile A, confirm profile B cannot see them, restart worker, confirm profile A persists.
  - Navigate to a fixture page, `browser_open` with `reuseExistingTab`/`background`, `browser_wait_for`, `browser_snapshot` (`includeImage`/`save`), `browser_act` (click/type with pacing delays), trigger & handle a JS `confirm()` with `browser_dialog`, resize viewport (`fill`/`freeform`/preset), toggle color scheme with `browser_set_appearance`, record a short clip with `browser_recording_start`/`stop`, evaluate capped JS, download a file to Library.
  - Verify a redirect from an allowed host to `http://127.0.0.1` or `http://169.254.169.254` is blocked by the worker egress layer.
- **Visual & live UI verification**:
  - Capture and inspect rendered screenshots of the live right-panel `BrowserPanel` (CDP screencast active, **Take Over** active, handoff notification banner, opt-in noVNC disabled/enabled state) and Settings → Browser Profiles.

## Implementation Slices

Each slice is an independently verifiable vertical (tracer-bullet) deliverable:

1. [01 — Playwright Browser Worker, Persistent Profiles & Dual-Layer SSRF](./01-playwright-worker-and-profiles.md)
2. [02 — Persistent CDP Screencast & Opt-in Auth-Proxied noVNC](./02-screencast-and-opt-in-novnc.md)
3. [03 — Expanded Browser Tools, Library Transfers & Legacy Cleanup](./03-tools-library-and-cleanup.md)
4. [04 — Settings Browser Profiles UI, Egress Allowlist & Live Verification](./04-profiles-ui-and-verification.md)

```mermaid
flowchart LR
  S1["01: Playwright Worker, Profiles & SSRF"] --> S2["02: CDP Screencast & Opt-in noVNC"]
  S1 --> S3["03: Expanded Tools, Library & Cleanup"]
  S2 --> S4["04: Profiles UI & Live Verification"]
  S3 --> S4
```

Slices **02** and **03** can run in parallel once **01** lands.

## Acceptance Criteria

- [ ] `browser-worker` runs Playwright + Chromium with persistent per-**Browser Profile** `userDataDir` directories isolated across profiles and surviving container restarts.
- [ ] Unbound **Sessions** run in ephemeral contexts and never share cookies/storage with named profiles.
- [ ] `Page.startScreencast` streams frames over a persistent CDP session via `/api/browser/ws` with working mouse/key/scroll/resize forwarding and clean disconnect cleanup.
- [ ] Opt-in `novnc` Compose profile starts Xvfb + noVNC on an internal network reachable only through Better Auth-authenticated proxying with concurrent noVNC isolation (exclusive lock or per-session display); when disabled, `BrowserPanel` gracefully indicates it is unavailable.
- [ ] Dual-layer SSRF enforcement blocks private/LAN/link-local/metadata IPs on navigations, HTTP redirects, subresources, and WebSockets unless explicitly allowlisted; HTTP Basic/Digest Auth challenges are strictly user-only and trigger **Browser Control Transfer**.
- [ ] `browser_open` (`reuseExistingTab`, `background`), `browser_snapshot` (`includeImage`, `save`), `browser_act` (human-like pacing/keystroke delays), `browser_wait_for`, `browser_dialog`, `browser_resize` (`fill`, `freeform`, presets), `browser_set_appearance`, `browser_evaluate` (`ask`/`deny` default), `browser_recording_start`/`stop`, and Library upload/download work end-to-end through the **MCP Gateway** and **Permission Layer**.
- [ ] Bot subthreads only receive browser tools if the parent **Bot**'s `allowedTools` includes them, and the Composer **Read-Only / Ask / Write** switcher overrides mutating browser actions per message.
- [ ] `$browser` skill reflects the v2 tools and **Browser Control Transfer** etiquette.
- [ ] `opencode-browse` starter plugin stub and catalog entry are removed.
- [ ] Settings → Browser Profiles UI supports create, rename, clear data, delete, **Bot**/**Project**/**Session** binding, and SSRF hostname allowlist management.
- [ ] Live E2E tests against `browser-worker` pass, and rendered screenshots of the right-panel browser and Settings UI are inspected and verified.
- [ ] `GLOSSARY.md` and `ARCHITECTURE.md` reflect the v2 design and **Browser Control Transfer** terminology.

## Progress

- [x] Slice 01: Playwright Browser Worker (tested & wired with `ghcr.io/context-dot-dev/blood-browser:latest`), Persistent Profiles & Dual-Layer SSRF
- [x] Slice 02: Persistent CDP Screencast & Opt-in Auth-Proxied noVNC
- [x] Slice 03: Expanded Browser Tools, Library Transfers & Legacy Cleanup
- [x] Slice 04: Settings Browser Profiles UI, Egress Allowlist & Live Verification

## Delivery

- Drafted on branch `draft/builtin-server-browser-v2` (branched from `origin/main`).
- Awaiting explicit implementation approval (`implementation_approved: false`).
