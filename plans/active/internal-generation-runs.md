---
title: Internal Generation Runs (TTS Cleanup, Grid Summaries & Follow-Up Suggestions)
status: in_progress
draft_completed: true
implementation_approved: true
created: 2026-12-20
branch: feat/internal-generation-runs
---

# Internal Generation Runs (TTS Cleanup, Grid Summaries & Follow-Up Suggestions)

## Problem Statement
Erneste has several secondary, non-primary-chat text transformations that benefit from a fast, configurable LLM pass without polluting the main agent's context window or system prompt:
1. **TTS Text Cleanup**: Raw assistant text (numbers, dates, currencies, percentages, acronyms, file paths, markdown) sounds unnatural when handed directly to TTS models.
2. **Recent Sessions Grid Summaries**: `RecentSessionsGrid` currently displays `lastMessagePreview` (raw truncated text from the latest message), which frequently includes raw markdown (`**...**`, backticks) and mid-sentence cutoffs that don't fit cleanly in the 2-line card slot.
3. **Agent Follow-Up Suggestions**: After an assistant finishes a turn, users often want 2–3 concise, context-aware follow-up prompts below the latest message that pre-fill the chat composer on click.

Today only `title_generation` exists as an ad-hoc background Direct API call in `apps/server/src/app.ts`. There is no shared **Internal Generation Run** abstraction supporting both **Direct API** (`direct-openai`) and **Harness / ACP with no tools** (`mcpServers: []`), editable prompts, and fail-open timeouts.

## Goal
Build a unified **Internal Generation Runs** subsystem (`runInternalGeneration`) supporting **Direct API** and **tool-free ACP Harness** execution, and apply it across three configurable features:
1. **Voice Pipelines & TTS Text Cleanup** (preprocessing pass before TTS synthesis).
2. **1-Sentence Session Grid Summaries** (async post-message summary stored on the session for `RecentSessionsGrid`).
3. **Agent Follow-Up Suggestions** (async post-`done` suggestions rendered below the latest assistant message / above the composer with click-to-pre-fill).

---

## Domain & Architecture

### 1. Shared Internal Generation Runner (`apps/server/src/internal-generation.ts`)
A single reusable runner and configuration shape used across all auxiliary LLM passes:

```ts
export interface InternalGenerationConfig {
  enabled: boolean;
  engineType: 'direct-openai' | 'harness';
  providerId?: string;   // direct_api_providers.id when engineType === 'direct-openai'
  harness?: string;      // harness connection ID when engineType === 'harness'
  model?: string;        // optional model override
  systemPrompt: string;  // editable in Settings; pre-filled with built-in default
  timeoutMs: number;     // default 8000 (clamped 1000..30000)
}
```

- **Execution (`runInternalGeneration(input, config, deps)`)**:
  - `direct-openai`: looks up `direct_api_providers` by `providerId`, decrypts `apiKeyEnc` if present, and calls `runOpenAiChatCompletion(...)` from `apps/server/src/direct-api.ts` with `system: config.systemPrompt`, `prompt: input`, and `timeoutMs`.
  - `harness`: looks up `runtime.adapters.get(harness)`, starts an ephemeral session via `adapter.startSession(workspace, [])` (**empty `mcpServers` array — zero tools**), optionally sets `model` via `adapter.setModel?.(sessId, model)`, and collects `text_delta` chunks from `adapter.sendPrompt(...)` bounded by `AbortSignal.timeout(timeoutMs)`.
  - **Fail-open guarantee**: Any error, timeout, or empty/whitespace-only output logs a warning and returns `{ ok: false, usedFallback: true, latencyMs, error }`. Primary flows (chat completion, Read Aloud, session listing) never fail if an internal generation run fails.
  - **Sanitization**: Strip accidental `<think>` blocks or wrapping quotes if emitted.

---

