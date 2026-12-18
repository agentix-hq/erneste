---
title: Voice Pipelines & TTS Text Cleanup Pass
status: draft
draft_completed: true
implementation_approved: false
created: 2026-12-18
branch: feat/tts-text-cleanup
---

# Voice Pipelines & TTS Text Cleanup Pass

## Problem Statement
Assistant responses frequently contain raw numbers, dates, times, currencies, percentages, acronyms, URLs, file paths, or residual markdown punctuation that sound unnatural or robotic when passed directly to a text-to-speech (TTS) model. Today, Erneste's Voice Output (`POST /api/voice/speak` and browser `speechSynthesis`) sends extracted text straight to the TTS provider with no configurable preprocessing stage.

## Goal
Introduce **Voice Pipelines** in **Settings → Voice** as a composable speech-processing feature, starting with **TTS Pipelines** that optionally run an LLM text-cleanup / normalization pass before handing text to a Voice Output provider:
1. Support both **Direct API** (`direct-openai`) providers and **Harness / ACP** connections running **with no tools** (`mcpServers: []`) as the cleanup engine.
2. Provide a built-in default cleanup system prompt (for natural spoken numbers, dates, currencies, punctuation, etc.) that is **editable in Settings**.
3. **Fail open** on timeout or error: if the cleanup model is unreachable or slow, fall back to the original text so Read Aloud never breaks.
4. Integrate seamlessly with Read Aloud (both full-message and streaming sentence-pipelined PCM), the right-click Voice Picker, and Voice Playground TTS Compare.

---

## Domain & Architecture

### 1. Data Model (`app_settings` key `voice_pipelines`)
Store configured pipelines in `app_settings` under `key = 'voice_pipelines'` (consistent with `voice_input`, `voice_output`, and `voice_plugins`):

```ts
export interface TtsCleanupConfig {
  enabled: boolean;
  engineType: 'direct-openai' | 'harness';
  providerId?: string;       // direct_api_providers.id when engineType === 'direct-openai'
  harness?: string;          // harness connection ID when engineType === 'harness'
  model?: string;            // optional model override
  systemPrompt: string;      // editable; defaults to DEFAULT_TTS_CLEANUP_PROMPT
  timeoutMs: number;         // default 8000 (clamped 1000..30000)
}

export interface VoicePipeline {
  id: string;
  name: string;
  kind: 'tts';               // extensible for future pipeline types
  active: boolean;           // at most one active TTS pipeline at a time
  outputProviderId: string;  // references voice_output provider id
  voice?: string;            // optional voice override
  cleanup: TtsCleanupConfig;
}
```

- When a TTS pipeline is **active**, Read Aloud uses it by default (running cleanup if `cleanup.enabled`, then synthesizing via `outputProviderId` + optional `voice`).
- When **no** pipeline is active, Read Aloud behaves identically to today (using the active raw `voice_output` provider directly).

### 2. Cleanup Execution (`apps/server/src/voice-pipelines.ts`)
- `cleanTextForSpeech(text, cleanupConfig, deps)`:
  - **Direct API (`direct-openai`)**: looks up `direct_api_providers` by `providerId`, decrypts `apiKeyEnc` if present, and calls `runOpenAiChatCompletion(...)` from `apps/server/src/direct-api.ts` with `system: cleanupConfig.systemPrompt`, `prompt: text`, and `timeoutMs`.
  - **Harness / ACP (`harness`)**: looks up `runtime.adapters.get(harness)`, starts an ephemeral session via `adapter.startSession(workspace, [])` (**empty `mcpServers` array — zero tools**), optionally sets `model` via `adapter.setModel?.(sessId, model)`, and collects `text_delta` chunks from `adapter.sendPrompt(...)` bounded by `AbortSignal.timeout(timeoutMs)`.
  - **Fail-open guarantee**: Any error, timeout, or empty/whitespace-only model output logs a warning and returns `{ text, usedFallback: true, error }`, preserving the original `text`.
  - **Safety**: Strip any accidental wrapping quotes or `<think>` blocks if emitted, and enforce a max output length guard so runaway output cannot break TTS limits.

### 3. Server API (`apps/server/src/voice.ts`)
- `GET /api/voice`: include `pipelines: VoicePipeline[]` in the response payload.
- `POST /api/voice/pipelines`, `PATCH /api/voice/pipelines/:id`, `DELETE /api/voice/pipelines/:id` (or `pipelines` array support in `PUT /api/voice`): manage pipelines (`canConfigure` gated).
- `POST /api/voice/pipelines/test-cleanup`: accepts `{ text, cleanup }` (or `{ text, pipelineId }`) and returns `{ originalText, cleanedText, latencyMs, usedFallback, error? }` without mutating settings.
- `POST /api/voice/prepare`: accepts `{ text, pipelineId? }` and runs the active (or specified) pipeline's cleanup pass, returning `{ text, usedFallback, latencyMs }`. Used by browser `speechSynthesis` TTS when a pipeline targets a `browser` output provider.
- `POST /api/voice/speak`:
  - Extend request schema with optional `pipelineId?: string` and `skipCleanup?: boolean`.
  - If `pipelineId` is provided (or an active pipeline exists and no explicit `providerId` was passed), resolve the pipeline's `outputProviderId`, `voice` override, and `cleanup` config.
  - If `cleanup.enabled && !skipCleanup`, run `cleanTextForSpeech` before calling OpenAI-compatible `/v1/audio/speech` or Gemini TTS.

