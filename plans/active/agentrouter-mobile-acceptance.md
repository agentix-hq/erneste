---
title: AgentRouter Mobile Migration (Rune PR #23 Acceptance)
status: draft
draft_completed: true
implementation_approved: false
issues: [21]
created: 2026-12-11
---

# AgentRouter Mobile Migration (Rune PR #23 Acceptance)

## Problem Statement
Rune PR #23 (`agentix-hq/erneste#23`) already implements an Android-first Erneste mobile app carrying over the Talk, Transcripts, Sessions, and Account workflows. However, its handoff only verified Rust unit tests and web typechecking — it has not yet been verified with a real Android APK build or an end-to-end emulator/device walkthrough. We must not start a second mobile port; we need to build, verify, and fix any runtime issues in PR #23 before calling `#21` done.

## Goal
Verify and accept the Android-first Erneste mobile app from Rune PR #23 on a real Android emulator or physical device, covering APK build, server sign-in, voice recording, response streaming, transcript/session reopening, inline tool approval, and Quick Assist.

---

## Verification Scope & Checklist

### 1. Real APK Build
- Check out PR #23 (or rebase onto latest `main` if needed) and build a real installable Android APK (debug and/or release).
- Document exact build prerequisites, commands, and any Gradle/Rust/Android SDK fixes required.

### 2. End-to-End Android Emulator / Device Walkthrough
1. **Install & Launch**: Install the built APK on an Android emulator or physical device and launch cleanly.
2. **Sign-In (Account)**: Sign into a live Erneste server URL with real credentials and confirm session persistence across app restart.
3. **Voice Recording (Talk)**: Record a prompt using the device microphone, verify audio capture + upload to Erneste, and receive a real assistant response.
4. **Transcripts & Sessions**: Reopen the generated transcript/session from the Sessions/Transcripts list and verify message history renders accurately.
5. **Inline Approval**: Trigger an `ask`-gated tool call and verify the approval card appears on mobile and can be approved/denied with the server resuming accordingly.
6. **Quick Assist**: Invoke Quick Assist and verify it launches, captures input, and returns a response cleanly.

### 3. Bug Fixes & PR Readiness
- Fix any build, auth, mic-permission, SSE/streaming, or UI defects uncovered during the real-device walkthrough directly on the PR #23 branch.
- Record concrete verification evidence (build output, device/emulator model, walkthrough results) before marking `#21` complete.

---

## Requirements

### Functional Requirements
1. Reuse Rune PR #23 — do not create a second mobile port.
2. Produce a working, installable Android APK.
3. Pass all 6 end-to-end flows (Sign-In, Mic Record + Response, Reopen Transcript/Session, Approval, Quick Assist) on a real Android emulator or device.

### Non-Goals
- iOS build/distribution in this acceptance pass (Android-first per `#21`).
- Redesigning the mobile UI beyond fixing functional/usability bugs found during verification.

---

## Vertical Verification Slices

1. **Slice 1 — Rebase & Real APK Build**
   - Sync PR #23 with latest `main`, resolve any conflicts, and produce a clean Android APK build.
2. **Slice 2 — Live Emulator / Device Walkthrough**
   - Execute Sign-In, Talk (mic recording + response), Transcripts/Sessions reopen, Approval flow, and Quick Assist against a live Erneste server.
3. **Slice 3 — Defect Remediation & Acceptance Sign-Off**
   - Fix any runtime issues discovered in Slice 2, re-verify on device/emulator, and update PR #23 with verification evidence.

---

## Acceptance Criteria
- [ ] Real Android APK builds cleanly from the PR #23 branch.
- [ ] Signed into a live Erneste server from the Android app.
- [ ] Recorded a prompt with the device mic and received a real response.
- [ ] Reopened the resulting transcript/session cleanly.
- [ ] Exercised an `ask`-gated tool approval end to end on Android.
- [ ] Verified Quick Assist on emulator/device.

---

## Progress
- [ ] Slice 1: Rebase & Real APK Build
- [ ] Slice 2: Live Emulator / Device Walkthrough
- [ ] Slice 3: Defect Remediation & Acceptance Sign-Off
