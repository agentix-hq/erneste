# Erneste Mobile App (Rune — Android First)

> **Status**: Draft
> **Workspace Path**: `apps/mobile/` (inside the Erneste monorepo)
> **Target Platform**: Android first (iOS later via Rune's shared Rust UI + `objc2` shims)
> **UI Framework**: [Rune](https://github.com/anomalyco/rune) (`crates/rune` + `crates/rune-kit` + `rune-theme-erneste`)
> **Visual Parity**: Matches Erneste Web (`apps/web/src/style.css` & `apps/web/src/lib/themes.ts`)

---

## 1. Product Decisions

- **Navigation**: Keep AgentRouter's 4-tab bottom bar:
  1. **Talk** — Voice-first continuous loop & Quick Assist.
  2. **Transcripts** — App-created voice sessions, prompt transcript viewer, and archived transcripts.
  3. **Sessions** — Full Erneste sessions list (pinned, active, archived) **plus an Agents view** to browse existing Agent Profiles and start new sessions from them, opening into the native Chat View.
  4. **Account** — Server connection & auth, Voice/STT/TTS device settings, Theme selector, and Android OS integration settings.
- **v1 Scope Boundaries**:
  - **Included**: Full Chat & Streaming, inline `Permission Layer` approvals, mid-thread Handoff, Voice dictation & Read Aloud (using Erneste's server voice/routing APIs + optional on-device STT/TTS), and Android Quick Settings Tile / Default Digital Assistant entry points.
  - **Excluded**: No Flows CRUD / `/api/flows` system; no creating or editing **Agent Profiles** or **Harnesses** on mobile (mobile only reads/selects existing Agent Profiles, Routers, Harnesses, and Models; admin config stays on Web).

---

## 2. Styling & Theme Layer (`rune-theme-erneste`)

Map Erneste Web's semantic tokens directly into Rune's `Kit` / `PaletteSeed` theme system:

| Token | Erneste Dark | Erneste Light | Usage |
| :--- | :--- | :--- | :--- |
| `canvas` (`--bg`) | `#141413` | `#f8f6f1` | App background, chat canvas |
| `sidebar` (`--side`) | `#1b1a18` | `#eeeae2` | Tab bar, headers, secondary rails |
| `surface` (`--card`) | `#22211e` | `#ffffff` | Cards, sheets, composer, approval cards |
| `border` (`--border`) | `#2e2c28` | `#ddd6ca` | 1px dividers, card outlines |
| `text` (`--text`) | `#f5f0e8` | `#28241f` | Primary copy |
| `muted` (`--muted`) | `#89867f` | `#716d65` | Metadata, timestamps, secondary labels |
| `accent` (`--accent`) | `#d9622b` | `#d9622b` | Primary actions, active tab, waveform, focus |

- **Typography**: `Instrument Serif` (brand/screen titles), `Inter` (UI body), `JetBrains Mono` (code blocks, tool calls, thinking traces, model/harness pills).
- **Built-in Themes**: Port all 10 dual-mode themes from `apps/web/src/lib/themes.ts` (Tokyo Night, Catppuccin, Gruvbox, Nord, Dracula, Rosé Pine, One Dark, Solarized, Kanagawa, Everforest) + `system` / `light` / `dark` appearance toggle.

---

## 3. Component Inventory

### A. Shared Primitives (`rune-kit` + Erneste Widgets)
- `ErnesteThemeProvider` — Applies `rune-theme-erneste` tokens and appearance mode.
- `BottomSheet` — Analytic spring-driven modal sheet (replaces desktop dialogs/popovers).
- `SegmentedControl` — Pill selector for Context Tier (`compact` | `standard` | `full`) and Sessions/Agents sub-toggle.
- `HatIcon` — Custom SDF/vector renderer for Agent Profile hat + center glyph.
- `MarkdownView` — `rune-kit` markdown renderer with `JetBrains Mono` code blocks and copy action.
- `CommandPaletteSheet` — Quick search/jump across Sessions and Agent Profiles.
- `OnboardingScreen` — Server URL + Owner sign-in flow (mirrors `OnboardingWizard.tsx`).

### B. Tab 1: `Talk` (Voice-First Quick Assist)
- `VoiceWaveform` — 4-bar GPU-animated waveform driven by live mic RMS + Rune analytic springs.
- `AgentRailPicker` — Horizontal `Auto` (Erneste Router) + `HatIcon` Agent Profile selector strip (read-only list).
- `VoiceLoopButton` — Primary tap-to-start/stop continuous voice loop (`STT` → `Route` → `Agent` → `TTS`) with live status label and barge-in/mute control.
- `LiveCaptionCard` — Real-time partial transcript + routed Agent Profile badge during active loop.

### C. Tab 2: `Transcripts`
- `TranscriptList` — App-created voice sessions grouped into Active and collapsible `Archived` sections.
- `TranscriptRow` — Timestamp, routed `HatIcon`, and prompt snippet.
- `PromptTranscriptSheet` — Bottom sheet showing full prompt transcript, routing metadata, audio/TTS replay, and one-tap **Open in Session**.

### D. Tab 3: `Sessions` (with Agents)
- `SessionsHeader` — Segmented toggle (`Sessions` | `Agents`) + search trigger + new session action.
- `AgentGridList` — Read-only list/grid of configured **Agent Profiles** (`HatIcon`, name, default harness/model badge, context tier). Tapping an agent starts a new Session or filters its Sessions.
- `SessionList` — Pinned, Active, and Archived **Sessions** with `HatIcon`, title, last message preview, and running/approval-pending indicator.
- `SessionActionsSheet` — Pin/Unpin, Rename, Handoff (switch Harness Instance), Archive/Unarchive, Delete.
- **Native Chat View (`SessionChatScreen`)**:
  - `MessageList` — Virtualized streaming message list with `RoutingStatus` badge and `HandoffBanner`.
  - `ThinkingToolAccordion` — Collapsible `JetBrains Mono` trace for thinking blocks and `MCP Gateway` tool calls (`search_tools`, `execute`, `web_search`).
  - `ApprovalCard` — Inline `Permission Layer` `ask`-gate card (tool name, args preview, fail-closed timeout indicator, `Allow` / `Deny` buttons).
  - `AssistantSpeechBar` — Inline read-aloud play/stop control on assistant responses.
  - `MobileComposer` + `ComposerPickerSheet` — Text input, mic dictation trigger, and bottom sheet to select Harness, Model, Thinking Level, Context Tier, and Guardian Review.

### E. Tab 4: `Account` (Server, Voice & Settings)
- `ServerAuthCard` — Erneste Server URL, connection status indicator, Owner account sign-in/out.
- `VoiceSettingsCard` — Erneste voice dictation & read-aloud preferences (server vs on-device STT/TTS toggles, auto read-aloud).
- `AppearanceCard` — Theme picker (Erneste + 10 built-in themes) and Light/Dark/System toggle.
- `AndroidIntegrationsCard` — Quick Settings Tile status, Default Digital Assistant role shortcut, and `FLAG_SECURE` privacy guard toggle.

---

## 4. Native Android Shims (JNI)

Alongside Rune's built-in Android host (`InputConnection`, TalkBack, clipboard, display link):
- **Audio Capture & VAD**: Low-latency mic capture (PCM) + RMS level stream for `VoiceWaveform` + on-device STT hook.
- **Audio Playback & TTS**: Streaming audio playback for server TTS + Android `TextToSpeech` fallback for on-device TTS.
- **System Entry Points**:
  - `QuickAssistTileService` (Android Quick Settings Tile launching straight into `Talk`).
  - `AssistActivity` (`ACTION_ASSIST` / Default Digital Assistant role entry point).
  - `FLAG_SECURE` toggle for privacy-sensitive sessions.

---

## 5. Proposed Vertical Slices

1. **Slice 1 — `apps/mobile/` Workspace, `rune-theme-erneste` & 4-Tab Shell**: Set up Rust/Rune Android workspace in `apps/mobile/`, port Erneste tokens + 10 themes, render the 4-tab shell (`Talk`, `Transcripts`, `Sessions`, `Account`) + `OnboardingScreen` with headless PNG snapshots.
2. **Slice 2 — Erneste API Client & `Sessions` + `Agents` + Chat**: Connect to Erneste server (REST + SSE streaming), implement `Sessions` (with `Agents` sub-view), `SessionChatScreen`, `ThinkingToolAccordion`, `ApprovalCard`, and `MobileComposer`.
3. **Slice 3 — Voice Loop (`Talk`), `Transcripts` & Android Shims**: Wire JNI audio capture/playback, `VoiceWaveform`, continuous voice loop, `Transcripts` tab + `PromptTranscriptSheet`, `VoiceSettingsCard`, and Android Quick Settings Tile / Digital Assistant / `FLAG_SECURE`.

---

## 6. Verification & Testing Strategy

- **Headless Rune UI Tests**: Scripted frame renders (PNG) and element-tree assertions for all 4 tabs, `ApprovalCard`, `ComposerPickerSheet`, and light/dark theme parity.
- **Rust Unit Tests**: API client, SSE parser, and voice loop state machine.
- **Android Emulator Verification**: Build & launch APK on Android Studio virtual device, verify 4 tabs, streaming chat, approval flow, voice loop, and Quick Settings Tile / Assistant intent.