### 4. Client Integration (`apps/web/src/lib/voice.ts`, `apps/web/src/components/AssistantSpeech.tsx`)
- `useSpeech()` reads `pipelines` from `/api/voice`:
  - Tracks active pipeline (`pipelines.find((p) => p.active)`).
  - **Server TTS (`openai` / `gemini`)**: `speakServerWav` and `streamSentencePcm` pass `pipelineId` to `/api/voice/speak` so both full-message playback and streaming sentence-pipelined PCM get cleaned server-side.
  - **Browser TTS (`browser`)**: if the active/selected pipeline targets a `browser` output provider and `cleanup.enabled`, `speak()` calls `POST /api/voice/prepare` first (fail-open to raw text) before invoking `speechSynthesis.speak()`.
- **VoicePickerDialog (`AssistantSpeech.tsx`)**: list configured Voice Pipelines alongside raw Voice Output providers so users can right-click Read Aloud to switch between a pipeline and a raw voice.

### 5. Settings & Playground UI (`apps/web/src/components/VoiceSettings.tsx`, `apps/web/src/components/VoicePlayground.tsx`)
- **Voice Pipelines section/tab** in `VoiceSettings.tsx`:
  - Pipeline list showing name, cleanup engine badge (`Direct API` / `ACP · No Tools` / `Cleanup Off`), target TTS output, and Active toggle.
  - **Pipeline Editor Dialog**:
    - Pipeline name, target Voice Output provider, optional voice override.
    - Enable Cleanup Pass toggle.
    - Engine type selector: **Direct API** (select from configured `direct_api_providers` + model) or **Harness / ACP (No Tools)** (select from configured harnesses + model).
    - Timeout (ms) input (default `8000`).
    - Editable **Cleanup System Prompt** textarea + **Reset to default** button.
    - **Test Cleanup** panel: sample text input + **Run test** button showing cleaned text, latency (ms), and fallback indicator.
- **Voice Playground (`VoicePlayground.tsx`)**:
  - Allow selecting configured Voice Pipelines in TTS Compare and show the cleaned text alongside playback when a pipeline is used.

---

## Requirements

### Functional Requirements
1. Users can create, edit, activate/deactivate, and delete **Voice Pipelines** in **Settings → Voice**.
2. A TTS pipeline can run a cleanup pass using either a **Direct API** (`direct-openai`) provider or a **Harness / ACP** model running with **no tools** (`[]`).
3. The cleanup system prompt has a sensible default for natural spoken text (numbers, dates, currencies, symbols, etc.) and is editable in Settings.
4. If the cleanup pass fails or times out, Read Aloud falls back cleanly to the original text (fail-open).
5. Works with server-side TTS (`/api/voice/speak`, including streaming PCM sentence pipelining), browser `speechSynthesis` (via `/api/voice/prepare`), right-click Voice Picker, and Voice Playground TTS Compare.

### Non-Goals
- Full bidirectional STT → LLM → TTS conversational voice agents (future Voice Pipeline kind).
- Exposing Erneste MCP tools or workspace file access to the TTS cleanup pass.

---

## Implementation & Testing Decisions
- **Testing**:
  - Server unit/integration tests for `cleanTextForSpeech` covering: `direct-openai` cleanup, `harness` (ACP with `mcpServers: []`) cleanup, timeout/error fail-open fallback, and `/api/voice/speak` + `/api/voice/prepare` + `/api/voice/pipelines/test-cleanup`.
  - Web component / hook tests for `VoiceSettings` pipeline editor, `VoicePlayground` pipeline comparison, and `useSpeech()` passing `pipelineId` / calling `/api/voice/prepare` for browser TTS.
  - Run `bun test`, `bun run typecheck`, and `bun run --cwd apps/web build`.

---

## Vertical Implementation Slices

1. **Slice 1 — Voice Pipeline Storage, Cleanup Engine & Server API (`apps/server`)**
   - Add `VoicePipeline` schema/validation, `cleanTextForSpeech` (`direct-openai` + `harness` no-tools + fail-open), CRUD + `/api/voice/pipelines/test-cleanup` + `/api/voice/prepare`, and `/api/voice/speak` integration, with server tests.
2. **Slice 2 — Client Speech Hook & Voice Picker Integration (`apps/web`)**
   - Update `useSpeech()` (`apps/web/src/lib/voice.ts`) and `VoicePickerDialog` (`AssistantSpeech.tsx`) to support active/selected Voice Pipelines for server WAV, streaming PCM, and browser TTS.
3. **Slice 3 — Voice Pipelines Settings UI & Playground (`apps/web`)**
   - Add the Voice Pipelines section, editor dialog (Direct API + ACP no-tools + editable prompt + inline cleanup tester), and Voice Playground TTS Compare support, with web tests.

---

## Acceptance Criteria
- [ ] A Voice Pipeline can be configured in **Settings → Voice** using either a Direct API provider or an ACP Harness (with no tools) and an editable cleanup system prompt.
- [ ] Inline **Test cleanup** in Settings previews the normalized spoken text and latency without mutating active defaults.
- [ ] Activating a TTS pipeline automatically cleans text before synthesis in Read Aloud (server TTS, streaming PCM, and browser TTS).
- [ ] Cleanup timeouts or errors fail open to the original text without breaking speech playback.
- [ ] `bun test`, `bun run typecheck`, and `bun run --cwd apps/web build` pass.

---

## Progress
- [ ] Slice 1: Voice Pipeline Storage, Cleanup Engine & Server API
- [ ] Slice 2: Client Speech Hook & Voice Picker Integration
- [ ] Slice 3: Voice Pipelines Settings UI & Playground
