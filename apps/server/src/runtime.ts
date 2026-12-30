import { createHash, randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { asc, eq } from 'drizzle-orm';
import {
  createRemoteMcpTokenProvider,
  decryptRemoteMcpAuthConfig,
  getOAuthSecretKey,
  parseRemoteMcpAuthMode,
} from './oauth-store';
import { decryptSecret } from '@erneste/mcp-gateway';
import {
  AntigravityAdapter,
  ClaudeAdapter,
  CodexAdapter,
  createDefaultRegistry,
  DockerExecAcpTransport,
  OpenCodeAdapter,
  PiAdapter,
  type HarnessAdapterRegistry,
} from '@erneste/acp-bridge';
import { ConnectorHub } from '@erneste/connector';
import { synthesizeSpeechStream, transcribeAudioBuffer } from './voice';
import { VoiceSatelliteHub, type SatelliteTurnEvent } from './voice-satellite-hub';
import {
  ApprovalManager,
  computeSha256Hex,
  ernesteMetaPlugin,
  ExaMcpProvider,
  FirecrawlMcpProvider,
  McpGateway,
  obsidianPlugin,
  PluginHost,
  ProxyRouter,
  RemoteMcpClient,
  type ProxyStrategy,
  type ProxyTarget,
  type ResolvedProxy,
  RemoteMcpRegistry,
  SearxngProvider,
  homeAssistantPlugin,
  VIEW_QUICKDRAFT_TOOL_SCHEMA,
  WORKSPACE_FILE_TOOL_SCHEMA,
  WebSearchRouter,
  type ApprovalRequest,
  type ConnectorToolTransport,
  type WebSearchProvider,
} from '@erneste/mcp-gateway';
import {
  AllowlistEgressProxy,
  DockerHarnessManager,
  HarnessAuth,
  isRunningInContainer,
  WorkspaceManager,
  type CommandRunner,
  type Harness,
} from '@erneste/sandbox';
import { createDb, type ErnesteDb } from './db';
import * as schema from './db/schema';
import { TaskScheduler } from './scheduler';
import { createSkillsService } from './skills';
import { createBotMetaToolProvider } from './bot-orchestration';
import { BrowserManager } from './browser-manager';
import { WorkspaceFileService } from './workspace-file-service';
import { ViewsService } from './views-service';
import { ViewGitStore } from '@erneste/sandbox';

interface RuntimeOptions {
  vaultDir?: string;
  workspace?: string;
  dataDir?: string;
  runner?: CommandRunner;
  adapters?: HarnessAdapterRegistry;
}

export function createRuntime(db: ErnesteDb, options: RuntimeOptions = {}) {
  const workspaceRoot = options.workspace ?? process.env.ERNESTE_WORKSPACE ?? process.cwd();
  const dataDir =
    options.dataDir ??
    process.env.ERNESTE_DATA_DIR ??
    (process.env.ERNESTE_WORKSPACE
      ? process.env.ERNESTE_WORKSPACE
      : path.join(workspaceRoot, '.erneste-data'));
  const workspaceManager = new WorkspaceManager({ dataDir });
  const resolveSessionWorkspaceDir = (session: { id: string; projectId?: string | null }) =>
    session.projectId
      ? workspaceManager.ensureWorkspace('project', session.projectId)
      : workspaceManager.ensureWorkspace('session', session.id);
  const agentWorkspaceRoot =
    process.env.ERNESTE_AGENT_WORKSPACE_ROOT ?? path.join(workspaceRoot, 'agents');
  const getAgentWorkspaceDir = (agentProfileId: string) => {
    if (!/^[a-zA-Z0-9_-]+$/.test(agentProfileId)) throw new Error('Invalid agent ID');
    return path.join(agentWorkspaceRoot, agentProfileId);
  };

  const listeners = new Set<(event: string, data: unknown) => void>();
  const broadcast = (event: string, data: unknown) => {
    for (const listener of listeners) listener(event, data);
  };

  const skillsService = createSkillsService(db, getOAuthSecretKey());
  const pluginHost = new PluginHost();
  pluginHost.register(obsidianPlugin(options.vaultDir ?? workspaceRoot));
  pluginHost.register(homeAssistantPlugin({
    async listEntities() {
      throw new Error('Home Assistant plugin not configured');
    },
    async getEntityState() {
      throw new Error('Home Assistant plugin not configured');
    },
    async callService() {
      throw new Error('Home Assistant plugin not configured');
    },
  }));

  const approvalTimeoutMs = 300_000;
  const approvalManager = new ApprovalManager({
    timeoutMs: approvalTimeoutMs,
    onAudit: (entry) => {
      db.insert(schema.auditLogs).values({
        id: crypto.randomUUID(),
        agentProfileId: entry.agentProfileId,
        sessionId: entry.sessionId,
        toolName: entry.toolName,
        decision: entry.decision,
        latencyMs: entry.latencyMs,
        createdAt: entry.timestamp,
      }).run();
    },
  });
  approvalManager.onEvent((event, data) => {
    const request = data as ApprovalRequest & { choice?: string };
    if (event === 'approval:created') {
      db.insert(schema.approvalRequests).values({
        id: request.id,
        agentProfileId: request.profileId,
        sessionId: request.sessionId,
        toolName: request.tool,
        argsJson: JSON.stringify(request.metadata ?? {}),
        status: 'pending',
        createdAt: new Date(request.createdAt).toISOString(),
        expiresAt: new Date(request.createdAt + approvalTimeoutMs).toISOString(),
      }).run();
    }
    if (event === 'approval:resolved') {
      db.update(schema.approvalRequests).set({ status: request.choice })
        .where(eq(schema.approvalRequests.id, request.id)).run();
    }
    broadcast(event, data);
  });

  const connectorHub = new ConnectorHub((token) => {
    const tokenHash = createHash('sha256').update(token).digest('hex');
    return db.select().from(schema.connectors)
      .where(eq(schema.connectors.tokenHash, tokenHash)).get()?.id ?? null;
  });

  const remoteMcpRegistry = new RemoteMcpRegistry();
  let activeMetaProfileId: string | null = null;
  pluginHost.register(
    ernesteMetaPlugin({
      getAllowedCapabilities: () => {
        if (!activeMetaProfileId) return [];
        const row = db
          .select()
          .from(schema.agentProfiles)
          .where(eq(schema.agentProfiles.id, activeMetaProfileId))
          .get();
        if (!row) return [];
        const caps = new Set<string>();
        try {
          const parsed = JSON.parse(row.metaCapabilitiesJson || '[]');
          if (Array.isArray(parsed)) {
            for (const c of parsed) if (typeof c === 'string') caps.add(c);
          }
        } catch {}

        // Also derive capabilities from the agent's Tool Policies
        const toolToCap: Record<string, string> = {
          'erneste-meta.list_profiles': 'profiles.read',
          'erneste-meta.upsert_profile': 'profiles.write',
          'erneste-meta.list_tools': 'tools.read',
          'erneste-meta.manage_tools': 'tools.write',
          'erneste-meta.list_connectors': 'connectors.read',
          'erneste-meta.list_permissions': 'permissions.read',
          'erneste-meta.manage_permissions': 'permissions.write',
        };
        const policies = db
          .select()
          .from(schema.toolPolicies)
          .where(eq(schema.toolPolicies.agentProfileId, activeMetaProfileId))
          .all();
        const defaultPolicy = policies.find((p) => p.isDefault) ?? policies[0];
        if (defaultPolicy) {
          const rules = db
            .select()
            .from(schema.toolPolicyRules)
            .where(eq(schema.toolPolicyRules.policyId, defaultPolicy.id))
            .all();
          for (const rule of rules) {
            const effective = rule.actionOverride ?? defaultPolicy.fallbackAction;
            if (effective === 'deny') continue;
            if (rule.toolPattern === 'erneste-meta.*' || rule.toolPattern === '*') {
              for (const cap of Object.values(toolToCap)) caps.add(cap);
            } else if (toolToCap[rule.toolPattern]) {
              caps.add(toolToCap[rule.toolPattern]);
            }
          }
        }
        return [...caps] as Array<
          | 'profiles.read'
          | 'profiles.write'
          | 'tools.read'
          | 'tools.write'
          | 'connectors.read'
          | 'permissions.read'
          | 'permissions.write'
        >;
      },
      listProfiles: async () => db.select().from(schema.agentProfiles).all(),
      upsertProfile: async (profile) => {
        const now = new Date().toISOString();
        const id =
          typeof profile.id === 'string' && profile.id.trim()
            ? profile.id
            : `agent-${crypto.randomUUID().slice(0, 8)}`;
        const existing = db
          .select()
          .from(schema.agentProfiles)
          .where(eq(schema.agentProfiles.id, id))
          .get();
        if (existing) {
          const updated = {
            ...existing,
            ...(profile.name !== undefined ? { name: String(profile.name) } : {}),
            ...(profile.instructions !== undefined
              ? { instructions: String(profile.instructions) }
              : {}),
            ...(Array.isArray(profile.metaCapabilities)
              ? { metaCapabilitiesJson: JSON.stringify(profile.metaCapabilities) }
              : {}),
            updatedAt: now,
          };
          db.update(schema.agentProfiles)
            .set(updated)
            .where(eq(schema.agentProfiles.id, id))
            .run();
          return updated;
        }
        const created = {
          id,
          name: String(profile.name ?? 'New Agent'),
          hatColor: '#d9622b',
          hatGlyph: 'sparkles',
          defaultHarness: 'antigravity',
          defaultModel: 'gemini-4-neon',
          contextTier: 'standard',
          instructions: String(profile.instructions ?? ''),
          metaCapabilitiesJson: JSON.stringify(
            Array.isArray(profile.metaCapabilities) ? profile.metaCapabilities : [],
          ),
          pinned: false,
          createdAt: now,
          updatedAt: now,
        };
        db.insert(schema.agentProfiles).values(created).run();
        return created;
      },
      listTools: async () => ({
        remoteMcps: db.select().from(schema.remoteMcps).all(),
        plugins: db.select().from(schema.plugins).all(),
        registries: db.select().from(schema.pluginRegistries).all(),
      }),
      listConnectors: async () => db.select().from(schema.connectors).all(),
    }),
  );
  const localSources = [pluginHost, connectorHub.asGatewayTransport()];
  const sources: ConnectorToolTransport[] = [...localSources];
  const searchProviders: WebSearchProvider[] = [];
  const webSearchRouter = new WebSearchRouter(searchProviders);
  const activeTurnMessages = new Map<string, string>();
  const setActiveTurnMessageId = (sessionId: string, messageId: string | null) => {
    if (messageId) activeTurnMessages.set(sessionId, messageId);
    else activeTurnMessages.delete(sessionId);
  };
  const getActiveTurnMessageId = (sessionId: string) => activeTurnMessages.get(sessionId) ?? null;

  const botMetaProvider = createBotMetaToolProvider(db, broadcast);
  const viewGitStore = new ViewGitStore(path.join(dataDir, 'views'));
  const workspaceFileService = new WorkspaceFileService({
    db,
    workspaceManager,
    viewGitStore,
    getActiveTurnMessageId,
    broadcast,
  });
  const browserManager = new BrowserManager({
    onBroadcast: broadcast,
  });
  const gateway = new McpGateway(
    sources,
    approvalManager,
    webSearchRouter,
    botMetaProvider,
    workspaceFileService,
    {
      async getSkill(ctx, slug) {
        const skill = skillsService.getSkillForOwner('agent', ctx.profileId, slug, ctx.tier);
        if (!skill) return null;
        const associatedTools =
          skill.slug === 'views'
            ? [VIEW_QUICKDRAFT_TOOL_SCHEMA, WORKSPACE_FILE_TOOL_SCHEMA]
            : undefined;
        return {
          slug: skill.slug,
          name: skill.name,
          content: skill.content,
          ...(associatedTools ? { associatedTools } : {}),
        };
      },
    },
    browserManager.asToolProvider(),
  );
  const viewsService = new ViewsService({
    db,
    viewGitStore,
    gateway,
    resolvePolicyForProfile: (profileId) => {
      if (!profileId) return { rules: [], defaultDecision: 'deny' };
      const rules = db
        .select()
        .from(schema.permissionRules)
        .where(eq(schema.permissionRules.agentProfileId, profileId))
        .all()
        .map((r) => ({ pattern: r.toolPattern, decision: r.action as 'allow' | 'ask' | 'deny' }));
      return { rules, defaultDecision: 'deny' };
    },
    broadcast,
  });
  gateway.setViewToolProvider(viewsService);
  const proxyRouter = new ProxyRouter();

  function toResolvedProxy(row: typeof schema.toolProxies.$inferSelect): ResolvedProxy {
    const key = getOAuthSecretKey();
    return {
      id: row.id,
      name: row.name,
      url: row.url,
      username: row.usernameEnc ? decryptSecret(row.usernameEnc, key) : undefined,
      password: row.passwordEnc ? decryptSecret(row.passwordEnc, key) : undefined,
      enabled: row.enabled,
    };
  }

  function resolveProxyTarget(proxyRef: string | null | undefined): ProxyTarget {
    if (!proxyRef) return { kind: 'direct' };
    if (proxyRef.startsWith('proxy:')) {
      const id = proxyRef.slice('proxy:'.length);
      const row = db.select().from(schema.toolProxies).where(eq(schema.toolProxies.id, id)).get();
      if (!row) return { kind: 'direct' };
      return { kind: 'proxy', proxy: toResolvedProxy(row) };
    }
    if (proxyRef.startsWith('group:')) {
      const id = proxyRef.slice('group:'.length);
      const groupRow = db.select().from(schema.toolProxyGroups).where(eq(schema.toolProxyGroups.id, id)).get();
      if (!groupRow) return { kind: 'direct' };
      let memberIds: string[] = [];
      try {
        const parsed = JSON.parse(groupRow.proxyIdsJson || '[]');
        if (Array.isArray(parsed)) memberIds = parsed.map(String);
      } catch {
        memberIds = [];
      }
      const allProxies = new Map(
        db.select().from(schema.toolProxies).all().map((p) => [p.id, toResolvedProxy(p)]),
      );
      const proxies = memberIds
        .map((pid) => allProxies.get(pid))
        .filter((p): p is ResolvedProxy => Boolean(p));
      return {
        kind: 'group',
        group: {
          id: groupRow.id,
          name: groupRow.name,
          strategy: (groupRow.strategy === 'round-robin' ? 'round-robin' : 'failover') as ProxyStrategy,
          enabled: groupRow.enabled,
          proxies,
        },
      };
    }
    return { kind: 'direct' };
  }

  function getProxiedFetch(
    proxyRef: string | null | undefined,
    options?: { allowInsecureCerts?: boolean },
  ) {
    const baseFetch: typeof fetch = options?.allowInsecureCerts
      ? ((input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) =>
          fetch(input, {
            ...(init ?? {}),
            tls: { rejectUnauthorized: false },
          } as RequestInit)) as typeof fetch
      : fetch;
    return proxyRouter.createFetch(() => resolveProxyTarget(proxyRef), {
      baseFetch,
    }) as typeof fetch;
  }

  const starterCatalogUrl = new URL(
    '../../../packages/mcp-gateway/src/starter-plugins/catalog.json',
    import.meta.url,
  );

  async function syncPlugins() {
    const registries = db.select().from(schema.pluginRegistries).all();
    const enabledPlugins = db
      .select()
      .from(schema.plugins)
      .where(eq(schema.plugins.enabled, true))
      .all();

    await pluginHost
      .loadRegistryForId('builtin', 'Built-in Starter', starterCatalogUrl)
      .catch(() => []);
    for (const reg of registries) {
      const regFetcher = reg.allowInsecureCerts
        ? getProxiedFetch(null, { allowInsecureCerts: true })
        : fetch;
      await pluginHost
        .loadRegistryForId(reg.id, reg.name, reg.source, regFetcher)
        .catch(() => []);
    }

    for (const pl of enabledPlugins) {
      if (['obsidian', 'erneste-meta'].includes(pl.name)) continue;
      let cfg: Record<string, string> = {};
      try {
        const parsed = JSON.parse(pl.configJson || '{}');
        if (parsed && typeof parsed === 'object') cfg = parsed;
      } catch {
        cfg = {};
      }
      try {
        if (pl.sha256) {
          const normalizedExpected = pl.sha256
            .trim()
            .toLowerCase()
            .replace(/^sha256:/, '');
          const entry = pl.registryId
            ? pluginHost.getCatalogEntry(pl.registryId, pl.name)
            : undefined;
          if (entry) {
            const { bytes } = await pluginHost.resolveArtifactBytes(
              entry,
              getProxiedFetch(pl.proxyRef),
            );
            const actualSha256 = computeSha256Hex(bytes);
            if (actualSha256 !== normalizedExpected) {
              throw new Error(
                `Plugin integrity check failed for ${pl.name}: expected sha256 ${normalizedExpected}, got ${actualSha256}`,
              );
            }
          }
        }
        await pluginHost.configure(
          pl.name,
          cfg,
          getOAuthSecretKey(),
          undefined,
          getProxiedFetch(pl.proxyRef),
          pl.sha256 ?? undefined,
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error(`[plugins] Failed to configure plugin "${pl.name}": ${msg}`);
        if (pl.sha256 && /integrity check failed|sha256/i.test(msg)) {
          db.update(schema.plugins)
            .set({ enabled: false, trustState: 'blocked_hash_mismatch' })
            .where(eq(schema.plugins.id, pl.id))
            .run();
        }
      }
    }
  }

  function syncToolsFromDb() {
    const remotes = db.select().from(schema.remoteMcps)
      .where(eq(schema.remoteMcps.enabled, true)).all();
    const providers = db.select().from(schema.webSearchProviders)
      .where(eq(schema.webSearchProviders.active, true)).all();

    void syncPlugins();

    remoteMcpRegistry.servers.clear();
    for (const remote of remotes) {
      const authMode = parseRemoteMcpAuthMode(remote.authMode, remote.oauthJson);
      const authConfig = decryptRemoteMcpAuthConfig(remote.authConfigEnc);
      let headers: Record<string, string> = {};
      let tokenProvider: ReturnType<typeof createRemoteMcpTokenProvider> | undefined;
      if (authMode === 'bearer' && authConfig.bearerToken) {
        headers = { authorization: `Bearer ${authConfig.bearerToken}` };
      } else if (authMode === 'headers' && authConfig.headers) {
        headers = { ...authConfig.headers };
      } else if (authMode === 'oauth') {
        tokenProvider = createRemoteMcpTokenProvider(db, remote.id, (row) =>
          getProxiedFetch(row.proxyRef, {
            allowInsecureCerts: Boolean(row.allowInsecureCerts),
          }),
        );
      }
      remoteMcpRegistry.register(
        remote.id,
        new RemoteMcpClient(
          remote.url,
          headers,
          tokenProvider,
          getProxiedFetch(remote.proxyRef, {
            allowInsecureCerts: Boolean(remote.allowInsecureCerts),
          }),
          remote.name,
        ),
      );
    }
    sources.splice(localSources.length, sources.length, ...remoteMcpRegistry.servers.values());

    const activeProviders: WebSearchProvider[] = [];
    for (const provider of providers) {
      const headers: Record<string, string> = provider.tokenEnc ? { authorization: `Bearer ${decryptSecret(provider.tokenEnc, getOAuthSecretKey())}` } : {};
      const fetcher = getProxiedFetch(provider.proxyRef, {
        allowInsecureCerts: Boolean(provider.allowInsecureCerts),
      });
      switch (provider.kind) {
        case 'searxng':
          activeProviders.push(new SearxngProvider(provider.endpoint, fetcher));
          break;
        case 'firecrawl': {
          const ep = provider.endpoint.replace(/\/+$/, '');
          const url = ep === 'https://mcp.firecrawl.dev' ? 'https://mcp.firecrawl.dev/v2/mcp' : provider.endpoint;
          activeProviders.push(new FirecrawlMcpProvider(new RemoteMcpClient(url, headers, undefined, fetcher)));
          break;
        }
        case 'exa': {
          const ep = provider.endpoint.replace(/\/+$/, '');
          const url = ep === 'https://mcp.exa.ai' ? 'https://mcp.exa.ai/mcp' : provider.endpoint;
          activeProviders.push(new ExaMcpProvider(new RemoteMcpClient(url, headers, undefined, fetcher)));
          break;
        }
      }
    }
    searchProviders.splice(0, searchProviders.length, ...activeProviders);
  }
  syncToolsFromDb();

  const inContainer = isRunningInContainer();
  const defaultSandboxHost = inContainer ? os.hostname() : 'host.docker.internal';
  const proxyUrl = process.env.ERNESTE_PROXY_URL ?? `http://${defaultSandboxHost}:8080`;
  const resolvedProxyHost = (() => {
    const u = new URL(proxyUrl);
    if (
      inContainer &&
      (u.hostname === 'host.docker.internal' ||
        u.hostname === '127.0.0.1' ||
        u.hostname === 'localhost')
    ) {
      return defaultSandboxHost;
    }
    return u.hostname;
  })();
  const serverPort = Number(process.env.PORT ?? 3001);
  const mcpUrl = process.env.ERNESTE_MCP_URL ?? `http://127.0.0.1:${serverPort}/api/mcp`;
  const sandboxMcpUrl = (() => {
    const u = new URL(mcpUrl);
    if (
      u.hostname === '127.0.0.1' ||
      u.hostname === 'localhost' ||
      (inContainer && u.hostname === 'host.docker.internal')
    ) {
      u.hostname = defaultSandboxHost;
    }
    return u.toString();
  })();
  const gatewayUrl = new URL(sandboxMcpUrl);
  const defaultEgressDomains = [
    'api.openai.com',
    'auth.openai.com',
    'chatgpt.com',
    'ab.chatgpt.com',
    'cdn.openai.com',
    'api.anthropic.com',
    'generativelanguage.googleapis.com',
    'daily-cloudcode-pa.googleapis.com',
    'daily-cloudcode-pa.sandbox.googleapis.com',
    'cloudcode-pa.googleapis.com',
    'aicode.googleapis.com',
    'www.googleapis.com',
    'oauth2.googleapis.com',
    'accounts.google.com',
    'antigravity.google',
    'openrouter.ai',
    'opencode.ai',
    'models.opencode.ai',
    'api.opencode.ai',
    'models.dev',
    'claude.ai',
    'console.anthropic.com',
    'auth.anthropic.com',
  ];
  const envEgressDomains = (process.env.ERNESTE_EGRESS_ALLOWLIST ?? '')
    .split(',')
    .map((domain) => domain.trim())
    .filter(Boolean);
  const egressProxy = new AllowlistEgressProxy({
    allowedDomains: [...new Set([...defaultEgressDomains, ...envEgressDomains])],
    gateway: {
      host: gatewayUrl.hostname,
      port: Number(gatewayUrl.port || (gatewayUrl.protocol === 'https:' ? 443 : 80)),
    },
    host: process.env.ERNESTE_PROXY_BIND_HOST ?? '0.0.0.0',
    port: Number(new URL(proxyUrl).port || 80),
  });
  const dockerManager = new DockerHarnessManager({
    runner: options.runner,
    proxyUrl,
    proxyHost: resolvedProxyHost,
    addHostGateway: !inContainer,
    mcpUrl: sandboxMcpUrl,
    authRootDir: process.env.ERNESTE_SANDBOX_AUTH_DIR || undefined,
    internalNetwork:
      process.env.ERNESTE_DOCKER_INTERNAL_NETWORK !== undefined
        ? process.env.ERNESTE_DOCKER_INTERNAL_NETWORK === '1'
        : process.platform !== 'darwin',
    images: {
      opencode: 'erneste-opencode',
      antigravity: 'erneste-antigravity',
      codex: 'erneste-codex',
      fx: 'erneste-fx',
      pi: 'erneste-pi',
      claude: 'erneste-claude',
    },
  });

  const harnessAuth = new HarnessAuth(options.runner);

  function createAdapterForConnection(kind: Harness, connectionId: string) {
    const container = `erneste-${connectionId}`;
    switch (kind) {
      case 'opencode':
        return new OpenCodeAdapter(
          () => new DockerExecAcpTransport(container, ['opencode', 'acp', '--pure']),
          '/home/agent',
        );
      case 'antigravity':
        return new AntigravityAdapter(
          () =>
            new DockerExecAcpTransport(container, [
              'env',
              'GODEBUG=http2client=0',
              'agy',
              'acp',
              '--stdio',
              '--dangerously-skip-permissions',
            ]),
          '/home/agent',
        );
      case 'codex':
        return new CodexAdapter(
          () => new DockerExecAcpTransport(container, ['codex-acp']),
          '/home/agent',
        );
      case 'pi':
        return new PiAdapter(
          () =>
            new DockerExecAcpTransport(container, [
              'env',
              'NODE_USE_ENV_PROXY=1',
              'node',
              '/usr/local/bin/erneste-pi-bridge.mjs',
            ]),
          '/home/agent',
        );
      case 'claude':
        return new ClaudeAdapter(
          () =>
            new DockerExecAcpTransport(container, [
              'node',
              '/usr/local/bin/erneste-claude-bridge.mjs',
            ]),
          '/home/agent',
        );
      default:
        return null;
    }
  }

  const adapters =
    options.adapters ??
    createDefaultRegistry()
      .register(createAdapterForConnection('opencode', 'opencode')!, 'opencode')
      .register(createAdapterForConnection('antigravity', 'antigravity')!, 'antigravity')
      .register(createAdapterForConnection('codex', 'codex')!, 'codex')
      .register(createAdapterForConnection('pi', 'pi')!, 'pi')
      .register(createAdapterForConnection('claude', 'claude')!, 'claude');

  function syncConnectionsFromDb() {
    const conns = db.select().from(schema.harnessConnections).all();
    const extraDomains: string[] = [];
    for (const conn of conns) {
      const kind = conn.kind as Harness;
      if (!options.adapters) {
        const existing = adapters.get(conn.id);
        if (!existing) {
          const created = createAdapterForConnection(kind, conn.id);
          if (created) adapters.register(created, conn.id);
        }
      }
      if (kind === 'antigravity') {
        harnessAuth.setAntigravityPollIntervalMinutes(conn.usagePollMinutes ?? 5, conn.id);
      }
      try {
        const parsed = JSON.parse(conn.egressDomainsJson || '[]');
        if (Array.isArray(parsed)) {
          for (const d of parsed) {
            if (typeof d === 'string' && d.trim()) extraDomains.push(d.trim());
          }
        }
      } catch {}
    }
    const providerLogins = db.select().from(schema.harnessProviderLogins).all();
    for (const login of providerLogins) {
      if (!login.baseUrl) continue;
      try {
        const u = new URL(login.baseUrl);
        if (u.protocol === 'http:' || u.protocol === 'https:') {
          const host = u.hostname.toLowerCase();
          if (host) {
            const port = u.port ? Number(u.port) : null;
            extraDomains.push(port ? `${host.includes(':') ? `[${host}]` : host}:${port}` : host);
          }
        }
      } catch {}
    }
    egressProxy.setAllowedDomains([...defaultEgressDomains, ...envEgressDomains, ...extraDomains]);
  }
  syncConnectionsFromDb();

  async function* streamSessionTurn(opts: {
    sessionId?: string | null;
    harness: string;
    model?: string | null;
    prompt: string;
    instructionsAppend?: string | null;
    signal?: AbortSignal;
  }): AsyncGenerator<SatelliteTurnEvent> {
    const adapter = adapters.get(opts.harness);
    if (!adapter) {
      yield { type: 'error', message: `No adapter registered for harness "${opts.harness}"` };
      return;
    }

    const parts: string[] = [];
    if (opts.sessionId) {
      const session = db
        .select()
        .from(schema.chatSessions)
        .where(eq(schema.chatSessions.id, opts.sessionId))
        .get();
      if (session?.agentProfileId) {
        const profile = db
          .select()
          .from(schema.agentProfiles)
          .where(eq(schema.agentProfiles.id, session.agentProfileId))
          .get();
        if (profile?.instructions?.trim()) {
          parts.push(`<agent-instructions>\n${profile.instructions.trim()}\n</agent-instructions>`);
        }
      }
      const priorMessages = db
        .select()
        .from(schema.messages)
        .where(eq(schema.messages.sessionId, opts.sessionId))
        .orderBy(asc(schema.messages.createdAt))
        .all();
      if (priorMessages.length > 0) {
        const recent = priorMessages.slice(-20);
        const transcript = recent
          .map((m) => `${m.role === 'assistant' ? 'Assistant' : 'User'}: ${m.content}`)
          .join('\n\n');
        parts.push(`<conversation-history>\n${transcript}\n</conversation-history>`);
      }
    }
    if (opts.instructionsAppend?.trim()) {
      parts.push(`<voice-instructions>\n${opts.instructionsAppend.trim()}\n</voice-instructions>`);
    }
    parts.push(opts.prompt);

    const acpSessionId = await adapter.startSession('/home/agent');
    if (opts.model && adapter.setModel) {
      await adapter.setModel(acpSessionId, opts.model).catch(() => {});
    }
    for await (const ev of adapter.sendPrompt(acpSessionId, parts.join('\n\n'))) {
      if (opts.signal?.aborted) return;
      if (ev.type === 'text_delta' && typeof ev.text === 'string') {
        yield { type: 'text_delta', text: ev.text };
      } else if (ev.type === 'tool_call_start') {
        const d = ev.data as { name?: string; title?: string } | null | undefined;
        const toolName = typeof d?.name === 'string' ? d.name : typeof d?.title === 'string' ? d.title : ev.id;
        yield { type: 'tool_call', name: toolName };
      } else if (ev.type === 'error') {
        yield { type: 'error', message: ev.message || 'Harness execution error' };
        return;
      }
    }
  }

  async function executeSessionTurn(opts: {
    sessionId?: string | null;
    harness: string;
    model?: string | null;
    prompt: string;
  }): Promise<string> {
    let assistantText = '';
    for await (const ev of streamSessionTurn(opts)) {
      if (ev.type === 'text_delta') {
        assistantText += ev.text;
      } else if (ev.type === 'error') {
        throw new Error(ev.message);
      }
    }
    return assistantText.trim();
  }

  const voiceSatelliteHub = new VoiceSatelliteHub({
    db,
    pluginHost,
    transcribeAudio: (providerId, audio, signal) => transcribeAudioBuffer(db, providerId, audio, signal),
    synthesizeSpeech: (opts, signal) => synthesizeSpeechStream(db, opts, signal),
    streamTurn: (opts) => streamSessionTurn(opts),
    callTool: (ctx, toolName, args) =>
      gateway.execute(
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

  const scheduler = new TaskScheduler({
    db,
    broadcast,
    executor: async (ctx) => {
      const prompt = ctx.task.instructions.trim() || `Run scheduled task: ${ctx.task.title}`;
      if (ctx.dryRun) {
        return {
          status: 'succeeded',
          outputSummary: `[Dry Run] Would run "${ctx.task.title}"`,
          supportsCompaction: false,
        };
      }

      const session = ctx.sessionId
        ? db.select().from(schema.chatSessions).where(eq(schema.chatSessions.id, ctx.sessionId)).get()
        : undefined;
      const harnessKey = session?.harness || 'opencode';
      if (!adapters.get(harnessKey)) {
        return {
          status: 'failed',
          outputSummary: `No adapter registered for harness "${harnessKey}"`,
          blockerKind: 'reconnect',
          blockerMessage: `No adapter registered for harness "${harnessKey}"`,
          supportsCompaction: false,
        };
      }

      try {
        const replyText = await executeSessionTurn({
          sessionId: ctx.sessionId,
          harness: harnessKey,
          model: session?.model,
          prompt,
        });
        const nowIso = new Date().toISOString();
        const finalText = replyText || `Completed "${ctx.task.title}"`;
        if (ctx.sessionId) {
          db.insert(schema.messages)
            .values([
              {
                id: randomUUID(),
                sessionId: ctx.sessionId,
                role: 'user',
                content: prompt,
                createdAt: nowIso,
              },
              {
                id: randomUUID(),
                sessionId: ctx.sessionId,
                role: 'assistant',
                content: finalText,
                createdAt: new Date(Date.now() + 1).toISOString(),
              },
            ])
            .run();
        }
        return {
          status: 'succeeded',
          outputSummary: finalText.slice(0, 500),
          supportsCompaction: false,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return {
          status: 'failed',
          outputSummary: msg,
          blockerMessage: msg,
          supportsCompaction: false,
        };
      }
    },
  });

  return {
    skillsService,
    pluginHost,
    approvalManager,
    connectorHub,
    remoteMcpRegistry,
    webSearchRouter,
    gateway,
    scheduler,
    voiceSatelliteHub,
    streamSessionTurn,
    executeSessionTurn,
    setActiveProfileId(id: string | null) {
      activeMetaProfileId = id;
    },
    syncPlugins,
    syncToolsFromDb,
    syncConnectionsFromDb,
    resolveProxyTarget,
    getProxiedFetch,
    adapters,
    sandboxMcpUrl,
    sandboxMcpTokens: new Map<string, string>(),
    dockerManager,
    harnessAuth,
    egressProxy,
    start: async () => {
      await egressProxy.start();
      try {
        await dockerManager.ensureNetwork();
      } catch (err) {
        console.warn('[runtime] Failed to ensure sandbox network on startup:', err);
      }
      await scheduler.recoverOnBoot();
      scheduler.start();
      browserManager.start();
    },
    stop: async () => {
      scheduler.stop();
      voiceSatelliteHub.dispose();
      await browserManager.stop();
      await egressProxy.stop();
    },
    browserManager,
    workspace: workspaceRoot,
    dataDir,
    workspaceManager,
    viewGitStore,
    viewsService,
    resolveSessionWorkspaceDir,
    workspaceFileService,
    setActiveTurnMessageId,
    getActiveTurnMessageId,
    agentWorkspaceRoot,
    getAgentWorkspaceDir,
    harnessSessions: new Map<string, { harness: string; id: string; model?: string }>(),
    activeTurns: new Map<string, { cancelled: boolean; cancel: () => Promise<void> }>(),
    listeners,
    broadcast,
  };
}

export type ErnesteRuntime = ReturnType<typeof createRuntime>;
