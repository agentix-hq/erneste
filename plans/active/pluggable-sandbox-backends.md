---
title: Pluggable Sandbox Backends (Remote Networked Sandboxes, Host/Bubblewrap Mode, and MicroVMs)
status: active
draft_completed: true
implementation_approved: false
created: 2026-12-18
issue: https://github.com/agentix-hq/erneste/issues/79
---

# Pluggable Sandbox Backends Specification

## Problem Statement
Erneste's sandbox runtime (`DockerHarnessManager` in `packages/sandbox`) is currently coupled directly to a local Docker daemon. This creates three limitations:
1. **Single-machine bottleneck**: Heavy builds, GPU workloads, or LAN/local-repo tasks cannot be offloaded to other personal machines (e.g., desktop, workstation, homelab node, or VPS over Tailscale/LAN).
2. **Container friction for local/native workflows**: Some workflows need native host toolchains, direct access to local directories, or low-overhead execution without Docker, while still respecting Erneste's fail-closed `ApprovalManager` and egress allowlist.
3. **Kernel isolation ceiling**: Docker containers share the host kernel; running untrusted code or remote workloads benefits from stronger MicroVM isolation (Kata Containers / Firecracker).

## Goal
Introduce a pluggable **`SandboxProvider`** abstraction in `packages/sandbox` so `apps/server` can run Harness Instances uniformly across:
1. **Docker** (existing default, plus optional `--runtime=kata` for MicroVMs on KVM Linux hosts)
2. **Host + Bubblewrap (`bwrap`)** (native host execution with OS-level filesystem/network confinement and Erneste approval flow)
3. **Remote Sandbox Nodes** (personal machines dialing outbound to `apps/server` over persistent WebSocket, hosting any local provider—Docker, Host/bwrap, or Kata—on the remote machine)

---

## Core Architecture

```mermaid
flowchart LR
  Server["apps/server (Runtime + ACP Bridge + ApprovalManager)"] --> Registry["SandboxProviderRegistry"]
  Registry --> LocalDocker["DockerSandboxProvider (Local / Kata)"]
  Registry --> LocalHost["HostBwrapSandboxProvider (bwrap + Egress Proxy)"]
  Registry --> RemoteHub["RemoteSandboxProvider (WS Hub /api/sandbox-node/ws)"]
  RemoteHub <== "Outbound WS (Auth Token + Multiplexed RPC/Streams)" ==> Worker["erneste-sandbox-node (Remote Machine)"]
  Worker --> WDocker["DockerSandboxProvider (Local / Kata)"]
  Worker --> WHost["HostBwrapSandboxProvider (bwrap)"]
  Worker -- "Local Egress Proxy / MCP Callback" --> Server
```

### Invariants Preserved
- **Zero-ToS-Violation Guarantee**: Identity Layer (`AGENTS.md`, `.skills/`, turn-1 `<agent-instructions>` preamble) remains strictly additive across all providers.
- **ToS-Compliant Native Auth**: Never extract or copy host OAuth tokens across machines. Each remote node or local provider runs the harness's official no-browser login inside its own auth directory/volume.
- **Fail-Closed Permissions**: `ask`-gated tool/command calls pause and fail closed on timeout; `deny` tools remain hidden from `search_tools`.

---

## Component Design

### 1. `SandboxProvider` Interface (`packages/sandbox`)
Extract a backend-agnostic contract from `DockerHarnessManager`:

```ts
export type SandboxBackendKind = "docker" | "host-bwrap" | "kata" | "remote";

export interface SandboxInstanceHandle {
  instanceId: string;
  backend: SandboxBackendKind;
  nodeId?: string; // present when hosted on a remote machine
  harness: Harness;
  status: "starting" | "running" | "stopped" | "error";
}

export interface SandboxProvider {
  readonly kind: SandboxBackendKind;
  startInstance(opts: StartInstanceOptions): Promise<SandboxInstanceHandle>;
  stopInstance(instanceId: string): Promise<void>;
  getStatus(instanceId: string): Promise<SandboxInstanceHandle | null>;
  execStream(instanceId: string, cmd: string[], env?: Record<string, string>): Promise<DuplexStream>;
  startPtyLogin(opts: PtyLoginOptions): Promise<PtySession>;
  readWorkspaceFile(instanceId: string, relPath: string): Promise<Uint8Array>;
  listWorkspaceFiles(instanceId: string, relDir?: string): Promise<WorkspaceEntry[]>;
}
```