### 2. Feature A — Voice Pipelines & TTS Text Cleanup
- **Storage**: `app_settings` key `voice_pipelines` (`VoicePipeline[]`, each referencing `outputProviderId`, optional `voice`, and `cleanup: InternalGenerationConfig`).
- **Server API (`apps/server/src/voice.ts`)**:
  - `GET /api/voice` returns `pipelines` alongside `providers`, `outputProviders`, `plugins`.
  - CRUD endpoints for `/api/voice/pipelines` + `POST /api/voice/pipelines/test-cleanup` (returns `{ originalText, cleanedText, latencyMs, usedFallback, error? }` without mutating settings).
  - `POST /api/voice/prepare` runs the active/specified pipeline's cleanup pass for browser `speechSynthesis` TTS.
  - `POST /api/voice/speak` accepts optional `pipelineId` and `skipCleanup`; when a pipeline is active/specified with `cleanup.enabled`, runs `runInternalGeneration` before calling OpenAI-compatible `/v1/audio/speech` or Gemini TTS.
- **Client (`apps/web/src/lib/voice.ts`, `AssistantSpeech.tsx`, `VoiceSettings.tsx`, `VoicePlayground.tsx`)**:
  - `useSpeech()` passes `pipelineId` on server WAV / streaming PCM requests and calls `/api/voice/prepare` for browser TTS.
  - Right-click `VoicePickerDialog` lists pipelines alongside raw Voice Output providers.
  - **Settings → Voice** adds a **Voice Pipelines** section with inline editor + **Test cleanup** preview.

---

### 3. Feature B — 1-Sentence Session Grid Summaries
- **Storage**:
  - Config in `app_settings` key `internal_generation_summary` (`InternalGenerationConfig`).
  - Persist generated summary on `sessions.summary` (TEXT nullable column in `apps/server/src/db/schema.ts` + migration in `apps/server/src/db/index.ts`, exposed on `Session` API responses).
- **Execution**:
  - Triggered asynchronously in the background after an assistant message is persisted (alongside `title_generation`, **without blocking** `done` SSE).
  - Input: truncated latest user + assistant message pair (e.g., max 1,500 chars) with a default system prompt instructing the model to output **one brief, plain-text sentence (no markdown, max ~100 characters)** summarizing what happened in the exchange.
  - Writes `sessions.summary` in SQLite and broadcasts an SSE / session update event (`session_summary`) so connected clients update immediately.
- **UI (`apps/web/src/components/RecentSessionsGrid.tsx`)**:
  - Render `session.summary?.trim() || session.lastMessagePreview?.trim() || ...` so existing sessions and disabled/failed summary runs gracefully fall back to `lastMessagePreview`.

---

### 4. Feature C — Agent Follow-Up Suggestions
- **Storage & Ephemerality**:
  - Config in `app_settings` key `internal_generation_followups` (`InternalGenerationConfig`).
  - Suggestions themselves are ephemeral in client state (cleared on session switch, send, or page refresh—no DB persistence needed).
