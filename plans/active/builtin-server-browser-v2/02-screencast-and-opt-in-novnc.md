# Slice 02 — Persistent CDP Screencast & Opt-in Auth-Proxied noVNC

**Parent plan**: [plan.md](./plan.md)  
**Dependencies**: [Slice 01](./01-playwright-worker-and-profiles.md)

## Deliverable

Replace the 500 ms `Page.captureScreenshot` polling loop with a real persistent CDP `Page.startScreencast` stream (with `Page.screencastFrameAck` backpressure), and wire an opt-in Xvfb + noVNC mode behind a Docker Compose profile (`novnc`) and Better Auth-authenticated proxy route in `apps/server`.

## Acceptance Criteria

- Active browser tabs maintain a single persistent CDP session for streaming and input forwarding (no per-command WS reconnects).
- `Page.startScreencast` delivers JPEG/WebP frames over `/api/browser/ws` with smooth frame acking and stops cleanly on viewer disconnect or tab close.
- Pointer, keyboard, scroll, and viewport resize (`fill`, `freeform`, mobile/tablet presets) events forward reliably when the user has taken control (**Browser Control Transfer**).
- HTTP Basic/Digest Auth challenges are detected and strictly user-only: agent pauses and surfaces a **Browser Control Transfer** prompt.
- When the `novnc` Compose profile is enabled, noVNC runs only on the internal Docker network and is proxied through Better Auth in `apps/server`, enforcing concurrent noVNC isolation via an exclusive per-display session lock (or on-demand per-session Xvfb display) so two users/Bots never view the same desktop.
- When the `novnc` profile is disabled, `BrowserPanel` disables/marks the noVNC toggle gracefully with a clear tooltip instead of displaying a broken iframe or raw env-var error.
- Toolbar and banners use **Browser Control Transfer** (*Take Over* / *Hand Back to Agent*) terminology.

## Verification Strategy

- Unit tests: screencast frame-ack backpressure, clean teardown on WS close/error, auth enforcement on WS and noVNC proxy routes, exclusive noVNC lock / concurrent viewer rejection, HTTP auth user-only prompt trigger.
- Live runtime check against `browser-worker`: stream renders smoothly, Take Over accepts typing/clicking, Hand Back restores agent control and invalidates `aria-ref`.

## Ownership Boundaries

- Worker screencast streaming endpoint (`browser-worker`).
- `apps/server/src/browser-manager.ts`, `apps/server/src/routes/browser.ts`, `apps/server/src/index.ts` (WS + noVNC proxy).
- `apps/web/src/components/BrowserPanel.tsx` (stream rendering, mode toggle UX, terminology).