- `DockerHarnessManager` is refactored to implement `SandboxProvider` (`kind: "docker"`), with an optional `runtime?: "runc" | "kata"` flag passed to `buildDockerRunArgs()` (`--runtime=kata` when `"kata"`).
- `apps/server/src/runtime.ts` and `workspace-file-service.ts` resolve the active provider through `SandboxProviderRegistry` instead of calling Docker directly.

### 2. Host + Bubblewrap (`HostBwrapSandboxProvider`)
Designed for personal Linux machines where native toolchains/binaries are desired without Docker overhead, while preserving workspace isolation and Erneste's approval flow.

- **Process Confinement (`bwrap`)**:
  - Read-only bind mounts for system paths (`/usr`, `/bin`, `/lib`, `/lib64`, `/etc/resolv.conf`, `/etc/ssl`, etc.).
  - Read-write bind mount **only** for the active workspace directory (`/agents/<agent-id>` or project workspace) and the harness's isolated auth directory (`~/.erneste/host-auth/<connectionId>`).
  - Isolated `/tmp` (`--tmpfs /tmp`), `--unshare-pid`, `--die-with-parent`, and `--new-session`.
  - Network egress: `HTTP_PROXY` / `HTTPS_PROXY` pointed at Erneste's `AllowlistEgressProxy` (with optional `--unshare-net` + local Unix-socket proxy bridge for strict egress enforcement).
- **Approval Flow Integration**:
  - **Primary (ACP / Harness Hooks)**: Route harness permission requests (`session/request_permission` / tool hooks) directly into `ApprovalManager` (`allow` / `ask` / `deny`) so inline approval cards in `apps/web` work identically to Docker mode.
  - **Secondary (Command Wrapper for Direct/Terminal Exec)**: Provide an optional `erneste-exec` wrapper / MCP `exec` tool that POSTs the requested command + cwd to `apps/server`'s `ApprovalManager` and blocks until approved or timed out (fail-closed).
- **Fallback**: If `bwrap` is unavailable (e.g., macOS), fail closed with a clear diagnostic unless the operator explicitly opts into `host-unconfined` mode.

### 3. Remote Sandbox Nodes (`RemoteSandboxProvider` + Worker Daemon)
Built for connecting your own machines (desktop, homelab, VPS over LAN/Tailscale) without opening inbound ports on worker machines.

- **Transport & Auth**:
  - Reuse the outbound WebSocket pattern from `packages/connector`: a worker daemon dials `wss://<erneste-server>/api/sandbox-node/ws` with a per-node Bearer token generated in **Settings → Nodes** (hashed with SHA-256 in SQLite).
  - Heartbeats, exponential-backoff reconnect, and capability advertisement on connect (`os`, `arch`, available local backends: `docker`, `host-bwrap`, `kata`, installed harnesses, GPU/CPU metadata).
- **Multiplexed Protocol**:
  - Control frames (JSON-RPC): `instance.start`, `instance.stop`, `instance.status`, `workspace.read`, `workspace.list`, `pty.start`.
  - Stream frames (binary/chunked with `streamId`): ACP stdin/stdout/stderr and PTY I/O.
- **Workspace & Auth Locality (v1 Decision)**:
  - **Workspaces live on the worker node** (or are cloned/opened there), and `apps/server` proxies file reads/diffs/listings over the WS connection when the Web UI inspects them.
  - **Harness auth stays local to each worker node** (never copied over the wire), preserving ToS-compliant native auth; `pty-login` is tunneled over the WS so the user can complete no-browser login from the Erneste Web UI.
- **Egress & MCP**:
  - Worker runs a local `AllowlistEgressProxy` configured with the server's allowlist, and points `ERNESTE_MCP_URL` at the Erneste server's authenticated `/api/mcp` endpoint (or tunnels MCP requests over the existing WS).

