---
title: Integrated Terminals & Pluggable Execution Sandboxes
status: draft
draft_completed: true
implementation_approved: false
issues: [79]
created: 2026-12-23
---

# Integrated Terminals & Pluggable Execution Sandboxes

## Problem Statement
Erneste's harness containers are intentionally unmounted (Identity Layer + auth volume only) so chat agents use `workspace_file` MCP cleanly. However, coding and DevOps workflows need real command execution and interactive terminals operating on the session's workspace files—both in isolated Docker containers and on bare-metal/remote hosts—without compromising the harness container boundary or bypassing Erneste's approval flow.

## Goal
Introduce **Integrated Terminals & Pluggable Execution Sandboxes** (modeled after Open WebUI's **Open Terminal** and aligned with `#79`):
1. **Separate Execution Sandbox from Harness Container**: Keep harness containers unmounted; run command execution and terminals in a dedicated execution sandbox.
2. **Dual Execution Backends**: Support both **Docker containers** and **bare-metal / host mode** (plus remote networked workers and MicroVMs via a pluggable `SandboxProvider` interface).
3. **Workspace Binding & Diff Sync**: Mount/bind the session or Project workspace directly into the active execution sandbox so commands operate on the exact same files the agent and user see, syncing file changes back to Erneste's Edited Files & version history.
4. **Integrated Right-Panel Terminal & Approval Flow**: Provide an interactive terminal in the right side panel and route agent shell commands through Erneste's fail-closed `ApprovalManager`.

---

## Domain & Architecture

### 1. Pluggable `SandboxProvider` & Settings → Terminal Sandboxes (`packages/sandbox`, `apps/web`)
- Add a **Settings → Terminal Sandboxes** tab to register and configure execution targets (replacing the unused local Mac `mcp-connector` pattern for remote command execution):
  - **`DockerExecutionProvider`**: Lazy on-demand per Session/Project (auto-stops after idle timeout; workspace persists on host volume), with workspace bind-mount (`-v <workspaceDir>:/workspace:rw`).
  - **`HostExecutionProvider` (Bare-Metal)**: Direct host execution with fail-closed `ApprovalManager` gating.
  - **`RemoteExecutionProvider` (SSH / Remote VM / MacBook / Outbound Worker)**: Connect to remote VMs or personal machines (e.g., MacBook via SSH for `opencode-browse`) or an outbound WS worker daemon (`#79`), plus optional Kata/Firecracker MicroVM runtime.
- **Flexible Scoping for Non-Sandbox Targets**:
  - Real sandboxes (Docker / MicroVM) allow general shell execution inside the container governed by `ApprovalManager`.
  - Non-sandbox targets (Bare-Metal, SSH to MacBook/VM) support **optional, configurable scoping** per target/profile: network/egress scope, optional OS confinement (`bwrap` / `sandbox-exec`), and optional **command allowlist/prefix scoping** (e.g., allowing only `opencode-browse` on a MacBook SSH target without mandating command-only restrictions on full sandboxes).

### 2. Workspace Binding & Version Sync (`apps/server`)
- When a session enables an execution sandbox, bind-mount the session's resolved workspace (Project workspace or standalone Session workspace) into the execution sandbox—never into the harness container.
- Capture filesystem changes produced by terminal/exec commands (via lightweight file watcher or pre/post-command snapshot diff) and record them into `workspace_file_versions` so **Edited Files** and version history stay accurate.

### 3. MCP Terminal/Exec Tool & Right-Panel Terminal (`packages/mcp-gateway`, `apps/web`)
- Expose a `terminal` / `exec` MCP tool governed by the agent's Tool Policy (`allow` / `ask` / `deny`, default `deny` for non-coding agents).
- Add an interactive **Terminal** tab in the right side panel connected via authenticated WebSocket PTY stream to the active execution sandbox.

---

## Requirements

### Functional Requirements
1. Harness containers remain unmounted; execution sandboxes are separate lifecycle units.
2. Both Docker and bare-metal execution backends are supported behind `SandboxProvider`.
3. The session/Project workspace is bound into the execution sandbox so commands and agent file tools see the same files.
4. Agent command execution respects Erneste's fail-closed `ApprovalManager`.
5. Users can open an interactive terminal to the active execution sandbox in the right side panel.

### Non-Goals
- Turning Erneste into a full code IDE (no full LSP/debugger/file-tree IDE chrome).
- Mounting host workspaces directly into harness containers.

---

## Vertical Implementation Slices

1. **Slice 1 — `SandboxProvider` Interface & `DockerExecutionProvider`**
   - Extract `SandboxProvider`, implement Docker execution sandbox with workspace bind-mount, and wire `exec` MCP tool through `ApprovalManager`.
2. **Slice 2 — `HostExecutionProvider` (Bare-Metal) & Workspace Diff Sync**
   - Implement bare-metal execution provider with optional `bwrap` confinement and pre/post-command diff recording into `workspace_file_versions`.
3. **Slice 3 — Right-Panel Interactive Terminal (Open Terminal UX)**
   - Authenticated WS PTY bridge and right-sidebar Terminal tab in `apps/web`.
4. **Slice 4 — Remote Workers & MicroVM Runtime (`#79`)**
   - Outbound WS worker daemon (`RemoteExecutionProvider`) and optional Kata runtime support.

---

## Testing Decisions & Acceptance Criteria
- **Unit tests**: `SandboxProvider` lifecycle, path containment, `ApprovalManager` gating (fail-closed on timeout/deny), pre/post-command diff capture.
- **Integration tests**: Agent runs command in Docker execution sandbox → creates/modifies workspace file → visible in `workspace_file` and **Edited Files**; bare-metal provider enforces approval rules.
- **UI verification**: Right-panel Terminal connects cleanly, resizes properly, and co-exists with Workspace Files, Browser, and Office tabs.

---

## Progress
- [ ] Slice 1: `SandboxProvider` Interface & `DockerExecutionProvider`
- [ ] Slice 2: `HostExecutionProvider` (Bare-Metal) & Workspace Diff Sync
- [ ] Slice 3: Right-Panel Interactive Terminal (Open Terminal UX)
- [ ] Slice 4: Remote Workers & MicroVM Runtime (`#79`)
