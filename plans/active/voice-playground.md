---
title: Voice Playground and Real-Device Verification
status: in_progress
draft_completed: true
implementation_approved: true
issues: [13]
created: 2026-12-11
---

# Voice Playground and Real-Device Verification

## Problem Statement
Erneste's Voice settings already support single-provider STT connection testing and a browser voice preview, but operators cannot easily compare multiple STT providers/models (e.g., Air with Parakeet Ultra vs. a configured Wyoming provider) on the exact same audio clip or compare TTS voices on the same text sample without risking changes to active defaults. Separately, the merged Voice feature (PR #10) still requires a real-device walkthrough.

## Goal
1. Add a **Voice Playground** inside existing Voice settings (no second Voice settings system) for side-by-side STT and TTS comparison:
   - **STT Comparison**: Record or upload one audio clip, select two or more configured providers/models, replay the exact same clip against each, and display transcripts, latency, and errors side by side.
   - **TTS Comparison**: Enter one text sample and play it back across different voices (browser voices first; server-side TTS comparisons only for providers Erneste actually supports).
2. Guarantee that playground tests **never mutate active default** STT/TTS settings, and clearly warn before sending audio or text to a remote (non-local) provider.
3. Complete the real-device verification checklist for merged Voice dictation and Read Aloud.

---

## Domain & Architecture

### Server API (`apps/server/src/voice.ts`)
- Reuse existing `/api/voice` validation, WAV normalization, size/time limits, LAN-allowed / no-redirect policy, and encrypted provider credentials.
- Add `POST /api/voice/playground/stt-compare`:
  - Accepts one audio clip (mono 16 kHz 16-bit PCM WAV) + array of target `{ providerId, model }`.
  - Runs each target in parallel (in memory, no disk persistence) and returns `{ results: Array<{ providerId, model, isRemote, transcript?, latencyMs, error? }> }`.
  - Never writes to app settings or changes the active default STT provider.
- Optional `POST /api/voice/playground/tts-compare` (only for configured server-side TTS providers Erneste actually supports).

### Web UI (`apps/web/src/components/VoiceSettings.tsx`)
- Add a **Playground** section/tab inside `VoiceSettings.tsx`:
  - **STT Tab**: Record or upload one clip → multi-select configured providers/models → show a visible **Remote Provider Notice** if any selected target is non-local → click **Compare** → render side-by-side cards with transcript, latency (ms), and error details.
  - **TTS Tab**: Single text input → select/play multiple browser voices (and any supported server-side TTS providers) side by side without changing the saved default voice.

---

## Requirements

### Functional Requirements
1. Record or upload one audio clip and compare transcripts, latency, and errors side by side across selected STT providers/models (e.g., Air Parakeet Ultra vs. Wyoming).
2. Compare TTS playback on one text sample across browser voices (and only actually supported server-side TTS providers).
3. Playground runs never modify active Voice defaults.
4. Clearly indicate before running when a selected provider will send audio or text to a remote host.
5. Complete real-device check: dictate into an existing draft at the cursor without auto-sending, and verify Read Aloud → Stop with real output.

### Non-Goals
- Creating a separate Voice settings system or persisting playground audio clips to disk.

---

## Implementation & Testing Decisions
- **Testing**:
  - Server unit/integration tests for `/api/voice/playground/stt-compare` (mocking two providers, verifying partial failure isolation, latency reporting, and zero mutation of active Voice settings).
  - Web component tests for remote-provider warning visibility and side-by-side result rendering.
  - Manual real-device walkthrough for dictation-at-cursor and Read Aloud → Stop.

---

## Vertical Implementation Slices

1. **Slice 1 — Playground STT Compare API (`apps/server`)**
   - Implement `POST /api/voice/playground/stt-compare` reusing existing voice provider adapters and limits, with tests confirming active defaults are untouched.
2. **Slice 2 — Voice Playground UI (`apps/web`)**
   - Add STT side-by-side comparison and TTS sample playback comparison inside `VoiceSettings.tsx`, including the remote-provider notice.
3. **Slice 3 — Real-Device Voice Acceptance Check**
   - Verify on a real device: dictate into an existing draft at the cursor without sending, and test Read Aloud → Stop with real assistant output.

---

## Acceptance Criteria
- [ ] One recorded or uploaded clip can be replayed against Air (Parakeet Ultra) and a configured Wyoming provider with transcripts, latency, and errors shown side by side.
- [ ] One text sample can be played back across multiple browser voices without changing active defaults.
- [ ] Selecting a remote provider displays a clear pre-run notice before sending audio or text.
- [ ] Active Voice defaults remain unchanged after all playground runs.
- [ ] Real-device verification passes for cursor-insertion dictation (without auto-send) and Read Aloud → Stop.

---

## Progress
- [ ] Slice 1: Playground STT Compare API
- [ ] Slice 2: Voice Playground UI
- [ ] Slice 3: Real-Device Voice Acceptance Check