### 4. MicroVMs (Kata Containers → Firecracker)
- **Phase A (Included in this plan)**: Add `kata` runtime support to `DockerSandboxProvider` (`--runtime=kata`), auto-detected by checking `docker info --format '{{.Runtimes}}'` on local or remote Linux nodes.
- **Phase B (Post-plan / Future)**: Dedicated Firecracker provider if sub-second VM snapshots or non-Docker MicroVM management becomes necessary.

---

## Database & UI Additions
- **SQLite (`apps/server/src/db/schema.ts`)**:
  - `sandbox_nodes`: `id`, `name`, `tokenHash`, `status` (`online` | `offline`), `capabilitiesJson`, `lastSeenAt`, `createdAt`.
  - `agent_profiles` / `sessions`: optional `sandboxBackend` (`docker` | `host-bwrap` | `kata` | `remote`) and `sandboxNodeId`.
- **Web UI (`apps/web`)**:
  - **Settings → Sandbox Nodes**: Create/revoke node tokens, view connected machines, their online status, and available backends (`docker`, `host-bwrap`, `kata`).
  - **Composer Picker**: Allow selecting target machine + sandbox mode alongside Harness/Model/Context Tier.

---

## Vertical Implementation Slices

### Slice 1: `SandboxProvider` Interface & Docker Refactor
- Define `SandboxProvider` and `SandboxProviderRegistry` in `packages/sandbox`.
- Refactor `DockerHarnessManager` to implement `SandboxProvider` (including optional `--runtime=kata` detection and support).
- Wire `apps/server/src/runtime.ts` to use `SandboxProviderRegistry` with zero behavior change for existing Docker flows.

### Slice 2: `HostBwrapSandboxProvider` + Approval Integration
- Implement `HostBwrapSandboxProvider` with `bwrap` argument builder, workspace/auth bind-mounts, and `AllowlistEgressProxy` wiring.
- Wire ACP permission requests and optional `erneste-exec` command wrapper into `ApprovalManager` (fail-closed on timeout).
- Add unit tests for `bwrap` arg generation and integration tests for `allow` / `ask` / `deny` command execution.

### Slice 3: Remote Sandbox Node Daemon & `RemoteSandboxProvider`
- Add `sandbox_nodes` schema + `/api/sandbox-node/ws` hub in `apps/server`.
- Build the outbound WS worker daemon (extending `packages/connector` or adding `packages/sandbox-node`) supporting multiplexed RPC + ACP/PTY streams + workspace file proxying.
- Implement `RemoteSandboxProvider` in `packages/sandbox` to dispatch lifecycle, ACP, PTY, and workspace calls to connected nodes.

### Slice 4: Web UI & End-to-End Verification
- Add **Settings → Sandbox Nodes** management UI and Composer target-node/mode selector.
- End-to-end test: spin up a local worker daemon connecting over WS to `apps/server`, run a session on `host-bwrap` and `docker`, verify inline `ask` approval card and workspace file reads.

---

## Testing Decisions
- **Unit tests**: `bwrap` command builder, `kata` runtime arg builder, WS frame multiplexing/demultiplexing, node token auth, and fail-closed timeout behavior.
- **Integration tests**:
  - Local `HostBwrapSandboxProvider` executing a mock harness under `bwrap` (verifying writes outside workspace fail, and `ask` approval blocks until resolved).
  - `RemoteSandboxProvider` ↔ worker daemon over loopback WebSocket (verifying reconnect, ACP streaming, and workspace file proxy).
- **Regression**: Existing `bun test` and `bun run typecheck` suite must remain green.

## Acceptance Criteria
- [ ] `apps/server` manages all sandboxes through `SandboxProviderRegistry` without direct `DockerHarnessManager` coupling.
- [ ] A Harness Instance can run locally via `host-bwrap` with filesystem writes confined to the workspace and commands gated by Erneste's `ApprovalManager`.
- [ ] A remote personal machine running the worker daemon connects outbound over WebSocket, appears online in **Settings → Sandbox Nodes**, and executes an end-to-end agent session (including ACP streaming, `ask` approvals, and workspace file reads).
- [ ] `kata` runtime is selectable on Docker-backed nodes where Kata Containers is installed.
- [ ] `GLOSSARY.md` and `ARCHITECTURE.md` are updated with `Sandbox Provider` and `Sandbox Node` terminology.
