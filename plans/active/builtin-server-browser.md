---
title: Built-in Server Browser (Streaming Remote Chromium)
status: approved
draft_completed: true
implementation_approved: true
issues: [81]
created: 2026-12-23
---

# Built-in Server Browser (Streaming Remote Chromium)

## Problem Statement
Erneste agents and autonomous Bots currently lack a first-class, observable web browser. Fetching static HTML misses JS-rendered apps, authenticated portals, and multi-step interactions, and users have no way to watch an agent browse in real time or temporarily take over for logins/CAPTCHAs.

## Goal
Add a **server-side built-in browser** with live streaming in Erneste's right-hand side panel, modeled after T3 Code's `preview_*` ownership/handoff model:
1. Run a dedicated **Browser Worker** container (Playwright + Chromium + optional Xvfb/noVNC) on the server, isolated from harness containers.
2. Expose a compact, permission-governed `browser` MCP provider (`open`, `status`, `navigate`, `snapshot`, `act`, `screenshot`, `close`) using accessibility-tree-first perception (`aria-ref` locators).
3. Stream live browser sessions into the right side panel via **CDP Screencast over WebSocket** (default) with optional **noVNC/WebRTC** mode for heavy interactive use.
4. Support **tab ownership & human handoff** (agent / user / unclaimed) and **persistent named browser profiles** (cookies/sessions on a persistent Docker volume).

---

## Domain & Architecture

### 1. Browser Worker Container (`packages/sandbox` / Docker)
- **Single shared Playwright + Chromium worker container** (plus optional Xvfb/noVNC) for sub-second tab startup and low RAM overhead.
- Isolated `BrowserContext` per Session/Bot with persistent named profile directories stored on a Docker volume (scoped per user/Bot).
- Separate egress network from harness sandboxes; harnesses never receive direct CDP access.

### 2. Server BrowserManager (`apps/server`)
- Manages browser profiles, tab lifecycle, idle garbage collection, and **ownership locks** (`agent` | `user` | `unclaimed`).
- Agents can *read* (`snapshot`) a user-owned tab, but can only *act* on `agent`-owned or `unclaimed` tabs—allowing humans to take over for logins or CAPTCHAs and hand control back cleanly.
- Authenticated WebSocket proxy (Better Auth scoped) streaming CDP screencast frames and forwarding pointer/keyboard events to the right panel.

### 3. MCP Gateway Provider (`packages/mcp-gateway`) & Built-in `$browser` Skill
- First-class `browserProvider` evaluated by Erneste's Permission Layer (`allow` / `ask` / `deny`) and `OUTPUT_TIER_LIMITS`.
- **Fail-Closed & Split Tool Annotations**:
  - Agents without `browser` in their Tool Policy default to `deny` (hidden from `search_tools`).
  - Read ops (`open`, `status`, `navigate`, `snapshot`, `screenshot`, `close`) marked `readOnlyHint: true`, defaulting to `allow`.
  - Interactive ops (`act`: click/type/select/submit/upload) marked mutating, defaulting to `allow` inside the assigned profile and overridable to `ask` in Tool Policies (or via the Composer Read-Only/Ask/Write switcher).
  - Explicit `request_handoff` tool pauses the agent and notifies the user to click **Take Over** in the right panel for logins, 2FA, or CAPTCHAs.
- **Built-in `$browser` Skill**: Similar to `$create_document` (`default-skills-and-get-skill.md`), whenever an agent is granted `browser` permissions, automatically include a built-in `$browser` skill instructing the agent on accessibility-tree-first perception (`snapshot` + `aria-ref` before `act`, screenshots opt-in) and when to call `request_handoff`. (The skill explains usage only and never grants permissions.)
- **Profile Isolation & SSRF Boundary**: Persistent login profiles are scoped per user/assigned Bot; the Browser Worker blocks private/LAN IP ranges (`127.0.0.0/8`, `10.0.0.0/8`, `192.168.0.0/16`, etc.) by default unless explicitly allowlisted.
- Accessibility-tree-first `snapshot` returning structured page state and ephemeral `aria-ref` locators (invalidated on navigation, new snapshot, or handoff); screenshots are opt-in.

### 4. Web UI Right Panel (`apps/web`)
- **Browser Tab** in the right-hand side panel alongside Workspace Files, Artifacts, and Subthreads.
- Toolbar: URL bar, back/forward/reload, **Take Over / Hand Back to Agent** toggle, profile indicator, and **CDP / noVNC** stream mode switch.

---

## Requirements

### Functional Requirements
1. Agents and Bots can open, navigate, inspect (accessibility snapshot), and interact with web pages via MCP.
2. Users can watch live browsing in the right side panel and take over / hand back control at any time.
3. Named persistent profiles preserve cookies/sessions across runs.
4. All browser actions respect per-agent Tool Policies (`allow` / `ask` / `deny`).

### Non-Goals
- Local user browser integration / Chrome extension bridging (out of scope; users can use existing external extensions such as `opencode-browse` separately).
- Exposing raw CDP ports to harness containers or the public internet.

---

## Vertical Implementation Slices

1. **Slice 1 — Browser Worker Container & `BrowserManager` Lifecycle**
   - Dockerized Playwright/Chromium worker, `BrowserContext` per session, persistent profile volume, idle GC.
2. **Slice 2 — MCP `browserProvider` & Accessibility Snapshot/Act Loop**
   - Implement `open`, `status`, `navigate`, `snapshot` (`aria-ref`), `act`, `screenshot`, `close` wired through Permission Layer.
3. **Slice 3 — Right-Panel Live Screencast & Human Handoff**
   - Authenticated WS CDP screencast canvas + input forwarding in `apps/web`, ownership lock toggle (`Take Over` / `Hand Back`), and optional noVNC mode.

---

## Testing Decisions & Acceptance Criteria
- **Unit tests**: Ownership lock enforcement (agent blocked from acting on user-owned tab), `aria-ref` invalidation on navigation, permission policy evaluation.
- **Integration tests**: Start worker container, navigate to a test page, take accessibility snapshot, click element, verify state change and profile persistence.
- **UI verification**: Live screencast renders in right panel, user can take over to type/click and hand control back to the agent cleanly.

---

## Progress
- [x] Slice 1: Browser Worker Container & `BrowserManager` Lifecycle
- [x] Slice 2: MCP `browserProvider` & Accessibility Snapshot/Act Loop
- [x] Slice 3: Right-Panel Live Screencast & Human Handoff
