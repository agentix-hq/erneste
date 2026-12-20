---
title: Sandbox Provider Proxy Profiles (Credential-Less Direct API Passthrough)
status: in_progress
draft_completed: true
implementation_approved: true
created: 2026-12-20
updated: 2026-12-20
---

# Sandbox Provider Proxy Profiles Specification

## Problem Statement

Today, **Direct API** providers configured in Erneste store encrypted API keys, base URLs, TLS options, discovered model lists, and warmup configs on the host. However, sandboxed **Harness Instances** (**Pi**, **OpenCode**, **`fx`**) cannot reuse those providers without copying raw API keys into the container (e.g., `/home/agent/.pi/auth.json`) and punching custom `host:port` holes through the allowlist egress proxy.

This creates three problems:
1. **Credential exposure**: A compromised sandbox or prompt injection can read and exfiltrate raw upstream provider API keys.
2. **Duplicated configuration**: Operators must re-enter API keys, base URLs, and self-signed TLS settings separately for each sandbox harness.
3. **Broken Pi provider wiring**: `erneste-pi-bridge.mjs` currently imports `openAICompletionsApi` from `@earendil-works/pi-ai/api/openai-completions`, which does not exist in `@earendil-works/pi-ai@1.10.0` (that module exports `stream`, `streamSimple`, and `convertMessages`).

## Goal

Introduce per-sandbox **Provider Proxy Profiles** on Erneste so sandboxed harnesses can call selected **Direct API** providers through Erneste without ever seeing upstream API keys:
- Erneste exposes an internal OpenAI-compatible LLM Proxy supporting `/v1/models`, `/v1/chat/completions`, and `/v1/responses` (including SSE streaming).
- Each **Harness Instance (Sandbox)** has a **Provider Proxy Profile** with a scoped, hashed, revocable Bearer token and an explicit allowlist of **Direct API** providers (and optional model subsets).
- Model IDs are provider-prefixed (e.g., `<providerSlug>/<modelId>`) to avoid collisions across providers.
- **Pi**, **OpenCode**, and **`fx`** are automatically wired to their **Provider Proxy Profile** alongside existing native logins/OAuth.
- Real upstream API keys are decrypted strictly inside the Erneste host process and are never written to sandbox files, env vars, or logs.

## Non-Goals

- Removing or replacing native per-harness OAuth / in-container login flows.
- Anthropic Messages wire protocol (`/v1/messages`) translation in v1.
- Exposing the LLM Proxy to the public internet (internal Docker network / configured sandbox gateway only).
- Full per-token cost billing dashboard changes beyond recording basic proxy audit/usage metadata where available.

## User Stories

1. As an operator, I want to toggle which **Direct API** providers (and optionally which specific models) a sandbox can access from **Settings → Harnesses → `<harness>`**, so each sandbox has least-privilege model access.
2. As an operator, I want to click **Rotate token** or **Revoke** on a sandbox's **Provider Proxy Profile**, so a leaked sandbox token can be invalidated immediately without rotating my real upstream API keys.
3. As a user running **Pi**, **OpenCode**, or **`fx`**, I want models from enabled **Direct API** providers (including local endpoints on custom ports or self-signed TLS) to appear automatically with no API keys stored inside the container.
4. As a user, I want both Chat Completions and OpenAI Responses API (`/v1/responses`) requests—including streaming—to work seamlessly through the proxy.

## Design Decisions

1. **Per-sandbox allowlist profile** (locked):
   - Each `harness_connections` entry can have one **Provider Proxy Profile** (`enabled`, `tokenHash`, `tokenPrefix`, `allowedProviders` with optional `allowedModels` per provider, `createdAt`, `updatedAt`, `revokedAt`).
   - Only explicitly toggled **Direct API** providers (and optionally models) are visible in `GET /v1/models` and callable through the proxy.
   - Exposed model IDs use `<providerSlug>/<modelId>` (derived deterministically from provider name/id to stay unique and URL-safe).

2. **Wire protocols in v1** (locked):
   - `GET /api/llm-proxy/v1/models` — returns OpenAI-format model list filtered to the authenticated profile's allowlist.
   - `POST /api/llm-proxy/v1/chat/completions` — proxies JSON & SSE streaming to `<provider.baseUrl>/chat/completions`.
   - `POST /api/llm-proxy/v1/responses` — proxies JSON & SSE streaming to `<provider.baseUrl>/responses`.
   - Resolves provider & strips `<providerSlug>/` prefix before forwarding `model` upstream.
   - Reuses existing `allowInsecureTls` fetch handling and optional `warmupConfig` preloading on the host.

3. **Authentication & token lifecycle** (locked):
   - Per-sandbox random Bearer token (e.g., `ern_llm_<random>`), stored **hashed** (SHA-256) in SQLite mirroring `sandboxMcpTokens`.
   - One-click **Rotate** and **Revoke** actions in Settings; rotating immediately invalidates the old hash and re-syncs the sandbox config.
   - Missing, invalid, revoked, or disabled-profile tokens return `401`; requests for unallowed providers or models return `403`.
   - Never log raw `Authorization` headers or decrypted upstream API keys.

