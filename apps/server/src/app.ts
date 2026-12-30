import { voiceRoutes } from './voice';
import { createScheduledTasksRoutes } from './routes/scheduled-tasks';
import { createBrowserRoutes } from './routes/browser';
import { createBotsRoutes } from './routes/bots';
import { createBotHooksRoutes } from './bot-triggers';
import { createNotificationsRoutes, emitNotification } from './routes/notifications';
import { registerProviderLoginRoutes } from './provider-logins';
import {
  createLlmProxyRoutes,
  generateProxyToken,
  listDirectApiProviderSummaries,
  parseAllowedProviders,
  resolveAllowedModelsForProfile,
  resolveSandboxProxyAuthDir,
  serializeProxyProfile,
  syncSandboxProxyConfigFiles,
  type AllowedProvidersMap,
} from './llm-proxy';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { Hono } from 'hono';
import { serveStatic } from 'hono/bun';
import { createMiddleware } from 'hono/factory';
import { cors } from 'hono/cors';
import { streamSSE } from 'hono/streaming';
import { compactSessionForHandoff } from '@erneste/acp-bridge';
import { handleMcpHttpRequest, HOST_PROCESS_WARNING, verifyPluginArtifact, type ApprovalChoice, type PluginManifest } from '@erneste/mcp-gateway';
import { buildTurnOnePreamble, generateIdentityLayer, startInteractiveLogin, type ContextTier, type Harness, type HarnessAuthInfo, type HarnessLoginSession } from '@erneste/sandbox';
import {
  buildAvailableSkillsBlock,
  buildAvailableToolsBlock,
  isContextTierDrop,
  resolveEffectiveContextTier,
  type AdvertisedToolDef,
} from './context-tier';
import { isSkillEligibleForTier } from './skills';
import { createRuntime, type ErnesteRuntime } from './runtime';
import { UpdateService, type UpdateChannel } from './update-service';
import { createAuth, createAuthHandler } from './auth';
import { createDb, type ErnesteDb } from './db';
import * as schema from './db/schema';
import { createProjectRoutes } from './routes/projects';
import { createLibraryRoutes } from './routes/library';
import { registerViewRoutes } from './routes/views';
import { createSessionFilterRoutes } from './routes/session-filters';
import { createLabelRoutes } from './routes/labels';
import {
  buildStatistics,
  normalizeStatisticsRange,
  parseOptionalPrice,
  parseRequiredPrice,
  toModelPricingEntry,
} from './statistics';
import { resolveProjectAgent } from './project-agents';

function hashToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

const validHarness = (value: unknown): value is Harness =>
  value === 'opencode' || value === 'antigravity' || value === 'codex' || value === 'fx' || value === 'pi' || value === 'claude';
const validTier = (value: unknown): value is ContextTier =>
  value === 'compact' || value === 'standard' || value === 'full';

// Keep request parsing in the handlers while exposing their input types to RPC.
const rpcInput = <Input extends { json?: object; query?: object }>() =>
  createMiddleware<{}, string, { in: Input }>(async (_c, next) => next());

import {
  AgentModelOverrideSchema,
  MetaCapabilitySchema,
  ProviderWarmupConfigSchema,
  RouterLocalityPolicySchema,
  resolveEffectiveExecutionModel,
  resolveEffectiveRouterModel,
  type ConfiguredProviderInfo,
  type MetaCapability,
  type ProviderWarmupConfig,
  type RouterPresetConfig,
  type SessionStatus,
} from '@erneste/shared';
import { modelPreloadManager } from './model-preload';
import {
  executeTestPipelineRun,
  getTestPipelineRun,
  listTestPipelineRuns,
  rerunTestPipeline,
  validateTestPipelineSuite,
} from './test-pipelines';
import {
  buildAuthorizationUrl,
  decryptSecret,
  discoverMcpOAuth,
  encryptSecret,
  evaluatePolicy,
  exchangeAuthorizationCode,
  fetchViaSingleProxy,
  generateOAuthState,
  generatePkce,
  validateProxyUrl,
  registerOAuthClient,
  resolveToolPolicy,
  type ProfilePolicy,
  type ToolPolicyInput,
} from '../../../packages/mcp-gateway/src/index';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { InboundOAuthServer } from './inbound-oauth';
import {
  buildRouterPrompt,
  discoverOpenAiModels,
  filterEligibleAgents,
  parseRoutedAgentId,
  runJevChoice,
  runOpenAiChatCompletion,
} from './direct-api';
import {
  InternalGenerationConfigSchema,
  defaultFollowUpSuggestionsConfig,
  defaultSessionSummaryConfig,
  loadInternalGenerationConfig,
  parseFollowUpSuggestions,
  runInternalGeneration,
  saveInternalGenerationConfig,
} from './internal-generation';
import {
  encryptRemoteMcpAuthConfig,
  getOAuthSecretKey,
  parseRemoteMcpAuthMode,
  parseStoredOAuth,
  serializeRemoteMcp,
  type RemoteMcpAuthMode,
  type StoredRemoteMcpOAuth,
} from './oauth-store';
type AgentInput = Partial<Pick<typeof schema.agentProfiles.$inferSelect,
  'name' | 'description' | 'hatColor' | 'hatGlyph' | 'defaultHarness' | 'defaultModel' | 'contextTier' | 'guardianReview' | 'instructions' | 'pinned'>> & {
  metaCapabilities?: MetaCapability[];
};

function parseMetaCapabilities(raw: string | null | undefined): MetaCapability[] {
  try {
    const parsed = JSON.parse(raw || '[]');
    const checked = MetaCapabilitySchema.array().safeParse(parsed);
    return checked.success ? checked.data : [];
  } catch {
    return [];
  }
}

function serializeAgent(row: typeof schema.agentProfiles.$inferSelect) {
  return { ...row, metaCapabilities: parseMetaCapabilities(row.metaCapabilitiesJson) };
}

function parseWarmupConfig(raw: string | null | undefined): ProviderWarmupConfig {
  try {
    const parsed = JSON.parse(raw || '{}');
    const checked = ProviderWarmupConfigSchema.safeParse(parsed);
    if (checked.success) return checked.data;
  } catch {}
  return { enabled: false, driver: 'none' };
}

function loadConfiguredProviders(db: ErnesteDb): ConfiguredProviderInfo[] {
  return db
    .select()
    .from(schema.directApiProviders)
    .all()
    .map((p) => {
      let models: string[] = [];
      try {
        const parsed = JSON.parse(p.modelsJson || '[]');
        if (Array.isArray(parsed)) models = parsed.map(String);
      } catch {}
      return {
        id: p.id,
        kind: p.kind === 'jev' ? 'jev' : 'openai',
        name: p.name,
        baseUrl: p.baseUrl,
        enabled: p.enabled,
        models,
        warmupConfig: p.kind === 'openai' ? parseWarmupConfig(p.warmupConfigJson) : { enabled: false, driver: 'none' },
      };
    });
}

function serializeRouterPreset(row: typeof schema.routerPresets.$inferSelect): RouterPresetConfig {
  let agentModelOverrides: RouterPresetConfig['agentModelOverrides'] = {};
  try {
    const parsed = JSON.parse(row.agentModelOverridesJson || '{}');
    if (parsed && typeof parsed === 'object') {
      const result: RouterPresetConfig['agentModelOverrides'] = {};
      for (const [agentId, val] of Object.entries(parsed as Record<string, unknown>)) {
        const checked = AgentModelOverrideSchema.safeParse(val);
        if (checked.success) result[agentId] = checked.data;
      }
      agentModelOverrides = result;
    }
  } catch {}
  const policyChecked = RouterLocalityPolicySchema.safeParse(row.policy);
  return {
    id: row.id,
    routerId: row.routerId,
    name: row.name,
    routingProviderId: row.routingProviderId ?? null,
    routingHarness: row.routingHarness ?? null,
    routingModel: row.routingModel,
    policy: policyChecked.success ? policyChecked.data : 'any',
    agentModelOverrides,
    isDefault: row.isDefault,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

type SessionInput = Partial<Pick<typeof schema.chatSessions.$inferSelect,
  'title' | 'harness' | 'model' | 'thinkingLevel' | 'contextTier' | 'contextTierOverride' | 'guardianReview' | 'routerId' | 'presetId' | 'projectId' | 'archived'>>;
type RemoteMcpInput = Partial<Pick<typeof schema.remoteMcps.$inferSelect, 'name' | 'url' | 'enabled' | 'proxyRef' | 'allowInsecureCerts'>> & {
  authMode?: RemoteMcpAuthMode;
  bearerToken?: string;
  headers?: Record<string, string>;
};
type Credentials = { email: string; password: string };

function isSandboxCrashError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? '');
  return /ACP subprocess exited|bridge exited|EPIPE|ECONNRESET|socket hang up|not running|container .* exited|killed|SIGKILL|SIGTERM/i.test(msg);
}

