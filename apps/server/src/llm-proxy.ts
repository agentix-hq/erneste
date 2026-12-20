import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { decryptSecret } from '@erneste/mcp-gateway';
import type { ErnesteDb } from './db';
import * as schema from './db/schema';

export type AllowedProvidersMap = Record<string, string[] | '*'>;

export interface SerializedProxyProfile {
  connectionId: string;
  enabled: boolean;
  hasToken: boolean;
  tokenPrefix: string | null;
  allowedProviders: AllowedProvidersMap;
  revokedAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface DirectApiProviderSummary {
  id: string;
  slug: string;
  name: string;
  kind: string;
  baseUrl: string;
  enabled: boolean;
  models: string[];
}

export function hashProxyToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function generateProxyToken(): { token: string; hash: string; prefix: string } {
  const token = `ern_llm_${randomBytes(24).toString('base64url')}`;
  return {
    token,
    hash: hashProxyToken(token),
    prefix: token.slice(0, 14),
  };
}

export function slugifyProvider(name: string, id: string): string {
  const raw = (name || id || 'provider')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return raw || id.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'provider';
}

export function normalizeOpenAiBaseUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  return trimmed.endsWith('/v1') ? trimmed : `${trimmed}/v1`;
}

export function parseAllowedProviders(json: string | null | undefined): AllowedProvidersMap {
  if (!json) return {};
  try {
    const parsed = JSON.parse(json);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: AllowedProvidersMap = {};
    for (const [providerId, value] of Object.entries(parsed)) {
      if (!providerId.trim()) continue;
      if (value === '*') {
        out[providerId] = '*';
      } else if (Array.isArray(value)) {
        out[providerId] = value.map((v) => String(v ?? '').trim()).filter(Boolean);
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function parseProviderModels(row: typeof schema.directApiProviders.$inferSelect): string[] {
  const out = new Set<string>();
  try {
    const parsed = JSON.parse(row.modelsJson || '[]');
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        const id = typeof item === 'string' ? item.trim() : String((item as { id?: unknown })?.id ?? '').trim();
        if (id) out.add(id);
      }
    }
  } catch {
    // ignore malformed modelsJson
  }
  if (row.modelId?.trim()) out.add(row.modelId.trim());
  return [...out];
}

export function buildProviderSlugMap(
  providers: Array<typeof schema.directApiProviders.$inferSelect>,
): Map<string, string> {
  const slugById = new Map<string, string>();
  const used = new Set<string>();
  for (const p of providers) {
    let candidate = slugifyProvider(p.name, p.id);
    if (used.has(candidate)) {
      let suffix = 2;
      while (used.has(`${candidate}-${suffix}`)) suffix += 1;
      candidate = `${candidate}-${suffix}`;
    }
    used.add(candidate);
    slugById.set(p.id, candidate);
  }
  return slugById;
}

export function serializeProxyProfile(
  connectionId: string,
  row?: typeof schema.sandboxProxyProfiles.$inferSelect | null,
): SerializedProxyProfile {
  if (!row) {
    return {
      connectionId,
      enabled: false,
      hasToken: false,
      tokenPrefix: null,
      allowedProviders: {},
      revokedAt: null,
      createdAt: null,
      updatedAt: null,
    };
  }
  return {
    connectionId: row.connectionId,
    enabled: Boolean(row.enabled),
    hasToken: Boolean(row.tokenHash && !row.revokedAt),
    tokenPrefix: row.tokenPrefix ?? null,
    allowedProviders: parseAllowedProviders(row.allowedProvidersJson),
    revokedAt: row.revokedAt ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function listDirectApiProviderSummaries(db: ErnesteDb): DirectApiProviderSummary[] {
  const rows = db
    .select()
    .from(schema.directApiProviders)
    .where(eq(schema.directApiProviders.kind, 'openai'))
    .all();
  const slugMap = buildProviderSlugMap(rows);
  return rows.map((row) => ({
    id: row.id,
    slug: slugMap.get(row.id) ?? row.id,
    name: row.name,
    kind: row.kind,
    baseUrl: row.baseUrl,
    enabled: Boolean(row.enabled),
    models: parseProviderModels(row),
  }));
}

export interface ResolvedProxyModel {
  provider: typeof schema.directApiProviders.$inferSelect;
  slug: string;
  modelId: string;
  qualifiedId: string;
}

export function resolveAllowedModelsForProfile(
  db: ErnesteDb,
  profile: typeof schema.sandboxProxyProfiles.$inferSelect,
): ResolvedProxyModel[] {
  if (!profile.enabled || profile.revokedAt) return [];
  const allowlist = parseAllowedProviders(profile.allowedProvidersJson);
  const rows = db
    .select()
    .from(schema.directApiProviders)
    .where(eq(schema.directApiProviders.kind, 'openai'))
    .all();
  const slugMap = buildProviderSlugMap(rows);
  const results: ResolvedProxyModel[] = [];
  for (const provider of rows) {
    if (!provider.enabled) continue;
    const rule = allowlist[provider.id];
    if (!rule) continue;
    const slug = slugMap.get(provider.id) ?? provider.id;
    const allModels = parseProviderModels(provider);
    const modelIds = rule === '*' ? allModels : allModels.filter((m) => rule.includes(m));
    // Also permit explicitly listed model IDs even if not yet cached in modelsJson
    const finalIds = rule === '*' ? modelIds : [...new Set([...modelIds, ...rule])];
    for (const modelId of finalIds) {
      results.push({
        provider,
        slug,
        modelId,
        qualifiedId: `${slug}/${modelId}`,
      });
    }
  }
  return results;
}

export function resolveProviderAndModelForRequest(
  db: ErnesteDb,
  profile: typeof schema.sandboxProxyProfiles.$inferSelect,
  requestedModel: string,
): { ok: true; provider: typeof schema.directApiProviders.$inferSelect; upstreamModelId: string } | { ok: false; status: 403 | 404; error: string } {
  const trimmed = requestedModel.trim();
  const slashIdx = trimmed.indexOf('/');
  if (slashIdx <= 0) {
    return {
      ok: false,
      status: 404,
      error: `Model "${trimmed}" must use "<provider>/<model>" format`,
    };
  }
  const slug = trimmed.slice(0, slashIdx);
  const modelId = trimmed.slice(slashIdx + 1);
  if (!slug || !modelId) {
    return { ok: false, status: 404, error: `Invalid model identifier "${trimmed}"` };
  }

  const rows = db
    .select()
    .from(schema.directApiProviders)
    .where(eq(schema.directApiProviders.kind, 'openai'))
    .all();
  const slugMap = buildProviderSlugMap(rows);
  const provider = rows.find((r) => (slugMap.get(r.id) ?? r.id) === slug);
  if (!provider) {
    return { ok: false, status: 404, error: `Unknown provider "${slug}"` };
  }
  if (!provider.enabled) {
    return { ok: false, status: 403, error: `Provider "${slug}" is disabled` };
  }

  const allowlist = parseAllowedProviders(profile.allowedProvidersJson);
  const rule = allowlist[provider.id];
  if (!rule) {
    return { ok: false, status: 403, error: `Provider "${slug}" is not allowed by this sandbox proxy profile` };
  }
  if (rule !== '*' && !rule.includes(modelId)) {
    return { ok: false, status: 403, error: `Model "${trimmed}" is not allowed by this sandbox proxy profile` };
  }
  return { ok: true, provider, upstreamModelId: modelId };
}

function stripHopByHopHeaders(headers: Headers): Headers {
  const out = new Headers();
  const blocked = new Set([
    'connection',
    'keep-alive',
    'proxy-authenticate',
    'proxy-authorization',
    'te',
    'trailers',
    'transfer-encoding',
    'upgrade',
    'host',
    'authorization',
    'content-length',
  ]);
  headers.forEach((value, key) => {
    if (!blocked.has(key.toLowerCase())) out.set(key, value);
  });
  return out;
}

export interface LlmProxyDeps {
  db: ErnesteDb;
  getSecretKey: () => Uint8Array;
  fetcher?: (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
}

/**
 * Internal OpenAI-compatible LLM Proxy mounted at `/api/llm-proxy`.
 * Authenticates via per-sandbox SHA-256 hashed Bearer token.
 * Decrypts upstream Direct API keys strictly on the Erneste host.
 */
export function createLlmProxyRoutes(deps: LlmProxyDeps) {
  const { db, getSecretKey, fetcher = fetch } = deps;
  const app = new Hono();

  function authenticate(authHeader: string | undefined) {
    if (!authHeader || !authHeader.toLowerCase().startsWith('bearer ')) return null;
    const raw = authHeader.slice(7).trim();
    if (!raw) return null;
    const hash = hashProxyToken(raw);
    const profile = db
      .select()
      .from(schema.sandboxProxyProfiles)
      .where(eq(schema.sandboxProxyProfiles.tokenHash, hash))
      .get();
    if (!profile || !profile.enabled || profile.revokedAt) return null;
    return profile;
  }

  app.get('/v1/models', (c) => {
    const profile = authenticate(c.req.header('Authorization'));
    if (!profile) return c.json({ error: { message: 'Unauthorized', type: 'auth_error' } }, 401);
    const models = resolveAllowedModelsForProfile(db, profile);
    return c.json({
      object: 'list',
      data: models.map((m) => ({
        id: m.qualifiedId,
        object: 'model',
        owned_by: m.slug,
      })),
    });
  });

  async function forwardOpenAiPost(c: any, endpoint: 'chat/completions' | 'responses') {
    const profile = authenticate(c.req.header('Authorization'));
    if (!profile) return c.json({ error: { message: 'Unauthorized', type: 'auth_error' } }, 401);

    const body = await c.req.json().catch(() => null) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      return c.json({ error: { message: 'Invalid JSON request body', type: 'invalid_request_error' } }, 400);
    }
    const requestedModel = typeof body.model === 'string' ? body.model : '';
    const resolved = resolveProviderAndModelForRequest(db, profile, requestedModel);
    if (!resolved.ok) {
      return c.json(
        { error: { message: resolved.error, type: resolved.status === 403 ? 'permission_error' : 'invalid_request_error' } },
        resolved.status,
      );
    }

    const base = normalizeOpenAiBaseUrl(resolved.provider.baseUrl);
    if (!base) {
      return c.json({ error: { message: 'Provider base URL is not configured', type: 'server_error' } }, 502);
    }
    const upstreamUrl = `${base}/${endpoint}`;
    const apiKey = resolved.provider.apiKeyEnc
      ? decryptSecret(resolved.provider.apiKeyEnc, getSecretKey())
      : undefined;

    const headers = stripHopByHopHeaders(c.req.raw.headers);
    headers.set('Content-Type', 'application/json');
    if (apiKey) headers.set('Authorization', `Bearer ${apiKey}`);

    const upstreamBody = JSON.stringify({
      ...body,
      model: resolved.upstreamModelId,
    });

    const controller = new AbortController();
    const onAbort = () => controller.abort();
    c.req.raw.signal?.addEventListener('abort', onAbort, { once: true });

    try {
      const init: RequestInit & { tls?: { rejectUnauthorized: boolean } } = {
        method: 'POST',
        headers,
        body: upstreamBody,
        signal: controller.signal,
        ...(resolved.provider.allowInsecureTls ? { tls: { rejectUnauthorized: false } } : {}),
      };
      const upstreamRes = await fetcher(upstreamUrl, init);
      const resHeaders = stripHopByHopHeaders(upstreamRes.headers);
      if (!resHeaders.has('content-type')) {
        resHeaders.set('content-type', 'application/json');
      }
      return new Response(upstreamRes.body, {
        status: upstreamRes.status,
        headers: resHeaders,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return c.json({ error: { message: `Upstream proxy error: ${message}`, type: 'proxy_error' } }, 502);
    } finally {
      c.req.raw.signal?.removeEventListener('abort', onAbort);
    }
  }

  app.post('/v1/chat/completions', (c) => forwardOpenAiPost(c, 'chat/completions'));
  app.post('/v1/responses', (c) => forwardOpenAiPost(c, 'responses'));

  return app;
}

export interface SyncSandboxProxyConfigOptions {
  authRootDir?: string;
  proxyBaseUrl: string;
  connectionId: string;
  kind: string;
  enabled: boolean;
  token?: string | null;
  models?: string[];
}

export interface ResolveSandboxProxyAuthDirOptions {
  configuredAuthDir?: string;
  localAuthDir?: string;
  dbPath?: string;
  agentWorkspaceRoot?: string;
  workspaceRoot?: string;
  inContainer?: boolean;
}

/**
 * Resolves the filesystem path where the Erneste server should write sandbox proxy config files.
 * Inside Docker, `ERNESTE_SANDBOX_AUTH_DIR` is typically the *host* path passed to `docker run -v`,
 * while the container sees the same data directory under `/data` (parent of DB/workspace roots).
 */
export function resolveSandboxProxyAuthDir(opts: ResolveSandboxProxyAuthDirOptions): string | undefined {
  if (opts.localAuthDir?.trim()) return opts.localAuthDir.trim();
  const configured = opts.configuredAuthDir?.trim();
  const inContainer = opts.inContainer ?? existsSync('/.dockerenv');
  if (inContainer) {
    const baseName = configured ? basename(configured) : 'sandbox-auth';
    const candidateRoots = [
      opts.dbPath ? dirname(opts.dbPath) : undefined,
      opts.agentWorkspaceRoot ? dirname(opts.agentWorkspaceRoot) : undefined,
      opts.workspaceRoot ? dirname(opts.workspaceRoot) : undefined,
    ].filter((v): v is string => Boolean(v));
    for (const root of candidateRoots) {
      const candidate = resolve(root, baseName);
      if (existsSync(candidate)) return candidate;
    }
  }
  return configured || undefined;
}

/**
 * Writes ONLY the credential-less Erneste proxy URL + scoped revocable token
 * into the sandbox auth mount directory for Pi, OpenCode, and fx.
 * Never writes real upstream provider API keys.
 * When `enabled` is true and `token` is omitted, preserves the existing token on disk
 * and updates `baseUrl` and `models`.
 */
export function syncSandboxProxyConfigFiles(opts: SyncSandboxProxyConfigOptions): string[] {
  const written: string[] = [];
  if (!opts.authRootDir) return written;
  const homeDir = resolve(opts.authRootDir, opts.connectionId);
  const proxyUrl = normalizeOpenAiBaseUrl(opts.proxyBaseUrl);
  const explicitToken = opts.token?.trim() || null;

  if (opts.kind === 'pi') {
    const filePath = resolve(homeDir, '.pi', 'erneste-proxy.json');
    if (opts.enabled) {
      let existingToken: string | null = null;
      if (!explicitToken && existsSync(filePath)) {
        try {
          const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
          if (parsed && typeof parsed.token === 'string' && parsed.token.trim()) {
            existingToken = parsed.token.trim();
          }
        } catch {
          // ignore malformed erneste-proxy.json
        }
      }
      const token = explicitToken ?? existingToken;
      if (!token) return written;
      mkdirSync(resolve(homeDir, '.pi'), { recursive: true });
      writeFileSync(
        filePath,
        JSON.stringify(
          {
            enabled: true,
            baseUrl: proxyUrl,
            token,
            ...(opts.models?.length ? { models: opts.models } : {}),
          },
          null,
          2,
        ),
        { mode: 0o600 },
      );
      written.push(filePath);
    } else if (existsSync(filePath)) {
      rmSync(filePath, { force: true });
      written.push(filePath);
    }
  }

  if (opts.kind === 'opencode') {
    const dir = resolve(homeDir, '.config', 'opencode');
    const filePath = resolve(dir, 'opencode.json');
    let config: Record<string, unknown> = {};
    if (existsSync(filePath)) {
      try {
        const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          config = parsed as Record<string, unknown>;
        }
      } catch {
        // preserve fresh config on malformed json
      }
    }
    const providers =
      config.provider && typeof config.provider === 'object' && !Array.isArray(config.provider)
        ? { ...(config.provider as Record<string, unknown>) }
        : {};
    if (opts.enabled) {
      const existingEntry = providers['erneste-proxy'] as { options?: { apiKey?: unknown } } | undefined;
      const existingToken =
        typeof existingEntry?.options?.apiKey === 'string' && existingEntry.options.apiKey.trim()
          ? existingEntry.options.apiKey.trim()
          : null;
      const token = explicitToken ?? existingToken;
      if (!token) return written;
      const modelsObj: Record<string, { name: string }> = {};
      for (const m of opts.models ?? []) modelsObj[m] = { name: m };
      providers['erneste-proxy'] = {
        npm: '@ai-sdk/openai-compatible',
        name: 'Erneste Proxy',
        options: {
          baseURL: proxyUrl,
          apiKey: token,
        },
        models: modelsObj,
      };
      config.provider = providers;
      mkdirSync(dir, { recursive: true });
      writeFileSync(filePath, JSON.stringify(config, null, 2), { mode: 0o600 });
      written.push(filePath);
    } else if ('erneste-proxy' in providers) {
      delete providers['erneste-proxy'];
      config.provider = providers;
      mkdirSync(dir, { recursive: true });
      writeFileSync(filePath, JSON.stringify(config, null, 2), { mode: 0o600 });
      written.push(filePath);
    }
  }

  if (opts.kind === 'fx') {
    const dir = resolve(homeDir, '.config', 'fx');
    const jsonPath = resolve(dir, 'erneste-proxy.json');
    const envPath = resolve(dir, 'erneste-proxy.env');
    if (opts.enabled) {
      let existingToken: string | null = null;
      if (!explicitToken && existsSync(jsonPath)) {
        try {
          const parsed = JSON.parse(readFileSync(jsonPath, 'utf8'));
          if (parsed && typeof parsed.token === 'string' && parsed.token.trim()) {
            existingToken = parsed.token.trim();
          }
        } catch {
          // ignore malformed erneste-proxy.json
        }
      }
      const token = explicitToken ?? existingToken;
      if (!token) return written;
      mkdirSync(dir, { recursive: true });
      writeFileSync(
        jsonPath,
        JSON.stringify(
          {
            enabled: true,
            baseUrl: proxyUrl,
            token,
            ...(opts.models?.length ? { models: opts.models } : {}),
          },
          null,
          2,
        ),
        { mode: 0o600 },
      );
      writeFileSync(
        envPath,
        `OPENAI_BASE_URL=${proxyUrl}\nOPENAI_API_KEY=${token}\n`,
        { mode: 0o600 },
      );
      written.push(jsonPath, envPath);
    } else {
      if (existsSync(jsonPath)) {
        rmSync(jsonPath, { force: true });
        written.push(jsonPath);
      }
      if (existsSync(envPath)) {
        rmSync(envPath, { force: true });
        written.push(envPath);
      }
    }
  }

  return written;
}