- **Execution**:
  - Triggered asynchronously after `done` on the latest assistant turn when enabled.
  - Input: truncated last 1–2 turns + light metadata (e.g. whether files were edited or an error occurred), requesting strict JSON `{"suggestions": ["...", "..."]}` (0–3 concise, actionable prompts written from the user's perspective, ≤ 80 chars each).
  - Emits an SSE event `follow_ups` containing `{ sessionId, messageId, suggestions: string[] }`.
- **UI (`apps/web/src/components/ChatWorkspace.tsx`, `BotWorkspace.tsx`)**:
  - Shared `useFollowUpSuggestions` hook + `<FollowUpSuggestions />` component rendered only for the latest completed assistant message (`isLastAssistant`), above the composer or at the bottom of the last `AssistantMessage`.
  - **Guards**:
    - Never shown while an `ApprovalCard` is pending.
    - Discard stale `follow_ups` events if `messageId` no longer matches the latest assistant message or the user has already started typing/sending.
  - **Click-to-pre-fill**: Clicking a suggestion populates the composer textarea, focuses it, moves the cursor to the end, and auto-resizes—never auto-sends and never silently overwrites non-empty user input. Includes a small `×` dismiss control.

---

### 5. Settings UI (`apps/web/src/components/SettingsModal.tsx` & `VoiceSettings.tsx`)
- **Settings → Voice**: **Voice Pipelines** section for TTS Text Cleanup (paired with target TTS output and inline **Test cleanup**).
- **Settings → Models / General** (alongside existing `Title Generation`): **Internal Generation Runs** section with cards/rows for:
  - **Session Grid Summary** (enable toggle, Direct API or tool-free ACP selector, model, timeout, editable system prompt + reset).
  - **Follow-Up Suggestions** (enable toggle, Direct API or tool-free ACP selector, model, timeout, editable system prompt + reset).

---

## Non-Goals
- Exposing Erneste MCP tools or workspace file access during any internal generation run (`mcpServers: []` always).
- Auto-sending follow-up suggestions on click (strictly click-to-pre-fill).
- Full bidirectional STT → LLM → TTS conversational voice agents.

---

## Implementation & Testing Decisions
- **Testing**:
  - Server unit/integration tests for `runInternalGeneration` (`direct-openai`, `harness` with `mcpServers: []`, fail-open timeout/error fallback).
  - Server tests for TTS Cleanup (`/api/voice/speak`, `/api/voice/prepare`, `/api/voice/pipelines/test-cleanup`), Session Grid Summary generation & `sessions.summary` fallback, and Follow-Up Suggestions JSON parsing + `follow_ups` SSE emission.
  - Web component/hook tests for `VoiceSettings` pipelines, `RecentSessionsGrid` preferring `summary` over `lastMessagePreview`, and `FollowUpSuggestions` click-to-pre-fill / non-empty input guard / pending approval suppression.
  - Verify with `bun test`, `bun run typecheck`, and `bun run --cwd apps/web build`.

---

## Vertical Implementation Slices

1. **Slice 1 — Shared `runInternalGeneration` Runner & Settings API (`apps/server`)**
   - Implement `apps/server/src/internal-generation.ts` (`direct-openai` + `harness` no-tools + fail-open) and settings endpoints for `internal_generation_summary` and `internal_generation_followups`, with unit tests.
2. **Slice 2 — 1-Sentence Session Grid Summaries (`apps/server` + `apps/web`)**
   - Add `sessions.summary` column/migration, async post-turn summary generation + SSE event, and update `RecentSessionsGrid.tsx` to display `summary` with `lastMessagePreview` fallback.
3. **Slice 3 — Agent Follow-Up Suggestions (`apps/server` + `apps/web`)**
   - Add async post-`done` suggestion generation + `follow_ups` SSE event, shared `useFollowUpSuggestions` / `<FollowUpSuggestions />` with click-to-pre-fill, stale-`messageId` guard, and `ApprovalCard` suppression.
4. **Slice 4 — Voice Pipelines & TTS Text Cleanup (`apps/server` + `apps/web`)**
   - Add `voice_pipelines` storage/API, `/api/voice/speak` + `/api/voice/prepare` + `/api/voice/pipelines/test-cleanup`, `useSpeech()` + `VoicePickerDialog`, and `VoiceSettings` / `VoicePlayground` UI.
5. **Slice 5 — Internal Generation Runs Settings UI (`apps/web`)**
   - Add **Session Grid Summary** and **Follow-Up Suggestions** configuration panels in `SettingsModal.tsx` alongside `Title Generation`.

---

## Acceptance Criteria
- [x] `runInternalGeneration` executes via either Direct API (`direct-openai`) or an ACP Harness with **no tools** (`mcpServers: []`) and fails open on timeout/error.
- [x] Completed assistant turns asynchronously generate a 1-sentence plain-text `session.summary` rendered in `RecentSessionsGrid` (falling back to `lastMessagePreview`).
- [x] Completed assistant turns asynchronously emit 0–3 `follow_ups` suggestions below the latest message that pre-fill the composer on click without clobbering non-empty input or appearing over pending approvals.
- [x] Voice Pipelines in **Settings → Voice** run TTS text cleanup before `/api/voice/speak` (WAV, Gemini, streaming PCM) and browser `speechSynthesis` (`/api/voice/prepare`), with an inline **Test cleanup** preview.
- [x] `bun test`, `bun run typecheck`, and `bun run --cwd apps/web build` pass.

---

## Progress
- [x] Slice 1: Shared `runInternalGeneration` Runner & Settings API
- [x] Slice 2: 1-Sentence Session Grid Summaries
- [x] Slice 3: Agent Follow-Up Suggestions
- [x] Slice 4: Voice Pipelines & TTS Text Cleanup
- [x] Slice 5: Internal Generation Runs Settings UI