export function createApp(db: ErnesteDb = createDb(), options: { requireAuth?: boolean; runtime?: ErnesteRuntime; dataDir?: string } = {}) {
  const app = new Hono();
  const auth = createAuth(db);
  const requireAuth = options.requireAuth ?? true;
  const runtime = options.runtime ?? createRuntime(db, { dataDir: options.dataDir });
  const voice = voiceRoutes(db, auth, {
    adapters: runtime.adapters,
    workspaceDir: runtime.workspace,
    onCatalogChange: () => runtime.voiceSatelliteHub.broadcastManifest(),
    isSatelliteOnline: (satelliteId) => runtime.voiceSatelliteHub.isOnline(satelliteId),
    pluginHost: runtime.pluginHost,
    callTool: (ctx, toolName, args) =>
      runtime.gateway.execute(
        {
          profileId: ctx.profileId,
          sessionId: ctx.sessionId,
          policy: ctx.policy,
          tier: ctx.tier,
        },
        toolName,
        args,
      ),
  });
  app.use('/api/voice/*', async (c) => voice.fetch(c.req.raw));
  const { broadcast } = runtime;
  const inboundOAuth = new InboundOAuthServer(db);
  const sseListeners = runtime.listeners;
  const interactiveLogins = new Map<string, { session: HarnessLoginSession; output: string; done: boolean; exitCode: number | null; url?: string }>();
  function getAntigravityPollMinutes(): number {
    const row = db.select().from(schema.appSettings).where(eq(schema.appSettings.key, 'antigravity_usage_poll_minutes')).get();
    const parsed = Number(row?.value);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 5;
  }
  runtime.harnessAuth.setAntigravityPollIntervalMinutes(getAntigravityPollMinutes());

  const handleAuth = createAuthHandler(db, auth);
  const updateService = new UpdateService({ dbPath: process.env.ERNESTE_DB_PATH });
  const savedChannelRow = db
    .select()
    .from(schema.appSettings)
    .where(eq(schema.appSettings.key, 'update_channel'))
    .get();
  if (savedChannelRow?.value === 'dev' || savedChannelRow?.value === 'stable') {
    updateService.setChannel(savedChannelRow.value);
  }
  const serializeSearchProvider = ({ tokenEnc, ...provider }: typeof schema.webSearchProviders.$inferSelect) => ({ ...provider, hasToken: Boolean(tokenEnc) });
  function listConnections() {
    return db.select().from(schema.harnessConnections).all().map((row) => {
      let egressDomains: string[] = [];
      try {
        const parsed = JSON.parse(row.egressDomainsJson || '[]');
        if (Array.isArray(parsed)) egressDomains = parsed.filter((x): x is string => typeof x === 'string');
      } catch {}
      return {
        ...row,
        kind: row.kind as Harness,
        defaultContextTier: validTier(row.defaultContextTier) ? row.defaultContextTier : ('standard' as ContextTier),
        egressDomains,
      };
    });
  }
  function resolveSessionContextTier(
    harnessId: string,
    modelId: string,
    toolPolicyDefault?: ContextTier | null,
  ) {
    const conn = db
      .select({ defaultContextTier: schema.harnessConnections.defaultContextTier })
      .from(schema.harnessConnections)
      .where(eq(schema.harnessConnections.id, harnessId))
      .get();
    const modelPref = modelId
      ? db
          .select({ contextTier: schema.harnessModelPreferences.contextTier })
          .from(schema.harnessModelPreferences)
          .where(
            and(
              eq(schema.harnessModelPreferences.connectionId, harnessId),
              eq(schema.harnessModelPreferences.modelId, modelId),
            ),
          )
          .get()
      : undefined;
    return resolveEffectiveContextTier({
      modelPreference: validTier(modelPref?.contextTier) ? modelPref.contextTier : null,
      harnessDefault: validTier(conn?.defaultContextTier) ? conn.defaultContextTier : null,
      toolPolicyDefault: validTier(toolPolicyDefault) ? toolPolicyDefault : null,
    });
  }
  function resolveConnection(id: string) {
    const row = db.select().from(schema.harnessConnections).where(eq(schema.harnessConnections.id, id)).get();
    if (!row || !validHarness(row.kind)) return null;
    let egressDomains: string[] = [];
    try {
      const parsed = JSON.parse(row.egressDomainsJson || '[]');
      if (Array.isArray(parsed)) egressDomains = parsed.filter((x): x is string => typeof x === 'string');
    } catch {}
    return { ...row, kind: row.kind as Harness, egressDomains };
  }
  function parseLastAuth(raw: string | null | undefined): HarnessAuthInfo | null {
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as HarnessAuthInfo;
      if (parsed && typeof parsed.authenticated === 'boolean' && typeof parsed.authStatus === 'string') {
        return parsed;
      }
    } catch {}
    return null;
  }
  function saveLastAuth(id: string, authInfo: HarnessAuthInfo | null) {
    db.update(schema.harnessConnections)
      .set({ lastAuthJson: authInfo ? JSON.stringify(authInfo) : null })
      .where(eq(schema.harnessConnections.id, id))
      .run();
  }
  function addedHarnesses(): string[] {
    return listConnections().filter((c) => c.added).map((c) => c.id);
  }
  function addHarness(id: string) {
    const now = new Date().toISOString();
    db.update(schema.harnessConnections)
      .set({ added: true, updatedAt: now })
      .where(eq(schema.harnessConnections.id, id))
      .run();
    runtime.syncConnectionsFromDb();
  }
  function resolveAgentPolicy(agentProfileId: string): ProfilePolicy {
    const agentPolicyRows = db
      .select()
      .from(schema.toolPolicies)
      .where(eq(schema.toolPolicies.agentProfileId, agentProfileId))
      .all();
    const defaultPolicy =
      agentPolicyRows.find((p) => p.isDefault) ?? agentPolicyRows[0];
    if (defaultPolicy) {
      const policyIds = agentPolicyRows.map((p) => p.id);
      const allRules =
        policyIds.length > 0
          ? db
              .select()
              .from(schema.toolPolicyRules)
              .where(inArray(schema.toolPolicyRules.policyId, policyIds))
              .all()
          : [];
      const rulesByPolicy = new Map<string, typeof allRules>();
      for (const r of allRules) {
        const list = rulesByPolicy.get(r.policyId) ?? [];
        list.push(r);
        rulesByPolicy.set(r.policyId, list);
      }
      const policyInputs: ToolPolicyInput[] = agentPolicyRows.map((p) => ({
        id: p.id,
        parentPolicyId: p.parentPolicyId,
        fallbackAction:
          p.fallbackAction === 'allow' ||
          p.fallbackAction === 'ask' ||
          p.fallbackAction === 'deny'
            ? p.fallbackAction
            : 'deny',
        rules: (rulesByPolicy.get(p.id) ?? []).map((r) => ({
          toolPattern: r.toolPattern,
          actionOverride:
            r.actionOverride === 'allow' ||
            r.actionOverride === 'ask' ||
            r.actionOverride === 'deny'
              ? r.actionOverride
              : null,
        })),
      }));
      return resolveToolPolicy(policyInputs, defaultPolicy.id);
    }
    const rules = db
      .select()
      .from(schema.permissionRules)
      .where(eq(schema.permissionRules.agentProfileId, agentProfileId))
      .all();
    return {
      rules: rules.map((r) => ({
        pattern: r.toolPattern,
        decision: r.action as 'allow' | 'ask' | 'deny',
      })),
    };
  }
  const routes = app
    .use('*', cors())
    .get('/api/health', (c) => c.json({ status: 'ok' as const, service: 'erneste-server' as const }))
    .get('/api/system/version', async (c) => {
      const info = await updateService.getVersionInfo(false);
      return c.json(info);
    })
    .post('/api/system/check-update', async (c) => {
      const info = await updateService.getVersionInfo(true);
      return c.json(info);
    })
    .patch('/api/system/update-channel', async (c) => {
      const body = await c.req.json();
      const channel: UpdateChannel = body.channel === 'dev' ? 'dev' : 'stable';
      updateService.setChannel(channel);
      db.insert(schema.appSettings)
        .values({ key: 'update_channel', value: channel, updatedAt: new Date().toISOString() })
        .onConflictDoUpdate({
          target: schema.appSettings.key,
          set: { value: channel, updatedAt: new Date().toISOString() },
        })
        .run();
      const info = await updateService.getVersionInfo(true);
      return c.json(info);
    })
    .post('/api/system/apply-update', async (c) => {
      const body = await c.req.json().catch(() => ({}));
      const targetVersion = String(body.version ?? '');
      const result = await updateService.applyUpdate(targetVersion);
      return c.json(result);
    })
    .get('/api/onboarding/status', (c) => {
      const hasOwner = db.select({ id: schema.user.id }).from(schema.user).all().length > 0;
      const doneRow = db
        .select()
        .from(schema.appSettings)
        .where(eq(schema.appSettings.key, 'onboarding_completed'))
        .get();
      return c.json({ hasOwner, completed: doneRow?.value === 'true' });
    })

    // Better Auth owns these responses and handles additional auth paths.
    .get('/api/auth/get-session', (c) => handleAuth(c.req.raw))
    .post('/api/auth/sign-in/email', rpcInput<{ json: Credentials & { rememberMe?: boolean } }>(), (c) => handleAuth(c.req.raw))
    .post('/api/auth/sign-up/email', rpcInput<{ json: Credentials & { name: string } }>(), (c) => handleAuth(c.req.raw))
    .post('/api/auth/sign-out', rpcInput<{ json: Record<string, never> }>(), (c) => handleAuth(c.req.raw))
    .post('/api/auth/update-user', rpcInput<{ json: { name?: string; image?: string | null } }>(), (c) => handleAuth(c.req.raw))
    .post('/api/auth/delete-user', rpcInput<{ json: Record<string, never> }>(), (c) => handleAuth(c.req.raw))
    .on(['GET', 'POST'], '/api/auth/*', (c) => handleAuth(c.req.raw))

    // External & Sandbox MCP Gateway (Streamable HTTP authenticated by Bearer token)
    .on(['POST', 'DELETE'], '/api/mcp', rpcInput<{ json?: { jsonrpc: '2.0'; id?: string | number | null; method: string; params?: Record<string, unknown> } }>(), async (c) => {
      return handleMcpHttpRequest(c.req.raw, runtime.gateway, async (token) => {
        const tokenHash = hashToken(token);
        const found = db.select().from(schema.bearerTokens).where(eq(schema.bearerTokens.tokenHash, tokenHash)).get();
        if (!found) return null;
        const boundSession = found.sessionId
          ? db.select().from(schema.chatSessions).where(eq(schema.chatSessions.id, found.sessionId)).get()
          : undefined;
        return {
          profileId: found.agentProfileId,
          sessionId: boundSession ? boundSession.id : `external-${found.id}`,
          tier: (boundSession?.contextTier as ContextTier | undefined) ?? 'standard',
          policy: resolveAgentPolicy(found.agentProfileId),
        };
      });
    })

    // Session auth middleware for all other /api/* routes
    .use('/api/*', async (c, next) => {
      const path = c.req.path;
      if (
        path === '/api/health' ||
        path.startsWith('/api/auth/') ||
        path === '/api/mcp' ||
        path.startsWith('/api/llm-proxy/') ||
        path.startsWith('/api/hooks/bots/') ||
        /^\/api\/tools\/remote-mcps\/[^/]+\/oauth\/callback$/.test(path)
      ) {
        return next();
      }
      if (!requireAuth) return next();
      const session = await auth.api.getSession({ headers: c.req.raw.headers });
      if (session) return next();
      const authHeader = c.req.header('Authorization') ?? '';
      if (authHeader.toLowerCase().startsWith('bearer ')) {
        const raw = authHeader.slice(7).trim();
        if (raw) {
          const found = db
            .select()
            .from(schema.bearerTokens)
            .where(eq(schema.bearerTokens.tokenHash, hashToken(raw)))
            .get();
          if (found && found.tokenType === 'api') {
            if (found.scope === 'test' && !path.startsWith('/api/test-pipelines')) {
              return c.json(
                { error: 'Forbidden: test-scoped API token is restricted to /api/test-pipelines/*' },
                403,
              );
            }
            if (!found.userId || db.select({ id: schema.user.id }).from(schema.user).where(eq(schema.user.id, found.userId)).get()) {
              return next();
            }
          }
        }
      }
      return c.json({ error: 'Unauthorized' }, 401);
    })

    // Cross-tab SSE event stream
    .get('/api/events', (c) =>
      streamSSE(c, async (stream) => {
        const listener = (event: string, data: unknown) => {
          void stream.writeSSE({ event, data: JSON.stringify(data) });
        };
        sseListeners.add(listener);
        await stream.writeSSE({ event: 'connected', data: JSON.stringify({ ts: Date.now() }) });
        await new Promise<void>((resolve) => {
          c.req.raw.signal.addEventListener('abort', () => {
            sseListeners.delete(listener);
            resolve();
          });
        });
      }),
    )

    // Agent Profiles
    .get('/api/agents', (c) => {
      const rows = db.select().from(schema.agentProfiles).all();
      return c.json({ agents: rows.map(serializeAgent) });
    })

    .post('/api/agents', rpcInput<{ json: AgentInput }>(), async (c) => {
      const body = await c.req.json();
      if (
        body.defaultHarness !== undefined &&
        body.defaultHarness !== 'default' &&
        !validHarness(body.defaultHarness) && !resolveConnection(String(body.defaultHarness))
      ) {
        return c.json({ error: 'Invalid defaultHarness' }, 400);
      }
      if (body.contextTier !== undefined && !validTier(body.contextTier)) {
        return c.json({ error: 'Invalid contextTier' }, 400);
      }
      if (
        body.contextTierOverride !== undefined &&
        body.contextTierOverride !== null &&
        !validTier(body.contextTierOverride)
      ) {
        return c.json({ error: 'Invalid contextTierOverride' }, 400);
      }
      let metaCapabilities: MetaCapability[] = [];
      if (body.metaCapabilities !== undefined) {
        const parsed = MetaCapabilitySchema.array().safeParse(body.metaCapabilities);
        if (!parsed.success) return c.json({ error: 'Invalid metaCapabilities' }, 400);
        metaCapabilities = parsed.data;
      }
      const now = new Date().toISOString();
      const id = `agent-${crypto.randomUUID().slice(0, 8)}`;
      const record = {
        id,
        name: String(body.name ?? 'New Agent'),
        hatColor: String(body.hatColor ?? '#d9622b'),
        hatGlyph: String(body.hatGlyph ?? 'search'),
        defaultHarness: String(body.defaultHarness ?? 'default'),
        defaultModel: String(body.defaultModel ?? 'default'),
        contextTier: String(body.contextTier ?? 'standard'),
        guardianReview: ['default', 'on', 'off'].includes(String(body.guardianReview ?? '')) ? String(body.guardianReview) : 'default',
        description: String(body.description ?? ''),
        instructions: String(body.instructions ?? ''),
        metaCapabilitiesJson: JSON.stringify(metaCapabilities),
        pinned: Boolean(body.pinned ?? false),
        createdAt: now,
        updatedAt: now,
      };
      db.insert(schema.agentProfiles).values(record).run();
      return c.json({ agent: serializeAgent(record) }, 201);
    })

    .patch('/api/agents/:id', rpcInput<{ json: AgentInput }>(), async (c) => {
      const id = c.req.param('id');
      const body = await c.req.json();
      if (
        body.defaultHarness !== undefined &&
        body.defaultHarness !== 'default' &&
        !validHarness(body.defaultHarness) && !resolveConnection(String(body.defaultHarness))
      ) {
        return c.json({ error: 'Invalid defaultHarness' }, 400);
      }
      if (body.contextTier !== undefined && !validTier(body.contextTier)) {
        return c.json({ error: 'Invalid contextTier' }, 400);
      }
      if (
        body.contextTierOverride !== undefined &&
        body.contextTierOverride !== null &&
        !validTier(body.contextTierOverride)
      ) {
        return c.json({ error: 'Invalid contextTierOverride' }, 400);
      }
      let metaCapabilitiesJson: string | undefined;
      if (body.metaCapabilities !== undefined) {
        const parsed = MetaCapabilitySchema.array().safeParse(body.metaCapabilities);
        if (!parsed.success) return c.json({ error: 'Invalid metaCapabilities' }, 400);
        metaCapabilitiesJson = JSON.stringify(parsed.data);
      }
      const existing = db.select().from(schema.agentProfiles).where(eq(schema.agentProfiles.id, id)).get();
      if (!existing) return c.json({ error: 'Agent profile not found' }, 404);
      const updated = {
        ...existing,
        ...(body.name !== undefined ? { name: String(body.name) } : {}),
        ...(body.hatColor !== undefined ? { hatColor: String(body.hatColor) } : {}),
        ...(body.hatGlyph !== undefined ? { hatGlyph: String(body.hatGlyph) } : {}),
        ...(body.defaultHarness !== undefined ? { defaultHarness: String(body.defaultHarness) } : {}),
        ...(body.defaultModel !== undefined ? { defaultModel: String(body.defaultModel) } : {}),
        ...(body.contextTier !== undefined ? { contextTier: String(body.contextTier) } : {}),
        ...(body.guardianReview !== undefined && ['default', 'on', 'off'].includes(String(body.guardianReview)) ? { guardianReview: String(body.guardianReview) } : {}),
        ...(body.description !== undefined ? { description: String(body.description) } : {}),
        ...(body.instructions !== undefined ? { instructions: String(body.instructions) } : {}),
        ...(metaCapabilitiesJson !== undefined ? { metaCapabilitiesJson } : {}),
        ...(body.pinned !== undefined ? { pinned: Boolean(body.pinned) } : {}),
        updatedAt: new Date().toISOString(),
      };
      db.update(schema.agentProfiles).set(updated).where(eq(schema.agentProfiles.id, id)).run();
      return c.json({ agent: serializeAgent(updated) });
    })

    .delete('/api/agents/:id', (c) => {
      const id = c.req.param('id');
      db.delete(schema.agentProfiles).where(eq(schema.agentProfiles.id, id)).run();
      return c.json({ deleted: true });
    })

    .post('/api/agents/import/openwebui', rpcInput<{ json: { models: unknown[]; replaceDefaults?: boolean } }>(), async (c) => {
      const body = await c.req.json();
      const rawModels = Array.isArray(body) ? body : Array.isArray(body?.models) ? body.models : [];
      if (!rawModels.length) return c.json({ error: 'No Open WebUI models provided' }, 400);

      if (body?.replaceDefaults) {
        for (const defaultId of ['agent-research', 'agent-smart-home', 'agent-kb']) {
          db.delete(schema.permissionRules).where(eq(schema.permissionRules.agentProfileId, defaultId)).run();
          db.delete(schema.agentProfiles).where(eq(schema.agentProfiles.id, defaultId)).run();
        }
      }

      const now = new Date().toISOString();
      const imported: Array<ReturnType<typeof serializeAgent>> = [];
      const skipped: string[] = [];

      // Skip `-local` duplicates when the base agent exists (handled by Erneste Context Tiers)
      const ids = new Set(
        rawModels
          .map((m: any) => (typeof m?.id === 'string' ? m.id.toLowerCase() : ''))
          .filter(Boolean),
      );

      for (const m of rawModels as any[]) {
        const rawId = typeof m?.id === 'string' ? m.id.trim() : '';
        const name = typeof m?.name === 'string' && m.name.trim() ? m.name.trim() : rawId;
        if (!name) continue;
        if (rawId.toLowerCase().endsWith('-local') && ids.has(rawId.toLowerCase().slice(0, -6))) {
          skipped.push(rawId);
          continue;
        }
        const id = `agent-${rawId ? rawId.toLowerCase().replace(/[^a-z0-9-]+/g, '-') : crypto.randomUUID().slice(0, 8)}`;
        const existing = db.select().from(schema.agentProfiles).where(eq(schema.agentProfiles.id, id)).get();
        if (existing) {
          skipped.push(rawId || name);
          continue;
        }
        const isOmni = rawId.toLowerCase() === 'omni' || name.toLowerCase() === 'omni';
        const metaCapabilities: MetaCapability[] = isOmni
          ? ['profiles.read', 'profiles.write', 'tools.read', 'tools.write', 'connectors.read', 'permissions.read', 'permissions.write']
          : [];
        const instructions = String(m?.params?.system ?? '');
        const record = {
          id,
          name,
          hatColor: isOmni ? '#805ad5' : '#d9622b',
          hatGlyph: isOmni ? 'sparkles' : 'search',
          defaultHarness: 'antigravity',
          defaultModel: String(m?.base_model_id || 'gemini-4-neon'),
          contextTier: 'standard',
          guardianReview: 'default',
          description: String(m?.meta?.description ?? ''),
          instructions,
          metaCapabilitiesJson: JSON.stringify(metaCapabilities),
          pinned: false,
          createdAt: now,
          updatedAt: now,
        };
        db.insert(schema.agentProfiles).values(record).run();

        const toolIds: string[] = Array.isArray(m?.meta?.toolIds) ? m.meta.toolIds : [];
        for (const toolId of toolIds) {
          const clean = String(toolId).replace(/^server:mcp:/, '');
          const pattern = clean.includes('exa') || clean.includes('firecrawl') ? 'web_search' : `${clean}.*`;
          db.insert(schema.permissionRules)
            .values({
              id: `rule-${crypto.randomUUID().slice(0, 8)}`,
              agentProfileId: id,
              toolPattern: pattern,
              action: 'allow',
              createdAt: now,
            })
            .run();
        }
        imported.push(serializeAgent(record));
      }

      return c.json({ imported, skipped }, 201);
    })

    .get('/api/agents/:id/permissions', (c) => {
      const id = c.req.param('id');
      const rules = db.select().from(schema.permissionRules).where(eq(schema.permissionRules.agentProfileId, id)).all();
      return c.json({ rules });
    })

    .post('/api/agents/:id/permissions', rpcInput<{ json: { toolPattern?: string; action?: 'allow' | 'ask' | 'deny' } }>(), async (c) => {
      const id = c.req.param('id');
      const body = await c.req.json();
      if (body.action !== undefined && !['allow', 'ask', 'deny'].includes(body.action)) {
        return c.json({ error: 'Invalid action' }, 400);
      }
      const rule = {
        id: `rule-${crypto.randomUUID().slice(0, 8)}`,
        agentProfileId: id,
        toolPattern: String(body.toolPattern ?? '*'),
        action: String(body.action ?? 'ask'),
        createdAt: new Date().toISOString(),
      };
      db.insert(schema.permissionRules).values(rule).run();
      return c.json({ rule }, 201);
    })

    .delete('/api/agents/:id/permissions/:ruleId', (c) => {
      const result = db.delete(schema.permissionRules).where(and(
        eq(schema.permissionRules.agentProfileId, c.req.param('id')),
        eq(schema.permissionRules.id, c.req.param('ruleId')),
      )).returning({ id: schema.permissionRules.id }).get();
      if (!result) return c.json({ error: 'Permission rule not found' }, 404);
      return c.json({ deleted: true });
    })

    // Per-Agent Tool Policies (#65)
    .get('/api/agents/:id/tool-policies', (c) => {
      const agentId = c.req.param('id');
      let policies = db
        .select()
        .from(schema.toolPolicies)
        .where(eq(schema.toolPolicies.agentProfileId, agentId))
        .all();

      // Auto-migrate legacy permission_rules into a Default Tool Policy if none exist yet
      if (policies.length === 0) {
        const legacyRules = db
          .select()
          .from(schema.permissionRules)
          .where(eq(schema.permissionRules.agentProfileId, agentId))
          .all();
        if (legacyRules.length > 0) {
          const now = new Date().toISOString();
          const policyId = `policy-${crypto.randomUUID().slice(0, 8)}`;
          const fallbackAction = legacyRules[0]?.action === 'ask' ? 'ask' : 'allow';
          db.insert(schema.toolPolicies)
            .values({
              id: policyId,
              agentProfileId: agentId,
              name: 'Default',
              icon: null,
              parentPolicyId: null,
              fallbackAction,
              isDefault: true,
              createdAt: now,
              updatedAt: now,
            })
            .run();
          for (const lr of legacyRules) {
            db.insert(schema.toolPolicyRules)
              .values({
                id: `tpr-${crypto.randomUUID().slice(0, 8)}`,
                policyId,
                toolPattern: lr.toolPattern,
                actionOverride: lr.action === fallbackAction ? null : lr.action,
              })
              .run();
          }
          policies = db
            .select()
            .from(schema.toolPolicies)
            .where(eq(schema.toolPolicies.agentProfileId, agentId))
            .all();
        }
      }

      const policyIds = policies.map((p) => p.id);
      const allRules =
        policyIds.length > 0
          ? db
              .select()
              .from(schema.toolPolicyRules)
              .where(inArray(schema.toolPolicyRules.policyId, policyIds))
              .all()
          : [];
      const rulesByPolicy = new Map<string, typeof allRules>();
      for (const r of allRules) {
        const list = rulesByPolicy.get(r.policyId) ?? [];
        list.push(r);
        rulesByPolicy.set(r.policyId, list);
      }

      return c.json({
        policies: policies.map((p) => ({
          ...p,
          rules: rulesByPolicy.get(p.id) ?? [],
        })),
      });
    })

    .post('/api/agents/:id/tool-policies', async (c) => {
      const agentId = c.req.param('id');
      const body = await c.req.json();
      const name = String(body.name ?? '').trim() || 'Untitled policy';
      const fallbackAction = ['allow', 'ask', 'deny'].includes(body.fallbackAction)
        ? (body.fallbackAction as 'allow' | 'ask' | 'deny')
        : 'allow';
      const now = new Date().toISOString();
      const policyId = `policy-${crypto.randomUUID().slice(0, 8)}`;
      const existing = db
        .select()
        .from(schema.toolPolicies)
        .where(eq(schema.toolPolicies.agentProfileId, agentId))
        .all();
      const isDefault = Boolean(body.isDefault) || existing.length === 0;
      if (isDefault && existing.length > 0) {
        db.update(schema.toolPolicies)
          .set({ isDefault: false, updatedAt: now })
          .where(eq(schema.toolPolicies.agentProfileId, agentId))
          .run();
      }
      const record = {
        id: policyId,
        agentProfileId: agentId,
        name,
        icon: body.icon ? String(body.icon) : null,
        parentPolicyId: body.parentPolicyId ? String(body.parentPolicyId) : null,
        fallbackAction,
        isDefault,
        createdAt: now,
        updatedAt: now,
      };
      db.insert(schema.toolPolicies).values(record).run();
      const inputRules = Array.isArray(body.rules) ? body.rules : [];
      const insertedRules = inputRules.map((r: { toolPattern: string; actionOverride?: string | null }) => {
        const row = {
          id: `tpr-${crypto.randomUUID().slice(0, 8)}`,
          policyId,
          toolPattern: String(r.toolPattern),
          actionOverride:
            r.actionOverride && ['allow', 'ask', 'deny'].includes(r.actionOverride)
              ? r.actionOverride
              : null,
        };
        db.insert(schema.toolPolicyRules).values(row).run();
        return row;
      });
      return c.json({ policy: { ...record, rules: insertedRules } }, 201);
    })

    .patch('/api/agents/:id/tool-policies/:policyId', async (c) => {
      const agentId = c.req.param('id');
      const policyId = c.req.param('policyId');
      const existing = db
        .select()
        .from(schema.toolPolicies)
        .where(
          and(
            eq(schema.toolPolicies.agentProfileId, agentId),
            eq(schema.toolPolicies.id, policyId),
          ),
        )
        .get();
      if (!existing) return c.json({ error: 'Tool policy not found' }, 404);

      const body = await c.req.json();
      const now = new Date().toISOString();
      if (body.isDefault === true) {
        db.update(schema.toolPolicies)
          .set({ isDefault: false, updatedAt: now })
          .where(eq(schema.toolPolicies.agentProfileId, agentId))
          .run();
      }
      const patch = {
        name: body.name !== undefined ? String(body.name).trim() || existing.name : existing.name,
        icon: body.icon !== undefined ? (body.icon ? String(body.icon) : null) : existing.icon,
        parentPolicyId:
          body.parentPolicyId !== undefined
            ? body.parentPolicyId
              ? String(body.parentPolicyId)
              : null
            : existing.parentPolicyId,
        fallbackAction:
          body.fallbackAction !== undefined && ['allow', 'ask', 'deny'].includes(body.fallbackAction)
            ? String(body.fallbackAction)
            : existing.fallbackAction,
        isDefault: body.isDefault !== undefined ? Boolean(body.isDefault) : existing.isDefault,
        updatedAt: now,
      };
      db.update(schema.toolPolicies)
        .set(patch)
        .where(eq(schema.toolPolicies.id, policyId))
        .run();

      if (Array.isArray(body.rules)) {
        db.delete(schema.toolPolicyRules)
          .where(eq(schema.toolPolicyRules.policyId, policyId))
          .run();
        for (const r of body.rules as Array<{ toolPattern: string; actionOverride?: string | null }>) {
          db.insert(schema.toolPolicyRules)
            .values({
              id: `tpr-${crypto.randomUUID().slice(0, 8)}`,
              policyId,
              toolPattern: String(r.toolPattern),
              actionOverride:
                r.actionOverride && ['allow', 'ask', 'deny'].includes(r.actionOverride)
                  ? r.actionOverride
                  : null,
            })
            .run();
        }
      }

      const rules = db
        .select()
        .from(schema.toolPolicyRules)
        .where(eq(schema.toolPolicyRules.policyId, policyId))
        .all();
      return c.json({ policy: { ...existing, ...patch, rules } });
    })

    .delete('/api/agents/:id/tool-policies/:policyId', (c) => {
      const agentId = c.req.param('id');
      const policyId = c.req.param('policyId');
      const deleted = db
        .delete(schema.toolPolicies)
        .where(
          and(
            eq(schema.toolPolicies.agentProfileId, agentId),
            eq(schema.toolPolicies.id, policyId),
          ),
        )
        .returning({ id: schema.toolPolicies.id })
        .get();
      if (!deleted) return c.json({ error: 'Tool policy not found' }, 404);
      db.delete(schema.toolPolicyRules)
        .where(eq(schema.toolPolicyRules.policyId, policyId))
        .run();
      return c.json({ deleted: true });
    })

    // Skills, Skill Sources & Assignments
    .get('/api/skill-sources', (c) => {
      return c.json(runtime.skillsService.listSources());
    })

    .post(
      '/api/skill-sources',
      rpcInput<{ json: { name: string; repoUrl: string; branch?: string | null; token?: string | null; allowInsecureCerts?: boolean } }>(),
      async (c) => {
        const body = await c.req.json();
        const name = String(body.name ?? '').trim();
        const repoUrl = String(body.repoUrl ?? '').trim();
        if (!name || !repoUrl) {
          return c.json({ error: 'name and repoUrl are required' }, 400);
        }
        try {
          const result = await runtime.skillsService.createGitSource({
            name,
            repoUrl,
            branch: body.branch !== undefined && body.branch !== null ? String(body.branch) : null,
            token: body.token !== undefined && body.token !== null ? String(body.token) : null,
            allowInsecureCerts: Boolean(body.allowInsecureCerts),
          });
          return c.json(result, 201);
        } catch (err) {
          return c.json({ error: err instanceof Error ? err.message : 'Failed to create skill source' }, 400);
        }
      },
    )

    .delete('/api/skill-sources/:id', (c) => {
      runtime.skillsService.deleteSource(c.req.param('id'));
      return c.json({ ok: true });
    })

    .post('/api/skill-sources/:id/check-updates', async (c) => {
      try {
        const result = await runtime.skillsService.checkSourceUpdates(c.req.param('id'));
        return c.json(result);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to check updates';
        const status = message.includes('not found') ? 404 : 400;
        return c.json({ error: message }, status);
      }
    })

    .post('/api/skill-sources/:id/apply-update', async (c) => {
      try {
        const result = await runtime.skillsService.applySourceUpdate(c.req.param('id'));
        return c.json(result);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to apply update';
        const status = message.includes('not found') ? 404 : 400;
        return c.json({ error: message }, status);
      }
    })

    .get('/api/skills', (c) => {
      return c.json(runtime.skillsService.listSkills());
    })

    .post(
      '/api/skills/manual',
      rpcInput<{
        json: {
          name?: string;
          slug?: string;
          description?: string;
          content: string;
          minContextTier?: ContextTier;
        };
      }>(),
      async (c) => {
        const body = await c.req.json();
        const content = String(body.content ?? '');
        if (!content.trim()) {
          return c.json({ error: 'content is required' }, 400);
        }
        if (body.minContextTier !== undefined && !validTier(body.minContextTier)) {
          return c.json({ error: 'Invalid minContextTier' }, 400);
        }
        const skill = runtime.skillsService.importManualSkill({
          name: body.name !== undefined ? String(body.name) : undefined,
          slug: body.slug !== undefined ? String(body.slug) : undefined,
          description: body.description !== undefined ? String(body.description) : undefined,
          content,
          minContextTier: body.minContextTier as ContextTier | undefined,
        });
        return c.json(skill, 201);
      },
    )

    .delete('/api/skills/:id', (c) => {
      try {
        runtime.skillsService.deleteSkill(c.req.param('id'));
        return c.json({ ok: true });
      } catch (err) {
        return c.json({ error: err instanceof Error ? err.message : 'Cannot delete skill' }, 400);
      }
    })

    .get('/api/agents/:id/skills', (c) => {
      return c.json(runtime.skillsService.getAssignedSkills('agent', c.req.param('id')));
    })

    .put('/api/agents/:id/skills', rpcInput<{ json: { skillIds: string[] } }>(), async (c) => {
      const body = await c.req.json();
      if (!Array.isArray(body.skillIds)) {
        return c.json({ error: 'skillIds must be an array' }, 400);
      }
      const skillIds = body.skillIds.map((id: unknown) => String(id)).filter(Boolean);
      return c.json(runtime.skillsService.setAssignedSkills('agent', c.req.param('id'), skillIds));
    })

    .get('/api/bots/:id/skills', (c) => {
      return c.json(runtime.skillsService.getAssignedSkills('bot', c.req.param('id')));
    })

    .put('/api/bots/:id/skills', rpcInput<{ json: { skillIds: string[] } }>(), async (c) => {
      const body = await c.req.json();
      if (!Array.isArray(body.skillIds)) {
        return c.json({ error: 'skillIds must be an array' }, 400);
      }
      const skillIds = body.skillIds.map((id: unknown) => String(id)).filter(Boolean);
      return c.json(runtime.skillsService.setAssignedSkills('bot', c.req.param('id'), skillIds));
    })

    // Sessions & Handoff
    .get('/api/sessions', (c) => {
      const parseMultiParam = (key: string): string[] => {
        const raw = c.req.queries(key) ?? [];
        return raw
          .flatMap((v) => v.split(','))
          .map((v) => v.trim())
          .filter(Boolean);
      };
      const projectIds = parseMultiParam('projectId');
      const agentProfileIds = parseMultiParam('agentProfileId');
      const statuses = parseMultiParam('status');
      const labelIds = parseMultiParam('labelId');
      const keyword = (c.req.query('q') ?? c.req.query('keyword') ?? '').trim().toLowerCase();
      const sortOrder = (c.req.query('sort') ?? 'updated_desc').trim();
      const sessionLabelsBySessionId = new Map<string, Set<string>>();
      if (labelIds.length > 0) {
        const labelRows = db
          .select({
            entityId: schema.sidebarLabelAssignments.entityId,
            labelId: schema.sidebarLabelAssignments.labelId,
          })
          .from(schema.sidebarLabelAssignments)
          .where(eq(schema.sidebarLabelAssignments.entityType, 'session'))
          .all();
        for (const row of labelRows) {
          let set = sessionLabelsBySessionId.get(row.entityId);
          if (!set) {
            set = new Set();
            sessionLabelsBySessionId.set(row.entityId, set);
          }
          set.add(row.labelId);
        }
      }

      const botMainSessionIds = new Set(
        db.select({ id: schema.bots.mainSessionId }).from(schema.bots).all().map((b) => b.id),
      );
      const botSubagentSessionIds = new Set(
        db
          .select({ id: schema.botSubagentThreads.sessionId })
          .from(schema.botSubagentThreads)
          .all()
          .map((s) => s.id),
      );
      const allSessions = db
        .select()
        .from(schema.chatSessions)
        .orderBy(desc(schema.chatSessions.updatedAt))
        .all()
        .filter((s) => !botMainSessionIds.has(s.id) && !botSubagentSessionIds.has(s.id));
      const pendingApprovals = db
        .select({ sessionId: schema.approvalRequests.sessionId })
        .from(schema.approvalRequests)
        .where(eq(schema.approvalRequests.status, 'pending'))
        .all();
      const waitingApprovalIds = new Set(pendingApprovals.map((a) => a.sessionId));

      const latestMessages = db
        .select({
          sessionId: schema.messages.sessionId,
          role: schema.messages.role,
          content: schema.messages.content,
        })
        .from(schema.messages)
        .orderBy(desc(schema.messages.createdAt))
        .all();
      const lastMessagePreviewBySession = new Map<string, string>();
      for (const msg of latestMessages) {
        if (msg.role === 'system' || lastMessagePreviewBySession.has(msg.sessionId)) continue;
        const normalized = msg.content.replace(/\s+/g, ' ').trim();
        if (!normalized) continue;
        lastMessagePreviewBySession.set(
          msg.sessionId,
          normalized.length > 180 ? `${normalized.slice(0, 177)}...` : normalized,
        );
      }

      const computeStatus = (s: typeof schema.chatSessions.$inferSelect): SessionStatus => {
        if (s.archived) return 'archived';
        if (waitingApprovalIds.has(s.id)) return 'waiting_approval';
        if (runtime.harnessSessions.has(s.id)) return 'active';
        return 'idle';
      };

      const sessions = allSessions
        .map((s) => ({
          ...s,
          projectId: s.projectId ?? null,
          summary: s.summary ?? null,
          archived: Boolean(s.archived),
          status: computeStatus(s),
          lastMessagePreview: lastMessagePreviewBySession.get(s.id) ?? null,
        }))
        .filter((s) => {
          if (projectIds.length > 0) {
            const matchStandalone = projectIds.includes('standalone') && s.projectId === null;
            const matchProject = s.projectId !== null && projectIds.includes(s.projectId);
            if (!matchStandalone && !matchProject) return false;
          }
          if (agentProfileIds.length > 0 && !agentProfileIds.includes(s.agentProfileId)) {
            return false;
          }
          if (statuses.length > 0 && !statuses.includes(s.status)) {
            return false;
          }
          if (labelIds.length > 0) {
            const assigned = sessionLabelsBySessionId.get(s.id);
            if (!assigned || !labelIds.some((id) => assigned.has(id))) return false;
          }
          if (keyword && !(s.title ?? '').toLowerCase().includes(keyword)) {
            return false;
          }
          return true;
        })
        .sort((a, b) => {
          if (sortOrder === 'title_asc') return (a.title ?? '').localeCompare(b.title ?? '');
          if (sortOrder === 'created_desc') return (b.createdAt ?? '').localeCompare(a.createdAt ?? '');
          if (sortOrder === 'created_asc') return (a.createdAt ?? '').localeCompare(b.createdAt ?? '');
          return (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '');
        });

      return c.json({ sessions });
    })

    .post('/api/sessions', rpcInput<{ json: SessionInput & { agentProfileId?: string } }>(), async (c) => {
      const body = await c.req.json();
      if (body.harness !== undefined && !validHarness(body.harness) && !resolveConnection(String(body.harness))) {
        return c.json({ error: 'Invalid harness' }, 400);
      }
      if (body.contextTier !== undefined && !validTier(body.contextTier)) {
        return c.json({ error: 'Invalid contextTier' }, 400);
      }
      if (
        body.contextTierOverride !== undefined &&
        body.contextTierOverride !== null &&
        !validTier(body.contextTierOverride)
      ) {
        return c.json({ error: 'Invalid contextTierOverride' }, 400);
      }
      const agentProfileId = String(body.agentProfileId ?? 'agent-research');
      const rawProfile = db.select().from(schema.agentProfiles).where(eq(schema.agentProfiles.id, agentProfileId)).get();
      if (!rawProfile) return c.json({ error: 'Agent profile not found' }, 404);
      const projectId =
        typeof body.projectId === 'string' && body.projectId.trim()
          ? body.projectId.trim()
          : null;
      let profile = rawProfile;
      if (projectId) {
        const proj = db.select({ id: schema.projects.id }).from(schema.projects).where(eq(schema.projects.id, projectId)).get();
        if (!proj) return c.json({ error: 'Project not found' }, 404);
        const override = db
          .select()
          .from(schema.projectAgentOverrides)
          .where(
            and(
              eq(schema.projectAgentOverrides.projectId, projectId),
              eq(schema.projectAgentOverrides.agentProfileId, agentProfileId),
            ),
          )
          .get();
        const resolved = resolveProjectAgent(rawProfile, override);
        if (!resolved) return c.json({ error: 'Agent profile is removed from this project' }, 403);
        profile = resolved;
      }
      const now = new Date().toISOString();
      const resolvedHarness =
        body.harness ??
        (profile.defaultHarness === 'default'
          ? (addedHarnesses()[0] ?? 'antigravity')
          : profile.defaultHarness);
      const resolvedModel =
        body.model !== undefined
          ? String(body.model)
          : profile.defaultModel === 'default'
            ? ''
            : profile.defaultModel;
      const explicitOverride: ContextTier | null =
        body.contextTierOverride !== undefined
          ? (body.contextTierOverride as ContextTier | null)
          : body.contextTier !== undefined
            ? (body.contextTier as ContextTier)
            : null;
      const resolvedTier = resolveSessionContextTier(
        resolvedHarness,
        resolvedModel,
        explicitOverride,
      );
      const session = {
        id: `session-${crypto.randomUUID().slice(0, 8)}`,
        agentProfileId,
        projectId,
        archived: false,
        title: String(body.title ?? 'New Session'),
        harness: resolvedHarness,
        model: resolvedModel,
        thinkingLevel: String(body.thinkingLevel ?? 'Low'),
        contextTier: resolvedTier.tier,
        contextTierOverride: explicitOverride,
        guardianReview:
          body.guardianReview !== undefined
            ? Boolean(body.guardianReview)
            : profile.guardianReview === 'off'
              ? false
              : true,
        routerId: body.routerId ? String(body.routerId) : null,
        presetId: body.presetId ? String(body.presetId) : null,
        routedToAgentId: null,
        createdAt: now,
        updatedAt: now,
      };
      db.insert(schema.chatSessions).values(session).run();
      runtime.resolveSessionWorkspaceDir(session);
      return c.json({ session }, 201);
    })

    .get('/api/sessions/:id', (c) => {
      const id = c.req.param('id');
      const session = db.select().from(schema.chatSessions).where(eq(schema.chatSessions.id, id)).get();
      if (!session) return c.json({ error: 'Session not found' }, 404);
      const sessionMessages = db.select().from(schema.messages).where(eq(schema.messages.sessionId, id)).all();
      const approvals = db.select().from(schema.approvalRequests).where(eq(schema.approvalRequests.sessionId, id)).all();
      const editedFilesByMessage = runtime.workspaceFileService.getEditedFilesByMessage(id);
      return c.json({ session, messages: sessionMessages, approvals, editedFilesByMessage });
    })

    .get('/api/sessions/:id/file-history', (c) => {
      const id = c.req.param('id');
      const relPath = c.req.query('path') ?? '';
      if (!relPath.trim()) {
        return c.json({ error: 'path query parameter is required' }, 400);
      }
      const session = db.select().from(schema.chatSessions).where(eq(schema.chatSessions.id, id)).get();
      if (!session) return c.json({ error: 'Session not found' }, 404);
      try {
        const history = runtime.workspaceFileService.getFileHistory(id, relPath);
        return c.json(history);
      } catch (err) {
        return c.json({ error: err instanceof Error ? err.message : 'Failed to load file history' }, 400);
      }
    })

    .patch('/api/sessions/:id', rpcInput<{ json: SessionInput }>(), async (c) => {
      const id = c.req.param('id');
      const body = await c.req.json();
      if (body.harness !== undefined && !validHarness(body.harness) && !resolveConnection(String(body.harness))) {
        return c.json({ error: 'Invalid harness' }, 400);
      }
      if (body.contextTier !== undefined && !validTier(body.contextTier)) {
        return c.json({ error: 'Invalid contextTier' }, 400);
      }
      if (
        body.contextTierOverride !== undefined &&
        body.contextTierOverride !== null &&
        !validTier(body.contextTierOverride)
      ) {
        return c.json({ error: 'Invalid contextTierOverride' }, 400);
      }
      const existing = db.select().from(schema.chatSessions).where(eq(schema.chatSessions.id, id)).get();
      if (!existing) return c.json({ error: 'Session not found' }, 404);

      const nextHarness = body.harness !== undefined ? String(body.harness) : existing.harness;
      const nextModel = body.model !== undefined ? String(body.model) : existing.model;
      const nextOverride: ContextTier | null =
        body.contextTierOverride !== undefined
          ? (body.contextTierOverride as ContextTier | null)
          : body.contextTier !== undefined
            ? (body.contextTier as ContextTier)
            : (validTier(existing.contextTierOverride) ? existing.contextTierOverride : null);
      const nextTier = resolveSessionContextTier(nextHarness, nextModel, nextOverride).tier;
      const prevTier = (validTier(existing.contextTier) ? existing.contextTier : 'standard') as ContextTier;
      const tierDropped = isContextTierDrop(prevTier, nextTier);
      const harnessChanged = nextHarness !== existing.harness;

      let handoffSummary: string | null = null;
      let compactedSummary = existing.compactedSummary ?? null;
      let compactedAtMessageId = existing.compactedAtMessageId ?? null;
      if (harnessChanged || tierDropped) {
        const history = db.select().from(schema.messages).where(eq(schema.messages.sessionId, id)).all();
        if (harnessChanged) {
          handoffSummary = compactSessionForHandoff(
            history.map((m) => ({ role: m.role as 'user' | 'assistant' | 'system', content: m.content })),
            nextTier,
          );
          const handoffMsg = {
            id: `msg-${crypto.randomUUID().slice(0, 8)}`,
            sessionId: id,
            role: 'system',
            content: `Handoff from ${existing.harness} -> ${nextHarness} (${nextTier} tier)\n${handoffSummary}`,
            createdAt: new Date().toISOString(),
          };
          db.insert(schema.messages).values(handoffMsg).run();
          broadcast('handoff', { sessionId: id, from: existing.harness, to: nextHarness, tier: nextTier });
        } else if (tierDropped && history.length > 0) {
          handoffSummary = compactSessionForHandoff(
            history.map((m) => ({ role: m.role as 'user' | 'assistant' | 'system', content: m.content })),
            nextTier,
          );
          compactedSummary = handoffSummary;
          compactedAtMessageId = history[history.length - 1]?.id ?? null;
          runtime.harnessSessions.delete(id);
        }
      }

      const updated = {
        ...existing,
        ...(body.title !== undefined ? { title: String(body.title) } : {}),
        harness: nextHarness,
        model: nextModel,
        ...(body.thinkingLevel !== undefined ? { thinkingLevel: String(body.thinkingLevel) } : {}),
        contextTier: nextTier,
        contextTierOverride: nextOverride,
        compactedSummary,
        compactedAtMessageId,
        ...(body.guardianReview !== undefined ? { guardianReview: Boolean(body.guardianReview) } : {}),
        ...(body.routerId !== undefined ? { routerId: body.routerId ? String(body.routerId) : null } : {}),
        ...(body.presetId !== undefined ? { presetId: body.presetId ? String(body.presetId) : null } : {}),
        ...(body.archived !== undefined ? { archived: Boolean(body.archived) } : {}),
        updatedAt: new Date().toISOString(),
      };
      db.update(schema.chatSessions).set(updated).where(eq(schema.chatSessions.id, id)).run();

      return c.json({ session: updated, handoffSummary });
    })

    .delete('/api/sessions/:id', (c) => {
      const id = c.req.param('id');
      db.delete(schema.messages).where(eq(schema.messages.sessionId, id)).run();
      db.delete(schema.chatSessions).where(eq(schema.chatSessions.id, id)).run();
      return c.json({ deleted: true });
    })

    .post('/api/sessions/:id/fork', rpcInput<{ json: { upToMessageId?: string } }>(), async (c) => {
      const id = c.req.param('id');
      const body = await c.req.json().catch(() => ({}));
      const source = db.select().from(schema.chatSessions).where(eq(schema.chatSessions.id, id)).get();
      if (!source) return c.json({ error: 'Session not found' }, 404);
      const allMsgs = db.select().from(schema.messages).where(eq(schema.messages.sessionId, id)).all();
      let slice = allMsgs;
      if (body?.upToMessageId) {
        const idx = allMsgs.findIndex((m) => m.id === body.upToMessageId);
        if (idx >= 0) slice = allMsgs.slice(0, idx + 1);
      }
      const now = new Date().toISOString();
      const newSessionId = `session-${crypto.randomUUID().slice(0, 8)}`;
      const forkedSession = {
        ...source,
        id: newSessionId,
        title: `${source.title} (Fork)`,
        createdAt: now,
        updatedAt: now,
      };
      db.insert(schema.chatSessions).values(forkedSession).run();
      const copied = slice.map((m) => ({
        ...m,
        id: `msg-${crypto.randomUUID().slice(0, 8)}`,
        sessionId: newSessionId,
      }));
      if (copied.length > 0) db.insert(schema.messages).values(copied).run();
      return c.json({ session: forkedSession, messages: copied }, 201);
    })

    .post('/api/sessions/:id/regenerate', rpcInput<{ json: { messageId?: string } }>(), async (c) => {
      const id = c.req.param('id');
      const body = await c.req.json().catch(() => ({}));
      const sess = db.select().from(schema.chatSessions).where(eq(schema.chatSessions.id, id)).get();
      if (!sess) return c.json({ error: 'Session not found' }, 404);
      const allMsgs = db.select().from(schema.messages).where(eq(schema.messages.sessionId, id)).all();
      let targetIdx = -1;
      if (body?.messageId) {
        targetIdx = allMsgs.findIndex((m) => m.id === body.messageId && m.role === 'assistant');
      } else {
        for (let i = allMsgs.length - 1; i >= 0; i--) {
          if (allMsgs[i]?.role === 'assistant') {
            targetIdx = i;
            break;
          }
        }
      }
      if (targetIdx < 0) return c.json({ error: 'Assistant message not found' }, 404);
      let userIdx = -1;
      for (let i = targetIdx - 1; i >= 0; i--) {
        if (allMsgs[i]?.role === 'user') {
          userIdx = i;
          break;
        }
      }
      if (userIdx < 0) return c.json({ error: 'No preceding user message to regenerate from' }, 400);
      const prompt = allMsgs[userIdx]!.content;
      const idsToDelete = allMsgs.slice(userIdx).map((m) => m.id);
      if (idsToDelete.length > 0) {
        db.delete(schema.messages).where(inArray(schema.messages.id, idsToDelete)).run();
      }
      runtime.harnessSessions.delete(id);
      return c.json({ prompt, deletedCount: idsToDelete.length });
    })

    .get('/api/sessions/:id/export.md', (c) => {
      const id = c.req.param('id');
      const sess = db.select().from(schema.chatSessions).where(eq(schema.chatSessions.id, id)).get();
      if (!sess) return c.text('Session not found', 404);
      const agent = db.select().from(schema.agentProfiles).where(eq(schema.agentProfiles.id, sess.agentProfileId)).get();
      const msgs = db.select().from(schema.messages).where(eq(schema.messages.sessionId, id)).all();
      const lines = [
        `# ${sess.title}`,
        '',
        `- **Agent**: ${agent?.name ?? sess.agentProfileId}`,
        `- **Harness / Model**: ${sess.harness} · ${sess.model} (${sess.contextTier})`,
        `- **Exported**: ${new Date().toISOString()}`,
        '',
        '---',
        '',
      ];
      for (const m of msgs) {
        lines.push(`## ${m.role === 'user' ? 'User' : 'Assistant'}`, '');
        if (m.toolCallsJson) {
          try {
            const parsed: unknown = JSON.parse(m.toolCallsJson);
            const entries = Array.isArray(parsed) ? parsed : [parsed];
            const toolEntries = entries.filter(
              (entry): entry is Record<string, unknown> =>
                Boolean(entry && typeof entry === 'object' && (entry as Record<string, unknown>).kind !== 'thought'),
            );
            for (const tool of toolEntries) {
              const label = String(tool.title ?? tool.name ?? tool.toolName ?? tool.toolCallId ?? 'Tool call');
              const status = tool.status ? ` (${String(tool.status)})` : '';
              lines.push(`### Tool Call: \`${label}\`${status}`, '');
              const input = tool.rawInput ?? tool.input ?? tool.args;
              if (input !== undefined && input !== null && (typeof input !== 'object' || Object.keys(input as object).length > 0)) {
                lines.push('**Input:**', '```json', typeof input === 'string' ? input : JSON.stringify(input, null, 2), '```', '');
              }
              const output = tool.rawOutput ?? tool.output ?? tool.content;
              if (output !== undefined && output !== null) {
                lines.push('**Output:**', '```json', typeof output === 'string' ? output : JSON.stringify(output, null, 2), '```', '');
              }
            }
          } catch {
            // Ignore malformed toolCallsJson
          }
        }
        if (m.content) lines.push(m.content, '');
      }
      return c.text(lines.join('\n'), 200, {
        'Content-Type': 'text/markdown; charset=utf-8',
      });
    })

    .post('/api/sessions/:id/attachments', async (c) => {
      const id = c.req.param('id');
      const sess = db.select().from(schema.chatSessions).where(eq(schema.chatSessions.id, id)).get();
      if (!sess) return c.json({ error: 'Session not found' }, 404);
      const contentType = c.req.header('content-type') ?? '';
      let fileName = 'upload.bin';
      let mimeType = 'application/octet-stream';
      let data: Uint8Array;
      if (contentType.includes('multipart/form-data')) {
        const form = await c.req.formData();
        const file = form.get('file');
        if (!(file instanceof File)) return c.json({ error: 'Missing file' }, 400);
        fileName = file.name || fileName;
        mimeType = file.type || mimeType;
        data = new Uint8Array(await file.arrayBuffer());
      } else {
        const body = await c.req.json();
        fileName = String(body.name ?? fileName);
        mimeType = String(body.mimeType ?? mimeType);
        data = Buffer.from(String(body.contentBase64 ?? ''), 'base64');
      }
      const safeName = `${Date.now()}-${path.basename(fileName).replace(/[^a-zA-Z0-9._-]+/g, '_')}`;
      const workspaceDir = runtime.resolveSessionWorkspaceDir(sess);
      const uploadDir = path.join(workspaceDir, 'uploads');
      await mkdir(uploadDir, { recursive: true });
      const filePath = path.join(uploadDir, safeName);
      await writeFile(filePath, data);
      const relativePath = `uploads/${safeName}`;
      return c.json(
        {
          attachment: {
            id: `att-${crypto.randomUUID().slice(0, 8)}`,
            name: fileName,
            mimeType,
            size: data.byteLength,
            path: filePath,
            relativePath,
          },
        },
        201,
      );
    })

    .post('/api/sessions/:id/compact', (c) => {
      const id = c.req.param('id');
      const session = db.select().from(schema.chatSessions).where(eq(schema.chatSessions.id, id)).get();
      if (!session) return c.json({ error: 'Session not found' }, 404);

      const history = db.select().from(schema.messages).where(eq(schema.messages.sessionId, id)).all();
      const priorCheckpointIdx = session.compactedAtMessageId
        ? history.findIndex((m) => m.id === session.compactedAtMessageId)
        : -1;
      const messagesToCompact = (
        priorCheckpointIdx >= 0 ? history.slice(priorCheckpointIdx + 1) : history
      )
        .filter((m) => m.role === 'user' || m.role === 'assistant')
        .map((m) => ({ role: m.role as 'user' | 'assistant' | 'system', content: m.content }));
      if (session.compactedSummary) {
        messagesToCompact.unshift({ role: 'system', content: session.compactedSummary });
      }
      const compactedSummary = compactSessionForHandoff(
        messagesToCompact,
        session.contextTier as ContextTier,
      );

      // Reset any active harness session so the next turn starts with a fresh working context
      // while leaving all persisted messages in the database completely intact.
      runtime.harnessSessions.delete(id);

      const now = new Date().toISOString();
      const markerMessage = {
        id: `msg-${crypto.randomUUID().slice(0, 8)}`,
        sessionId: id,
        role: 'system',
        content: 'Working context compacted (visible transcript preserved).',
        createdAt: now,
      };
      db.insert(schema.messages).values(markerMessage).run();
      db.update(schema.chatSessions)
        .set({
          compactedSummary,
          compactedAtMessageId: markerMessage.id,
          updatedAt: now,
        })
        .where(eq(schema.chatSessions.id, id))
        .run();
      broadcast('session:compacted', { sessionId: id, markerMessage });

      return c.json({
        ok: true,
        supported: true,
        message: 'Working context compacted.',
        markerMessage,
      });
    })

    .post('/api/sessions/:id/messages', rpcInput<{ json: { content: string; invokedSkillIds?: string[] } }>(), async (c) => {
      const id = c.req.param('id');
      const session = db.select().from(schema.chatSessions).where(eq(schema.chatSessions.id, id)).get();
      if (!session) return c.json({ error: 'Session not found' }, 404);
      if (session.archived) return c.json({ error: 'Cannot send messages to an archived session' }, 403);
      const body = await c.req.json();
      const content = String(body.content ?? '').trim();
      if (!content) return c.json({ error: 'content is required' }, 400);

      const invokedSkillIds: string[] = Array.isArray(body.invokedSkillIds)
        ? body.invokedSkillIds.map((x: unknown) => String(x)).filter(Boolean)
        : [];
      let invokedSkills: ReturnType<typeof runtime.skillsService.getAssignedSkills> = [];
      if (invokedSkillIds.length > 0) {
        const assignedForAgent = runtime.skillsService.getAssignedSkills('agent', session.agentProfileId);
        const assignedById = new Map(assignedForAgent.map((s) => [s.id, s]));
        for (const skillId of invokedSkillIds) {
          if (!assignedById.has(skillId)) {
            return c.json({ error: 'One or more invoked skills are not assigned to this agent' }, 403);
          }
        }
        invokedSkills = invokedSkillIds.map((skillId) => assignedById.get(skillId)!);
      }

      const now = new Date().toISOString();
      const userMsg = {
        id: `msg-${crypto.randomUUID().slice(0, 8)}`,
        sessionId: id,
        role: 'user',
        content,
        createdAt: now,
      };
      const shouldAutoTitle = !session.title || session.title.trim() === '' || session.title === 'New Session';
      const autoTitle = shouldAutoTitle
        ? (() => {
            const clean = content.replace(/\s+/g, ' ').trim();
            if (clean.length <= 48) return clean || 'New Session';
            const cut = clean.slice(0, 48);
            const lastSpace = cut.lastIndexOf(' ');
            return `${(lastSpace > 20 ? cut.slice(0, lastSpace) : cut).trim()}…`;
          })()
        : session.title;
      db.transaction((tx) => {
        tx.insert(schema.messages).values(userMsg).run();
        tx.update(schema.chatSessions)
          .set(shouldAutoTitle ? { title: autoTitle, updatedAt: now } : { updatedAt: now })
          .where(eq(schema.chatSessions.id, id))
          .run();
      });

      const rawProfile = db.select().from(schema.agentProfiles).where(eq(schema.agentProfiles.id, session.agentProfileId)).get();
      let profile = rawProfile;
      if (rawProfile && session.projectId) {
        const override = db
          .select()
          .from(schema.projectAgentOverrides)
          .where(
            and(
              eq(schema.projectAgentOverrides.projectId, session.projectId),
              eq(schema.projectAgentOverrides.agentProfileId, session.agentProfileId),
            ),
          )
          .get();
        const resolved = resolveProjectAgent(rawProfile, override);
        if (!resolved) return c.json({ error: 'Agent profile is removed from this project' }, 403);
        profile = resolved;
      }
      const history = db.select().from(schema.messages).where(eq(schema.messages.sessionId, id)).all();
      const lastAssistant = history.findLastIndex(m => m.role === 'assistant');
      const handoff = history.slice(lastAssistant + 1).find(m => m.role === 'system' && m.content.startsWith('Handoff from '));
      const identity = {
        agentId: session.agentProfileId,
        root: runtime.agentWorkspaceRoot,
        tier: session.contextTier as ContextTier,
        instructions: profile?.instructions ?? '',
      };
      return streamSSE(c, async (stream) => {
        let replyText = '';
        let emittedTitle = false;
        let currentSession = session;
        let currentProfile = profile;
        let currentAdapterHarness: string = currentSession.harness;
        let activeToolCallsRef: Map<string, Record<string, unknown>> | null = null;
        let activePendingMsgIdRef: string | null = null;
        const turnState = {
          cancelled: false,
          cancel: async () => {},
        };
        runtime.activeTurns.set(id, turnState);
        stream.onAbort(() => {
          if (!turnState.cancelled) {
            turnState.cancelled = true;
            void turnState.cancel().catch(() => {});
          }
        });
        try {
          // Turn-1 Router execution (locks session to routed agent for follow-up turns)
          if (currentSession.routerId && !currentSession.routedToAgentId) {
            const routerRow = db
              .select()
              .from(schema.routers)
              .where(eq(schema.routers.id, currentSession.routerId))
              .get();
            if (routerRow && routerRow.enabled) {
              const allProviders = loadConfiguredProviders(db);
              const presetRow = currentSession.presetId
                ? db
                    .select()
                    .from(schema.routerPresets)
                    .where(
                      and(
                        eq(schema.routerPresets.id, currentSession.presetId),
                        eq(schema.routerPresets.routerId, routerRow.id),
                      ),
                    )
                    .get()
                : db
                    .select()
                    .from(schema.routerPresets)
                    .where(
                      and(
                        eq(schema.routerPresets.routerId, routerRow.id),
                        eq(schema.routerPresets.isDefault, true),
                      ),
                    )
                    .get();
              const activePreset = presetRow ? serializeRouterPreset(presetRow) : null;
              const resolvedRouter = resolveEffectiveRouterModel({
                router: routerRow,
                preset: activePreset,
                providers: allProviders,
              });

              await stream.writeSSE({
                event: 'routing_started',
                data: JSON.stringify({
                  routerId: routerRow.id,
                  routerName: routerRow.name,
                  presetId: activePreset?.id ?? null,
                  presetName: activePreset?.name ?? null,
                }),
              });
              const allAgents = db.select().from(schema.agentProfiles).all();
              let whitelist: string[] = [];
              let blacklist: string[] = [];
              try { whitelist = JSON.parse(routerRow.whitelistAgentIdsJson || '[]'); } catch {}
              try { blacklist = JSON.parse(routerRow.blacklistAgentIdsJson || '[]'); } catch {}
              const candidates = filterEligibleAgents(
                allAgents.map((a) => ({ id: a.id, name: a.name, description: a.description })),
                Array.isArray(whitelist) ? whitelist : [],
                Array.isArray(blacklist) ? blacklist : [],
              );
              let chosenId: string | null = null;
              let usedFallback = false;
              if (candidates.length > 0) {
                try {
                  if (resolvedRouter.engineType === 'jev' && resolvedRouter.providerId) {
                    const dp = db
                      .select()
                      .from(schema.directApiProviders)
                      .where(eq(schema.directApiProviders.id, resolvedRouter.providerId))
                      .get();
                    if (dp && dp.enabled) {
                      const jevRes = await runJevChoice({
                        baseUrl: dp.baseUrl,
                        model: resolvedRouter.model || dp.modelId || 'jev-latest',
                        apiKey: dp.apiKeyEnc ? decryptSecret(dp.apiKeyEnc, getOAuthSecretKey()) : undefined,
                        allowInsecureTls: dp.allowInsecureTls,
                        state: content,
                        instructions:
                          routerRow.instructions ||
                          'Select the best agent to handle this user request.',
                        options: candidates.map((a) => a.id),
                      });
                      chosenId = parseRoutedAgentId(jevRes.selected, candidates);
                    }
                  } else if (resolvedRouter.engineType === 'direct-openai' && resolvedRouter.providerId) {
                    const dp = db
                      .select()
                      .from(schema.directApiProviders)
                      .where(eq(schema.directApiProviders.id, resolvedRouter.providerId))
                      .get();
                    if (dp && dp.enabled) {
                      const rawOut = await runOpenAiChatCompletion({
                        baseUrl: dp.baseUrl,
                        model: resolvedRouter.model,
                        apiKey: dp.apiKeyEnc ? decryptSecret(dp.apiKeyEnc, getOAuthSecretKey()) : undefined,
                        allowInsecureTls: dp.allowInsecureTls,
                        prompt: buildRouterPrompt(content, candidates, routerRow.instructions),
                      });
                      chosenId = parseRoutedAgentId(rawOut, candidates);
                    }
                  } else {
                    const routerAdapter = runtime.adapters.get(resolvedRouter.harness as Harness);
                    if (routerAdapter) {
                      const rWorkspace = runtime.getAgentWorkspaceDir(currentSession.agentProfileId);
                      const rSessId = await routerAdapter.startSession(rWorkspace, []);
                      turnState.cancel = () => routerAdapter.cancel(rSessId).catch(() => {});
                      if (resolvedRouter.model) await routerAdapter.setModel?.(rSessId, resolvedRouter.model);
                      let out = '';
                      for await (const ev of routerAdapter.sendPrompt(
                        rSessId,
                        buildRouterPrompt(content, candidates, routerRow.instructions),
                      )) {
                        if (turnState.cancelled) break;
                        if (ev.type === 'text_delta') out += ev.text;
                      }
                      chosenId = parseRoutedAgentId(out, candidates);
                    }
                  }
                } catch {
                  chosenId = null;
                }
                if (!chosenId) {
                  usedFallback = true;
                  chosenId =
                    (routerRow.fallbackAgentId &&
                    candidates.some((a) => a.id === routerRow.fallbackAgentId)
                      ? routerRow.fallbackAgentId
                      : candidates[0].id);
                }
                const targetAgent = allAgents.find((a) => a.id === chosenId);
                if (targetAgent) {
                  const resolution = resolveEffectiveExecutionModel({
                    preset: activePreset,
                    targetAgent,
                    providers: allProviders,
                    fallbackHarness: currentSession.harness,
                    fallbackModel: currentSession.model,
                  });
                  if (!resolution.ok) {
                    await stream.writeSSE({
                      event: 'error',
                      data: JSON.stringify({
                        code: resolution.error.code,
                        error: resolution.error.message,
                        agentId: resolution.error.agentId,
                      }),
                    });
                    return;
                  }
                  const nextHarness = resolution.resolved.harness;
                  const nextModel = resolution.resolved.model;
                  const nextTier = resolveSessionContextTier(
                    nextHarness,
                    nextModel,
                    validTier(currentSession.contextTierOverride)
                      ? currentSession.contextTierOverride
                      : null,
                  ).tier;
                  currentSession = {
                    ...currentSession,
                    agentProfileId: targetAgent.id,
                    routerId: null,
                    routedToAgentId: targetAgent.id,
                    harness: nextHarness,
                    model: nextModel,
                    contextTier: nextTier,
                    updatedAt: new Date().toISOString(),
                  };
                  currentProfile = targetAgent;
                  db.update(schema.chatSessions)
                    .set({
                      agentProfileId: targetAgent.id,
                      routerId: null,
                      routedToAgentId: targetAgent.id,
                      harness: nextHarness,
                      model: nextModel,
                      contextTier: nextTier,
                      updatedAt: currentSession.updatedAt,
                    })
                    .where(eq(schema.chatSessions.id, id))
                    .run();
                  await stream.writeSSE({
                    event: 'routing_completed',
                    data: JSON.stringify({
                      routerId: routerRow.id,
                      routerName: routerRow.name,
                      presetId: activePreset?.id ?? null,
                      presetName: activePreset?.name ?? null,
                      targetAgentId: targetAgent.id,
                      targetAgentName: targetAgent.name,
                      harness: nextHarness,
                      model: nextModel,
                      modelSource: resolution.resolved.source,
                      fallback: usedFallback,
                    }),
                  });
                }
              }
            }
          }

          const assignedSkills = runtime.skillsService.getAssignedSkills('agent', currentSession.agentProfileId);
          const effectiveIdentity = {
            agentId: currentSession.agentProfileId,
            root: runtime.agentWorkspaceRoot,
            tier: currentSession.contextTier as ContextTier,
            instructions: currentProfile?.instructions ?? '',
            skills: assignedSkills.map((s) => ({
              name: s.slug,
              content: s.content,
              tier: s.minContextTier,
            })),
          };
          const adapter = runtime.adapters.get(currentSession.harness as Harness);
          if (!adapter) throw new Error('Unknown harness');
          currentAdapterHarness = adapter.harness;
          let active = runtime.harnessSessions.get(id);
          await generateIdentityLayer(effectiveIdentity);
          const resumingPaused =
            currentSession.pausedReason === 'paused_after_crash' &&
            Boolean(currentSession.harnessSessionId) &&
            typeof adapter.resumeSession === 'function';
          const starting = !resumingPaused && (!active || active.harness !== currentSession.harness);
          if (resumingPaused || !active || starting) {
            const workspace = runtime.resolveSessionWorkspaceDir(currentSession);
            let mcpToken = runtime.sandboxMcpTokens.get(currentSession.id);
            if (!mcpToken) {
              mcpToken = `erneste_sandbox_${crypto.randomUUID().replace(/-/g, '')}`;
              db.insert(schema.bearerTokens).values({
                id: `tok-${crypto.randomUUID().slice(0, 8)}`,
                label: `sandbox-mcp:${currentSession.id}`,
                tokenPrefix: mcpToken.slice(0, 12),
                tokenHash: hashToken(mcpToken),
                agentProfileId: currentSession.agentProfileId,
                sessionId: currentSession.id,
                createdAt: new Date().toISOString(),
              }).run();
              runtime.sandboxMcpTokens.set(currentSession.id, mcpToken);
            }
            const mcpServers = [{
              name: 'erneste',
              type: 'http' as const,
              url: runtime.sandboxMcpUrl,
              headers: [{ name: 'Authorization', value: `Bearer ${mcpToken}` }],
            }];
            let harnessSessionId: string;
            if (resumingPaused && adapter.resumeSession && currentSession.harnessSessionId) {
              const resumed = await adapter.resumeSession(
                currentSession.harnessSessionId,
                workspace,
                mcpServers,
              );
              harnessSessionId = resumed.sessionId;
              const resumedAt = new Date().toISOString();
              db.update(schema.chatSessions)
                .set({ pausedReason: null, pausedAt: null, updatedAt: resumedAt })
                .where(eq(schema.chatSessions.id, id))
                .run();
              currentSession = { ...currentSession, pausedReason: null, pausedAt: null };
              runtime.broadcast('session:resumed', { sessionId: id, harnessSessionId, resumedAt });
            } else {
              harnessSessionId = await adapter.startSession(workspace, mcpServers);
              db.update(schema.chatSessions)
                .set({ harnessSessionId, pausedReason: null, pausedAt: null, updatedAt: new Date().toISOString() })
                .where(eq(schema.chatSessions.id, id))
                .run();
              currentSession = { ...currentSession, harnessSessionId, pausedReason: null, pausedAt: null };
            }
            active = { harness: currentSession.harness, id: harnessSessionId };
            runtime.harnessSessions.set(id, active);
          }
          if (currentSession.model && active.model !== currentSession.model) {
            await adapter.setModel?.(active.id, currentSession.model);
            active.model = currentSession.model;
          }
          if (currentSession.harness === 'codex') {
            await adapter.setConfigOption?.(
              active.id,
              'mode',
              currentSession.guardianReview === false ? 'agent-full-access' : 'agent',
            ).catch(() => {});
          }
          let availableToolsBlock = '';
          if (starting || handoff) {
            const policy: ProfilePolicy = resolveAgentPolicy(currentSession.agentProfileId);
            const byProvider: Record<string, AdvertisedToolDef[]> = {};
            const remotes = db
              .select()
              .from(schema.remoteMcps)
              .where(eq(schema.remoteMcps.enabled, true))
              .all();
            await Promise.all(
              remotes.map(async (m) => {
                const client = runtime.remoteMcpRegistry.servers.get(m.id);
                if (!client) return;
                const listed = await Promise.race([
                  Promise.resolve(client.tools()).catch(() => []),
                  new Promise<AdvertisedToolDef[]>((resolve) => setTimeout(() => resolve([]), 1500)),
                ]);
                const allowed = listed
                  .filter((t) => evaluatePolicy(policy, t.name) !== 'deny')
                  .map((t) => ({
                    name: t.name,
                    description: t.description,
                    inputSchema: t.inputSchema,
                    source: 'mcp' as const,
                  }));
                if (allowed.length > 0) byProvider[m.name] = allowed;
              }),
            );
            const hostTools = await Promise.resolve(runtime.pluginHost.tools()).catch(() => []);
            for (const t of hostTools) {
              if (evaluatePolicy(policy, t.name) === 'deny') continue;
              const dot = t.name.indexOf('.');
              const provider = dot > 0 ? t.name.slice(0, dot) : 'plugins';
              (byProvider[provider] ??= []).push({
                name: t.name,
                description: t.description,
                inputSchema: t.inputSchema,
                source: 'default',
              });
            }
            const activeSearch = db
              .select()
              .from(schema.webSearchProviders)
              .where(eq(schema.webSearchProviders.active, true))
              .all();
            if (activeSearch.length > 0 && evaluatePolicy(policy, 'web_search') !== 'deny') {
              byProvider.web_search = [
                {
                  name: 'web_search',
                  description: 'Search the web using the active Erneste search provider.',
                  source: 'default',
                },
              ];
            }
            availableToolsBlock = buildAvailableToolsBlock({
              tier: currentSession.contextTier as ContextTier,
              byProvider,
            });
          }
          const availableSkillsBlock =
            starting || handoff
              ? buildAvailableSkillsBlock({
                  slugs: assignedSkills
                    .filter((s) => isSkillEligibleForTier(s.minContextTier, currentSession.contextTier as ContextTier))
                    .map((s) => s.slug),
                })
              : '';
          const preamble = starting || handoff ? buildTurnOnePreamble(effectiveIdentity) : '';
          const compactedContextBlock =
            starting && !handoff && currentSession.compactedSummary
              ? `<compacted-context>\n${currentSession.compactedSummary}\n</compacted-context>`
              : '';
          const historySliceForReplay = (() => {
            if (!starting || handoff) return [];
            const beforeCurrent = history.slice(0, -1);
            if (!currentSession.compactedSummary) return beforeCurrent;
            const checkpointIdx = currentSession.compactedAtMessageId
              ? beforeCurrent.findIndex((m) => m.id === currentSession.compactedAtMessageId)
              : -1;
            return checkpointIdx >= 0 ? beforeCurrent.slice(checkpointIdx + 1) : [];
          })();
          const priorTurns = historySliceForReplay
            .filter((m) => m.role === 'user' || m.role === 'assistant')
            .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
            .join('\n\n');
          const historyBlock = priorTurns
            ? `<conversation-history>\n${priorTurns}\n</conversation-history>`
            : '';
          const invokedSkillsBlock = invokedSkills
            .map((s) => `<invoked-skill slug="${s.slug}">\n${s.content}\n</invoked-skill>`)
            .join('\n\n');
          const prompt = [preamble, availableToolsBlock, availableSkillsBlock, handoff?.content, compactedContextBlock, historyBlock, invokedSkillsBlock, content].filter(Boolean).join('\n\n');
          const harnessSession = active.id;
          turnState.cancel = () => adapter.cancel(harnessSession).catch(() => {});
          if (turnState.cancelled) return;
          const streamedToolCalls = new Map<string, Record<string, unknown>>();
          let activeThoughtKey: string | null = null;
          let thoughtCount = 0;
          const capturedRunUsage: Array<{
            model: string;
            inputTokens: number;
            outputTokens: number;
            cacheReadTokens: number;
            cacheWriteTokens: number;
            rawUsageJson: string;
            createdAt: string;
          }> = [];
          const pendingAssistantMsgId = `msg-${crypto.randomUUID()}`;
          activeToolCallsRef = streamedToolCalls;
          activePendingMsgIdRef = pendingAssistantMsgId;
          runtime.setActiveTurnMessageId(id, pendingAssistantMsgId);
          try {
          for await (const event of adapter.sendPrompt(harnessSession, prompt)) {
            if (turnState.cancelled) break;
            if (event.type === 'error') {
              if (turnState.cancelled) break;
              throw new Error(event.message);
            }
            if (event.type === 'text_delta') replyText += event.text;
            if (event.type === 'thinking_delta') {
              if (!activeThoughtKey) {
                activeThoughtKey = `thought-${++thoughtCount}`;
                streamedToolCalls.set(activeThoughtKey, {
                  kind: 'thought',
                  toolCallId: activeThoughtKey,
                  text: '',
                });
              }
              const prev = streamedToolCalls.get(activeThoughtKey)!;
              streamedToolCalls.set(activeThoughtKey, {
                ...prev,
                text: String(prev.text ?? '') + event.text,
              });
            }
            if (event.type === 'tool_call_start' || event.type === 'tool_call_result') {
              if (event.type === 'tool_call_start') activeThoughtKey = null;
              const key = String(event.id);
              const details = event.data;
              const fields =
                typeof details === 'object' && details !== null
                  ? (details as Record<string, unknown>)
                  : { details };
              streamedToolCalls.set(key, { ...streamedToolCalls.get(key), ...fields });
            }
            if (event.type === 'session_title') {
              emittedTitle = true;
              db.update(schema.chatSessions)
                .set({ title: event.title, updatedAt: new Date().toISOString() })
                .where(eq(schema.chatSessions.id, id))
                .run();
            }
            if (event.type === 'usage') {
              const nowIso = new Date().toISOString();
              db.insert(schema.usageRecords).values({
                id: `usage-${crypto.randomUUID()}`,
                sessionId: id,
                agentProfileId: session.agentProfileId,
                harness: session.harness,
                model: event.usage.model || session.model || '',
                inputTokens: event.usage.inputTokens,
                outputTokens: event.usage.outputTokens,
                cacheReadInputTokens: event.usage.cacheReadInputTokens ?? 0,
                cacheCreationInputTokens: event.usage.cacheCreationInputTokens ?? 0,
                totalCostUsd: event.usage.totalCostUsd !== undefined ? String(event.usage.totalCostUsd) : null,
                durationMs: event.usage.durationMs ?? null,
                createdAt: nowIso,
              }).run();
              capturedRunUsage.push({
                model: event.usage.model || session.model || '',
                inputTokens: event.usage.inputTokens,
                outputTokens: event.usage.outputTokens,
                cacheReadTokens: event.usage.cacheReadInputTokens ?? 0,
                cacheWriteTokens: event.usage.cacheCreationInputTokens ?? 0,
                rawUsageJson: (event.usage as { rawUsageJson?: string }).rawUsageJson ?? JSON.stringify(event.usage),
                createdAt: nowIso,
              });
            }
            if (event.type !== 'done') await stream.writeSSE({ event: event.type, data: JSON.stringify(event.type === 'text_delta' ? { delta: event.text } : event) });
          }
          } finally {
            runtime.setActiveTurnMessageId(id, null);
          }
          const shouldSaveMessage = !turnState.cancelled || Boolean(replyText) || streamedToolCalls.size > 0;
          const assistantMsg = {
            id: pendingAssistantMsgId,
            sessionId: id,
            role: 'assistant',
            content: replyText,
            toolCallsJson: streamedToolCalls.size ? JSON.stringify([...streamedToolCalls.values()]) : null,
            createdAt: new Date().toISOString(),
          };
          if (shouldSaveMessage) {
            db.insert(schema.messages).values(assistantMsg).run();
            for (const u of capturedRunUsage) {
              db.insert(schema.runUsageRecords).values({
                id: `run-usage-${crypto.randomUUID()}`,
                sessionId: id,
                messageId: assistantMsg.id,
                harness: session.harness,
                model: u.model,
                inputTokens: u.inputTokens,
                outputTokens: u.outputTokens,
                cacheReadTokens: u.cacheReadTokens,
                cacheWriteTokens: u.cacheWriteTokens,
                rawUsageJson: u.rawUsageJson,
                createdAt: u.createdAt,
              }).run();
            }
          }

          if (turnState.cancelled) {
            const editedFiles = shouldSaveMessage
              ? (runtime.workspaceFileService.getEditedFilesByMessage(id)[assistantMsg.id] ?? [])
              : [];
            await stream.writeSSE({
              event: 'done',
              data: JSON.stringify({
                ...(shouldSaveMessage ? { message: assistantMsg, editedFiles } : {}),
                cancelled: true,
              }),
            });
            return;
          }

          // Direct API Title Generation fallback (only when Harness Default didn't emit session_title)
          if (shouldAutoTitle && !emittedTitle) {
            const titleCfgRow = db
              .select()
              .from(schema.appSettings)
              .where(eq(schema.appSettings.key, 'title_generation'))
              .get();
            if (titleCfgRow) {
              try {
                const cfg = JSON.parse(titleCfgRow.value) as { primary?: string; fallback?: string };
                const trySpecs = [cfg.primary, cfg.fallback].filter(
                  (s): s is string => Boolean(s && s.startsWith('direct:')),
                );
                for (const spec of trySpecs) {
                  const [, providerId, ...rest] = spec.split(':');
                  const modelId = rest.join(':');
                  const dp = db
                    .select()
                    .from(schema.directApiProviders)
                    .where(eq(schema.directApiProviders.id, providerId))
                    .get();
                  if (!dp || !dp.enabled || !modelId) continue;
                  try {
                    const generated = await runOpenAiChatCompletion({
                      baseUrl: dp.baseUrl,
                      model: modelId,
                      apiKey: dp.apiKeyEnc ? decryptSecret(dp.apiKeyEnc, getOAuthSecretKey()) : undefined,
                      allowInsecureTls: dp.allowInsecureTls,
                      timeoutMs: 8_000,
                      prompt: `Generate a concise 3-6 word title (no quotes, no punctuation at end) for this chat:\nUser: ${content.slice(0, 400)}\nAssistant: ${replyText.slice(0, 400)}`,
                    });
                    const cleanTitle = generated.replace(/^["']|["']$/g, '').trim().slice(0, 60);
                    if (cleanTitle) {
                      db.update(schema.chatSessions)
                        .set({ title: cleanTitle, updatedAt: new Date().toISOString() })
                        .where(eq(schema.chatSessions.id, id))
                        .run();
                      await stream.writeSSE({
                        event: 'session_title',
                        data: JSON.stringify({ type: 'session_title', title: cleanTitle }),
                      });
                      break;
                    }
                  } catch {
                    // try next fallback
                  }
                }
              } catch {
                // ignore invalid title_generation config
              }
            }
          }
          const editedFiles =
            runtime.workspaceFileService.getEditedFilesByMessage(id)[assistantMsg.id] ?? [];
          await stream.writeSSE({ event: 'done', data: JSON.stringify({ message: assistantMsg, editedFiles }) });

          // Fire-and-forget post-turn internal generation jobs (summary & follow-up suggestions)
          void (async () => {
            const userExcerpt = content.slice(0, 1000);
            const assistantExcerpt = replyText.slice(0, 1500);
            if (!assistantExcerpt.trim()) return;
            const exchangeInput = `User:\n${userExcerpt}\n\nAssistant:\n${assistantExcerpt}`;
            const workspaceDir = runtime.getAgentWorkspaceDir(currentSession.agentProfileId);

            const summaryCfg = loadInternalGenerationConfig(
              db,
              'internal_generation_summary',
              defaultSessionSummaryConfig,
            );
            if (summaryCfg.enabled) {
              const summaryRes = await runInternalGeneration(
                exchangeInput,
                summaryCfg,
                { db, adapters: runtime.adapters, workspaceDir },
                { maxOutputChars: 180 },
              );
              if (summaryRes.ok && summaryRes.text.trim()) {
                const cleanSummary = summaryRes.text.replace(/\s+/g, ' ').trim();
                db.update(schema.chatSessions)
                  .set({ summary: cleanSummary })
                  .where(eq(schema.chatSessions.id, id))
                  .run();
                runtime.broadcast('session:summary', { sessionId: id, summary: cleanSummary });
              }
            }

            const followUpsCfg = loadInternalGenerationConfig(
              db,
              'internal_generation_followups',
              defaultFollowUpSuggestionsConfig,
            );
            if (followUpsCfg.enabled) {
              const contextNote =
                editedFiles.length > 0 ? `\n\nEdited files: ${editedFiles.map((f) => f.path).slice(0, 5).join(', ')}` : '';
              const followUpRes = await runInternalGeneration(
                `${exchangeInput}${contextNote}`,
                followUpsCfg,
                { db, adapters: runtime.adapters, workspaceDir },
                { preserveQuotes: true, maxOutputChars: 1024 },
              );
              if (followUpRes.ok) {
                const suggestions = parseFollowUpSuggestions(followUpRes.text);
                if (suggestions.length > 0) {
                  runtime.broadcast('session:follow_ups', {
                    sessionId: id,
                    messageId: assistantMsg.id,
                    suggestions,
                  });
                }
              }
            }
          })().catch((err) => {
            console.warn('[internal-generation] post-turn job failed:', err);
          });
        } catch (error) {
          if (turnState.cancelled) return;
          if ((currentSession.harness === 'pi' || currentAdapterHarness === 'pi') && isSandboxCrashError(error)) {
            const pausedAt = new Date().toISOString();
            const errorText = error instanceof Error ? error.message : String(error);
            runtime.harnessSessions.delete(id);
            db.update(schema.chatSessions)
              .set({ pausedReason: 'paused_after_crash', pausedAt, updatedAt: pausedAt })
              .where(eq(schema.chatSessions.id, id))
              .run();
            let partialMessage: { id: string; sessionId: string; role: string; content: string; toolCallsJson: string | null; createdAt: string } | undefined;
            if (replyText || (activeToolCallsRef && activeToolCallsRef.size > 0)) {
              partialMessage = {
                id: activePendingMsgIdRef ?? `msg-${crypto.randomUUID()}`,
                sessionId: id,
                role: 'assistant',
                content: replyText,
                toolCallsJson: activeToolCallsRef && activeToolCallsRef.size > 0 ? JSON.stringify([...activeToolCallsRef.values()]) : null,
                createdAt: pausedAt,
              };
              db.insert(schema.messages).values(partialMessage).run();
            }
            emitNotification(db, runtime.broadcast, {
              kind: 'error',
              title: 'Pi sandbox crashed — turn paused',
              body: `Session "${currentSession.title}" paused after a sandbox crash (${errorText.slice(0, 160)}). Checkpoint saved in durable.sqlite — click Resume or send a follow-up message.`,
              actionType: null,
            });
            runtime.broadcast('session:paused', {
              sessionId: id,
              reason: 'paused_after_crash',
              pausedAt,
              error: errorText,
            });
            await stream.writeSSE({
              event: 'paused',
              data: JSON.stringify({
                sessionId: id,
                reason: 'paused_after_crash',
                pausedAt,
                error: errorText,
                ...(partialMessage ? { message: partialMessage } : {}),
              }),
            });
            return;
          }
          await stream.writeSSE({ event: 'error', data: JSON.stringify({ error: String(error) }) });
        } finally {
          if (runtime.activeTurns.get(id) === turnState) {
            runtime.activeTurns.delete(id);
          }
        }
      });
    })

    .post('/api/sessions/:id/cancel', async (c) => {
      const id = c.req.param('id');
      const session = db.select().from(schema.chatSessions).where(eq(schema.chatSessions.id, id)).get();
      if (!session) return c.json({ error: 'Not found' }, 404);
      const activeTurn = runtime.activeTurns.get(id);
      if (activeTurn) {
        activeTurn.cancelled = true;
        await Promise.race([
          activeTurn.cancel().catch(() => {}),
          new Promise<void>((resolve) => setTimeout(resolve, 2_000)),
        ]);
        return c.json({ cancelled: true, hadActiveTurn: true });
      }
      const activeHarness = runtime.harnessSessions.get(id);
      if (activeHarness) {
        const adapter = runtime.adapters.get(activeHarness.harness as Harness);
        if (adapter) {
          await Promise.race([
            adapter.cancel(activeHarness.id).catch(() => {}),
            new Promise<void>((resolve) => setTimeout(resolve, 2_000)),
          ]);
        }
      }
      return c.json({ cancelled: true, hadActiveTurn: Boolean(activeHarness) });
    })

    .post('/api/sessions/:id/resume', async (c) => {
      const id = c.req.param('id');
      const session = db.select().from(schema.chatSessions).where(eq(schema.chatSessions.id, id)).get();
      if (!session) return c.json({ error: 'Not found' }, 404);
      if (session.pausedReason !== 'paused_after_crash') {
        return c.json({ error: 'Session is not paused after a crash' }, 409);
      }
      const adapter = runtime.adapters.get(session.harness as Harness);
      if (!adapter || typeof adapter.resumeSession !== 'function') {
        return c.json({ error: `Harness "${session.harness}" does not support durable resume` }, 400);
      }
      if (!session.harnessSessionId) {
        return c.json({ error: 'No saved durable session checkpoint found' }, 409);
      }

      return streamSSE(c, async (stream) => {
        let replyText = '';
        const streamedToolCalls = new Map<string, Record<string, unknown>>();
        let activeThoughtKey: string | null = null;
        let thoughtCount = 0;
        const capturedRunUsage: Array<{
          model: string;
          inputTokens: number;
          outputTokens: number;
          cacheReadTokens: number;
          cacheWriteTokens: number;
          rawUsageJson: string;
          createdAt: string;
        }> = [];
        const pendingAssistantMsgId = `msg-${crypto.randomUUID()}`;
        const turnState = {
          cancelled: false,
          cancel: async () => {},
        };
        runtime.activeTurns.set(id, turnState);
        stream.onAbort(() => {
          if (!turnState.cancelled) {
            turnState.cancelled = true;
            void turnState.cancel().catch(() => {});
          }
        });
        try {
          const workspace = runtime.resolveSessionWorkspaceDir(session);
          let mcpToken = runtime.sandboxMcpTokens.get(session.id);
          if (!mcpToken) {
            mcpToken = `erneste_sandbox_${crypto.randomUUID().replace(/-/g, '')}`;
            db.insert(schema.bearerTokens).values({
              id: `tok-${crypto.randomUUID().slice(0, 8)}`,
              label: `sandbox-mcp:${session.id}`,
              tokenPrefix: mcpToken.slice(0, 12),
              tokenHash: hashToken(mcpToken),
              agentProfileId: session.agentProfileId,
              sessionId: session.id,
              createdAt: new Date().toISOString(),
            }).run();
            runtime.sandboxMcpTokens.set(session.id, mcpToken);
          }
          const mcpServers = [{
            name: 'erneste',
            type: 'http' as const,
            url: runtime.sandboxMcpUrl,
            headers: [{ name: 'Authorization', value: `Bearer ${mcpToken}` }],
          }];
          const resumed = await adapter.resumeSession!(session.harnessSessionId!, workspace, mcpServers);
          const resumedAt = new Date().toISOString();
          db.update(schema.chatSessions)
            .set({ pausedReason: null, pausedAt: null, updatedAt: resumedAt })
            .where(eq(schema.chatSessions.id, id))
            .run();
          runtime.harnessSessions.set(id, { harness: session.harness, id: resumed.sessionId, model: session.model });
          runtime.broadcast('session:resumed', { sessionId: id, harnessSessionId: resumed.sessionId, resumedAt });
          await stream.writeSSE({
            event: 'resumed',
            data: JSON.stringify({ sessionId: id, harnessSessionId: resumed.sessionId, hasPendingWork: resumed.hasPendingWork }),
          });

          runtime.setActiveTurnMessageId(id, pendingAssistantMsgId);
          turnState.cancel = () => adapter.cancel(resumed.sessionId).catch(() => {});
          try {
            if (!turnState.cancelled) {
              for await (const event of adapter.sendPrompt(resumed.sessionId, '')) {
                if (turnState.cancelled) break;
                if (event.type === 'error') {
                  if (turnState.cancelled) break;
                  throw new Error(event.message);
                }
              if (event.type === 'text_delta') replyText += event.text;
              if (event.type === 'thinking_delta') {
                if (!activeThoughtKey) {
                  activeThoughtKey = `thought-${++thoughtCount}`;
                  streamedToolCalls.set(activeThoughtKey, {
                    kind: 'thought',
                    toolCallId: activeThoughtKey,
                    text: '',
                  });
                }
                const prev = streamedToolCalls.get(activeThoughtKey)!;
                streamedToolCalls.set(activeThoughtKey, {
                  ...prev,
                  text: String(prev.text ?? '') + event.text,
                });
              }
              if (event.type === 'tool_call_start' || event.type === 'tool_call_result') {
                if (event.type === 'tool_call_start') activeThoughtKey = null;
                const key = String(event.id);
                const details = event.data;
                const fields =
                  typeof details === 'object' && details !== null
                    ? (details as Record<string, unknown>)
                    : { details };
                streamedToolCalls.set(key, { ...streamedToolCalls.get(key), ...fields });
              }
              if (event.type === 'usage') {
                const nowIso = new Date().toISOString();
                db.insert(schema.usageRecords).values({
                  id: `usage-${crypto.randomUUID()}`,
                  sessionId: id,
                  agentProfileId: session.agentProfileId,
                  harness: session.harness,
                  model: event.usage.model || session.model || '',
                  inputTokens: event.usage.inputTokens,
                  outputTokens: event.usage.outputTokens,
                  cacheReadInputTokens: event.usage.cacheReadInputTokens ?? 0,
                  cacheCreationInputTokens: event.usage.cacheCreationInputTokens ?? 0,
                  totalCostUsd: event.usage.totalCostUsd !== undefined ? String(event.usage.totalCostUsd) : null,
                  durationMs: event.usage.durationMs ?? null,
                  createdAt: nowIso,
                }).run();
                capturedRunUsage.push({
                  model: event.usage.model || session.model || '',
                  inputTokens: event.usage.inputTokens,
                  outputTokens: event.usage.outputTokens,
                  cacheReadTokens: event.usage.cacheReadInputTokens ?? 0,
                  cacheWriteTokens: event.usage.cacheCreationInputTokens ?? 0,
                  rawUsageJson: (event.usage as { rawUsageJson?: string }).rawUsageJson ?? JSON.stringify(event.usage),
                  createdAt: nowIso,
                });
              }
              if (event.type !== 'done') {
                await stream.writeSSE({
                  event: event.type,
                  data: JSON.stringify(event.type === 'text_delta' ? { delta: event.text } : event),
                });
              }
            }
            }
          } finally {
            runtime.setActiveTurnMessageId(id, null);
          }

          const shouldSaveMessage = !turnState.cancelled || Boolean(replyText) || streamedToolCalls.size > 0;
          const assistantMsg = {
            id: pendingAssistantMsgId,
            sessionId: id,
            role: 'assistant',
            content: replyText,
            toolCallsJson: streamedToolCalls.size ? JSON.stringify([...streamedToolCalls.values()]) : null,
            createdAt: new Date().toISOString(),
          };
          if (shouldSaveMessage) {
            db.insert(schema.messages).values(assistantMsg).run();
            for (const u of capturedRunUsage) {
              db.insert(schema.runUsageRecords).values({
                id: `run-usage-${crypto.randomUUID()}`,
                sessionId: id,
                messageId: assistantMsg.id,
                harness: session.harness,
                model: u.model,
                inputTokens: u.inputTokens,
                outputTokens: u.outputTokens,
                cacheReadTokens: u.cacheReadTokens,
                cacheWriteTokens: u.cacheWriteTokens,
                rawUsageJson: u.rawUsageJson,
                createdAt: u.createdAt,
              }).run();
            }
          }
          const editedFiles = shouldSaveMessage
            ? (runtime.workspaceFileService.getEditedFilesByMessage(id)[assistantMsg.id] ?? [])
            : [];
          await stream.writeSSE({
            event: 'done',
            data: JSON.stringify({
              ...(shouldSaveMessage ? { message: assistantMsg, editedFiles } : {}),
              ...(turnState.cancelled ? { cancelled: true } : {}),
            }),
          });
        } catch (error) {
          if (turnState.cancelled) return;
          if (isSandboxCrashError(error)) {
            const pausedAt = new Date().toISOString();
            const errorText = error instanceof Error ? error.message : String(error);
            runtime.harnessSessions.delete(id);
            db.update(schema.chatSessions)
              .set({ pausedReason: 'paused_after_crash', pausedAt, updatedAt: pausedAt })
              .where(eq(schema.chatSessions.id, id))
              .run();
            emitNotification(db, runtime.broadcast, {
              kind: 'error',
              title: 'Pi sandbox crashed — turn paused',
              body: `Session "${session.title}" paused again while resuming (${errorText.slice(0, 160)}).`,
              actionType: null,
            });
            runtime.broadcast('session:paused', {
              sessionId: id,
              reason: 'paused_after_crash',
              pausedAt,
              error: errorText,
            });
            await stream.writeSSE({
              event: 'paused',
              data: JSON.stringify({ sessionId: id, reason: 'paused_after_crash', pausedAt, error: errorText }),
            });
            return;
          }
          await stream.writeSSE({ event: 'error', data: JSON.stringify({ error: String(error) }) });
        } finally {
          if (runtime.activeTurns.get(id) === turnState) {
            runtime.activeTurns.delete(id);
          }
        }
      });
    })

    // Approvals
    .get('/api/approvals', (c) => {
      const approvals = db.select().from(schema.approvalRequests).all();
      return c.json({ approvals });
    })

    .post('/api/approvals/:id/decide', rpcInput<{ json: { decision?: ApprovalChoice } }>(), async (c) => {
      const id = c.req.param('id');
      const body = await c.req.json();
      const decision = String(body.decision ?? 'denied');
      if (!['approved_once', 'approved_session', 'denied'].includes(decision)) {
        return c.json({ error: 'Invalid decision' }, 400);
      }
      const existing = db.select().from(schema.approvalRequests).where(eq(schema.approvalRequests.id, id)).get();
      if (!existing) return c.json({ error: 'Approval request not found' }, 404);

      if (existing.status !== 'pending' || Date.parse(existing.expiresAt) <= Date.now()) {
        return c.json({ error: 'Approval request is settled or expired' }, 409);
      }

      const resolved = runtime.approvalManager.decide(id, decision as ApprovalChoice);
      if (resolved) return c.json({ approval: { ...existing, status: decision } });
      db.transaction((tx) => {
        tx.update(schema.approvalRequests).set({ status: decision }).where(eq(schema.approvalRequests.id, id)).run();
        tx.insert(schema.auditLogs)
          .values({
            id: `audit-${crypto.randomUUID().slice(0, 8)}`,
            agentProfileId: existing.agentProfileId,
            sessionId: existing.sessionId,
            toolName: existing.toolName,
            decision: `ask->${decision}`,
            latencyMs: 0,
            createdAt: new Date().toISOString(),
          })
          .run();
      });
      broadcast('approval:resolved', { id, status: decision });
      return c.json({ approval: { ...existing, status: decision } });
    })

    // Tools (Remote MCPs, Plugins, Web Search, Audit Logs)
    .get('/api/tools/catalog', async (c) => {
      const remotes = db.select().from(schema.remoteMcps).all();
      const pluginRows = db.select().from(schema.plugins).all();
      const connectorRows = db.select().from(schema.connectors).all();
      const hostTools = await Promise.resolve(runtime.pluginHost.tools()).catch(() => []);

      const mcpSources = await Promise.all(
        remotes.map(async (m) => {
          const client = runtime.remoteMcpRegistry.servers.get(m.id);
          const listed = client
            ? await Promise.race([
                Promise.resolve(client.tools()).catch(() => []),
                new Promise<Array<{ name: string }>>((resolve) => setTimeout(() => resolve([]), 1500)),
              ])
            : [];
          return {
            id: m.id,
            kind: 'mcp' as const,
            name: m.name,
            wildcard: `${m.name}.*`,
            tools: listed.map((t) => t.name),
          };
        }),
      );

      const pluginSources = pluginRows.map((p) => {
        const prefix = `${p.name}.`;
        const matching = hostTools
          .filter((t) => t.name === p.name || t.name.startsWith(prefix))
          .map((t) => t.name);
        return {
          id: p.id,
          kind: 'plugin' as const,
          name: p.name,
          wildcard: `${p.name}.*`,
          tools: matching,
        };
      });

      const connectorSources = connectorRows.map((conn) => {
        let exposed: string[] = [];
        try {
          const parsed = JSON.parse(conn.exposedToolsJson || '[]');
          if (Array.isArray(parsed)) {
            exposed = parsed.map((item) =>
              typeof item === 'string' ? item : String((item as { name?: unknown })?.name ?? ''),
            ).filter(Boolean);
          }
        } catch {
          exposed = [];
        }
        return {
          id: conn.id,
          kind: 'connector' as const,
          name: conn.name,
          wildcard: `${conn.name}.*`,
          tools: exposed,
        };
      });

      const sources = [
        ...mcpSources,
        ...pluginSources,
        ...connectorSources,
        {
          id: 'erneste-meta',
          kind: 'builtin' as const,
          name: 'Erneste Meta',
          wildcard: 'erneste-meta.*',
          tools: [
            'erneste-meta.list_profiles',
            'erneste-meta.upsert_profile',
            'erneste-meta.list_tools',
            'erneste-meta.manage_tools',
            'erneste-meta.list_connectors',
            'erneste-meta.list_permissions',
            'erneste-meta.manage_permissions',
          ],
        },
        {
          id: 'web-search',
          kind: 'web-search' as const,
          name: 'Web Search',
          wildcard: 'web_search',
          tools: ['web_search'],
        },
      ];
      return c.json({ sources });
    })
    .get('/api/tools/remote-mcps', (c) =>
      c.json({
        remoteMcps: db.select().from(schema.remoteMcps).all().map(serializeRemoteMcp),
      }),
    )
    .post('/api/tools/remote-mcps', rpcInput<{ json: RemoteMcpInput }>(), async (c) => {
      const body = await c.req.json();
      const authMode = parseRemoteMcpAuthMode(body.authMode);
      const authConfigEnc =
        authMode === 'bearer'
          ? encryptRemoteMcpAuthConfig({ bearerToken: body.bearerToken })
          : authMode === 'headers'
            ? encryptRemoteMcpAuthConfig({ headers: body.headers })
            : null;
      const record = {
        id: `mcp-${crypto.randomUUID().slice(0, 8)}`,
        name: String(body.name ?? 'Remote MCP'),
        url: String(body.url ?? ''),
        enabled: Boolean(body.enabled ?? true),
        authMode,
        authConfigEnc,
        oauthJson: '{}',
        proxyRef: body.proxyRef ? String(body.proxyRef) : null,
        allowInsecureCerts: Boolean(body.allowInsecureCerts),
        createdAt: new Date().toISOString(),
      };
      db.insert(schema.remoteMcps).values(record).run();
      runtime.syncToolsFromDb();
      return c.json({ remoteMcp: serializeRemoteMcp(record) }, 201);
    })
    .patch('/api/tools/remote-mcps/:id', rpcInput<{ json: RemoteMcpInput }>(), async (c) => {
      const id = c.req.param('id');
      const body = await c.req.json();
      const existing = db.select().from(schema.remoteMcps).where(eq(schema.remoteMcps.id, id)).get();
      if (!existing) return c.json({ error: 'Remote MCP not found' }, 404);
      const prevAuthMode = parseRemoteMcpAuthMode(existing.authMode, existing.oauthJson);
      const nextAuthMode =
        body.authMode !== undefined ? parseRemoteMcpAuthMode(body.authMode) : prevAuthMode;
      let nextAuthConfigEnc = existing.authConfigEnc;
      let nextOauthJson = existing.oauthJson;

      if (nextAuthMode === 'none') {
        nextAuthConfigEnc = null;
        nextOauthJson = '{}';
      } else if (nextAuthMode === 'bearer') {
        nextOauthJson = '{}';
        if (typeof body.bearerToken === 'string' && body.bearerToken.trim()) {
          nextAuthConfigEnc = encryptRemoteMcpAuthConfig({ bearerToken: body.bearerToken });
        } else if (prevAuthMode !== 'bearer') {
          nextAuthConfigEnc = null;
        }
      } else if (nextAuthMode === 'headers') {
        nextOauthJson = '{}';
        if (body.headers !== undefined) {
          nextAuthConfigEnc = encryptRemoteMcpAuthConfig({ headers: body.headers });
        } else if (prevAuthMode !== 'headers') {
          nextAuthConfigEnc = null;
        }
      } else if (nextAuthMode === 'oauth') {
        nextAuthConfigEnc = null;
      }

      const updated = {
        ...existing,
        ...(body.name !== undefined ? { name: String(body.name) } : {}),
        ...(body.url !== undefined ? { url: String(body.url) } : {}),
        ...(body.enabled !== undefined ? { enabled: Boolean(body.enabled) } : {}),
        ...(body.proxyRef !== undefined ? { proxyRef: body.proxyRef ? String(body.proxyRef) : null } : {}),
        ...(body.allowInsecureCerts !== undefined ? { allowInsecureCerts: Boolean(body.allowInsecureCerts) } : {}),
        authMode: nextAuthMode,
        authConfigEnc: nextAuthConfigEnc,
        oauthJson: nextOauthJson,
      };
      db.update(schema.remoteMcps).set(updated).where(eq(schema.remoteMcps.id, id)).run();
      runtime.syncToolsFromDb();
      return c.json({ remoteMcp: serializeRemoteMcp(updated) });
    })
    .delete('/api/tools/remote-mcps/:id', (c) => {
      db.delete(schema.remoteMcps).where(eq(schema.remoteMcps.id, c.req.param('id'))).run();
      runtime.syncToolsFromDb();
      return c.json({ deleted: true });
    })
    .post('/api/tools/remote-mcps/:id/oauth/start', async (c) => {
      const id = c.req.param('id');
      const existing = db.select().from(schema.remoteMcps).where(eq(schema.remoteMcps.id, id)).get();
      if (!existing) return c.json({ error: 'Remote MCP not found' }, 404);
      try {
        const reqOrigin = c.req.header('origin')?.trim();
        const origin = (reqOrigin && /^https?:\/\//i.test(reqOrigin) ? reqOrigin : null) || process.env.ERNESTE_WEB_ORIGIN || new URL(c.req.url).origin;
        const redirectUri = `${origin.replace(/\/+$/, '')}/api/tools/remote-mcps/${encodeURIComponent(id)}/oauth/callback`;
        const fetcher = runtime.getProxiedFetch(existing.proxyRef, {
          allowInsecureCerts: Boolean(existing.allowInsecureCerts),
        });
        const discovery = await discoverMcpOAuth(existing.url, fetcher);
        const prev = parseStoredOAuth(existing.oauthJson);
        let clientId = prev.clientId;
        let clientSecretEnc = prev.clientSecretEnc;
        if (!clientId) {
          if (!discovery.authorizationServer.registration_endpoint) {
            return c.json(
              { error: 'OAuth server does not advertise a dynamic client registration endpoint' },
              400,
            );
          }
          const reg = await registerOAuthClient(
            discovery.authorizationServer.registration_endpoint,
            redirectUri,
            undefined,
            fetcher,
          );
          clientId = reg.client_id;
          if (reg.client_secret) {
            clientSecretEnc = encryptSecret(reg.client_secret, getOAuthSecretKey());
          }
        }
        const pkce = generatePkce();
        const state = generateOAuthState();
        const next: StoredRemoteMcpOAuth = {
          ...prev,
          status: 'pending',
          resource: discovery.resource,
          tokenEndpoint: discovery.authorizationServer.token_endpoint,
          clientId,
          clientSecretEnc,
          pendingState: state,
          pendingVerifier: pkce.verifier,
          pendingRedirectUri: redirectUri,
          error: undefined,
        };
        db.update(schema.remoteMcps)
          .set({ authMode: 'oauth', authConfigEnc: null, oauthJson: JSON.stringify(next) })
          .where(eq(schema.remoteMcps.id, id))
          .run();
        const authorizeUrl = buildAuthorizationUrl({
          authorizationEndpoint: discovery.authorizationServer.authorization_endpoint,
          clientId,
          redirectUri,
          codeChallenge: pkce.challenge,
          state,
          resource: discovery.resource,
          scope: discovery.scopes?.join(' '),
        });
        return c.json({ authorizeUrl });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return c.json({ error: message }, 400);
      }
    })
    .get('/api/tools/remote-mcps/:id/oauth/callback', async (c) => {
      const id = c.req.param('id');
      const code = c.req.query('code');
      const state = c.req.query('state');
      const oauthError = c.req.query('error');
      const existing = db.select().from(schema.remoteMcps).where(eq(schema.remoteMcps.id, id)).get();
      if (!existing) return c.text('Remote MCP not found', 404);
      const prev = parseStoredOAuth(existing.oauthJson);
      if (oauthError) {
        const failed: StoredRemoteMcpOAuth = { ...prev, status: 'error', error: oauthError };
        db.update(schema.remoteMcps).set({ oauthJson: JSON.stringify(failed) }).where(eq(schema.remoteMcps.id, id)).run();
        return c.html(`<!doctype html><html><body><h2>OAuth failed: ${oauthError}</h2><p>You can close this tab.</p></body></html>`, 400);
      }
      if (!code || !state || state !== prev.pendingState || !prev.pendingVerifier || !prev.tokenEndpoint || !prev.clientId || !prev.pendingRedirectUri) {
        return c.text('Invalid or expired OAuth state', 400);
      }
      try {
        const key = getOAuthSecretKey();
        const fetcher = runtime.getProxiedFetch(existing.proxyRef, {
          allowInsecureCerts: Boolean(existing.allowInsecureCerts),
        });
        const tokens = await exchangeAuthorizationCode({
          tokenEndpoint: prev.tokenEndpoint,
          code,
          redirectUri: prev.pendingRedirectUri,
          clientId: prev.clientId,
          codeVerifier: prev.pendingVerifier,
          resource: prev.resource,
        }, fetcher);
        const next: StoredRemoteMcpOAuth = {
          status: 'connected',
          resource: prev.resource,
          tokenEndpoint: prev.tokenEndpoint,
          clientId: prev.clientId,
          clientSecretEnc: prev.clientSecretEnc,
          accessTokenEnc: encryptSecret(tokens.access_token, key),
          refreshTokenEnc: tokens.refresh_token ? encryptSecret(tokens.refresh_token, key) : undefined,
          expiresAt: tokens.expires_at,
        };
        db.update(schema.remoteMcps).set({ oauthJson: JSON.stringify(next) }).where(eq(schema.remoteMcps.id, id)).run();
        runtime.syncToolsFromDb();
        return c.html('<!doctype html><html><body><h2>MCP OAuth connected!</h2><p>You can close this tab and return to Erneste.</p><script>window.opener?.postMessage({type:"erneste-oauth-connected"},"*");window.close();</script></body></html>');
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const failed: StoredRemoteMcpOAuth = { ...prev, status: 'error', error: message };
        db.update(schema.remoteMcps).set({ oauthJson: JSON.stringify(failed) }).where(eq(schema.remoteMcps.id, id)).run();
        return c.html(`<!doctype html><html><body><h2>OAuth exchange failed</h2><pre>${message}</pre></body></html>`, 400);
      }
    })
    .post('/api/tools/remote-mcps/:id/oauth/disconnect', (c) => {
      const id = c.req.param('id');
      const existing = db.select().from(schema.remoteMcps).where(eq(schema.remoteMcps.id, id)).get();
      if (!existing) return c.json({ error: 'Remote MCP not found' }, 404);
      db.update(schema.remoteMcps).set({ oauthJson: '{}' }).where(eq(schema.remoteMcps.id, id)).run();
      runtime.syncToolsFromDb();
      return c.json({ remoteMcp: serializeRemoteMcp({ ...existing, oauthJson: '{}' }) });
    })

    .get('/api/tools/plugins', (c) => {
      const plugins = db.select().from(schema.plugins).all().map((p) => ({
        ...p,
        supportsConnectionTest: runtime.pluginHost.supportsConnectionTest(p.name),
      }));
      const available = runtime.pluginHost.listRegistry();
      return c.json({ plugins, available });
    })
    .post('/api/tools/plugins/:id/test-connection', async (c) => {
      const id = c.req.param('id');
      const existing = db.select().from(schema.plugins).where(eq(schema.plugins.id, id)).get();
      if (!existing) return c.json({ ok: false, message: 'Plugin not found' }, 404);
      try {
        const parsed = JSON.parse(existing.configJson || '{}') as Record<string, string>;
        const secretKey = getOAuthSecretKey();
        const values: Record<string, string> = {};
        for (const [k, v] of Object.entries(parsed)) {
          if (typeof v !== 'string') continue;
          if (k === 'token' || k === 'password' || k === 'apiKey') {
            try {
              values[k] = decryptSecret(v, secretKey);
            } catch {
              values[k] = v;
            }
          } else {
            values[k] = v;
          }
        }
        if (Object.keys(values).length > 0) {
          await runtime.pluginHost.configure(existing.name, values, secretKey);
        }
        const result = await runtime.pluginHost.testConnection(existing.name);
        return c.json(result);
      } catch (err) {
        return c.json({
          ok: false,
          message: err instanceof Error ? err.message : String(err),
        });
      }
    })
    .post('/api/tools/plugins', rpcInput<{ json: { name: string; configJson?: string; enabled?: boolean; proxyRef?: string | null } }>(), async (c) => {
      const body = await c.req.json();
      const name = String(body.name ?? '').trim();
      if (!name) return c.json({ error: 'Plugin name is required' }, 400);
      let configJson = '{}';
      if (body.configJson !== undefined && String(body.configJson).trim()) {
        try {
          configJson = JSON.stringify(JSON.parse(String(body.configJson)));
        } catch {
          return c.json({ error: 'Invalid JSON in configJson' }, 400);
        }
      }
      const record = {
        id: `plugin-${crypto.randomUUID().slice(0, 8)}`,
        name,
        enabled: body.enabled ?? true,
        configJson,
        proxyRef: body.proxyRef ? String(body.proxyRef) : null,
        allowInsecureCerts: Boolean(body.allowInsecureCerts),
        createdAt: new Date().toISOString(),
      };
      db.insert(schema.plugins).values(record).run();
      runtime.syncToolsFromDb();
      return c.json({ plugin: record }, 201);
    })
    .delete('/api/tools/plugins/:id', (c) => {
      db.delete(schema.plugins).where(eq(schema.plugins.id, c.req.param('id'))).run();
      return c.json({ deleted: true });
    })
    .get('/api/tools/registries', (c) =>
      c.json({ registries: db.select().from(schema.pluginRegistries).all() }),
    )
    .post('/api/tools/registries', rpcInput<{ json: { name: string; source: string } }>(), async (c) => {
      const body = await c.req.json();
      const source = String(body.source ?? '').trim();
      if (!source) return c.json({ error: 'Registry source is required' }, 400);
      const record = {
        id: `reg-${crypto.randomUUID().slice(0, 8)}`,
        name: String(body.name ?? 'Subpolar Registry').trim() || 'Subpolar Registry',
        source,
        lastSyncedAt: null as string | null,
        pluginCount: 0,
        createdAt: new Date().toISOString(),
      };
      db.insert(schema.pluginRegistries).values(record).run();
      return c.json({ registry: record }, 201);
    })
    .post('/api/tools/registries/:id/sync', async (c) => {
      const id = c.req.param('id');
      const existing = db.select().from(schema.pluginRegistries).where(eq(schema.pluginRegistries.id, id)).get();
      if (!existing) return c.json({ error: 'Registry not found' }, 404);
      try {
        const manifests = await runtime.pluginHost.loadRegistry(existing.source);
        const now = new Date().toISOString();
        const updated = { ...existing, lastSyncedAt: now, pluginCount: manifests.length };
        db.update(schema.pluginRegistries).set(updated).where(eq(schema.pluginRegistries.id, id)).run();
        return c.json({ registry: updated, plugins: manifests });
      } catch (err) {
        return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
      }
    })
    .delete('/api/tools/registries/:id', (c) => {
      db.delete(schema.pluginRegistries).where(eq(schema.pluginRegistries.id, c.req.param('id'))).run();
      return c.json({ deleted: true });
    })
    .patch('/api/tools/plugins/:id', rpcInput<{ json: Partial<Pick<typeof schema.plugins.$inferSelect, 'enabled' | 'configJson' | 'proxyRef'>> }>(), async (c) => {
      const id = c.req.param('id');
      const body = await c.req.json();
      const existing = db.select().from(schema.plugins).where(eq(schema.plugins.id, id)).get();
      if (!existing) return c.json({ error: 'Plugin not found' }, 404);
      const updated = {
        ...existing,
        ...(body.enabled !== undefined ? { enabled: Boolean(body.enabled) } : {}),
        ...(body.configJson !== undefined ? { configJson: String(body.configJson) } : {}),
        ...(body.proxyRef !== undefined ? { proxyRef: body.proxyRef ? String(body.proxyRef) : null } : {}),
      };
      db.update(schema.plugins).set(updated).where(eq(schema.plugins.id, id)).run();
      runtime.syncToolsFromDb();
      return c.json({ plugin: updated });
    })

    // Plugin Registries, Catalog Disambiguation & Trust Management (Plans #8 & #19)
    .get('/api/plugin-registries', (c) =>
      c.json({ registries: db.select().from(schema.pluginRegistries).all() }),
    )
    .post('/api/plugin-registries', rpcInput<{ json: { name: string; source: string; allowInsecureCerts?: boolean } }>(), async (c) => {
      const body = await c.req.json();
      const source = String(body.source ?? '').trim();
      if (!source) return c.json({ error: 'Registry source is required' }, 400);
      const record = {
        id: `reg-${crypto.randomUUID().slice(0, 8)}`,
        name: String(body.name ?? 'Plugin Registry').trim() || 'Plugin Registry',
        source,
        allowInsecureCerts: Boolean(body.allowInsecureCerts),
        lastSyncedAt: null as string | null,
        pluginCount: 0,
        createdAt: new Date().toISOString(),
      };
      db.insert(schema.pluginRegistries).values(record).run();
      return c.json({ registry: record }, 201);
    })
    .post('/api/plugin-registries/:id/sync', async (c) => {
      const id = c.req.param('id');
      const existing = db.select().from(schema.pluginRegistries).where(eq(schema.pluginRegistries.id, id)).get();
      if (!existing) return c.json({ error: 'Registry not found' }, 404);
      try {
        const regFetcher = existing.allowInsecureCerts
          ? runtime.getProxiedFetch(null, { allowInsecureCerts: true })
          : fetch;
        const manifests = await runtime.pluginHost.loadRegistryForId(existing.id, existing.name, existing.source, regFetcher);
        const now = new Date().toISOString();
        const updated = { ...existing, lastSyncedAt: now, pluginCount: manifests.length };
        db.update(schema.pluginRegistries).set(updated).where(eq(schema.pluginRegistries.id, id)).run();
        return c.json({ registry: updated, plugins: manifests });
      } catch (err) {
        return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
      }
    })
    .delete('/api/plugin-registries/:id', (c) => {
      const id = c.req.param('id');
      runtime.pluginHost.removeRegistry(id);
      db.delete(schema.pluginRegistries).where(eq(schema.pluginRegistries.id, id)).run();
      return c.json({ ok: true });
    })

    .get('/api/plugin-trust/keys', (c) =>
      c.json({ keys: db.select().from(schema.trustedPublisherKeys).all() }),
    )
    .post(
      '/api/plugin-trust/keys',
      rpcInput<{
        json: {
          publisherName: string;
          keyId: string;
          algorithm?: string;
          publicKeyPem: string;
          enabled?: boolean;
        };
      }>(),
      async (c) => {
        const body = await c.req.json();
        const publisherName = String(body.publisherName ?? '').trim();
        const keyId = String(body.keyId ?? '').trim();
        const publicKeyPem = String(body.publicKeyPem ?? '').trim();
        if (!publisherName || !keyId || !publicKeyPem) {
          return c.json({ error: 'publisherName, keyId, and publicKeyPem are required' }, 400);
        }
        const record = {
          id: `pk-${crypto.randomUUID().slice(0, 8)}`,
          publisherName,
          keyId,
          algorithm: String(body.algorithm ?? 'ed25519').trim() || 'ed25519',
          publicKeyPem,
          enabled: body.enabled ?? true,
          createdAt: new Date().toISOString(),
        };
        db.insert(schema.trustedPublisherKeys).values(record).run();
        return c.json({ key: record }, 201);
      },
    )
    .delete('/api/plugin-trust/keys/:id', (c) => {
      db.delete(schema.trustedPublisherKeys).where(eq(schema.trustedPublisherKeys.id, c.req.param('id'))).run();
      return c.json({ ok: true });
    })

    .get('/api/plugin-trust/approvals', (c) =>
      c.json({ approvals: db.select().from(schema.approvedPluginArtifacts).all() }),
    )
    .delete('/api/plugin-trust/approvals/:id', (c) => {
      db.delete(schema.approvedPluginArtifacts).where(eq(schema.approvedPluginArtifacts.id, c.req.param('id'))).run();
      return c.json({ ok: true });
    })

    .get('/api/plugin-catalog', async (c) => {
      const starterCatalogUrl = new URL('../../../packages/mcp-gateway/src/starter-plugins/catalog.json', import.meta.url);
      await runtime.pluginHost.loadRegistryForId('builtin', 'Built-in Starter', starterCatalogUrl).catch(() => []);
      const registries = db.select().from(schema.pluginRegistries).all();
      for (const reg of registries) {
        await runtime.pluginHost.loadRegistryForId(reg.id, reg.name, reg.source).catch(() => []);
      }

      const normalizeManifestFields = (manifest: PluginManifest) => ({
        configFields:
          manifest.configFields ??
          manifest.configSchema?.configFields ??
          (manifest.config ?? []).map((name) => ({ name, required: true })),
        secretFields:
          manifest.secretFields ??
          manifest.configSchema?.secretFields ??
          (manifest.secrets ?? []).map((name) => ({ name, required: true })),
      });

      const groupMap = new Map<
        string,
        {
          registryId: string;
          registryName: string;
          registrySource: string;
          plugins: Array<{
            registryId: string;
            registryName: string;
            registrySource: string;
            pluginId: string;
            name: string;
            description: string;
            version: string;
            sha256: string | null;
            signed: boolean;
            publisherKeyId: string | null;
            requestedAccess: string[];
            configFields: Array<{ name: string; required?: boolean; default?: string; description?: string }>;
            secretFields: Array<{ name: string; required?: boolean; default?: string; description?: string }>;
          }>;
        }
      >();

      for (const entry of runtime.pluginHost.listCatalogEntries()) {
        const { manifest } = entry;
        const { configFields, secretFields } = normalizeManifestFields(manifest);
        let group = groupMap.get(entry.registryId);
        if (!group) {
          group = {
            registryId: entry.registryId,
            registryName: entry.registryName,
            registrySource: entry.registrySource,
            plugins: [],
          };
          groupMap.set(entry.registryId, group);
        }
        group.plugins.push({
          registryId: entry.registryId,
          registryName: entry.registryName,
          registrySource: entry.registrySource,
          pluginId: manifest.id,
          name: manifest.name ?? manifest.id,
          description: manifest.description ?? '',
          version: manifest.version ?? '0.0.0',
          sha256: manifest.sha256 ?? null,
          signed: Boolean(manifest.signature && manifest.signature.trim()),
          publisherKeyId: manifest.publisherKeyId ?? null,
          requestedAccess: manifest.requestedAccess ?? [],
          configFields,
          secretFields,
        });
      }

      return c.json({ groups: [...groupMap.values()] });
    })

    .post(
      '/api/plugins/install/preview',
      rpcInput<{ json: { registryId: string; pluginId: string; version?: string } }>(),
      async (c) => {
        const body = await c.req.json();
        const registryId = String(body.registryId ?? '').trim();
        const pluginId = String(body.pluginId ?? '').trim();
        const requestedVersion = body.version !== undefined ? String(body.version).trim() : undefined;
        if (!registryId || !pluginId) {
          return c.json({ error: 'registryId and pluginId are required' }, 400);
        }

        let entry = runtime.pluginHost.getCatalogEntry(registryId, pluginId);
        if (!entry) {
          if (registryId === 'builtin') {
            const starterCatalogUrl = new URL('../../../packages/mcp-gateway/src/starter-plugins/catalog.json', import.meta.url);
            await runtime.pluginHost.loadRegistryForId('builtin', 'Built-in Starter', starterCatalogUrl).catch(() => []);
          } else {
            const reg = db.select().from(schema.pluginRegistries).where(eq(schema.pluginRegistries.id, registryId)).get();
            if (reg) {
              await runtime.pluginHost.loadRegistryForId(reg.id, reg.name, reg.source).catch(() => []);
            }
          }
          entry = runtime.pluginHost.getCatalogEntry(registryId, pluginId);
        }
        if (!entry) {
          return c.json({ error: `Plugin "${pluginId}" not found in registry "${registryId}"` }, 404);
        }

        const { manifest } = entry;
        const version = manifest.version ?? '0.0.0';
        if (requestedVersion && version !== requestedVersion) {
          return c.json({ error: `Requested version "${requestedVersion}" does not match catalog version "${version}"` }, 404);
        }

        let bytes: Uint8Array;
        try {
          const resolved = await runtime.pluginHost.resolveArtifactBytes(entry);
          bytes = resolved.bytes;
        } catch (err) {
          return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
        }

        const trustedKeys = db
          .select()
          .from(schema.trustedPublisherKeys)
          .where(eq(schema.trustedPublisherKeys.enabled, true))
          .all();

        const verification = verifyPluginArtifact({
          bytes,
          expectedSha256: manifest.sha256 ?? '',
          signature: manifest.signature,
          publisherKeyId: manifest.publisherKeyId,
          trustedKeys,
        });

        const existingApproval = db
          .select()
          .from(schema.approvedPluginArtifacts)
          .where(
            and(
              eq(schema.approvedPluginArtifacts.registrySource, entry.registrySource),
              eq(schema.approvedPluginArtifacts.pluginId, pluginId),
              eq(schema.approvedPluginArtifacts.version, version),
              eq(schema.approvedPluginArtifacts.sha256, verification.computedSha256),
            ),
          )
          .get();

        const configFields =
          manifest.configFields ??
          manifest.configSchema?.configFields ??
          (manifest.config ?? []).map((name) => ({ name, required: true }));
        const secretFields =
          manifest.secretFields ??
          manifest.configSchema?.secretFields ??
          (manifest.secrets ?? []).map((name) => ({ name, required: true }));

        return c.json({
          status: verification.status,
          trustState: verification.status,
          alreadyApproved: Boolean(existingApproval),
          registryId: entry.registryId,
          registryName: entry.registryName,
          registrySource: entry.registrySource,
          pluginId,
          name: manifest.name ?? pluginId,
          version,
          sha256: verification.computedSha256,
          computedSha256: verification.computedSha256,
          expectedSha256: verification.expectedSha256,
          keyId: verification.matchedKeyId ?? null,
          matchedKeyId: verification.matchedKeyId ?? null,
          publisherName: verification.matchedPublisherName ?? null,
          matchedPublisherName: verification.matchedPublisherName ?? null,
          requestedAccess: manifest.requestedAccess ?? [],
          configFields,
          secretFields,
          reason: verification.reason,
          warning: HOST_PROCESS_WARNING,
        });
      },
    )

    .post(
      '/api/plugins/install',
      rpcInput<{
        json: {
          registryId: string;
          pluginId: string;
          version?: string;
          config?: Record<string, string>;
          secrets?: Record<string, string>;
          proxyRef?: string | null;
          approveUnsigned?: boolean;
          expectedSha256?: string;
        };
      }>(),
      async (c) => {
        const body = await c.req.json();
        const registryId = String(body.registryId ?? '').trim();
        const pluginId = String(body.pluginId ?? '').trim();
        const requestedVersion = body.version !== undefined ? String(body.version).trim() : undefined;
        if (!registryId || !pluginId) {
          return c.json({ error: 'registryId and pluginId are required' }, 400);
        }

        let entry = runtime.pluginHost.getCatalogEntry(registryId, pluginId);
        if (!entry) {
          if (registryId === 'builtin') {
            const starterCatalogUrl = new URL('../../../packages/mcp-gateway/src/starter-plugins/catalog.json', import.meta.url);
            await runtime.pluginHost.loadRegistryForId('builtin', 'Built-in Starter', starterCatalogUrl).catch(() => []);
          } else {
            const reg = db.select().from(schema.pluginRegistries).where(eq(schema.pluginRegistries.id, registryId)).get();
            if (reg) {
              await runtime.pluginHost.loadRegistryForId(reg.id, reg.name, reg.source).catch(() => []);
            }
          }
          entry = runtime.pluginHost.getCatalogEntry(registryId, pluginId);
        }
        if (!entry) {
          return c.json({ error: `Plugin "${pluginId}" not found in registry "${registryId}"` }, 404);
        }

        const { manifest } = entry;
        const version = manifest.version ?? '0.0.0';
        if (requestedVersion && version !== requestedVersion) {
          return c.json({ error: `Requested version "${requestedVersion}" does not match catalog version "${version}"` }, 404);
        }

        let bytes: Uint8Array;
        try {
          const resolved = await runtime.pluginHost.resolveArtifactBytes(entry);
          bytes = resolved.bytes;
        } catch (err) {
          return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
        }

        const trustedKeys = db
          .select()
          .from(schema.trustedPublisherKeys)
          .where(eq(schema.trustedPublisherKeys.enabled, true))
          .all();

        const verification = verifyPluginArtifact({
          bytes,
          expectedSha256: manifest.sha256 ?? '',
          signature: manifest.signature,
          publisherKeyId: manifest.publisherKeyId,
          trustedKeys,
        });

        if (
          verification.status === 'blocked_hash_mismatch' ||
          verification.status === 'blocked_invalid_signature'
        ) {
          return c.json(
            {
              error: verification.reason,
              status: verification.status,
              verification,
            },
            403,
          );
        }

        if (verification.status === 'unsigned_requires_approval') {
          const existingApproval = db
            .select()
            .from(schema.approvedPluginArtifacts)
            .where(
              and(
                eq(schema.approvedPluginArtifacts.registrySource, entry.registrySource),
                eq(schema.approvedPluginArtifacts.pluginId, pluginId),
                eq(schema.approvedPluginArtifacts.version, version),
                eq(schema.approvedPluginArtifacts.sha256, verification.computedSha256),
              ),
            )
            .get();

          if (!existingApproval) {
            const expectedSha256Normalized =
              typeof body.expectedSha256 === 'string' && body.expectedSha256.trim()
                ? body.expectedSha256.trim().toLowerCase().replace(/^sha256:/, '')
                : null;
            const hashMatchesRequest =
              !expectedSha256Normalized || expectedSha256Normalized === verification.computedSha256;

            if (body.approveUnsigned !== true || !hashMatchesRequest) {
              return c.json(
                {
                  error: 'Unsigned plugin requires explicit operator approval for this exact artifact hash',
                  status: 'unsigned_requires_approval',
                  verification,
                },
                403,
              );
            }

            db.insert(schema.approvedPluginArtifacts)
              .values({
                id: `appr-art-${crypto.randomUUID().slice(0, 8)}`,
                registrySource: entry.registrySource,
                pluginId,
                version,
                sha256: verification.computedSha256,
                approvedByUserId: 'operator',
                approvedAt: new Date().toISOString(),
              })
              .run();
          }
        }

        // Ensure pluginHost's active registry map points to this exact registryId's entry before configuring
        await runtime.pluginHost.loadRegistryForId(entry.registryId, entry.registryName, entry.registrySource);

        const configValues: Record<string, string> = {};
        if (body.config && typeof body.config === 'object') {
          for (const [k, v] of Object.entries(body.config)) {
            if (v !== undefined && v !== null) configValues[k] = String(v);
          }
        }
        if (body.secrets && typeof body.secrets === 'object') {
          for (const [k, v] of Object.entries(body.secrets)) {
            if (v !== undefined && v !== null) configValues[k] = String(v);
          }
        }

        const proxyRef = body.proxyRef ? String(body.proxyRef) : null;
        try {
          await runtime.pluginHost.configure(
            pluginId,
            configValues,
            getOAuthSecretKey(),
            undefined,
            runtime.getProxiedFetch(proxyRef),
            verification.computedSha256,
          );
        } catch (err) {
          return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
        }

        const storedConfig = runtime.pluginHost.configurations.get(pluginId);
        const configJson = JSON.stringify({
          ...(storedConfig?.config ?? {}),
          ...(storedConfig?.secrets ?? {}),
        });
        const trustState = verification.status === 'verified' ? 'verified' : 'approved_unsigned';
        const existingPlugin = db
          .select()
          .from(schema.plugins)
          .where(eq(schema.plugins.name, pluginId))
          .get();

        if (existingPlugin) {
          const updated = {
            ...existingPlugin,
            enabled: true,
            configJson,
            proxyRef,
            version,
            sha256: verification.computedSha256,
            registryId,
            trustState,
            publisherKeyId: verification.matchedKeyId ?? null,
          };
          db.update(schema.plugins).set(updated).where(eq(schema.plugins.id, existingPlugin.id)).run();
          return c.json({ plugin: updated, verification }, 201);
        }

        const record = {
          id: `plugin-${crypto.randomUUID().slice(0, 8)}`,
          name: pluginId,
          enabled: true,
          configJson,
          proxyRef,
          version,
          sha256: verification.computedSha256,
          registryId,
          trustState,
          publisherKeyId: verification.matchedKeyId ?? null,
          createdAt: new Date().toISOString(),
        };
        db.insert(schema.plugins).values(record).run();
        return c.json({ plugin: record, verification }, 201);
      },
    )

    // Tool Proxies & Proxy Groups
    .get('/api/tools/proxies', (c) => {
      const proxies = db.select().from(schema.toolProxies).all().map((p) => ({
        id: p.id,
        name: p.name,
        url: p.url,
        enabled: p.enabled,
        hasAuth: Boolean(p.usernameEnc || p.passwordEnc),
        createdAt: p.createdAt,
      }));
      const groups = db.select().from(schema.toolProxyGroups).all().map((g) => {
        let proxyIds: string[] = [];
        try {
          const parsed = JSON.parse(g.proxyIdsJson || '[]');
          if (Array.isArray(parsed)) proxyIds = parsed.map(String);
        } catch {
          proxyIds = [];
        }
        return {
          id: g.id,
          name: g.name,
          strategy: g.strategy === 'round-robin' ? 'round-robin' : 'failover',
          proxyIds,
          enabled: g.enabled,
          createdAt: g.createdAt,
        };
      });
      return c.json({ proxies, groups });
    })
    .post(
      '/api/tools/proxies',
      rpcInput<{ json: { name: string; url: string; username?: string; password?: string; enabled?: boolean } }>(),
      async (c) => {
        const body = await c.req.json();
        const name = String(body.name ?? '').trim();
        const url = String(body.url ?? '').trim();
        if (!name || !url) return c.json({ error: 'Name and proxy URL are required' }, 400);
        try {
          validateProxyUrl(url);
        } catch (err) {
          return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
        }
        const key = getOAuthSecretKey();
        const username = String(body.username ?? '').trim();
        const password = String(body.password ?? '');
        const record = {
          id: `proxy-${crypto.randomUUID().slice(0, 8)}`,
          name,
          url,
          usernameEnc: username ? encryptSecret(username, key) : null,
          passwordEnc: password ? encryptSecret(password, key) : null,
          enabled: body.enabled ?? true,
          createdAt: new Date().toISOString(),
        };
        db.insert(schema.toolProxies).values(record).run();
        runtime.syncToolsFromDb();
        return c.json(
          {
            proxy: {
              id: record.id,
              name: record.name,
              url: record.url,
              enabled: record.enabled,
              hasAuth: Boolean(record.usernameEnc || record.passwordEnc),
              createdAt: record.createdAt,
            },
          },
          201,
        );
      },
    )
    .patch(
      '/api/tools/proxies/:id',
      rpcInput<{ json: { name?: string; url?: string; username?: string | null; password?: string | null; enabled?: boolean } }>(),
      async (c) => {
        const id = c.req.param('id');
        const body = await c.req.json();
        const existing = db.select().from(schema.toolProxies).where(eq(schema.toolProxies.id, id)).get();
        if (!existing) return c.json({ error: 'Proxy not found' }, 404);
        if (body.url !== undefined) {
          try {
            validateProxyUrl(String(body.url));
          } catch (err) {
            return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
          }
        }
        const key = getOAuthSecretKey();
        const updated = {
          ...existing,
          ...(body.name !== undefined ? { name: String(body.name).trim() || existing.name } : {}),
          ...(body.url !== undefined ? { url: String(body.url).trim() } : {}),
          ...(body.enabled !== undefined ? { enabled: Boolean(body.enabled) } : {}),
          ...(body.username !== undefined
            ? { usernameEnc: body.username ? encryptSecret(String(body.username).trim(), key) : null }
            : {}),
          ...(body.password !== undefined
            ? { passwordEnc: body.password ? encryptSecret(String(body.password), key) : null }
            : {}),
        };
        db.update(schema.toolProxies).set(updated).where(eq(schema.toolProxies.id, id)).run();
        runtime.syncToolsFromDb();
        return c.json({
          proxy: {
            id: updated.id,
            name: updated.name,
            url: updated.url,
            enabled: updated.enabled,
            hasAuth: Boolean(updated.usernameEnc || updated.passwordEnc),
            createdAt: updated.createdAt,
          },
        });
      },
    )
    .delete('/api/tools/proxies/:id', (c) => {
      db.delete(schema.toolProxies).where(eq(schema.toolProxies.id, c.req.param('id'))).run();
      runtime.syncToolsFromDb();
      return c.json({ deleted: true });
    })
    .post('/api/tools/proxies/:id/test', async (c) => {
      const id = c.req.param('id');
      const target = runtime.resolveProxyTarget(`proxy:${id}`);
      if (target.kind !== 'proxy') return c.json({ error: 'Proxy not found' }, 404);
      const started = Date.now();
      try {
        const res = await fetchViaSingleProxy(target.proxy, 'https://1.1.1.1/cdn-cgi/trace', {
          method: 'GET',
          signal: AbortSignal.timeout(8_000),
        });
        return c.json({ ok: res.ok, status: res.status, latencyMs: Date.now() - started });
      } catch (err) {
        return c.json({
          ok: false,
          latencyMs: Date.now() - started,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    })
    .post(
      '/api/tools/proxy-groups',
      rpcInput<{ json: { name: string; strategy?: 'failover' | 'round-robin'; proxyIds?: string[]; enabled?: boolean } }>(),
      async (c) => {
        const body = await c.req.json();
        const name = String(body.name ?? '').trim();
        if (!name) return c.json({ error: 'Group name is required' }, 400);
        const strategy = body.strategy === 'round-robin' ? 'round-robin' : 'failover';
        const proxyIds = Array.isArray(body.proxyIds) ? body.proxyIds.map(String) : [];
        const record = {
          id: `pgroup-${crypto.randomUUID().slice(0, 8)}`,
          name,
          strategy,
          proxyIdsJson: JSON.stringify(proxyIds),
          enabled: body.enabled ?? true,
          createdAt: new Date().toISOString(),
        };
        db.insert(schema.toolProxyGroups).values(record).run();
        runtime.syncToolsFromDb();
        return c.json(
          {
            group: {
              id: record.id,
              name: record.name,
              strategy,
              proxyIds,
              enabled: record.enabled,
              createdAt: record.createdAt,
            },
          },
          201,
        );
      },
    )
    .patch(
      '/api/tools/proxy-groups/:id',
      rpcInput<{ json: { name?: string; strategy?: 'failover' | 'round-robin'; proxyIds?: string[]; enabled?: boolean } }>(),
      async (c) => {
        const id = c.req.param('id');
        const body = await c.req.json();
        const existing = db.select().from(schema.toolProxyGroups).where(eq(schema.toolProxyGroups.id, id)).get();
        if (!existing) return c.json({ error: 'Proxy group not found' }, 404);
        const strategy =
          body.strategy !== undefined
            ? body.strategy === 'round-robin'
              ? 'round-robin'
              : 'failover'
            : existing.strategy === 'round-robin'
              ? 'round-robin'
              : 'failover';
        const proxyIds =
          body.proxyIds !== undefined
            ? (Array.isArray(body.proxyIds) ? body.proxyIds.map(String) : [])
            : (() => {
                try {
                  const p = JSON.parse(existing.proxyIdsJson || '[]');
                  return Array.isArray(p) ? p.map(String) : [];
                } catch {
                  return [];
                }
              })();
        const updated = {
          ...existing,
          ...(body.name !== undefined ? { name: String(body.name).trim() || existing.name } : {}),
          strategy,
          proxyIdsJson: JSON.stringify(proxyIds),
          ...(body.enabled !== undefined ? { enabled: Boolean(body.enabled) } : {}),
        };
        db.update(schema.toolProxyGroups).set(updated).where(eq(schema.toolProxyGroups.id, id)).run();
        runtime.syncToolsFromDb();
        return c.json({
          group: {
            id: updated.id,
            name: updated.name,
            strategy,
            proxyIds,
            enabled: updated.enabled,
            createdAt: updated.createdAt,
          },
        });
      },
    )
    .delete('/api/tools/proxy-groups/:id', (c) => {
      db.delete(schema.toolProxyGroups).where(eq(schema.toolProxyGroups.id, c.req.param('id'))).run();
      runtime.syncToolsFromDb();
      return c.json({ deleted: true });
    })
    .post('/api/tools/proxy-groups/:id/test', async (c) => {
      const id = c.req.param('id');
      const target = runtime.resolveProxyTarget(`group:${id}`);
      if (target.kind !== 'group') return c.json({ error: 'Proxy group not found' }, 404);
      const enabledMembers = target.group.proxies.filter((p) => p.enabled);
      if (enabledMembers.length === 0) {
        return c.json({ ok: false, results: [], error: 'No enabled proxies in group' });
      }
      const results = await Promise.all(
        enabledMembers.map(async (member) => {
          const started = Date.now();
          try {
            const res = await fetchViaSingleProxy(member, 'https://1.1.1.1/cdn-cgi/trace', {
              method: 'GET',
              signal: AbortSignal.timeout(8_000),
            });
            return { proxyId: member.id, name: member.name, ok: res.ok, latencyMs: Date.now() - started };
          } catch (err) {
            return {
              proxyId: member.id,
              name: member.name,
              ok: false,
              latencyMs: Date.now() - started,
              error: err instanceof Error ? err.message : String(err),
            };
          }
        }),
      );
      return c.json({ ok: results.some((r) => r.ok), results });
    })

    .get('/api/tools/web-search', (c) =>
      c.json({ providers: db.select().from(schema.webSearchProviders).all().filter((provider) => !({ 'ws-searxng': 'http://searxng.home.lab', 'ws-firecrawl': 'https://mcp.firecrawl.dev', 'ws-exa': 'https://mcp.exa.ai' } as Record<string, string>)[provider.id] || ({ 'ws-searxng': 'http://searxng.home.lab', 'ws-firecrawl': 'https://mcp.firecrawl.dev', 'ws-exa': 'https://mcp.exa.ai' } as Record<string, string>)[provider.id] !== provider.endpoint).map(serializeSearchProvider) }),
    )
    .post('/api/tools/web-search', rpcInput<{ json: { name: string; kind: string; endpoint?: string; token?: string; proxyRef?: string | null; allowInsecureCerts?: boolean } }>(), async (c) => {
      const body = await c.req.json();
      const name = String(body.name ?? '').trim();
      const defaultMcpEndpoints: Record<string, string> = {
        firecrawl: 'https://mcp.firecrawl.dev/v2/mcp',
        exa: 'https://mcp.exa.ai/mcp',
      };
      const rawEndpoint = String(body.endpoint ?? '').trim();
      const endpoint = rawEndpoint || defaultMcpEndpoints[String(body.kind ?? '')] || '';
      if (!name || !endpoint || !['searxng', 'firecrawl', 'exa'].includes(body.kind)) return c.json({ error: 'Name, provider type, and endpoint are required' }, 400);
      try { const url = new URL(endpoint); if (!['http:', 'https:'].includes(url.protocol)) throw new Error(); } catch { return c.json({ error: 'Enter a valid HTTP or HTTPS URL' }, 400); }
      const provider = { id: `search-${crypto.randomUUID()}`, name, kind: body.kind, endpoint, active: false, tokenEnc: body.token?.trim() && body.kind !== 'searxng' ? encryptSecret(body.token.trim(), getOAuthSecretKey()) : null, proxyRef: body.proxyRef ? String(body.proxyRef) : null, allowInsecureCerts: Boolean(body.allowInsecureCerts), createdAt: new Date().toISOString() };
      db.insert(schema.webSearchProviders).values(provider).run();
      runtime.syncToolsFromDb();
      return c.json({ provider: serializeSearchProvider(provider) }, 201);
    })
    .patch('/api/tools/web-search/:id', rpcInput<{ json: Partial<Pick<typeof schema.webSearchProviders.$inferSelect, 'active' | 'endpoint' | 'proxyRef' | 'allowInsecureCerts'>> & { token?: string | null } }>(), async (c) => {
      const id = c.req.param('id');
      const body = await c.req.json();
      const existing = db.select().from(schema.webSearchProviders).where(eq(schema.webSearchProviders.id, id)).get();
      if (!existing) return c.json({ error: 'Web search provider not found' }, 404);
      db.transaction((tx) => {
        if (body.active) tx.update(schema.webSearchProviders).set({ active: false }).run();
        tx.update(schema.webSearchProviders)
          .set({
            ...(body.token !== undefined ? { tokenEnc: body.token && existing.kind !== 'searxng' ? encryptSecret(body.token, getOAuthSecretKey()) : null } : {}),
            ...(body.active !== undefined ? { active: Boolean(body.active) } : {}),
            ...(body.endpoint !== undefined ? { endpoint: String(body.endpoint) } : {}),
            ...(body.proxyRef !== undefined ? { proxyRef: body.proxyRef ? String(body.proxyRef) : null } : {}),
            ...(body.allowInsecureCerts !== undefined ? { allowInsecureCerts: Boolean(body.allowInsecureCerts) } : {}),
          })
          .where(eq(schema.webSearchProviders.id, id))
          .run();
      });
      runtime.syncToolsFromDb();
      return c.json({ providers: db.select().from(schema.webSearchProviders).all().map(serializeSearchProvider) });
    })

    .get('/api/audit-logs', (c) => c.json({ logs: db.select().from(schema.auditLogs).all() }))
    .get('/api/usage', (c) => {
      const harnessFilter = c.req.query('harness');
      const sessionFilter = c.req.query('sessionId');
      const all = db.select().from(schema.usageRecords).all();
      const records = all.filter(
        (r) =>
          (!harnessFilter || r.harness === harnessFilter) &&
          (!sessionFilter || r.sessionId === sessionFilter),
      );
      const totals = records.reduce(
        (acc, r) => ({
          inputTokens: acc.inputTokens + r.inputTokens,
          outputTokens: acc.outputTokens + r.outputTokens,
          cacheReadInputTokens: acc.cacheReadInputTokens + r.cacheReadInputTokens,
          cacheCreationInputTokens: acc.cacheCreationInputTokens + r.cacheCreationInputTokens,
          totalCostUsd: acc.totalCostUsd + (r.totalCostUsd ? Number(r.totalCostUsd) : 0),
        }),
        {
          inputTokens: 0,
          outputTokens: 0,
          cacheReadInputTokens: 0,
          cacheCreationInputTokens: 0,
          totalCostUsd: 0,
        },
      );
      return c.json({ records, totals });
    })

    .get('/api/model-pricing', (c) => {
      const rows = db.select().from(schema.modelPricing).all();
      return c.json({ pricing: rows.map(toModelPricingEntry) });
    })

    .put('/api/model-pricing', async (c) => {
      const body = (await c.req.json().catch(() => null)) as {
        harness?: unknown;
        modelId?: unknown;
        inputPerMillionUsd?: unknown;
        outputPerMillionUsd?: unknown;
        cacheReadPerMillionUsd?: unknown;
        cacheWritePerMillionUsd?: unknown;
      } | null;
      const harness = typeof body?.harness === 'string' ? body.harness.trim() : '';
      const modelId = typeof body?.modelId === 'string' ? body.modelId.trim() : '';
      if (!harness || !modelId) {
        return c.json({ error: 'harness and modelId are required' }, 400);
      }
      const inputPrice = parseRequiredPrice(body?.inputPerMillionUsd);
      const outputPrice = parseRequiredPrice(body?.outputPerMillionUsd);
      if (inputPrice === null || outputPrice === null) {
        return c.json({ error: 'inputPerMillionUsd and outputPerMillionUsd must be non-negative numbers' }, 400);
      }
      const cacheReadPrice = parseOptionalPrice(body?.cacheReadPerMillionUsd);
      const cacheWritePrice = parseOptionalPrice(body?.cacheWritePerMillionUsd);
      const updatedAt = new Date().toISOString();
      db.insert(schema.modelPricing)
        .values({
          harness,
          modelId,
          inputPerMillionUsd: String(inputPrice),
          outputPerMillionUsd: String(outputPrice),
          cacheReadPerMillionUsd: cacheReadPrice === null ? null : String(cacheReadPrice),
          cacheWritePerMillionUsd: cacheWritePrice === null ? null : String(cacheWritePrice),
          updatedAt,
        })
        .onConflictDoUpdate({
          target: [schema.modelPricing.harness, schema.modelPricing.modelId],
          set: {
            inputPerMillionUsd: String(inputPrice),
            outputPerMillionUsd: String(outputPrice),
            cacheReadPerMillionUsd: cacheReadPrice === null ? null : String(cacheReadPrice),
            cacheWritePerMillionUsd: cacheWritePrice === null ? null : String(cacheWritePrice),
            updatedAt,
          },
        })
        .run();
      return c.json({
        pricing: {
          harness,
          modelId,
          inputPerMillionUsd: inputPrice,
          outputPerMillionUsd: outputPrice,
          cacheReadPerMillionUsd: cacheReadPrice,
          cacheWritePerMillionUsd: cacheWritePrice,
          updatedAt,
        },
      });
    })

    .delete('/api/model-pricing', (c) => {
      const harness = c.req.query('harness')?.trim() || '';
      const modelId = c.req.query('modelId')?.trim() || '';
      if (!harness || !modelId) {
        return c.json({ error: 'harness and modelId query params are required' }, 400);
      }
      db.delete(schema.modelPricing)
        .where(
          and(
            eq(schema.modelPricing.harness, harness),
            eq(schema.modelPricing.modelId, modelId),
          ),
        )
        .run();
      return c.json({ deleted: true });
    })

    .get('/api/statistics', (c) => {
      const range = normalizeStatisticsRange(c.req.query('range'));
      const harnessFilter = c.req.query('harness')?.trim() || null;
      const records = db.select().from(schema.usageRecords).all();
      const pricingRows = db.select().from(schema.modelPricing).all().map(toModelPricingEntry);
      const stats = buildStatistics({
        records,
        pricing: pricingRows,
        range,
        harnessFilter,
      });
      return c.json(stats);
    })

    .get('/api/sessions/:id/usage', (c) => {
      const id = c.req.param('id');
      const existing = db.select({ id: schema.chatSessions.id }).from(schema.chatSessions).where(eq(schema.chatSessions.id, id)).get();
      if (!existing) return c.json({ error: 'Session not found' }, 404);
      const runs = db
        .select()
        .from(schema.runUsageRecords)
        .where(eq(schema.runUsageRecords.sessionId, id))
        .orderBy(asc(schema.runUsageRecords.createdAt))
        .all();
      const totals = runs.reduce(
        (acc, r) => ({
          inputTokens: acc.inputTokens + r.inputTokens,
          outputTokens: acc.outputTokens + r.outputTokens,
          cacheReadTokens: acc.cacheReadTokens + r.cacheReadTokens,
          cacheWriteTokens: acc.cacheWriteTokens + r.cacheWriteTokens,
        }),
        { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
      );
      return c.json({ sessionId: id, totals, runs });
    })

    .get('/api/harnesses/antigravity/quota', async (c) => {
      const connectionId = c.req.query('connectionId') || 'antigravity';
      const refresh = c.req.query('refresh');
      if (refresh === '1' || refresh === 'true') {
        runtime.harnessAuth.clearAntigravityUsageCache(connectionId);
      }
      const conn = resolveConnection(connectionId);
      const liveAuth = await runtime.harnessAuth.checkStatus('antigravity', connectionId).catch(() => null);
      const isContainerStopped =
        !liveAuth ||
        (!liveAuth.authenticated &&
          /cannot connect to the docker daemon|no such container|is not running|docker: command not found|ENOENT/i.test(
            liveAuth.authStatus,
          ));
      if (!isContainerStopped && liveAuth) saveLastAuth(connectionId, liveAuth);
      const authInfo = !isContainerStopped ? liveAuth : parseLastAuth(conn?.lastAuthJson) ?? liveAuth;
      return c.json({
        harness: 'antigravity',
        connectionId,
        authenticated: Boolean(authInfo?.authenticated),
        summary: authInfo?.usageLimits?.summary ?? 'Antigravity Account Quota',
        windows: (authInfo?.usageLimits?.windows ?? []).map((w) => ({
          label: w.label,
          usedPercent: w.usedPercent ?? 0,
          remainingPercent: Math.max(0, Math.min(100, 100 - (w.usedPercent ?? 0))),
          resetsAt: w.resetsAt,
        })),
        fetchedAt: new Date().toISOString(),
      });
    })

    // Connectors
    .get('/api/connectors', (c) => {
      const list = db.select().from(schema.connectors).all().map(({ tokenHash: _, ...rest }) => { const live = runtime.connectorHub.connectors.find(c => c.id === rest.id); return { ...rest, status: live ? 'online' : 'offline', exposedToolsJson: JSON.stringify(live?.servers.flatMap(s => s.tools) ?? []), lastSeenAt: live ? new Date(live.lastSeen).toISOString() : rest.lastSeenAt }; });
      return c.json({ connectors: list });
    })

    .post('/api/connectors', rpcInput<{ json: { name?: string } }>(), async (c) => {
      const body = await c.req.json();
      const rawToken = `ern_conn_${randomBytes(18).toString('hex')}`;
      const record = {
        id: `conn-${crypto.randomUUID().slice(0, 8)}`,
        name: String(body.name ?? 'Personal Machine'),
        tokenHash: hashToken(rawToken),
        status: 'offline',
        exposedToolsJson: '[]',
        lastSeenAt: null,
        createdAt: new Date().toISOString(),
      };
      db.insert(schema.connectors).values(record).run();
      const { tokenHash: _, ...safeRecord } = record;
      return c.json({ connector: safeRecord, pairingToken: rawToken }, 201);
    })

    .delete('/api/connectors/:id', (c) => {
      const id = c.req.param('id');
      db.delete(schema.connectors).where(eq(schema.connectors.id, id)).run();
      (runtime.connectorHub as { disconnect?: (id: string) => void }).disconnect?.(id);
      broadcast('connector:updated', { id, deleted: true });
      return c.json({ deleted: true });
    })

    // Sandboxes & Harness Login
    .get('/api/sandboxes', async (c) => {
      const connections = listConnections();
      const statuses = await runtime.dockerManager.listStatuses(connections.map((conn) => conn.id));
      const sandboxes = await Promise.all(
        connections.map(async (conn) => {
          const status = statuses[conn.id] ?? 'missing';
          const adapter = runtime.adapters.get(conn.id);
          const models = status === 'running' && adapter
            ? await adapter.listModels().catch(() => [])
            : [];
          const liveAuth = status === 'running'
            ? await runtime.harnessAuth.checkStatus(conn.kind, conn.id).catch(() => null)
            : null;
          if (liveAuth) saveLastAuth(conn.id, liveAuth);
          const authInfo = liveAuth ?? parseLastAuth(conn.lastAuthJson);
          const modelPrefsRows = db
            .select()
            .from(schema.harnessModelPreferences)
            .where(eq(schema.harnessModelPreferences.connectionId, conn.id))
            .all();
          const modelContextTiers: Record<string, ContextTier> = {};
          for (const row of modelPrefsRows) {
            if (validTier(row.contextTier)) modelContextTiers[row.modelId] = row.contextTier;
          }
          return {
            harness: conn.id,
            kind: conn.kind,
            name: conn.name,
            isDefault: conn.isDefault,
            defaultContextTier: conn.defaultContextTier,
            modelContextTiers,
            egressDomains: conn.egressDomains,
            usagePollMinutes: conn.usagePollMinutes,
            status,
            models,
            added: conn.added,
            authenticated: authInfo?.authenticated ?? false,
            authStatus: authInfo?.authStatus ?? (status === 'running' ? 'Login status unavailable' : 'Sandbox stopped'),
            usageLimits: authInfo?.usageLimits,
          };
        }),
      );
      return c.json({ sandboxes });
    })
    .post('/api/sandboxes/connections', rpcInput<{ json: { kind: Harness; name: string; egressDomains?: string[] } }>(), async (c) => {
      const body = await c.req.json().catch(() => ({}));
      const kind = body.kind;
      if (!validHarness(kind)) return c.json({ error: 'Unknown harness kind' }, 400);
      const name = String(body.name ?? '').trim();
      if (!name) return c.json({ error: 'Connection name is required' }, 400);
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'custom';
      let id = `${kind}-${slug}`;
      let suffix = 2;
      while (resolveConnection(id)) {
        id = `${kind}-${slug}-${suffix++}`;
      }
      const egressDomains = Array.isArray(body.egressDomains)
        ? body.egressDomains.map((d: unknown) => String(d).trim()).filter(Boolean)
        : [];
      const now = new Date().toISOString();
      db.insert(schema.harnessConnections)
        .values({
          id,
          kind,
          name,
          egressDomainsJson: JSON.stringify(egressDomains),
          usagePollMinutes: 5,
          added: true,
          isDefault: false,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      runtime.syncConnectionsFromDb();
      return c.json({ connection: resolveConnection(id) }, 201);
    })
    .patch('/api/sandboxes/:harness', rpcInput<{ json: { name?: string; egressDomains?: string[]; usagePollMinutes?: number; defaultContextTier?: ContextTier } }>(), async (c) => {
      const conn = resolveConnection(c.req.param('harness'));
      if (!conn) return c.json({ error: 'Unknown harness connection' }, 404);
      const body = await c.req.json().catch(() => ({}));
      const updates: Partial<typeof schema.harnessConnections.$inferInsert> = {
        updatedAt: new Date().toISOString(),
      };
      if (typeof body.name === 'string' && body.name.trim()) updates.name = body.name.trim();
      if (Array.isArray(body.egressDomains)) {
        updates.egressDomainsJson = JSON.stringify(
          body.egressDomains.map((d: unknown) => String(d).trim()).filter(Boolean),
        );
      }
      if (body.usagePollMinutes !== undefined) {
        const mins = Number(body.usagePollMinutes);
        if (!Number.isFinite(mins) || mins < 0 || mins > 1440) {
          return c.json({ error: 'usagePollMinutes must be between 0 and 1440' }, 400);
        }
        updates.usagePollMinutes = mins;
      }
      if (body.defaultContextTier !== undefined) {
        if (!validTier(body.defaultContextTier)) {
          return c.json({ error: 'Invalid defaultContextTier' }, 400);
        }
        updates.defaultContextTier = body.defaultContextTier;
      }
      db.update(schema.harnessConnections).set(updates).where(eq(schema.harnessConnections.id, conn.id)).run();
      runtime.syncConnectionsFromDb();
      return c.json({ connection: resolveConnection(conn.id) });
    })
    .put('/api/sandboxes/:harness/model-context-tier', rpcInput<{ json: { modelId: string; contextTier: ContextTier | null } }>(), async (c) => {
      const conn = resolveConnection(c.req.param('harness'));
      if (!conn) return c.json({ error: 'Unknown harness connection' }, 404);
      const body = await c.req.json().catch(() => ({}));
      const modelId = typeof body.modelId === 'string' ? body.modelId.trim() : '';
      if (!modelId) return c.json({ error: 'modelId is required' }, 400);
      if (body.contextTier === null) {
        db.delete(schema.harnessModelPreferences)
          .where(
            and(
              eq(schema.harnessModelPreferences.connectionId, conn.id),
              eq(schema.harnessModelPreferences.modelId, modelId),
            ),
          )
          .run();
        return c.json({ connectionId: conn.id, modelId, contextTier: null });
      }
      if (!validTier(body.contextTier)) {
        return c.json({ error: 'Invalid contextTier' }, 400);
      }
      const now = new Date().toISOString();
      db.insert(schema.harnessModelPreferences)
        .values({
          connectionId: conn.id,
          modelId,
          contextTier: body.contextTier,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [schema.harnessModelPreferences.connectionId, schema.harnessModelPreferences.modelId],
          set: { contextTier: body.contextTier, updatedAt: now },
        })
        .run();
      return c.json({ connectionId: conn.id, modelId, contextTier: body.contextTier });
    })
    .delete('/api/sandboxes/:harness', async (c) => {
      const conn = resolveConnection(c.req.param('harness'));
      if (!conn) return c.json({ error: 'Unknown harness connection' }, 404);
      await runtime.dockerManager.stopInstance(conn.id).catch(() => {});
      if (conn.isDefault) {
        db.update(schema.harnessConnections)
          .set({ added: false, updatedAt: new Date().toISOString() })
          .where(eq(schema.harnessConnections.id, conn.id))
          .run();
      } else {
        db.delete(schema.harnessConnections).where(eq(schema.harnessConnections.id, conn.id)).run();
        runtime.adapters.delete(conn.id);
      }
      runtime.syncConnectionsFromDb();
      return c.json({ deleted: true, id: conn.id });
    })
    .post('/api/sandboxes/:harness/add', async (c) => {
      const conn = resolveConnection(c.req.param('harness'));
      if (!conn) return c.json({ error: 'Unknown harness' }, 400);
      addHarness(conn.id);
      return c.json({ added: true });
    })
    .post('/api/sandboxes/:harness/start', rpcInput<{ json: { agentId?: string } }>(), async (c) => {
      const conn = resolveConnection(c.req.param('harness')); if (!conn) return c.json({ error: 'Unknown harness' }, 400);
      const body = await c.req.json().catch(() => ({}));
      const agentId = String(body.agentId ?? 'default');
      const identityDir = runtime.getAgentWorkspaceDir(agentId);
      mkdirSync(identityDir, { recursive: true });
      try {
        const name = await runtime.dockerManager.startInstance(conn.kind, agentId, identityDir, conn.id);
        addHarness(conn.id);
        broadcast('sandbox:status', { harness: conn.id, status: 'running' }); return c.json({ sandbox: { harness: conn.id, status: 'running' as const, name } });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (/Unable to find image/i.test(message)) {
          const image = `erneste-${conn.kind}:latest`;
          return c.json({ error: `Sandbox image '${image}' is not built locally. Build erneste-base and ${image} from packages/sandbox/docker/.` }, 400);
        }
        return c.json({ error: message }, 500);
      }
    })
    .post('/api/sandboxes/:harness/stop', async (c) => {
      const conn = resolveConnection(c.req.param('harness')); if (!conn) return c.json({ error: 'Unknown harness' }, 400);
      await runtime.dockerManager.stopInstance(conn.id); broadcast('sandbox:status', { harness: conn.id, status: 'stopped' }); return c.json({ sandbox: { harness: conn.id, status: 'stopped' as const } });
    })
    .post('/api/sandboxes/:harness/login', rpcInput<{ json: { apiKey?: string } }>(), async (c) => {
      const conn = resolveConnection(c.req.param('harness')); if (!conn) return c.json({ error: 'Unknown harness' }, 400);
      const body = await c.req.json().catch(() => ({})); const result = await runtime.harnessAuth.login(conn.kind, body.apiKey, conn.id); addHarness(conn.id); return c.json({ harness: conn.id, ...result });
    })
    .post('/api/sandboxes/:harness/login/start', async (c) => {
      const conn = resolveConnection(c.req.param('harness')); if (!conn) return c.json({ error: 'Unknown harness' }, 400);
      const existing = interactiveLogins.get(conn.id);
      if (existing) {
        try { existing.session.cancel(); } catch {}
        interactiveLogins.delete(conn.id);
      }
      const containerName = `erneste-${conn.id}`;
      const session = startInteractiveLogin(conn.kind, containerName);
      const entry: {
        session: HarnessLoginSession;
        output: string;
        done: boolean;
        exitCode: number | null;
        url?: string;
      } = { session, output: '', done: false, exitCode: null };
      const extractUrl = (text: string) => {
        const match = text.match(/https:\/\/[^\s"'<>]+/);
        if (match && !entry.url) entry.url = match[0];
      };
      session.onStdout((chunk) => { entry.output += chunk; extractUrl(entry.output); });
      session.onStderr((chunk) => { entry.output += chunk; extractUrl(entry.output); });
      session.exit.then((code) => { entry.done = true; entry.exitCode = code; }).catch(() => { entry.done = true; entry.exitCode = 1; });
      interactiveLogins.set(conn.id, entry);
      addHarness(conn.id);
      const deadline = Date.now() + 2500;
      while (!entry.done && !entry.url && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 100));
      }
      return c.json({ harness: conn.id, active: !entry.done, output: entry.output, url: entry.url, exitCode: entry.exitCode });
    })
    .post('/api/sandboxes/:harness/login/input', rpcInput<{ json: { input: string } }>(), async (c) => {
      const conn = resolveConnection(c.req.param('harness')); if (!conn) return c.json({ error: 'Unknown harness' }, 400);
      const entry = interactiveLogins.get(conn.id);
      if (!entry || entry.done) return c.json({ error: 'No active login session for this harness' }, 400);
      const body = await c.req.json().catch(() => ({}));
      const input = String(body.input ?? '').trim();
      if (!input) return c.json({ error: 'Input is required' }, 400);
      entry.session.writeInput(input + '\n');
      const deadline = Date.now() + 15000;
      while (!entry.done && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 150));
      }
      if (entry.done) interactiveLogins.delete(conn.id);
      return c.json({ harness: conn.id, active: !entry.done, output: entry.output, url: entry.url, exitCode: entry.exitCode });
    })
    .post('/api/sandboxes/:harness/login/cancel', async (c) => {
      const conn = resolveConnection(c.req.param('harness')); if (!conn) return c.json({ error: 'Unknown harness' }, 400);
      const entry = interactiveLogins.get(conn.id);
      if (entry) {
        try { entry.session.cancel(); } catch {}
        interactiveLogins.delete(conn.id);
      }
      return c.json({ harness: conn.id, cancelled: true });
    })
    .post('/api/sandboxes/:harness/logout', async (c) => {
      const conn = resolveConnection(c.req.param('harness')); if (!conn) return c.json({ error: 'Unknown harness' }, 400);
      const result = await runtime.harnessAuth.logout(conn.kind, conn.id);
      if (conn.kind === 'antigravity') runtime.harnessAuth.clearAntigravityUsageCache(conn.id);
      saveLastAuth(conn.id, null);
      return c.json({ harness: conn.id, ...result });
    })
    .get('/api/sandboxes/:harness/logs', rpcInput<{ query: { tail?: string } }>(), async (c) => {
      const conn = resolveConnection(c.req.param('harness'));
      if (!conn) return c.json({ error: 'Unknown harness' }, 400);
      const rawTail = Number(c.req.query('tail') ?? 100);
      const tail = Number.isFinite(rawTail) ? Math.max(10, Math.min(2000, Math.floor(rawTail))) : 100;
      const proc = Bun.spawn(['docker', 'logs', '--tail', String(tail), `erneste-${conn.id}`], {
        stdout: 'pipe',
        stderr: 'pipe',
      });
      const [stdout, stderr, exitCode] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
        proc.exited,
      ]);
      const logs = [stdout, stderr].filter(Boolean).join('\n').trim();
      return c.json({ harness: conn.id, tail, exitCode, logs: logs || '(no logs yet)' });
    })
    .get('/api/sandboxes/:harness/proxy-profile', (c) => {
      const conn = resolveConnection(c.req.param('harness'));
      if (!conn) return c.json({ error: 'Unknown harness' }, 400);
      const row = db
        .select()
        .from(schema.sandboxProxyProfiles)
        .where(eq(schema.sandboxProxyProfiles.connectionId, conn.id))
        .get();
      return c.json({
        profile: serializeProxyProfile(conn.id, row),
        providers: listDirectApiProviderSummaries(db),
      });
    })
    .put('/api/sandboxes/:harness/proxy-profile', async (c) => {
      const conn = resolveConnection(c.req.param('harness'));
      if (!conn) return c.json({ error: 'Unknown harness' }, 400);
      const body = (await c.req.json().catch(() => ({}))) as {
        enabled?: boolean;
        allowedProviders?: AllowedProvidersMap;
      };
      const existing = db
        .select()
        .from(schema.sandboxProxyProfiles)
        .where(eq(schema.sandboxProxyProfiles.connectionId, conn.id))
        .get();
      const now = new Date().toISOString();
      const enabled = body.enabled !== undefined ? Boolean(body.enabled) : Boolean(existing?.enabled);
      const allowedProviders =
        body.allowedProviders !== undefined
          ? parseAllowedProviders(JSON.stringify(body.allowedProviders))
          : parseAllowedProviders(existing?.allowedProvidersJson);
      let newToken: string | undefined;
      let tokenHash = existing?.tokenHash ?? null;
      let tokenPrefix = existing?.tokenPrefix ?? null;
      let revokedAt = existing?.revokedAt ?? null;
      if (enabled && (!tokenHash || revokedAt)) {
        const generated = generateProxyToken();
        newToken = generated.token;
        tokenHash = generated.hash;
        tokenPrefix = generated.prefix;
        revokedAt = null;
      }
      db.insert(schema.sandboxProxyProfiles)
        .values({
          connectionId: conn.id,
          enabled,
          tokenHash,
          tokenPrefix,
          allowedProvidersJson: JSON.stringify(allowedProviders),
          revokedAt,
          createdAt: existing?.createdAt ?? now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: schema.sandboxProxyProfiles.connectionId,
          set: {
            enabled,
            tokenHash,
            tokenPrefix,
            allowedProvidersJson: JSON.stringify(allowedProviders),
            revokedAt,
            updatedAt: now,
          },
        })
        .run();
      const saved = db
        .select()
        .from(schema.sandboxProxyProfiles)
        .where(eq(schema.sandboxProxyProfiles.connectionId, conn.id))
        .get()!;
      const proxyBaseUrl = `${new URL(runtime.sandboxMcpUrl).origin}/api/llm-proxy/v1`;
      const localAuthDir = resolveSandboxProxyAuthDir({
        configuredAuthDir: process.env.ERNESTE_SANDBOX_AUTH_DIR,
        localAuthDir: process.env.ERNESTE_SANDBOX_AUTH_LOCAL_DIR,
        dbPath: process.env.ERNESTE_DB_PATH,
        agentWorkspaceRoot: process.env.ERNESTE_AGENT_WORKSPACE_ROOT,
        workspaceRoot: process.env.ERNESTE_WORKSPACE,
      });
      if (!enabled) {
        syncSandboxProxyConfigFiles({
          authRootDir: localAuthDir,
          proxyBaseUrl,
          connectionId: conn.id,
          kind: conn.kind,
          enabled: false,
          token: null,
        });
      } else {
        const models = resolveAllowedModelsForProfile(db, saved).map((m) => m.qualifiedId);
        syncSandboxProxyConfigFiles({
          authRootDir: localAuthDir,
          proxyBaseUrl,
          connectionId: conn.id,
          kind: conn.kind,
          enabled: true,
          token: newToken,
          models,
        });
      }
      const statuses = await runtime.dockerManager.listStatuses([conn.id]).catch(() => ({} as Record<string, string>));
      if (statuses[conn.id] === 'running') {
        const adapter = runtime.adapters.get(conn.id);
        await (adapter?.refreshModels ? adapter.refreshModels() : adapter?.listModels())?.catch(() => null);
      }
      return c.json({
        profile: serializeProxyProfile(conn.id, saved),
        providers: listDirectApiProviderSummaries(db),
        ...(newToken ? { token: newToken } : {}),
      });
    })
    .post('/api/sandboxes/:harness/proxy-profile/rotate', async (c) => {
      const conn = resolveConnection(c.req.param('harness'));
      if (!conn) return c.json({ error: 'Unknown harness' }, 400);
      const existing = db
        .select()
        .from(schema.sandboxProxyProfiles)
        .where(eq(schema.sandboxProxyProfiles.connectionId, conn.id))
        .get();
      const now = new Date().toISOString();
      const generated = generateProxyToken();
      const enabled = existing ? Boolean(existing.enabled) : true;
      db.insert(schema.sandboxProxyProfiles)
        .values({
          connectionId: conn.id,
          enabled,
          tokenHash: generated.hash,
          tokenPrefix: generated.prefix,
          allowedProvidersJson: existing?.allowedProvidersJson ?? '{}',
          revokedAt: null,
          createdAt: existing?.createdAt ?? now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: schema.sandboxProxyProfiles.connectionId,
          set: {
            enabled,
            tokenHash: generated.hash,
            tokenPrefix: generated.prefix,
            revokedAt: null,
            updatedAt: now,
          },
        })
        .run();
      const saved = db
        .select()
        .from(schema.sandboxProxyProfiles)
        .where(eq(schema.sandboxProxyProfiles.connectionId, conn.id))
        .get()!;
      const proxyBaseUrl = `${new URL(runtime.sandboxMcpUrl).origin}/api/llm-proxy/v1`;
      const localAuthDir = resolveSandboxProxyAuthDir({
        configuredAuthDir: process.env.ERNESTE_SANDBOX_AUTH_DIR,
        localAuthDir: process.env.ERNESTE_SANDBOX_AUTH_LOCAL_DIR,
        dbPath: process.env.ERNESTE_DB_PATH,
        agentWorkspaceRoot: process.env.ERNESTE_AGENT_WORKSPACE_ROOT,
        workspaceRoot: process.env.ERNESTE_WORKSPACE,
      });
      const models = resolveAllowedModelsForProfile(db, saved).map((m) => m.qualifiedId);
      syncSandboxProxyConfigFiles({
        authRootDir: localAuthDir,
        proxyBaseUrl,
        connectionId: conn.id,
        kind: conn.kind,
        enabled,
        token: generated.token,
        models,
      });
      const statuses = await runtime.dockerManager.listStatuses([conn.id]).catch(() => ({} as Record<string, string>));
      if (statuses[conn.id] === 'running') {
        const adapter = runtime.adapters.get(conn.id);
        await (adapter?.refreshModels ? adapter.refreshModels() : adapter?.listModels())?.catch(() => null);
      }
      return c.json({
        profile: serializeProxyProfile(conn.id, saved),
        token: generated.token,
      });
    })
    .post('/api/sandboxes/:harness/proxy-profile/revoke', async (c) => {
      const conn = resolveConnection(c.req.param('harness'));
      if (!conn) return c.json({ error: 'Unknown harness' }, 400);
      const existing = db
        .select()
        .from(schema.sandboxProxyProfiles)
        .where(eq(schema.sandboxProxyProfiles.connectionId, conn.id))
        .get();
      if (existing) {
        const now = new Date().toISOString();
        db.update(schema.sandboxProxyProfiles)
          .set({ tokenHash: null, tokenPrefix: null, revokedAt: now, updatedAt: now })
          .where(eq(schema.sandboxProxyProfiles.connectionId, conn.id))
          .run();
      }
      const proxyBaseUrl = `${new URL(runtime.sandboxMcpUrl).origin}/api/llm-proxy/v1`;
      const localAuthDir = resolveSandboxProxyAuthDir({
        configuredAuthDir: process.env.ERNESTE_SANDBOX_AUTH_DIR,
        localAuthDir: process.env.ERNESTE_SANDBOX_AUTH_LOCAL_DIR,
        dbPath: process.env.ERNESTE_DB_PATH,
        agentWorkspaceRoot: process.env.ERNESTE_AGENT_WORKSPACE_ROOT,
        workspaceRoot: process.env.ERNESTE_WORKSPACE,
      });
      syncSandboxProxyConfigFiles({
        authRootDir: localAuthDir,
        proxyBaseUrl,
        connectionId: conn.id,
        kind: conn.kind,
        enabled: false,
        token: null,
      });
      const statuses = await runtime.dockerManager.listStatuses([conn.id]).catch(() => ({} as Record<string, string>));
      if (statuses[conn.id] === 'running') {
        const adapter = runtime.adapters.get(conn.id);
        await (adapter?.refreshModels ? adapter.refreshModels() : adapter?.listModels())?.catch(() => null);
      }
      const saved = db
        .select()
        .from(schema.sandboxProxyProfiles)
        .where(eq(schema.sandboxProxyProfiles.connectionId, conn.id))
        .get();
      return c.json({
        profile: serializeProxyProfile(conn.id, saved),
      });
    })
    .post('/api/sandboxes/:harness/models/refresh', async (c) => {
      const conn = resolveConnection(c.req.param('harness'));
      if (!conn) return c.json({ error: 'Unknown harness' }, 400);
      const statuses = await runtime.dockerManager.listStatuses([conn.id]);
      const status = statuses[conn.id] ?? 'missing';
      if (status !== 'running') {
        return c.json({ error: 'Sandbox is not running' }, 409);
      }
      const adapter = runtime.adapters.get(conn.id);
      if (!adapter) {
        return c.json({ error: 'Harness adapter not available' }, 400);
      }
      const models = adapter.refreshModels
        ? await adapter.refreshModels()
        : await adapter.listModels();
      return c.json({ harness: conn.id, models });
    })
    .post('/api/sandboxes/:harness/usage/refresh', async (c) => {
      const conn = resolveConnection(c.req.param('harness'));
      if (!conn) return c.json({ error: 'Unknown harness' }, 400);
      if (conn.kind === 'antigravity') runtime.harnessAuth.clearAntigravityUsageCache(conn.id);
      const liveAuth = await runtime.harnessAuth.checkStatus(conn.kind, conn.id).catch(() => null);
      if (liveAuth) saveLastAuth(conn.id, liveAuth);
      const authInfo = liveAuth ?? parseLastAuth(conn.lastAuthJson);
      return c.json({ harness: conn.id, usageLimits: authInfo?.usageLimits ?? null });
    })
    .get('/api/sandboxes/antigravity/usage-settings', (c) => {
      return c.json({ pollIntervalMinutes: getAntigravityPollMinutes() });
    })
    .patch('/api/sandboxes/antigravity/usage-settings', rpcInput<{ json: { pollIntervalMinutes: number } }>(), async (c) => {
      const body = await c.req.json().catch(() => ({}));
      const minutes = Number(body.pollIntervalMinutes);
      if (!Number.isFinite(minutes) || minutes < 0 || minutes > 1440) {
        return c.json({ error: 'pollIntervalMinutes must be between 0 and 1440' }, 400);
      }
      const now = new Date().toISOString();
      db.insert(schema.appSettings)
        .values({ key: 'antigravity_usage_poll_minutes', value: String(minutes), updatedAt: now })
        .onConflictDoUpdate({
          target: schema.appSettings.key,
          set: { value: String(minutes), updatedAt: now },
        })
        .run();
      runtime.harnessAuth.setAntigravityPollIntervalMinutes(minutes);
      return c.json({ pollIntervalMinutes: minutes });
    })

    // Interactive Open WebUI API Import
    .post('/api/import/open-webui/discover', rpcInput<{ json: { baseUrl: string; apiKey: string; allowInsecureTls?: boolean } }>(), async (c) => {
      const body = await c.req.json();
      const rawBase = String(body.baseUrl ?? '').trim().replace(/\/+$/, '');
      const apiKey = String(body.apiKey ?? '').trim();
      const allowInsecureTls = Boolean(body.allowInsecureTls);
      if (!rawBase || !apiKey) return c.json({ error: 'Base URL and API token are required' }, 400);
      let baseUrl: URL;
      try {
        baseUrl = new URL(rawBase);
      } catch {
        return c.json({ error: 'Invalid Open WebUI Base URL' }, 400);
      }
      const headers = { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' };
      const warnings: string[] = [];

      async function fetchJson(pathname: string) {
        const init: RequestInit & { tls?: { rejectUnauthorized: boolean } } = {
          headers,
          signal: AbortSignal.timeout(10_000),
          ...(allowInsecureTls ? { tls: { rejectUnauthorized: false } } : {}),
        };
        const res = await fetch(new URL(pathname, baseUrl.origin + baseUrl.pathname.replace(/\/$/, '') + '/'), init);
        if (!res.ok) throw new Error(`${pathname}: HTTP ${res.status}`);
        return res.json();
      }

      const agents: Array<{ id: string; name: string; description: string; instructions: string; baseModel: string }> = [];
      try {
        const data = await fetchJson('api/v1/models').catch(() => fetchJson('api/models'));
        const list = Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : [];
        for (const item of list) {
          if (!item || typeof item !== 'object') continue;
          const id = String(item.id ?? item.name ?? '');
          const name = String(item.name ?? item.id ?? '').trim();
          if (!name) continue;
          const meta = (item.meta && typeof item.meta === 'object' ? item.meta : {}) as Record<string, unknown>;
          const params = (item.params && typeof item.params === 'object' ? item.params : {}) as Record<string, unknown>;
          agents.push({
            id: id || name,
            name,
            description: String(meta.description ?? item.description ?? '').trim(),
            instructions: String(params.system ?? item.system ?? '').trim(),
            baseModel: String(item.base_model_id ?? item.id ?? '').trim(),
          });
        }
      } catch (err) {
        warnings.push(`Could not fetch Open WebUI models/agents (${String(err)})`);
      }

      const mcpServers: Array<{
        id: string;
        name: string;
        url: string;
        description: string;
        authMode: RemoteMcpAuthMode;
        hasAuth: boolean;
        bearerToken?: string;
        headers?: Record<string, string>;
        oauth?: {
          accessToken?: string;
          refreshToken?: string;
          tokenEndpoint?: string;
          clientId?: string;
          clientSecret?: string;
          expiresAt?: number;
        };
      }> = [];
      try {
        const data = await fetchJson('api/v1/configs/tool_servers').catch(() => fetchJson('api/v1/tools/'));
        const list = Array.isArray(data)
          ? data
          : Array.isArray(data?.TOOL_SERVER_CONNECTIONS)
            ? data.TOOL_SERVER_CONNECTIONS
            : [];
        for (let i = 0; i < list.length; i++) {
          const item = list[i];
          if (!item || typeof item !== 'object') continue;
          const url = String(item.url ?? item.endpoint ?? '').trim();
          if (!url) continue;
          const info = (item.info && typeof item.info === 'object' ? item.info : {}) as Record<string, unknown>;
          const name = String(info.name ?? item.name ?? new URL(url).hostname).trim();
          const rawOauth = (item.oauth && typeof item.oauth === 'object' ? item.oauth : {}) as Record<string, unknown>;
          const rawHeaders = (item.headers && typeof item.headers === 'object' ? item.headers : {}) as Record<string, unknown>;
          const customHeaders: Record<string, string> = {};
          let bearerFromHeader = '';
          for (const [k, v] of Object.entries(rawHeaders)) {
            const key = k.trim();
            const val = typeof v === 'string' ? v.trim() : '';
            if (!key || !val) continue;
            if (key.toLowerCase() === 'authorization' && val.toLowerCase().startsWith('bearer ')) {
              bearerFromHeader = val.slice(7).trim();
            } else {
              customHeaders[key] = val;
            }
          }
          const accessToken = String(
            rawOauth.access_token ??
              rawOauth.accessToken ??
              item.access_token ??
              item.token ??
              (item.auth_type !== 'none' ? item.key : '') ??
              bearerFromHeader ??
              '',
          ).trim();
          const refreshToken = String(rawOauth.refresh_token ?? rawOauth.refreshToken ?? item.refresh_token ?? '').trim();
          const tokenEndpoint = String(rawOauth.token_endpoint ?? rawOauth.tokenEndpoint ?? item.token_endpoint ?? '').trim();
          const clientId = String(rawOauth.client_id ?? rawOauth.clientId ?? item.client_id ?? '').trim();
          const clientSecret = String(rawOauth.client_secret ?? rawOauth.clientSecret ?? item.client_secret ?? '').trim();
          const rawExpires = Number(rawOauth.expires_at ?? rawOauth.expiresAt ?? item.expires_at ?? 0);
          const rawAuthType = String(item.auth_type ?? '').toLowerCase();
          const hasCustomHeaders = Object.keys(customHeaders).length > 0;
          const isOAuth =
            rawAuthType.startsWith('oauth') ||
            Boolean(refreshToken || tokenEndpoint || clientId || rawOauth.access_token || rawOauth.accessToken);
          const authMode: RemoteMcpAuthMode = isOAuth
            ? 'oauth'
            : hasCustomHeaders
              ? 'headers'
              : accessToken
                ? 'bearer'
                : 'none';

          mcpServers.push({
            id: String(info.id ?? item.id ?? `owui-mcp-${i}`),
            name,
            url,
            description: String(info.description ?? item.description ?? '').trim(),
            authMode,
            hasAuth: authMode !== 'none' && (Boolean(accessToken) || hasCustomHeaders),
            ...(authMode === 'bearer' && accessToken ? { bearerToken: accessToken } : {}),
            ...(authMode === 'headers' && hasCustomHeaders ? { headers: customHeaders } : {}),
            ...(authMode === 'oauth' && accessToken
              ? {
                  oauth: {
                    accessToken,
                    ...(refreshToken ? { refreshToken } : {}),
                    ...(tokenEndpoint ? { tokenEndpoint } : {}),
                    ...(clientId ? { clientId } : {}),
                    ...(clientSecret ? { clientSecret } : {}),
                    ...(Number.isFinite(rawExpires) && rawExpires > 0 ? { expiresAt: rawExpires } : {}),
                  },
                }
              : {}),
          });
        }
      } catch (err) {
        warnings.push(`Could not fetch Open WebUI MCP/tool servers (${String(err)})`);
      }

      return c.json({ agents, mcpServers, warnings });
    })
    .post(
      '/api/import/open-webui/apply',
      rpcInput<{
        json: {
          agents?: Array<{ name: string; description?: string; instructions?: string; defaultModel?: string }>;
          mcpServers?: Array<{
            name: string;
            url: string;
            authMode?: RemoteMcpAuthMode;
            bearerToken?: string;
            headers?: Record<string, string>;
            oauth?: {
              accessToken?: string;
              refreshToken?: string;
              tokenEndpoint?: string;
              clientId?: string;
              clientSecret?: string;
              expiresAt?: number;
            };
          }>;
          replaceDefaults?: boolean;
          copyTokens?: boolean;
        };
      }>(),
      async (c) => {
        const body = await c.req.json();
        const selectedAgents = Array.isArray(body.agents) ? body.agents : [];
        const selectedMcps = Array.isArray(body.mcpServers) ? body.mcpServers : [];
        const copyTokens = body.copyTokens !== false;
        const secretKey = getOAuthSecretKey();
        const now = new Date().toISOString();
        const defaultHarness = addedHarnesses()[0] ?? 'codex';
        let importedAgents = 0;
        let importedMcps = 0;

        db.transaction((tx) => {
          if (body.replaceDefaults && selectedAgents.length > 0) {
            for (const id of ['agent-research', 'agent-smarthome', 'agent-kb']) {
              tx.delete(schema.agentProfiles).where(eq(schema.agentProfiles.id, id)).run();
            }
          }
          for (const item of selectedAgents) {
            const name = String(item.name ?? '').trim();
            if (!name) continue;
            tx.insert(schema.agentProfiles).values({
              id: `agent-${crypto.randomUUID().slice(0, 8)}`,
              name,
              description: String(item.description ?? '').trim(),
              instructions: String(item.instructions ?? '').trim(),
              defaultHarness,
              defaultModel: String(item.defaultModel ?? '').trim(),
              contextTier: 'standard',
              hatColor: '#b07b5a',
              hatGlyph: 'spark',
              pinned: false,
              createdAt: now,
              updatedAt: now,
            }).run();
            importedAgents++;
          }
          for (const mcp of selectedMcps) {
            const name = String(mcp.name ?? '').trim();
            const url = String(mcp.url ?? '').trim();
            if (!name || !url) continue;
            const accessToken = copyTokens ? String(mcp.oauth?.accessToken ?? '').trim() : '';
            const bearerToken = copyTokens ? String(mcp.bearerToken ?? '').trim() : '';
            const hasHeaders = copyTokens && mcp.headers && Object.keys(mcp.headers).length > 0;
            const inferredMode: RemoteMcpAuthMode = mcp.authMode
              ? parseRemoteMcpAuthMode(mcp.authMode)
              : mcp.oauth?.refreshToken || mcp.oauth?.tokenEndpoint || mcp.oauth?.clientId
                ? 'oauth'
                : hasHeaders
                  ? 'headers'
                  : bearerToken || accessToken
                    ? 'bearer'
                    : 'none';

            let authConfigEnc: string | null = null;
            let oauthPayload: StoredRemoteMcpOAuth = {};
            if (inferredMode === 'bearer') {
              const token = bearerToken || accessToken;
              if (token) authConfigEnc = encryptRemoteMcpAuthConfig({ bearerToken: token });
            } else if (inferredMode === 'headers' && hasHeaders) {
              authConfigEnc = encryptRemoteMcpAuthConfig({ headers: mcp.headers });
            } else if (inferredMode === 'oauth' && accessToken) {
              oauthPayload = {
                status: 'connected',
                resource: url,
                accessTokenEnc: encryptSecret(accessToken, secretKey),
                ...(mcp.oauth?.refreshToken
                  ? { refreshTokenEnc: encryptSecret(mcp.oauth.refreshToken, secretKey) }
                  : {}),
                ...(mcp.oauth?.tokenEndpoint ? { tokenEndpoint: mcp.oauth.tokenEndpoint } : {}),
                ...(mcp.oauth?.clientId ? { clientId: mcp.oauth.clientId } : {}),
                ...(mcp.oauth?.clientSecret
                  ? { clientSecretEnc: encryptSecret(mcp.oauth.clientSecret, secretKey) }
                  : {}),
                ...(mcp.oauth?.expiresAt ? { expiresAt: mcp.oauth.expiresAt } : {}),
              };
            }
            tx.insert(schema.remoteMcps).values({
              id: `rmcp-${crypto.randomUUID().slice(0, 8)}`,
              name,
              url,
              enabled: true,
              authMode: inferredMode,
              authConfigEnc,
              oauthJson: JSON.stringify(oauthPayload),
              createdAt: now,
            }).run();
            importedMcps++;
          }
        });

        runtime.syncToolsFromDb();
        broadcast('tools:updated', { importedMcps });
        return c.json({ importedAgents, importedMcps });
      },
    )

    // External MCP Gateway Bearer Tokens
    // Direct API Providers (OpenAI-compatible & Jev Decision Models)
    .get('/api/direct-api', (c) => {
      const providers = db.select().from(schema.directApiProviders).all().map((p) => {
        let models: string[] = [];
        try {
          const parsed = JSON.parse(p.modelsJson || '[]');
          if (Array.isArray(parsed)) models = parsed.map(String);
        } catch {}
        return {
          id: p.id,
          kind: p.kind === 'jev' ? 'jev' : 'openai',
          name: p.name,
          baseUrl: p.baseUrl,
          modelId: p.modelId ?? null,
          hasApiKey: Boolean(p.apiKeyEnc),
          allowInsecureTls: p.allowInsecureTls,
          models,
          warmupConfig: p.kind === 'openai' ? parseWarmupConfig(p.warmupConfigJson) : { enabled: false, driver: 'none' },
          enabled: p.enabled,
          createdAt: p.createdAt,
        };
      });
      return c.json({ providers });
    })
    .post(
      '/api/direct-api',
      rpcInput<{
        json: {
          kind?: 'openai' | 'jev';
          name: string;
          baseUrl: string;
          modelId?: string;
          apiKey?: string;
          allowInsecureTls?: boolean;
          warmupConfig?: ProviderWarmupConfig;
          enabled?: boolean;
        };
      }>(),
      async (c) => {
        const body = await c.req.json();
        const kind = body.kind === 'jev' ? 'jev' : 'openai';
        const name = String(body.name ?? '').trim();
        const baseUrl = String(body.baseUrl ?? '').trim();
        if (!name || !baseUrl) return c.json({ error: 'Name and Base URL are required' }, 400);
        const apiKey = String(body.apiKey ?? '').trim();
        let models: string[] = [];
        if (kind === 'openai') {
          models = await discoverOpenAiModels({
            baseUrl,
            apiKey: apiKey || undefined,
            allowInsecureTls: Boolean(body.allowInsecureTls),
            timeoutMs: 6_000,
          }).catch(() => []);
        }
        const warmupConfig: ProviderWarmupConfig =
          kind === 'openai' && body.warmupConfig
            ? ProviderWarmupConfigSchema.parse(body.warmupConfig)
            : { enabled: false, driver: 'none' };
        const record = {
          id: `dapi-${crypto.randomUUID().slice(0, 8)}`,
          kind,
          name,
          baseUrl,
          modelId: body.modelId ? String(body.modelId).trim() : null,
          apiKeyEnc: apiKey ? encryptSecret(apiKey, getOAuthSecretKey()) : null,
          allowInsecureTls: Boolean(body.allowInsecureTls),
          modelsJson: JSON.stringify(models),
          warmupConfigJson: JSON.stringify(warmupConfig),
          enabled: body.enabled ?? true,
          createdAt: new Date().toISOString(),
        };
        db.insert(schema.directApiProviders).values(record).run();
        return c.json(
          {
            provider: {
              id: record.id,
              kind,
              name: record.name,
              baseUrl: record.baseUrl,
              modelId: record.modelId,
              hasApiKey: Boolean(record.apiKeyEnc),
              allowInsecureTls: record.allowInsecureTls,
              models,
              warmupConfig,
              enabled: record.enabled,
              createdAt: record.createdAt,
            },
          },
          201,
        );
      },
    )
    .patch(
      '/api/direct-api/:id',
      rpcInput<{
        json: {
          name?: string;
          baseUrl?: string;
          modelId?: string | null;
          apiKey?: string | null;
          allowInsecureTls?: boolean;
          warmupConfig?: ProviderWarmupConfig;
          enabled?: boolean;
        };
      }>(),
      async (c) => {
        const id = c.req.param('id');
        const body = await c.req.json();
        const existing = db.select().from(schema.directApiProviders).where(eq(schema.directApiProviders.id, id)).get();
        if (!existing) return c.json({ error: 'Direct API provider not found' }, 404);
        const nextWarmup =
          body.warmupConfig !== undefined && existing.kind === 'openai'
            ? JSON.stringify(ProviderWarmupConfigSchema.parse(body.warmupConfig))
            : existing.warmupConfigJson;
        const updated = {
          ...existing,
          ...(body.name !== undefined ? { name: String(body.name).trim() || existing.name } : {}),
          ...(body.baseUrl !== undefined ? { baseUrl: String(body.baseUrl).trim() } : {}),
          ...(body.modelId !== undefined ? { modelId: body.modelId ? String(body.modelId).trim() : null } : {}),
          ...(body.apiKey !== undefined
            ? { apiKeyEnc: body.apiKey ? encryptSecret(String(body.apiKey).trim(), getOAuthSecretKey()) : null }
            : {}),
          ...(body.allowInsecureTls !== undefined ? { allowInsecureTls: Boolean(body.allowInsecureTls) } : {}),
          warmupConfigJson: nextWarmup,
          ...(body.enabled !== undefined ? { enabled: Boolean(body.enabled) } : {}),
        };
        db.update(schema.directApiProviders).set(updated).where(eq(schema.directApiProviders.id, id)).run();
        return c.json({ updated: true });
      },
    )
    .delete('/api/direct-api/:id', (c) => {
      db.delete(schema.directApiProviders).where(eq(schema.directApiProviders.id, c.req.param('id'))).run();
      return c.json({ deleted: true });
    })
    .post('/api/direct-api/:id/discover', async (c) => {
      const id = c.req.param('id');
      const existing = db.select().from(schema.directApiProviders).where(eq(schema.directApiProviders.id, id)).get();
      if (!existing) return c.json({ error: 'Direct API provider not found' }, 404);
      try {
        const models = await discoverOpenAiModels({
          baseUrl: existing.baseUrl,
          apiKey: existing.apiKeyEnc ? decryptSecret(existing.apiKeyEnc, getOAuthSecretKey()) : undefined,
          allowInsecureTls: existing.allowInsecureTls,
        });
        db.update(schema.directApiProviders)
          .set({ modelsJson: JSON.stringify(models) })
          .where(eq(schema.directApiProviders.id, id))
          .run();
        return c.json({ models });
      } catch (err) {
        return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
      }
    })

    // Title Generation Settings
    .get('/api/settings/title-generation', (c) => {
      const row = db.select().from(schema.appSettings).where(eq(schema.appSettings.key, 'title_generation')).get();
      let primary = 'harness-default';
      let fallback = '';
      if (row) {
        try {
          const parsed = JSON.parse(row.value) as { primary?: string; fallback?: string };
          if (parsed.primary) primary = parsed.primary;
          if (parsed.fallback) fallback = parsed.fallback;
        } catch {}
      }
      return c.json({ primary, fallback });
    })
    .patch(
      '/api/settings/title-generation',
      rpcInput<{ json: { primary?: string; fallback?: string } }>(),
      async (c) => {
        const body = await c.req.json();
        const value = JSON.stringify({
          primary: String(body.primary ?? 'harness-default'),
          fallback: String(body.fallback ?? ''),
        });
        const now = new Date().toISOString();
        const existing = db.select().from(schema.appSettings).where(eq(schema.appSettings.key, 'title_generation')).get();
        if (existing) {
          db.update(schema.appSettings).set({ value, updatedAt: now }).where(eq(schema.appSettings.key, 'title_generation')).run();
        } else {
          db.insert(schema.appSettings).values({ key: 'title_generation', value, updatedAt: now }).run();
        }
        return c.json({ saved: true });
      },
    )

    // Internal Generation Settings (Session Grid Summary & Follow-Up Suggestions)
    .get('/api/settings/internal-generation', (c) => {
      return c.json({
        summary: loadInternalGenerationConfig(db, 'internal_generation_summary', defaultSessionSummaryConfig),
        followUps: loadInternalGenerationConfig(db, 'internal_generation_followups', defaultFollowUpSuggestionsConfig),
      });
    })
    .patch('/api/settings/internal-generation', async (c) => {
      let body: Record<string, unknown>;
      try {
        body = (await c.req.json()) as Record<string, unknown>;
      } catch {
        return c.json({ error: 'Invalid JSON body' }, 400);
      }
      const nextSummary = body.summary
        ? InternalGenerationConfigSchema.safeParse({
            ...loadInternalGenerationConfig(db, 'internal_generation_summary', defaultSessionSummaryConfig),
            ...(typeof body.summary === 'object' && body.summary !== null ? body.summary : {}),
          })
        : null;
      if (nextSummary && !nextSummary.success) {
        return c.json({ error: 'Invalid summary configuration' }, 400);
      }
      const nextFollowUps = body.followUps
        ? InternalGenerationConfigSchema.safeParse({
            ...loadInternalGenerationConfig(db, 'internal_generation_followups', defaultFollowUpSuggestionsConfig),
            ...(typeof body.followUps === 'object' && body.followUps !== null ? body.followUps : {}),
          })
        : null;
      if (nextFollowUps && !nextFollowUps.success) {
        return c.json({ error: 'Invalid followUps configuration' }, 400);
      }

      const summary = nextSummary?.success
        ? saveInternalGenerationConfig(db, 'internal_generation_summary', nextSummary.data)
        : loadInternalGenerationConfig(db, 'internal_generation_summary', defaultSessionSummaryConfig);
      const followUps = nextFollowUps?.success
        ? saveInternalGenerationConfig(db, 'internal_generation_followups', nextFollowUps.data)
        : loadInternalGenerationConfig(db, 'internal_generation_followups', defaultFollowUpSuggestionsConfig);

      return c.json({ summary, followUps });
    })

    // Routers
    .get('/api/routers', (c) => {
      const list = db.select().from(schema.routers).all().map((r) => {
        let whitelistAgentIds: string[] = [];
        let blacklistAgentIds: string[] = [];
        try { whitelistAgentIds = JSON.parse(r.whitelistAgentIdsJson || '[]'); } catch {}
        try { blacklistAgentIds = JSON.parse(r.blacklistAgentIdsJson || '[]'); } catch {}
        return {
          id: r.id,
          name: r.name,
          description: r.description,
          instructions: r.instructions,
          engineType: (r.engineType as 'harness' | 'direct-openai' | 'jev') || 'harness',
          harness: r.harness,
          model: r.model,
          directProviderId: r.directProviderId ?? null,
          whitelistAgentIds,
          blacklistAgentIds,
          fallbackAgentId: r.fallbackAgentId ?? null,
          enabled: r.enabled,
          createdAt: r.createdAt,
          updatedAt: r.updatedAt,
        };
      });
      return c.json({ routers: list });
    })
    .post(
      '/api/routers',
      rpcInput<{
        json: {
          name: string;
          description?: string;
          instructions?: string;
          engineType?: 'harness' | 'direct-openai' | 'jev';
          harness?: string;
          model?: string;
          directProviderId?: string | null;
          whitelistAgentIds?: string[];
          blacklistAgentIds?: string[];
          fallbackAgentId?: string | null;
          enabled?: boolean;
        };
      }>(),
      async (c) => {
        const body = await c.req.json();
        const name = String(body.name ?? '').trim();
        if (!name) return c.json({ error: 'Router name is required' }, 400);
        const now = new Date().toISOString();
        const record = {
          id: `router-${crypto.randomUUID().slice(0, 8)}`,
          name,
          description: String(body.description ?? '').trim(),
          instructions: String(body.instructions ?? '').trim(),
          engineType: ['harness', 'direct-openai', 'jev'].includes(String(body.engineType))
            ? String(body.engineType)
            : 'harness',
          harness: String(body.harness ?? 'codex'),
          model: String(body.model ?? ''),
          directProviderId: body.directProviderId ? String(body.directProviderId) : null,
          whitelistAgentIdsJson: JSON.stringify(Array.isArray(body.whitelistAgentIds) ? body.whitelistAgentIds : []),
          blacklistAgentIdsJson: JSON.stringify(Array.isArray(body.blacklistAgentIds) ? body.blacklistAgentIds : []),
          fallbackAgentId: body.fallbackAgentId ? String(body.fallbackAgentId) : null,
          enabled: body.enabled ?? true,
          createdAt: now,
          updatedAt: now,
        };
        db.insert(schema.routers).values(record).run();
        return c.json({ router: record }, 201);
      },
    )
    .patch(
      '/api/routers/:id',
      rpcInput<{
        json: {
          name?: string;
          description?: string;
          instructions?: string;
          engineType?: 'harness' | 'direct-openai' | 'jev';
          harness?: string;
          model?: string;
          directProviderId?: string | null;
          whitelistAgentIds?: string[];
          blacklistAgentIds?: string[];
          fallbackAgentId?: string | null;
          enabled?: boolean;
        };
      }>(),
      async (c) => {
        const id = c.req.param('id');
        const body = await c.req.json();
        const existing = db.select().from(schema.routers).where(eq(schema.routers.id, id)).get();
        if (!existing) return c.json({ error: 'Router not found' }, 404);
        const updated = {
          ...existing,
          ...(body.name !== undefined ? { name: String(body.name).trim() || existing.name } : {}),
          ...(body.description !== undefined ? { description: String(body.description).trim() } : {}),
          ...(body.instructions !== undefined ? { instructions: String(body.instructions).trim() } : {}),
          ...(body.engineType !== undefined ? { engineType: String(body.engineType) } : {}),
          ...(body.harness !== undefined ? { harness: String(body.harness) } : {}),
          ...(body.model !== undefined ? { model: String(body.model) } : {}),
          ...(body.directProviderId !== undefined ? { directProviderId: body.directProviderId ? String(body.directProviderId) : null } : {}),
          ...(body.whitelistAgentIds !== undefined ? { whitelistAgentIdsJson: JSON.stringify(body.whitelistAgentIds) } : {}),
          ...(body.blacklistAgentIds !== undefined ? { blacklistAgentIdsJson: JSON.stringify(body.blacklistAgentIds) } : {}),
          ...(body.fallbackAgentId !== undefined ? { fallbackAgentId: body.fallbackAgentId ? String(body.fallbackAgentId) : null } : {}),
          ...(body.enabled !== undefined ? { enabled: Boolean(body.enabled) } : {}),
          updatedAt: new Date().toISOString(),
        };
        db.update(schema.routers).set(updated).where(eq(schema.routers.id, id)).run();
        return c.json({ router: updated });
      },
    )
    .delete('/api/routers/:id', (c) => {
      const id = c.req.param('id');
      db.delete(schema.routerPresets).where(eq(schema.routerPresets.routerId, id)).run();
      db.delete(schema.routers).where(eq(schema.routers.id, id)).run();
      return c.json({ deleted: true });
    })

    // Router Presets (#12)
    .get('/api/routers/:id/presets', (c) => {
      const routerId = c.req.param('id');
      const rows = db
        .select()
        .from(schema.routerPresets)
        .where(eq(schema.routerPresets.routerId, routerId))
        .all();
      return c.json({ presets: rows.map(serializeRouterPreset) });
    })
    .post(
      '/api/routers/:id/presets',
      rpcInput<{
        json: {
          name: string;
          routingProviderId?: string | null;
          routingHarness?: string | null;
          routingModel?: string;
          policy?: 'any' | 'local_only';
          agentModelOverrides?: Record<string, { providerId?: string | null; harness?: string | null; model: string }>;
          isDefault?: boolean;
        };
      }>(),
      async (c) => {
        const routerId = c.req.param('id');
        const routerRow = db.select().from(schema.routers).where(eq(schema.routers.id, routerId)).get();
        if (!routerRow) return c.json({ error: 'Router not found' }, 404);
        const body = await c.req.json();
        const name = String(body.name ?? '').trim();
        if (!name) return c.json({ error: 'Preset name is required' }, 400);
        const policy = body.policy === 'local_only' ? 'local_only' : 'any';
        const isDefault = Boolean(body.isDefault);
        if (isDefault) {
          db.update(schema.routerPresets)
            .set({ isDefault: false })
            .where(eq(schema.routerPresets.routerId, routerId))
            .run();
        }
        const now = new Date().toISOString();
        const record = {
          id: `preset-${crypto.randomUUID().slice(0, 8)}`,
          routerId,
          name,
          routingProviderId: body.routingProviderId ? String(body.routingProviderId) : null,
          routingHarness: body.routingHarness ? String(body.routingHarness) : null,
          routingModel: String(body.routingModel ?? ''),
          policy,
          agentModelOverridesJson: JSON.stringify(body.agentModelOverrides ?? {}),
          isDefault,
          createdAt: now,
          updatedAt: now,
        };
        db.insert(schema.routerPresets).values(record).run();
        return c.json({ preset: serializeRouterPreset(record) }, 201);
      },
    )
    .patch(
      '/api/routers/:id/presets/:presetId',
      rpcInput<{
        json: {
          name?: string;
          routingProviderId?: string | null;
          routingHarness?: string | null;
          routingModel?: string;
          policy?: 'any' | 'local_only';
          agentModelOverrides?: Record<string, { providerId?: string | null; harness?: string | null; model: string }>;
          isDefault?: boolean;
        };
      }>(),
      async (c) => {
        const routerId = c.req.param('id');
        const presetId = c.req.param('presetId');
        const existing = db
          .select()
          .from(schema.routerPresets)
          .where(and(eq(schema.routerPresets.id, presetId), eq(schema.routerPresets.routerId, routerId)))
          .get();
        if (!existing) return c.json({ error: 'Router preset not found' }, 404);
        const body = await c.req.json();
        if (body.isDefault === true) {
          db.update(schema.routerPresets)
            .set({ isDefault: false })
            .where(eq(schema.routerPresets.routerId, routerId))
            .run();
        }
        const updated = {
          ...existing,
          ...(body.name !== undefined ? { name: String(body.name).trim() || existing.name } : {}),
          ...(body.routingProviderId !== undefined
            ? { routingProviderId: body.routingProviderId ? String(body.routingProviderId) : null }
            : {}),
          ...(body.routingHarness !== undefined
            ? { routingHarness: body.routingHarness ? String(body.routingHarness) : null }
            : {}),
          ...(body.routingModel !== undefined ? { routingModel: String(body.routingModel) } : {}),
          ...(body.policy !== undefined ? { policy: body.policy === 'local_only' ? 'local_only' : 'any' } : {}),
          ...(body.agentModelOverrides !== undefined
            ? { agentModelOverridesJson: JSON.stringify(body.agentModelOverrides ?? {}) }
            : {}),
          ...(body.isDefault !== undefined ? { isDefault: Boolean(body.isDefault) } : {}),
          updatedAt: new Date().toISOString(),
        };
        db.update(schema.routerPresets).set(updated).where(eq(schema.routerPresets.id, presetId)).run();
        return c.json({ preset: serializeRouterPreset(updated) });
      },
    )
    .delete('/api/routers/:id/presets/:presetId', (c) => {
      const routerId = c.req.param('id');
      const presetId = c.req.param('presetId');
      db.delete(schema.routerPresets)
        .where(and(eq(schema.routerPresets.id, presetId), eq(schema.routerPresets.routerId, routerId)))
        .run();
      return c.json({ deleted: true });
    })

    // Local Model Preloading (#14)
    .get('/api/models/preload/status', (c) => {
      const routerId = c.req.query('routerId');
      const presetId = c.req.query('presetId');
      let providerId = c.req.query('providerId') ?? null;
      let model = c.req.query('model') ?? '';
      const allProviders = loadConfiguredProviders(db);

      if (routerId) {
        const routerRow = db.select().from(schema.routers).where(eq(schema.routers.id, routerId)).get();
        if (!routerRow) return c.json({ error: 'Router not found' }, 404);
        const presetRow = presetId
          ? db
              .select()
              .from(schema.routerPresets)
              .where(and(eq(schema.routerPresets.id, presetId), eq(schema.routerPresets.routerId, routerId)))
              .get()
          : db
              .select()
              .from(schema.routerPresets)
              .where(and(eq(schema.routerPresets.routerId, routerId), eq(schema.routerPresets.isDefault, true)))
              .get();
        const resolved = resolveEffectiveRouterModel({
          router: routerRow,
          preset: presetRow ? serializeRouterPreset(presetRow) : null,
          providers: allProviders,
        });
        if (!resolved.canPreload || !resolved.providerId) {
          return c.json({
            canPreload: false,
            skipReason: resolved.skipReason ?? 'unsupported',
            providerId: resolved.providerId,
            model: resolved.model,
            state: { status: 'idle', updatedAt: new Date().toISOString() },
          });
        }
        providerId = resolved.providerId;
        model = resolved.model;
      }

      if (!providerId || !model) {
        return c.json({
          canPreload: false,
          skipReason: 'missing_target',
          providerId,
          model,
          state: { status: 'idle', updatedAt: new Date().toISOString() },
        });
      }
      const provider = allProviders.find((p) => p.id === providerId);
      const canPreload = Boolean(provider?.warmupConfig?.enabled && provider.warmupConfig.driver !== 'none');
      const state = modelPreloadManager.getState(providerId, model);
      return c.json({
        canPreload,
        skipReason: canPreload ? undefined : 'warmup_disabled',
        providerId,
        model,
        state,
      });
    })
    .post(
      '/api/models/preload',
      rpcInput<{
        json: {
          providerId?: string;
          model?: string;
          routerId?: string;
          presetId?: string;
        };
      }>(),
      async (c) => {
        const body = await c.req.json();
        const allProviders = loadConfiguredProviders(db);
        let providerId: string | null = body.providerId ? String(body.providerId) : null;
        let model = body.model ? String(body.model) : '';

        if (body.routerId) {
          const routerRow = db
            .select()
            .from(schema.routers)
            .where(eq(schema.routers.id, String(body.routerId)))
            .get();
          if (!routerRow) return c.json({ error: 'Router not found' }, 404);
          const presetRow = body.presetId
            ? db
                .select()
                .from(schema.routerPresets)
                .where(
                  and(
                    eq(schema.routerPresets.id, String(body.presetId)),
                    eq(schema.routerPresets.routerId, routerRow.id),
                  ),
                )
                .get()
            : db
                .select()
                .from(schema.routerPresets)
                .where(
                  and(
                    eq(schema.routerPresets.routerId, routerRow.id),
                    eq(schema.routerPresets.isDefault, true),
                  ),
                )
                .get();
          const resolved = resolveEffectiveRouterModel({
            router: routerRow,
            preset: presetRow ? serializeRouterPreset(presetRow) : null,
            providers: allProviders,
          });
          if (!resolved.canPreload || !resolved.providerId || !resolved.provider) {
            return c.json({
              status: 'unsupported',
              reason: resolved.skipReason ?? 'unsupported',
              providerId: resolved.providerId,
              model: resolved.model,
            });
          }
          providerId = resolved.providerId;
          model = resolved.model;
        }

        if (!providerId || !model) {
          return c.json({ status: 'unsupported', reason: 'missing_target' });
        }
        const rawProvider = db
          .select()
          .from(schema.directApiProviders)
          .where(eq(schema.directApiProviders.id, providerId))
          .get();
        const providerInfo = allProviders.find((p) => p.id === providerId);
        if (!rawProvider || !providerInfo) {
          return c.json({ status: 'unsupported', reason: 'provider_not_found' });
        }
        const result = await modelPreloadManager.preload({
          provider: providerInfo,
          model,
          apiKey: rawProvider.apiKeyEnc ? decryptSecret(rawProvider.apiKeyEnc, getOAuthSecretKey()) : undefined,
          allowInsecureTls: rawProvider.allowInsecureTls,
        });
        return c.json(result, result.status === 'error' ? 502 : 200);
      },
    )

    // Test Pipelines (#20)
    .post('/api/test-pipelines/validate', async (c) => {
      const body = await c.req.json();
      const result = validateTestPipelineSuite(db, body);
      return c.json(result, result.valid ? 200 : 400);
    })
    .post('/api/test-pipelines/runs', async (c) => {
      const body = await c.req.json();
      const validation = validateTestPipelineSuite(db, body);
      if (!validation.valid) {
        return c.json(validation, 400);
      }
      const session = await auth.api.getSession({ headers: c.req.raw.headers });
      const result = await executeTestPipelineRun(db, runtime, {
        suite: validation.suite,
        userId: session?.user?.id ?? null,
      });
      return c.json({ runId: result.run.id, ...result }, 201);
    })
    .get('/api/test-pipelines/runs', (c) => {
      return c.json({ runs: listTestPipelineRuns(db) });
    })
    .get('/api/test-pipelines/runs/:id', (c) => {
      const found = getTestPipelineRun(db, c.req.param('id'));
      if (!found) return c.json({ error: 'Test pipeline run not found' }, 404);
      return c.json(found);
    })
    .post('/api/test-pipelines/runs/:id/rerun', async (c) => {
      const session = await auth.api.getSession({ headers: c.req.raw.headers });
      try {
        const result = await rerunTestPipeline(db, runtime, c.req.param('id'), {
          userId: session?.user?.id ?? null,
        });
        return c.json({ runId: result.run.id, ...result }, 201);
      } catch (err) {
        return c.json({ error: err instanceof Error ? err.message : String(err) }, 404);
      }
    })

    // External MCP Gateway Bearer Tokens
    .get('/api/settings/tokens', (c) => {
      const tokens = db
        .select()
        .from(schema.bearerTokens)
        .all()
        .filter((token) => !token.label.startsWith('sandbox-mcp:'))
        .map(({ tokenHash: _, ...rest }) => rest);
      return c.json({ tokens });
    })

    .post('/api/settings/tokens', rpcInput<{ json: { tokenType?: 'mcp' | 'api'; scope?: 'full' | 'mcp' | 'test'; agentProfileId?: string; label?: string } }>(), async (c) => {
      const body = await c.req.json();
      const tokenType = body.tokenType === 'api' ? 'api' : 'mcp';
      const scope =
        tokenType === 'mcp'
          ? 'mcp'
          : body.scope === 'test'
            ? 'test'
            : 'full';
      const session = await auth.api.getSession({ headers: c.req.raw.headers });
      const rawToken = `${tokenType === 'api' ? 'ern_api_' : 'ern_mcp_'}${randomBytes(20).toString('hex')}`;
      const record = {
        id: `tok-${crypto.randomUUID().slice(0, 8)}`,
        tokenType,
        scope,
        userId: session?.user?.id ?? null,
        agentProfileId: tokenType === 'api' ? '' : String(body.agentProfileId ?? 'agent-research'),
        label: String(body.label ?? (tokenType === 'api' ? 'External API Token' : 'External Agent')),
        tokenPrefix: rawToken.slice(0, 14),
        tokenHash: hashToken(rawToken),
        createdAt: new Date().toISOString(),
      };
      db.insert(schema.bearerTokens).values(record).run();
      const { tokenHash: _, ...safeRecord } = record;
      return c.json({ token: safeRecord, secret: rawToken }, 201);
    })

    .delete('/api/settings/tokens/:id', (c) => {
      db.delete(schema.bearerTokens).where(eq(schema.bearerTokens.id, c.req.param('id'))).run();
      return c.json({ deleted: true });
    })

    // Per-user Theme Preference
    .get('/api/settings/theme', async (c) => {
      const session = await auth.api.getSession({ headers: c.req.raw.headers });
      let userId = session?.user?.id;
      if (!userId) {
        const authHeader = c.req.header('Authorization') ?? '';
        if (authHeader.toLowerCase().startsWith('bearer ')) {
          const raw = authHeader.slice(7).trim();
          const found = raw
            ? db.select().from(schema.bearerTokens).where(eq(schema.bearerTokens.tokenHash, hashToken(raw))).get()
            : undefined;
          if (found?.tokenType === 'api' && found.userId) userId = found.userId;
        }
      }
      const key = `user_theme:${userId ?? 'default'}`;
      const row = db.select().from(schema.appSettings).where(eq(schema.appSettings.key, key)).get();
      if (!row) return c.json({ theme: null });
      try {
        return c.json({ theme: JSON.parse(row.value) as { scheme: string; themeId: string; customThemes?: unknown[] } });
      } catch {
        return c.json({ theme: null });
      }
    })

    .put(
      '/api/settings/theme',
      rpcInput<{ json: { scheme: string; themeId: string; customThemes?: unknown[] } }>(),
      async (c) => {
        const session = await auth.api.getSession({ headers: c.req.raw.headers });
        let userId = session?.user?.id;
        if (!userId) {
          const authHeader = c.req.header('Authorization') ?? '';
          if (authHeader.toLowerCase().startsWith('bearer ')) {
            const raw = authHeader.slice(7).trim();
            const found = raw
              ? db.select().from(schema.bearerTokens).where(eq(schema.bearerTokens.tokenHash, hashToken(raw))).get()
              : undefined;
            if (found?.tokenType === 'api' && found.userId) userId = found.userId;
          }
        }
        const body = await c.req.json();
        const scheme = typeof body.scheme === 'string' && ['Dark', 'Light', 'System'].includes(body.scheme)
          ? body.scheme
          : 'Dark';
        const themeId = typeof body.themeId === 'string' && body.themeId.trim() ? body.themeId.trim() : 'erneste';
        const payload = {
          scheme,
          themeId,
          ...(Array.isArray(body.customThemes) ? { customThemes: body.customThemes } : {}),
        };
        const key = `user_theme:${userId ?? 'default'}`;
        const row = { key, value: JSON.stringify(payload), updatedAt: new Date().toISOString() };
        db.insert(schema.appSettings).values(row).onConflictDoUpdate({ target: schema.appSettings.key, set: row }).run();
        return c.json({ saved: true, theme: payload });
      },
    )

    // Global Raycast-style Search (Cmd+K)
    .get('/api/search', rpcInput<{ query: { q?: string } }>(), (c) => {
      const q = (c.req.query('q') ?? '').trim().toLowerCase();
      const agents = db
        .select()
        .from(schema.agentProfiles)
        .all()
        .filter((a) => !q || a.name.toLowerCase().includes(q));
      const sessions = db
        .select()
        .from(schema.chatSessions)
        .all()
        .filter((s) => !q || s.title.toLowerCase().includes(q));
      const pluginsList = db
        .select()
        .from(schema.plugins)
        .all()
        .filter((p) => !q || p.name.toLowerCase().includes(q));
      const remoteMcps = db.select().from(schema.remoteMcps).all()
        .filter((remote) => remote.name.toLowerCase().includes(q));
      const connectors = db.select({ id: schema.connectors.id, name: schema.connectors.name })
        .from(schema.connectors).all()
        .filter((connector) => connector.name.toLowerCase().includes(q));
      return c.json({ agents, sessions, tools: [...pluginsList, ...remoteMcps, ...connectors], remoteMcps, connectors });
    })

    // Onboarding completion & fx provider config
    .post('/api/onboarding/complete', (c) => {
      const now = new Date().toISOString();
      db.insert(schema.appSettings)
        .values({ key: 'onboarding_completed', value: 'true', updatedAt: now })
        .onConflictDoUpdate({
          target: schema.appSettings.key,
          set: { value: 'true', updatedAt: now },
        })
        .run();
      return c.json({ completed: true });
    })
    .post(
      '/api/sandboxes/fx/providers',
      rpcInput<{ json: { name: string; baseUrl: string; apiKey?: string } }>(),
      async (c) => {
        const body = await c.req.json();
        const name = String(body.name ?? '').trim();
        const baseUrl = String(body.baseUrl ?? '').trim();
        if (!name || !baseUrl) {
          return c.json({ error: 'Provider name and baseUrl are required' }, 400);
        }
        const now = new Date().toISOString();
        const existingRow = db
          .select()
          .from(schema.appSettings)
          .where(eq(schema.appSettings.key, 'fx_providers'))
          .get();
        const list: Array<{ name: string; baseUrl: string; hasApiKey: boolean }> =
          existingRow ? JSON.parse(existingRow.value) : [];
        const entry = { name, baseUrl, hasApiKey: Boolean(body.apiKey) };
        const next = [...list.filter((p) => p.name !== name), entry];
        db.insert(schema.appSettings)
          .values({ key: 'fx_providers', value: JSON.stringify(next), updatedAt: now })
          .onConflictDoUpdate({
            target: schema.appSettings.key,
            set: { value: JSON.stringify(next), updatedAt: now },
          })
          .run();
        return c.json({ provider: entry, providers: next }, 201);
      },
    )

    // Inbound MCP OAuth 2.1 Server (RFC 9728 / 8414 / 7591 / PKCE)
    .get('/.well-known/oauth-protected-resource', (c) =>
      c.json(inboundOAuth.protectedResourceMetadata(new URL(c.req.url).origin)),
    )
    .get('/.well-known/oauth-authorization-server', (c) =>
      c.json(inboundOAuth.authorizationServerMetadata(new URL(c.req.url).origin)),
    )
    .post('/oauth/register', async (c) => {
      try {
        const body = await c.req.json();
        return c.json(inboundOAuth.registerClient(body), 201);
      } catch (err) {
        return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
      }
    })
    .get('/oauth/authorize', (c) => {
      const clientId = c.req.query('client_id') ?? '';
      const redirectUri = c.req.query('redirect_uri') ?? '';
      const codeChallenge = c.req.query('code_challenge') ?? '';
      const state = c.req.query('state') ?? '';
      const agentProfileId =
        c.req.query('agent_profile_id') ??
        db.select().from(schema.agentProfiles).all()[0]?.id ??
        'agent-research';
      try {
        const code = inboundOAuth.issueAuthorizationCode({
          clientId,
          redirectUri,
          codeChallenge,
          agentProfileId,
        });
        const target = new URL(redirectUri);
        target.searchParams.set('code', code);
        if (state) target.searchParams.set('state', state);
        return c.redirect(target.toString(), 302);
      } catch (err) {
        return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
      }
    })
    .post('/oauth/token', async (c) => {
      const contentType = c.req.header('content-type') ?? '';
      const params: Record<string, string> = contentType.includes('application/x-www-form-urlencoded')
        ? Object.fromEntries(new URLSearchParams(await c.req.text()))
        : ((await c.req.json().catch(() => ({}))) as Record<string, string>);
      try {
        if (params.grant_type === 'authorization_code') {
          return c.json(
            inboundOAuth.exchangeCode({
              code: params.code ?? '',
              clientId: params.client_id ?? '',
              redirectUri: params.redirect_uri ?? '',
              codeVerifier: params.code_verifier ?? '',
            }),
          );
        }
        if (params.grant_type === 'refresh_token') {
          return c.json(
            inboundOAuth.exchangeRefreshToken({
              refreshToken: params.refresh_token ?? '',
              clientId: params.client_id ?? '',
            }),
          );
        }
        return c.json({ error: 'unsupported_grant_type' }, 400);
      } catch (err) {
        return c.json({ error: 'invalid_grant', error_description: err instanceof Error ? err.message : String(err) }, 400);
      }
    });

  // Mount Scheduled Tasks (#15), Bots & Notifications (#18) sub-routers after /api/* auth middleware
  app.route('/api/scheduled-tasks', createScheduledTasksRoutes({ db, scheduler: runtime.scheduler, broadcast }));
  app.route('/api/browser', createBrowserRoutes({ browserManager: runtime.browserManager }));
  app.route(
    '/api/bots',
    createBotsRoutes({
      db,
      broadcast,
      runTask: (taskId, opts) => runtime.scheduler.runTask(taskId, opts),
      executeTurn: async ({ harness, model, sessionId, prompt }) => {
        const reply = await runtime.executeSessionTurn({
          sessionId,
          harness,
          model,
          prompt,
        });
        return reply || 'Completed.';
      },
    }),
  );
  app.route('/api/llm-proxy', createLlmProxyRoutes({ db, getSecretKey: getOAuthSecretKey }));
  app.route('/api/hooks/bots', createBotHooksRoutes({ db, broadcast }));
  app.route('/api/notifications', createNotificationsRoutes({ db, broadcast }));

  registerProviderLoginRoutes(app, {
    db,
    harnessAuth: runtime.harnessAuth,
    onChanged: () => runtime.syncConnectionsFromDb(),
  });

  // Mount modular Projects, Library, and Session Filter routes
  app.route('/', createProjectRoutes(db, runtime));
  app.route('/', createLibraryRoutes(db, runtime));
  registerViewRoutes(app, runtime.viewsService);
  app.route('/', createSessionFilterRoutes(db, auth));
  app.route('/', createLabelRoutes(db, auth));

  // Serve built React/Vite Web UI when present (all-in-one Docker / production mode)
  const webDistDir = resolve(process.env.ERNESTE_WEB_DIST ?? resolve(import.meta.dir, '../../web/dist'));
  if (existsSync(resolve(webDistDir, 'index.html'))) {
    app.use('/assets/*', serveStatic({ root: webDistDir }));
    app.get('*', async (c, next) => {
      const p = c.req.path;
      if (p.startsWith('/api/') || p === '/api' || p.startsWith('/.well-known/') || p.startsWith('/oauth/')) {
        return next();
      }
      const candidate = resolve(webDistDir, p.replace(/^\/+/, ''));
      if (p !== '/' && candidate.startsWith(webDistDir) && existsSync(candidate)) {
        return new Response(Bun.file(candidate));
      }
      return new Response(Bun.file(resolve(webDistDir, 'index.html')), {
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    });
  }

  return routes;
}

export type AppType = ReturnType<typeof createApp>;
