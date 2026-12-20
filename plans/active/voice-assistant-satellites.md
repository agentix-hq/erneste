---
title: Voice Assistant Platform — Voice Pipelines, Managed Satellites (Mini), Static Commands & Mobile Approvals
status: draft
draft_completed: true
implementation_approved: false
created: 2026-12-18
repos:
  - agentix-hq/erneste
  - agentix/mini
  - agentix/air (no breaking changes required; existing STT/TTS/Decision APIs)
---

# Voice Assistant Platform — Voice Pipelines, Managed Satellites (Mini), Static Commands & Mobile Approvals

## Problem Statement

Today, voice across **Erneste**, **AIR**, **Mini**, and **Erneste Mobile** works as separate pieces rather than one integrated voice assistant:
- **AIR** (`/Volumes/STOREYARD/devstuff/air`) already provides local `parakeet-ultra` STT (`POST /v1/audio/transcriptions`), streaming PCM `phonon-40m-multilingual` TTS (`POST /v1/audio/speech`), and `/v1/decision`.
- **Erneste** (`apps/server`, `apps/web`) already integrates AIR via the `air-voice` plugin, exposes `/api/voice/transcribe` and streaming PCM `/api/voice/speak`, and has a fail-closed `ApprovalManager` (`allow`/`ask`/`deny`) + `ToolAccessKind` (`read` / `write` / `destructive`) + `ConnectorHub` outbound WebSocket pattern.
- **Mini** (`/Volumes/STOREYARD/devstuff/mini`, branch `feat/ha-player`) runs 3-stage `openWakeWord` ONNX detection and the Home Assistant casting player, **but** is still configured manually via local SQLite (`mini setup`), speaks via macOS `say` instead of Erneste/AIR streaming TTS, buffers full SSE responses instead of streaming sentences, has no WebSocket config/wake-word sync, and cannot wait for remote approvals.
- **Erneste Mobile** (`apps/mobile`, PR #23 `mobile-rune`) has foreground SSE and `approvals().decide()`, **but** is not yet merged/verified on Android and has no background push delivery (ntfy / UnifiedPush) for approving room-voice actions when the phone is locked.

## Goal

Turn Erneste into an integrated, Home-Assistant-style **Voice Assistant Platform** where:
1. **Erneste** is the single control plane and orchestrator for **Voice Pipelines**, **Wake Word Models**, **Static Commands**, and **Voice Satellites**.
2. **Mini** becomes a clean two-module server/binary (**Voice Satellite** + **Cast Satellite**) that pairs with Erneste, stays in sync over a persistent WebSocket, auto-fetches uploaded wake-word `.onnx` models, streams captured audio to Erneste, plays back streaming PCM TTS, and auto-ducks/pauses casting during voice turns.
3. **Static Commands** (declarative YAML/code rules mapped to MCP Gateway tools) handle fast, deterministic queries (e.g., weather, timers, smart home) before escalating to a full **Agent Profile** session.
4. **Voice-scoped Permissions & Mobile Approvals** let users scope any Voice Pipeline's target Agent Profile to read-only-with-approval (no voice-biometric speaker-ID model required), escalating `write`, `destructive`, or `sensitive` tool calls to **Erneste Mobile** via self-hosted push notifications (`ntfy` / UnifiedPush) + foreground SSE while the satellite prompts the user to check their phone.

---

## Current Implementation Status (Baseline)

| Component | Repo / Branch | What Already Works | Key Gaps Addressed by This Plan |
| :--- | :--- | :--- | :--- |
| **AIR** | `agentix/air` (`main`) | `parakeet-ultra` STT, streaming 24 kHz PCM `phonon-40m-multilingual` TTS, `/v1/audio/voices`, `/v1/decision`, scoped Bearer keys. | None required for MVP; optionally leveraged via Erneste's existing AIR Voice plugin and `/v1/decision` fallback. |
| **Erneste Server & Web** | `agentix-hq/erneste` (`origin/main`) | `air-voice` plugin, `/api/voice/transcribe`, streaming PCM `/api/voice/speak`, `ApprovalManager`, `ToolAccessKind` (`read`/`write`/`destructive`), `ConnectorHub` WS hub, `notifications` route. | Needs Voice Pipelines, Wake Word Model storage/API, Satellite WS Hub (`/api/voice/satellites/ws`), Static Commands engine, voice permission-scope tightening, and push notification dispatch. *(Note: local `main` checkout is 37 commits behind `origin/main` and should be fast-forwarded before implementation.)* |
| **Mini** | `agentix/mini` (`feat/ha-player`) | 3-stage `openWakeWord` ONNX (`mel -> embedding -> classifier`), SoX 16 kHz capture, `EnergyVad`, `ha-player` (`mpv` + `:8787` HTTP/WS API). | Needs separation into **Voice Satellite** + **Cast Satellite** modules, WS client to Erneste, wake-word manifest sync & shared Stage 1–2 inference, Erneste-orchestrated audio/streaming-PCM TTS loop, approval-wait UX, and Cast ducking/pausing. |
| **Erneste Mobile** | `agentix-hq/erneste` (`mobile-rune` PR #23) | Native Rust (`rune`) Android app with `Talk`, `Transcripts`, `Sessions`, `Account`, SSE `approval_required`, `approvals().decide()`. | Needs PR #23 acceptance/merge, UnifiedPush / `ntfy` registration, background approval notifications (with Approve/Deny actions or deep-link), and device token management. |

---

## Domain Terminology (Additions to `GLOSSARY.md`)

- **Voice Satellite**: A remote audio I/O device/daemon (such as Mini's Voice module) that performs local wake-word detection, VAD, audio capture, and streaming TTS playback while delegating pipeline orchestration to Erneste over WebSocket/HTTP.
- **Cast Satellite**: A media-playback satellite module (such as Mini's HA player module) co-hosted in the same binary as a Voice Satellite, exposing media casting and exposing a local duck/pause hook to the Voice Satellite during active voice turns.
- **Voice Pipeline**: A server-defined voice routing configuration in Erneste binding one or more **Wake Word Models** to an STT provider, **Static Commands** set, target **Agent Profile**, **Voice Permission Scope**, TTS voice/provider, and rolling session idle timeout.
- **Wake Word Model**: An uploaded `openWakeWord` `.onnx` classifier artifact stored in Erneste (paired with shared `melspectrogram.onnx` and `embedding_model.onnx` base models) with a default activation threshold and SHA-256 digest for satellite caching.
- **Static Command**: A declarative YAML/code pattern-and-slot rule evaluated before LLM invocation that maps matched transcripts directly to an **MCP Gateway** tool call and optional response template.

---

## Architecture & Data Flow

```mermaid
flowchart LR
  subgraph Mini["Mini Binary (Two Modules)"]
    VS["Voice Satellite Module\n(SoX -> Shared Mel/Emb -> openWakeWord ONNX -> VAD -> PCM Player)"]
    CS["Cast Satellite Module\n(mpv + HA HTTP/WS :8787)"]
    VS -- "duck / pause on wake" --> CS
  end

  subgraph Erneste["Erneste Server (Control Plane & Orchestrator)"]
    WSHub["Satellite WS Hub\n(/api/voice/satellites/ws)"]
    WWStore["Wake Word Store\n(/data/wake-words/*.onnx + base models)"]
    Pipe["Voice Pipeline Runner\n(STT -> Static Commands -> Agent Turn -> Sentence TTS)"]
    Perm["Permission Layer\n(Agent ToolPolicy + Voice Scope Floor)"]
    Push["Push Dispatcher\n(ntfy / UnifiedPush + SSE)"]
  end

  AIR["AIR (andrewmini)\nParakeet STT · Phonon PCM TTS · /v1/decision"]
  Mobile["Erneste Mobile (Android)\nPush Notification + In-App Approve/Deny"]

  VS <-- "WS: manifest, state, audio/events, TTS PCM" --> WSHub
  VS -- "HTTP GET cached by SHA-256" --> WWStore
  WSHub <--> Pipe
  Pipe <--> AIR
  Pipe --> Perm
  Perm -- "ask triggered" --> Push
  Push --> Mobile
  Mobile -- "POST /api/approvals/:id/decide" --> Perm
```

### 1. Erneste-Orchestrated Voice Pipeline Flow
1. **Wake & Duck**: Mini's **Voice Satellite** detects a wake word locally (using shared Stage 1 `melspectrogram.onnx` + Stage 2 `embedding_model.onnx` feeding each active pipeline's Stage 3 classifier `.onnx`), plays the wake chime, and notifies the **Cast Satellite** module to duck/pause active playback.
2. **Capture**: Mini records 16 kHz mono 16-bit PCM until `EnergyVad` detects end-of-speech (or `maxCaptureMs`), then sends the audio + `{ satelliteId, wakeWordId, pipelineId }` to Erneste (over the Satellite WS or authenticated `POST /api/voice/satellites/:id/turn`).
3. **STT**: Erneste transcribes the WAV using the pipeline's configured STT provider (defaulting to Erneste's active AIR `parakeet-ultra` provider).
4. **Static Commands (Fast Path)**:
   - Erneste evaluates the pipeline's enabled declarative **Static Commands** (YAML/code rules with slot extraction, e.g. `what's the weather in {city}`).
   - Optional tie-breaker / fuzzy fallback: if configured on the pipeline, AIR `POST /v1/decision` can classify ambiguous utterances against the static command catalog before invoking a full Harness session.
   - Matched static commands execute through the **MCP Gateway** (still passing through the **Permission Layer**!) and render a concise spoken response via template (or short formatter), skipping Harness cold-start completely.
5. **Agent Turn (LLM Path)**:
   - If no static command matches, Erneste resolves the rolling **Session** for `(satelliteId, pipelineId)` (auto-rotating to a fresh Session after the pipeline's idle timeout, default 10 minutes).
   - Erneste runs `executeSessionTurn` against the pipeline's target **Agent Profile** with the pipeline's **Voice Permission Scope** applied.
6. **Approval Wait UX**:
   - If any tool call triggers `ask`, `ApprovalManager` creates a pending approval with `source: 'voice'`, `satelliteId`, and `pipelineId`.
   - Erneste immediately pushes an event to Mini (`approval_waiting` with a concise spoken summary, e.g., *"I need your approval on your phone to send that email"*) so Mini speaks the cue while waiting.
   - Simultaneously, Erneste dispatches a push notification via `ntfy` / UnifiedPush (plus `/api/events` SSE for foregrounded clients) to **Erneste Mobile**.
   - On `approved_once` / `approved_session`, execution resumes seamlessly and the final answer is spoken. On `denied` or voice-approval timeout (configurable, default 90s, fail-closed), Mini speaks a brief cancellation/timeout message.
7. **Streaming TTS Playback & Restore**:
   - Erneste streams assistant text through sentence pipelining into `/api/voice/speak` (AIR `phonon-40m-multilingual` chunked `audio/pcm` @ 24 kHz 16-bit mono) and forwards audio frames to Mini for low-latency playback on the configured CoreAudio output device.
   - Once playback finishes (or errors/cancels), Mini signals the **Cast Satellite** module to restore/resume playback.

---

## Detailed Design

### 1. Wake Word Storage & Satellite Manifest Sync (`apps/server`, `apps/web`)
> Detailed Erneste Voice Pipelines, tab layout, override resolution, schema, and API design live in [erneste-voice-pipelines.md](./erneste-voice-pipelines.md).

- **Database tables** (SQLite + Drizzle):
  - `wake_word_models`: `id`, `name`, `slug`, `filePath`, `sha256`, `sizeBytes`, `defaultThreshold`, `engine` (`'openwakeword_onnx'`), `createdAt`, `updatedAt`.
  - `voice_pipelines`: `id`, `name`, `enabled`, `isDefault`, `wakeWordIdsJson`, `sttProviderId` (nullable -> server default), `ttsProviderId` (nullable -> server default), `ttsVoice`, `targetKind` (`'agent' | 'router'`), `targetJson` (validated `VoicePipelineTarget` supporting Agent overrides and Router preset + per-routed-agent overrides), `permissionScope` (`'read_only_ask' | 'read_only_deny' | 'inherit'`), `sensitiveToolsJson`, `instructionsAppend`, `staticCommandSetIdsJson`, `useDecisionClassifier`, `sessionIdleTimeoutMs` (default `600000`), `approvalTimeoutMs` (default `90000`), `vadSilenceMs`, `maxCaptureMs`, `createdAt`, `updatedAt`.
  - `voice_satellites`: `id`, `name`, `tokenHash` (SHA-256), `pairingCodeHash` (short-lived for 6-digit pairing), `pairingExpiresAt`, `status` (`'pending' | 'paired' | 'revoked'`), `enabledPipelineIdsJson` (nullable -> all enabled pipelines), `capabilitiesJson`, `lastSeenAt`, `createdAt`, `updatedAt`.
  - `voice_satellite_sessions`: `id`, `satelliteId`, `pipelineId`, `resolvedAgentProfileId`, `sessionId`, `lastActiveAt`.
- **Shared Base Models**:
  - Erneste stores/serves `melspectrogram.onnx` and `embedding_model.onnx` under `<dataDir>/wake-words/base/` (uploaded once or fetched/pinned by operator) with SHA-256 digests exposed in the satellite manifest so a fresh Mini needs zero manual ONNX setup.
- **WebSocket Protocol (`/api/voice/satellites/ws`)**:
  - Mirrors `ConnectorHub` auth (`Authorization: Bearer <satellite-token>`), heartbeats, and exponential backoff reconnect.
  - **Server → Satellite**:
    - `manifest_sync`: `{ version, baseModels: [{ kind, url, sha256 }], wakeWords: [{ id, name, url, sha256, threshold }], pipelines: [{ id, name, wakeWordIds, vadSilenceMs, maxCaptureMs }] }`.
    - `turn_status`: `{ turnId, stage: 'transcribing' | 'matching_command' | 'thinking' | 'approval_waiting' | 'speaking' | 'done' | 'error', message?, approvalId? }`.
    - `tts_audio_start` / binary PCM frames / `tts_audio_end`.
    - `turn_cancel`.
  - **Satellite → Server**:
    - `satellite_hello`: `{ version, capabilities, cachedModelHashes }`.
    - `satellite_state`: `{ state: 'idle' | 'capturing' | 'processing' | 'speaking', activeTurnId? }`.
    - `turn_audio`: `{ turnId, wakeWordId, pipelineId, sampleRate: 16000, channels: 1, bitDepth: 16 }` + WAV/PCM payload.
- **Web UI (`apps/web`)**:
  - **Settings → Voice** uses two top-level tabs: **`Pipelines`** (default: **Pipelines**, **Wake words**, **Static commands**, **Satellites**) and **`Providers`** (**Voice input**, **Voice output**, **Voice provider plugins**, **Playground**).

### 2. Declarative Static Commands (`apps/server`)
- Defined declaratively as YAML files in a configured directory (e.g., `<dataDir>/voice-commands/*.yaml` + built-in defaults in code), hot-reloaded or reloaded via API, validated with Zod on load:
  ```yaml
  id: weather-current
  description: Check current weather for a city
  patterns:
    - "what(?:'s| is) the weather(?: like)? in (?<city>.+)"
    - "weather in (?<city>.+)"
  tool: "weather.get_current" # or MCP Gateway tool name
  args:
    location: "{{city}}"
  responseTemplate: "In {{result.location}}, it's {{result.tempC}} degrees and {{result.condition}}."
  ```
- Supports normalized transcript matching (lowercase, punctuation stripped, optional locale variants), named slot extraction, static arg defaults, and safe Mustache-style `{{...}}` interpolation (no `eval`).
- All tool invocations still route through **MCP Gateway** + **Permission Layer** (respecting the pipeline's `permissionScope`).
- Optional pipeline flag `useDecisionClassifier: boolean` to fall back to AIR's `POST /v1/decision` when regex/pattern matching misses but a command may still apply.

### 3. Voice Permission Scope (`packages/mcp-gateway`, `apps/server`)
- Extend policy resolution in `packages/mcp-gateway/src/permissions.ts` with an optional runtime `policyOverlay` passed per turn/session:
  - `read_only_ask` (default for new Voice Pipelines):
    - `deny` stays `deny`.
    - `read` tools stay `allow` (unless the profile already marks them `ask`/`deny` or the tool matches `pipeline.sensitiveTools`).
    - `write` and `destructive` tools (from `ToolAccessKind` / MCP annotations, plus untagged tools treated conservatively as `write` — fail-closed!) are escalated from `allow` → `ask`.
  - `read_only_deny`: escalates `write` / `destructive` / `sensitive` tools to `deny`.
  - `inherit`: no tightening beyond the Agent Profile's existing Tool Policy.
- Note: **Never** auto-grant `approved_session` across different satellites or after session rotation; voice approvals default to `approved_once` in the mobile notification action.

### 4. Mobile Push Approvals (`apps/server`, `apps/mobile`)
- **Push Channel (`apps/server/src/push.ts`)**:
  - Add a **Push Notifications** settings section in Erneste supporting **ntfy** (self-hosted URL + topic + optional Bearer token) and **UnifiedPush** (per-device endpoint registration via `POST /api/mobile/push/register`).
  - When `ApprovalManager` emits `approval:created`, Erneste checks if any push targets are configured (especially for `source: 'voice'` or when no active Web/Mobile SSE client is foregrounded) and sends a structured notification:
    - Title: `Approval needed · <Agent / Pipeline>`
    - Body: `<Tool name> — <concise args summary>`
    - Deep link: `erneste://approvals/<approvalId>`
    - Optional ntfy HTTP action buttons (`Approve Once`, `Deny`) authenticated with a short-lived, single-use, approval-scoped signed action token (never exposing the main user session token in push payloads!).
- **Erneste Mobile (`apps/mobile` on PR #23 `mobile-rune`)**:
  - Prerequisite: accept and merge PR #23 (`plans/active/agentrouter-mobile-acceptance.md`).
  - Add UnifiedPush receiver / `ntfy` deep-link handler (`erneste://approvals/<id>`) that opens directly to the pending approval card with clear tool name, arguments, origin (`Voice · <Satellite>`), and **Approve Once** / **Deny** buttons.

### 5. Mini Two-Module Refactor (`agentix/mini`)
- Refactor Mini into a single server/binary hosting two independent, lifecycle-isolated modules:
  1. **`modules/voice-satellite/`**:
     - `ErnesteSatelliteClient`: persistent WebSocket client to `/api/voice/satellites/ws` with reconnect, heartbeat, and manifest sync.
     - `ModelCache`: downloads and verifies SHA-256 of `melspectrogram.onnx`, `embedding_model.onnx`, and active wake-word `.onnx` classifiers into `~/.cache/mini/models/`; hot-swaps the detector on manifest changes without restarting the daemon.
     - `SharedWakeWordEngine`: runs Stages 1–2 (`mel` + `embedding`) **once per 80 ms frame** and fans out the `[1, 16, 96]` tensor to all active wake-word classifiers (eliminating the current N× duplicate inference).
     - `PcmStreamPlayer`: plays streamed 24 kHz 16-bit mono PCM chunks from Erneste directly to the configured CoreAudio output UID (replacing macOS `say`, with `say` kept only as an offline error fallback).
     - Handles `approval_waiting` status by playing a gentle cue + speaking the prompt, then waiting for Erneste's resumed TTS stream or cancellation.
  2. **`modules/cast-satellite/`**:
     - Houses the existing `src/player/` HA player (`mpv` IPC, `:8787` HTTP/WS API, pairing, `BROWSE_MEDIA`, Now Playing).
     - Exposes a clean internal `AudioFocusCoordinator` interface (`duck(level)` / `pause()` / `restore()`) that `voice-satellite` calls on wake word and restores when a voice turn finishes.
  - CLI modes: `mini pair <erneste-url>`, `mini daemon` (runs enabled modules: `voice`, `cast`, or both), `mini voice`, `mini cast`.

---

## Testing & Verification Decisions

- **Erneste Server (`bun test`)**:
  - Unit tests for `read_only_ask` / `read_only_deny` permission overlays (verifying `write`, `destructive`, untagged, and `sensitive`-read tools escalate to `ask` while `read` stays `allow` and `deny` stays `deny`).
  - Unit tests for YAML Static Command loader, Zod validation, slot extraction, template rendering, and permission enforcement.
  - Integration tests for Wake Word upload/SHA-256 download, Satellite pairing + WS manifest push, and full Voice Pipeline turn (mocked STT + static command hit + agent fallback + `ask` approval pause/resume + streaming PCM TTS).
  - Unit tests for `ntfy`/UnifiedPush dispatcher and single-use signed approval action tokens (expiry, replay rejection, wrong approval ID rejection).
- **Mini (`bun test` on `andrewmini`)**:
  - Unit tests for `SharedWakeWordEngine` (verifying mel/embedding runs once per frame across N classifiers), `ModelCache` SHA-256 verification and hot-reload, `AudioFocusCoordinator` duck/restore lifecycle, and `ErnesteSatelliteClient` reconnect + manifest sync.
  - Hardware verification on `andrewmini`: real wake-word trigger, Cast ducking/resuming, streaming PCM playback latency, and idle CPU/RAM checks.
- **Erneste Mobile (Android)**:
  - Complete PR #23 acceptance (`plans/active/agentrouter-mobile-acceptance.md`) first, then verify locked-phone `ntfy`/UnifiedPush approval notification → Approve/Deny → Mini speaks the resumed result end-to-end.

---

## Vertical Implementation Slices

1. **Slice 1 — Erneste Voice Control Plane (Wake Words, Pipelines & Voice Permission Scope)**
   - Sync local `main` with `origin/main`.
   - Add DB schema + CRUD APIs for `wake_word_models` (with `.onnx` upload + base models), `voice_pipelines`, and `voice_satellites` (token + 6-digit pairing).
   - Add `permissionScope` (`read_only_ask` / `read_only_deny` / `inherit`) overlay in `packages/mcp-gateway` + tests.
   - Add Settings → Voice UI tabs for Wake Words, Pipelines, and Satellites.
2. **Slice 2 — Satellite WebSocket Hub & Erneste-Orchestrated Voice Turn**
   - Implement `/api/voice/satellites/ws` (auth, heartbeat, live `manifest_sync` push on wake-word/pipeline changes).
   - Implement Voice Pipeline turn runner: WAV → STT → rolling `(satelliteId, pipelineId)` session → `executeSessionTurn` → `approval_waiting` event → sentence-pipelined streaming PCM TTS back over WS.
3. **Slice 3 — Declarative Static Commands Engine (YAML/Code)**
   - Implement Zod-validated YAML Static Command loader, pattern/slot matcher, MCP Gateway execution (with Voice Permission Scope), response templates, and optional AIR `/v1/decision` fallback.
4. **Slice 4 — Mini Two-Module Refactor (Voice Satellite + Cast Satellite)**
   - Separate Mini into `modules/voice-satellite` and `modules/cast-satellite` with `AudioFocusCoordinator` ducking/pausing.
   - Implement `ErnesteSatelliteClient` WS sync, `ModelCache` auto-fetch + hot-reload, shared Stage 1–2 `SharedWakeWordEngine`, and streaming PCM playback.
   - Verify live on `andrewmini` (upload wake word in Erneste → Mini fetches & triggers → streams audio → plays AIR Phonon PCM response).
5. **Slice 5 — Mobile Push Approvals (ntfy / UnifiedPush + Erneste Mobile)**
   - Merge/accept PR #23 (`mobile-rune`) on Android.
   - Implement Erneste push dispatcher (`ntfy` + UnifiedPush + single-use signed action tokens) and Settings UI.
   - Wire Erneste Mobile deep-link & notification actions for `approval_required` and verify end-to-end: voice trigger → write tool blocked → phone buzzes while locked → Approve → Mini speaks completion.

---

## Acceptance Criteria

- [ ] Wake-word `.onnx` models can be uploaded in Erneste UI and are automatically fetched, SHA-256 verified, and hot-reloaded by Mini over WebSocket without restarting Mini.
- [ ] Different wake words route to different Voice Pipelines (distinct Agent Profiles, Static Command sets, and TTS voices).
- [ ] Mini runs cleanly as a single binary with isolated **Voice Satellite** and **Cast Satellite** modules; wake-word activation ducks/pauses casting and restores it after the voice turn.
- [ ] Declarative YAML Static Commands match fast-path utterances (e.g., weather) and execute via MCP Gateway without starting a Harness session.
- [ ] A Voice Pipeline with `read_only_ask` allows read-only tools automatically while escalating `write`, `destructive`, untagged, and configured `sensitive` read tools to `ask` (fail-closed on timeout).
- [ ] When `ask` triggers during a voice turn, Mini speaks a phone-approval prompt, Erneste Mobile receives a push notification (`ntfy`/UnifiedPush) even when locked/backgrounded, and approving on the phone resumes execution and streams the spoken result to Mini.
- [ ] `GLOSSARY.md` and `ARCHITECTURE.md` in both `erneste` and `mini` are updated to reflect the canonical terms and architecture.

---

## Progress

- [ ] Slice 1: Erneste Voice Control Plane (Wake Words, Pipelines & Voice Permission Scope)
- [ ] Slice 2: Satellite WebSocket Hub & Erneste-Orchestrated Voice Turn
- [ ] Slice 3: Declarative Static Commands Engine (YAML/Code)
- [ ] Slice 4: Mini Two-Module Refactor (Voice Satellite + Cast Satellite)
- [ ] Slice 5: Mobile Push Approvals (ntfy / UnifiedPush + Erneste Mobile)