4. **Coexistence with existing logins** (locked):
   - Direct API proxy entries appear as an **"Erneste Proxy"** provider inside each sandbox alongside any existing native OAuth/login.
   - Erneste never copies **Direct API** credentials into container volumes or environment variables.

5. **Auto-wired harnesses in v1** (locked):
   - **Pi** (`erneste-pi`): `pi-bridge.mjs` reads Erneste proxy URL + scoped proxy token (never real upstream keys) and discovers models from `/v1/models`, using the fixed `@earendil-works/pi-ai/api/openai-completions` integration (`stream`, `streamSimple`, `convertMessages`).
   - **OpenCode** (`erneste-opencode`): writes an `erneste-proxy` OpenAI-compatible provider entry into OpenCode config referencing the proxy URL + scoped token.
   - **`fx`**: configures `fx` environment/config with the Erneste proxy base URL and scoped proxy token.

## Edge Cases & Sharp Corners

- **Model ID collisions**: Prefixing with `<providerSlug>/` handles two providers exposing the same model ID (e.g., `llama-3.1-8b`). Unknown or ambiguous prefixes fail closed with `403`/`404`.
- **Disabled or deleted Direct API provider**: Immediately excluded from `/v1/models` and rejected with `403` on completion requests even if still listed in a profile.
- **SSE streaming & abort propagation**: Client disconnects must abort the upstream `fetch` via `AbortController` so local GPU servers stop generating promptly.
- **Hop-by-hop headers**: Strip `host`, `authorization`, `content-length`, and transfer headers when forwarding upstream and back to the client.
- **OpenAI-compatible `baseUrl` normalization**: Support both `http://host:port` and `http://host:port/v1` without double `/v1/v1/`.

## Testing Decisions

- **Unit & integration tests (server)**:
  - Auth gating: missing/invalid/revoked token → `401`; disabled profile or disallowed provider/model → `403`.
  - `/v1/models`: returns only enabled, allowlisted provider-prefixed models; omits disabled/deleted providers.
  - `/v1/chat/completions` & `/v1/responses`: verifies prefix stripping, real API key injection strictly on outbound upstream call, no secret leakage in response/logs, and SSE streaming passthrough.
  - Token rotation invalidates old token immediately and enables the new token.
- **Pi bridge tests**:
  - Verify `pi-bridge.mjs` works with the real `@earendil-works/pi-ai@1.10.0` exports (no `openAICompletionsApi is not a function` error) and loads models from the Erneste proxy provider.
- **Harness config wiring tests**:
  - Verify Pi, OpenCode, and `fx` config generators write only the proxy URL and scoped Erneste token (never upstream `apiKeyEnc` plaintext).

## Vertical Implementation Slices

1. **Slice 1 — Fix `pi-bridge.mjs` `@earendil-works/pi-ai` API wiring**:
   - Replace the broken `openAICompletionsApi()` call in `packages/sandbox/docker/pi-bridge.mjs` with the actual `@earendil-works/pi-ai@1.10.0` API (`stream`, `streamSimple`, `convertMessages`), add a real-import smoke test, and verify `models/refresh` succeeds live against `erneste-pi`.
2. **Slice 2 — Schema, Proxy Profile API & Token Management**:
   - Add `sandbox_proxy_profiles` (and allowlist table/JSON) to Drizzle schema + migration.
   - Add authenticated CRUD + `rotate` / `revoke` endpoints under `/api/sandboxes/:harness/proxy-profile`.
   - Record **Provider Proxy Profile** in `ARCHITECTURE.md` and `GLOSSARY.md`.
3. **Slice 3 — Erneste LLM Proxy Endpoint (`/api/llm-proxy/v1/*`)**:
   - Implement `GET /v1/models`, `POST /v1/chat/completions`, and `POST /v1/responses` with SHA-256 Bearer verification, allowlist enforcement, prefix routing, host-side decryption, `allowInsecureTls`, abort propagation, and SSE streaming.
4. **Slice 4 — Auto-Wire Pi, OpenCode, and `fx`**:
   - Sync each sandbox's scoped proxy URL + token into **Pi**, **OpenCode**, and **`fx`** (coexisting with native logins) on startup, profile update, and token rotation/revocation.
5. **Slice 5 — Settings UI & Verification**:
   - Add **Direct API Proxy Profile** section in **Settings → Harnesses → `<harness>`** (enable toggle, provider/model allowlist, token status, **Rotate token**, **Revoke**).
   - Capture rendered UI screenshots and run end-to-end verification across Pi, OpenCode, and `fx`.

## Acceptance Criteria

- [x] `erneste-pi` completes `models/refresh` without `openAICompletionsApi is not a function`.
- [x] Enabling a **Direct API** provider on a sandbox's **Provider Proxy Profile** exposes `<providerSlug>/<modelId>` via `/api/llm-proxy/v1/models` and routes both `/v1/chat/completions` and `/v1/responses` (including streaming).
- [x] Plaintext **Direct API** keys never appear in sandbox files, environment variables, API responses, or logs.
- [x] Revoking or rotating a sandbox proxy token immediately invalidates the old token (`401`).
- [x] **Pi**, **OpenCode**, and **`fx`** auto-discover and call proxied models alongside native logins.
- [x] Disallowed providers/models return `403` and deleted/disabled **Direct API** providers are immediately inaccessible.
