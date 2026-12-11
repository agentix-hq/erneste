import { hc } from 'hono/client';
import type { AppType } from '../../../server/src/app';
import type { ApprovalRequest } from '../../../../packages/mcp-gateway/src/permissions';
import type * as Schema from '../../../server/src/db/schema';
import type { HarnessType } from '../../../../packages/acp-bridge/src/types';
import type { MetaCapability } from '../../../../packages/shared/src/index';

export interface Agent {
  id: string;
  name: string;
  description: string;
  updatedAt?: string;
  hatColor: string;
  hatGlyph: string;
  defaultHarness: string;
  defaultModel: string;
  contextTier: string;
  guardianReview?: string;
  instructions: string;
  metaCapabilities?: MetaCapability[];
  pinned: boolean;
}
export interface Session {
  id: string;
  agentProfileId: string;
  title: string;
  harness: string;
  model: string;
  thinkingLevel: string;
  contextTier: string;
  guardianReview?: boolean;
  routerId?: string | null;
  routedToAgentId?: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface DirectApiProvider {
  id: string;
  kind: 'openai' | 'jev';
  name: string;
  baseUrl: string;
  modelId: string | null;
  hasApiKey: boolean;
  allowInsecureTls: boolean;
  models: string[];
  enabled: boolean;
  createdAt: string;
}
export interface RouterConfig {
  id: string;
  name: string;
  description: string;
  instructions: string;
  engineType: 'harness' | 'direct-openai' | 'jev';
  harness: string;
  model: string;
  directProviderId: string | null;
  whitelistAgentIds: string[];
  blacklistAgentIds: string[];
  fallbackAgentId: string | null;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}
export interface Message {
  id: string;
  sessionId: string;
  role: string;
  content: string;
  toolCallsJson?: string | null;
  thinkingText?: string | null;
  createdAt: string;
}
export interface Approval {
  id: string;
  toolName: string;
  argsJson: string;
  status: string;
  expiresAt: string;
}
export interface Sandbox {
  harness: string;
  kind?: HarnessType;
  name?: string;
  isDefault?: boolean;
  egressDomains?: string[];
  usagePollMinutes?: number;
  status: string;
  authenticated?: boolean;
  authStatus?: string;
  usageLimits?: {
    summary?: string;
    windows?: Array<{ label: string; usedPercent?: number; resetsAt?: string }>;
  };
  added: boolean;
  models: Array<string | { id: string; name?: string }>;
}

export interface SkillSource {
  id: string;
  name: string;
  kind: 'manual' | 'git';
  repoUrl: string | null;
  branch: string | null;
  hasToken: boolean;
  pinnedCommit: string | null;
  latestCommit: string | null;
  lastCheckedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Skill {
  id: string;
  sourceId: string;
  slug: string;
  name: string;
  description: string;
  content: string;
  sourcePath: string | null;
  minContextTier: 'compact' | 'standard' | 'full';
  pinnedCommit: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SkillDiffEntry {
  slug: string;
  sourcePath: string | null;
  status: 'added' | 'modified' | 'removed';
  diff: string;
}

export interface SkillUpdateCheck {
  sourceId: string;
  hasUpdate: boolean;
  pinnedCommit: string | null;
  latestCommit: string | null;
  diffs: SkillDiffEntry[];
}

export interface CompactSessionResponse {
  ok: boolean;
  supported: boolean;
  message: string;
  markerMessage?: Message;
}

export const rpc = hc<AppType>('', { init: { credentials: 'include' } });

type JsonResponse = Pick<Response, 'ok' | 'status' | 'text' | 'json' | 'headers' | 'url'>;

async function readJson<T>(pending: Promise<JsonResponse>): Promise<T> {
  const response = await pending;
  if (!response.ok)
    throw new Error(`${response.status}: ${await response.text()}`);
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error(
      `Expected JSON from ${response.url || 'the API'}, received ${contentType || 'an unknown content type'}. Check that the Erneste API server is running.`,
    );
  }
  return response.json();
}

function readSuccess<R extends JsonResponse>(pending: Promise<R>) {
  return readJson<Awaited<ReturnType<Exclude<R, { ok: false }>['json']>>>(pending);
}

async function fetchJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const response = await fetch(url, {
    credentials: 'include',
    ...init,
    headers,
  });
  if (!response.ok) {
    throw new Error(`${response.status}: ${await response.text()}`);
  }
  if (response.status === 204) {
    return undefined as T;
  }
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    return undefined as T;
  }
  return response.json() as Promise<T>;
}

// Compatibility for callers that supply a path and RequestInit directly.
export function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const { method = 'GET', headers: inputHeaders, ...init } = options;
  const headers = new Headers(inputHeaders);
  if (!headers.has('Content-Type'))
    headers.set('Content-Type', 'application/json');
  type RequestMethod = (args: {}, options: { init: RequestInit }) => Promise<Response>;
  const dynamicRoutes = rpc as unknown as Record<string, Record<string, RequestMethod>>;
  return readJson(dynamicRoutes['api' + path][`$${method.toLowerCase()}`]({}, {
    init: { ...init, headers },
  }));
}

export const post = <T>(path: string, body: unknown = {}) =>
  api<T>(path, { method: 'POST', body: JSON.stringify(body) });
export const patch = <T>(path: string, body: unknown) =>
  api<T>(path, { method: 'PATCH', body: JSON.stringify(body) });
export const remove = <T>(path: string) => api<T>(path, { method: 'DELETE' });

export type PermissionRule = typeof Schema.permissionRules.$inferSelect;
type Plugin = typeof Schema.plugins.$inferSelect;
type WebSearchProvider = typeof Schema.webSearchProviders.$inferSelect;
type JsonDates<T> = { [K in keyof T]: T[K] extends Date ? string : T[K] };
type AuthUser = JsonDates<typeof Schema.user.$inferSelect>;
type AuthSession = JsonDates<typeof Schema.session.$inferSelect>;
type Credentials = { email: string; password: string };
type AgentInput = Partial<Omit<Agent, 'id'>>;
type SessionInput = Partial<
  Pick<Session, 'title' | 'harness' | 'model' | 'thinkingLevel' | 'contextTier' | 'guardianReview' | 'routerId'>
>;
type RemoteMcpInput = Partial<Pick<typeof Schema.remoteMcps.$inferSelect, 'name' | 'url' | 'enabled' | 'proxyRef'>>;
type ApprovalDecision = 'approved_once' | 'approved_session' | 'denied';

const idParam = (id: string) => ({ id: encodeURIComponent(id) });

type McpRequest = {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
};

type McpReply = {
  jsonrpc: '2.0';
  id: string | number | null;
} & ({ result: unknown } | { error: { code: number; message: string } });

function mcpHeaders(token: string, sessionId?: string) {
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (sessionId) headers['Mcp-Session-Id'] = sessionId;
  return headers;
}

export const ernesteApi = {
  health: () => readSuccess(rpc.api.health.$get()),
  onboarding: {
    status: () => readSuccess(rpc.api.onboarding.status.$get()),
    complete: () => readSuccess(rpc.api.onboarding.complete.$post()),
  },
  auth: {
    session: (signal?: AbortSignal) =>
      readJson<{ user: AuthUser; session: AuthSession } | null>(
        rpc.api.auth['get-session'].$get({}, { init: { signal } }),
      ),
    signIn: (json: Credentials & { rememberMe?: boolean }) =>
      readJson<{ user: AuthUser; token: string; redirect: boolean; url?: string }>(
        rpc.api.auth['sign-in'].email.$post({ json }),
      ),
    signUp: (json: Credentials & { name: string }) =>
      readJson<{ user: AuthUser; token: string | null }>(
        rpc.api.auth['sign-up'].email.$post({ json }),
      ),
    signOut: () =>
      readJson<{ success: boolean }>(rpc.api.auth['sign-out'].$post({ json: {} })),
    updateUser: (input: string | { name?: string; image?: string | null }) =>
      readJson<{ status: boolean }>(
        rpc.api.auth['update-user'].$post({
          json: typeof input === 'string' ? { name: input } : input,
        }),
      ),
    deleteUser: () =>
      readJson<{ success: boolean }>(rpc.api.auth['delete-user'].$post({ json: {} })),
  },
  agents: {
    list: () => readSuccess(rpc.api.agents.$get()),
    create: (json: AgentInput) => readSuccess(rpc.api.agents.$post({ json })),
    update: (id: string, json: AgentInput) =>
      readSuccess(rpc.api.agents[':id'].$patch({ param: idParam(id), json })),
    delete: (id: string) =>
      readSuccess(rpc.api.agents[':id'].$delete({ param: idParam(id) })),
    importOpenWebUI: (models: unknown[], replaceDefaults = false) =>
      readSuccess(rpc.api.agents.import.openwebui.$post({ json: { models, replaceDefaults } })),
    getSkills: (agentId: string) =>
      fetchJson<Skill[]>(`/api/agents/${encodeURIComponent(agentId)}/skills`),
    setSkills: (agentId: string, skillIds: string[]) =>
      fetchJson<Skill[]>(`/api/agents/${encodeURIComponent(agentId)}/skills`, {
        method: 'PUT',
        body: JSON.stringify({ skillIds }),
      }),
  },
  permissions: {
    list: (id: string, signal?: AbortSignal) =>
      readSuccess(rpc.api.agents[':id'].permissions.$get({ param: idParam(id) }, { init: { signal } })),
    create: (id: string, json: { toolPattern: string; action: 'allow' | 'ask' | 'deny' }) =>
      readSuccess(rpc.api.agents[':id'].permissions.$post({ param: idParam(id), json })),
    delete: (id: string, ruleId: string) =>
      readSuccess(rpc.api.agents[':id'].permissions[':ruleId'].$delete({
        param: { ...idParam(id), ruleId: encodeURIComponent(ruleId) },
      })),
  },
  sessions: {
    list: () => readSuccess(rpc.api.sessions.$get()),
    create: (json: SessionInput & { agentProfileId?: string }) =>
      readSuccess(rpc.api.sessions.$post({ json })),
    get: (id: string, signal?: AbortSignal) =>
      readSuccess(rpc.api.sessions[':id'].$get({ param: idParam(id) }, { init: { signal } })),
    update: (id: string, json: SessionInput) =>
      readSuccess(rpc.api.sessions[':id'].$patch({ param: idParam(id), json })),
    delete: (id: string) =>
      readSuccess(rpc.api.sessions[':id'].$delete({ param: idParam(id) })),
    fork: (id: string, upToMessageId?: string) =>
      readSuccess(rpc.api.sessions[':id'].fork.$post({ param: idParam(id), json: { upToMessageId } })),
    exportMarkdownUrl: (id: string) =>
      `/api/sessions/${encodeURIComponent(id)}/export.md`,
    uploadAttachment: async (id: string, file: File) => {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch(`/api/sessions/${encodeURIComponent(id)}/attachments`, {
        method: 'POST',
        credentials: 'include',
        body: form,
      });
      if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
      return (await res.json()) as {
        attachment: { id: string; name: string; mimeType: string; size: number; path: string };
      };
    },
    sendMessage: streamMessage,
    compact: (sessionId: string) =>
      fetchJson<CompactSessionResponse>(`/api/sessions/${encodeURIComponent(sessionId)}/compact`, {
        method: 'POST',
      }),
  },
  approvals: {
    list: () => readSuccess(rpc.api.approvals.$get()),
    decide: (id: string, decision: ApprovalDecision) =>
      readSuccess(rpc.api.approvals[':id'].decide.$post({
        param: idParam(id), json: { decision },
      })),
  },
  toolCatalog: () => readSuccess(rpc.api.tools.catalog.$get()),
  remoteMcps: {
    list: () => readSuccess(rpc.api.tools['remote-mcps'].$get()),
    create: (json: RemoteMcpInput) => readSuccess(rpc.api.tools['remote-mcps'].$post({ json })),
    update: (id: string, json: RemoteMcpInput) =>
      readSuccess(rpc.api.tools['remote-mcps'][':id'].$patch({ param: idParam(id), json })),
    delete: (id: string) =>
      readSuccess(rpc.api.tools['remote-mcps'][':id'].$delete({ param: idParam(id) })),
    startOAuth: (id: string) =>
      readSuccess(rpc.api.tools['remote-mcps'][':id'].oauth.start.$post({ param: idParam(id) })),
    disconnectOAuth: (id: string) =>
      readSuccess(rpc.api.tools['remote-mcps'][':id'].oauth.disconnect.$post({ param: idParam(id) })),
  },
  plugins: {
    list: () => readSuccess(rpc.api.tools.plugins.$get()),
    create: (json: { name: string; configJson?: string; enabled?: boolean; proxyRef?: string | null }) =>
      readSuccess(rpc.api.tools.plugins.$post({ json })),
    update: (id: string, json: Partial<Pick<Plugin, 'enabled' | 'configJson' | 'proxyRef'>>) =>
      readSuccess(rpc.api.tools.plugins[':id'].$patch({ param: idParam(id), json })),
    delete: (id: string) =>
      readSuccess(rpc.api.tools.plugins[':id'].$delete({ param: idParam(id) })),
  },
  proxies: {
    list: () => readSuccess(rpc.api.tools.proxies.$get()),
    create: (json: { name: string; url: string; username?: string; password?: string; enabled?: boolean }) =>
      readSuccess(rpc.api.tools.proxies.$post({ json })),
    update: (id: string, json: { name?: string; url?: string; username?: string | null; password?: string | null; enabled?: boolean }) =>
      readSuccess(rpc.api.tools.proxies[':id'].$patch({ param: idParam(id), json })),
    delete: (id: string) =>
      readSuccess(rpc.api.tools.proxies[':id'].$delete({ param: idParam(id) })),
    test: (id: string) =>
      readSuccess(rpc.api.tools.proxies[':id'].test.$post({ param: idParam(id) })),
  },
  proxyGroups: {
    create: (json: { name: string; strategy?: 'failover' | 'round-robin'; proxyIds?: string[]; enabled?: boolean }) =>
      readSuccess(rpc.api.tools['proxy-groups'].$post({ json })),
    update: (id: string, json: { name?: string; strategy?: 'failover' | 'round-robin'; proxyIds?: string[]; enabled?: boolean }) =>
      readSuccess(rpc.api.tools['proxy-groups'][':id'].$patch({ param: idParam(id), json })),
    delete: (id: string) =>
      readSuccess(rpc.api.tools['proxy-groups'][':id'].$delete({ param: idParam(id) })),
    test: (id: string) =>
      readSuccess(rpc.api.tools['proxy-groups'][':id'].test.$post({ param: idParam(id) })),
  },
  registries: {
    list: () => readSuccess(rpc.api.tools.registries.$get()),
    create: (json: { name: string; source: string }) =>
      readSuccess(rpc.api.tools.registries.$post({ json })),
    sync: (id: string) =>
      readSuccess(rpc.api.tools.registries[':id'].sync.$post({ param: idParam(id) })),
    delete: (id: string) =>
      readSuccess(rpc.api.tools.registries[':id'].$delete({ param: idParam(id) })),
  },
  webSearch: {
    list: () => readSuccess(rpc.api.tools['web-search'].$get()),
    create: (json: { name: string; kind: string; endpoint?: string; token?: string; proxyRef?: string | null }) => readSuccess(rpc.api.tools['web-search'].$post({ json })),
    update: (id: string, json: Partial<Pick<WebSearchProvider, 'active' | 'endpoint' | 'proxyRef'>> & { token?: string | null }) =>
      readSuccess(rpc.api.tools['web-search'][':id'].$patch({ param: idParam(id), json })),
  },
  auditLogs: () => readSuccess(rpc.api['audit-logs'].$get()),
  connectors: {
    list: (signal?: AbortSignal) =>
      readSuccess(rpc.api.connectors.$get({}, { init: { signal } })),
    create: (json: { name: string }) => readSuccess(rpc.api.connectors.$post({ json })),
    delete: (id: string) =>
      readSuccess(rpc.api.connectors[':id'].$delete({ param: idParam(id) })),
  },
  sandboxes: {
    list: () => readSuccess(rpc.api.sandboxes.$get()),
    createConnection: (json: { kind: HarnessType; name: string; egressDomains?: string[] }) =>
      readSuccess(rpc.api.sandboxes.connections.$post({ json })),
    updateConnection: (harness: string, json: { name?: string; egressDomains?: string[]; usagePollMinutes?: number }) =>
      readSuccess(rpc.api.sandboxes[':harness'].$patch({ param: { harness }, json })),
    deleteConnection: (harness: string) =>
      readSuccess(rpc.api.sandboxes[':harness'].$delete({ param: { harness } })),
    add: (harness: string) => readSuccess(rpc.api.sandboxes[':harness'].add.$post({ param: { harness } })),
    start: (harness: string, agentId?: string) =>
      readSuccess(rpc.api.sandboxes[':harness'].start.$post({ param: { harness }, json: { agentId } })),
    stop: (harness: string) =>
      readSuccess(rpc.api.sandboxes[':harness'].stop.$post({ param: { harness } })),
    login: (harness: string, apiKey?: string) =>
      readSuccess(rpc.api.sandboxes[':harness'].login.$post({ param: { harness }, json: { apiKey } })),
    startInteractiveLogin: (harness: string) =>
      readSuccess(rpc.api.sandboxes[':harness'].login.start.$post({ param: { harness } })),
    submitLoginInput: (harness: string, input: string) =>
      readSuccess(rpc.api.sandboxes[':harness'].login.input.$post({ param: { harness }, json: { input } })),
    cancelInteractiveLogin: (harness: string) =>
      readSuccess(rpc.api.sandboxes[':harness'].login.cancel.$post({ param: { harness } })),
    logout: (harness: string) =>
      readSuccess(rpc.api.sandboxes[':harness'].logout.$post({ param: { harness } })),
    refreshUsage: (harness: string) =>
      readSuccess(rpc.api.sandboxes[':harness'].usage.refresh.$post({ param: { harness } })),
    logs: (harness: string, tail = 100) =>
      readSuccess(rpc.api.sandboxes[':harness'].logs.$get({ param: { harness }, query: { tail: String(tail) } })),
    getAntigravityUsageSettings: () =>
      readSuccess(rpc.api.sandboxes.antigravity['usage-settings'].$get()),
    updateAntigravityUsageSettings: (pollIntervalMinutes: number) =>
      readSuccess(rpc.api.sandboxes.antigravity['usage-settings'].$patch({ json: { pollIntervalMinutes } })),
    addFxProvider: (json: { name: string; baseUrl: string; apiKey?: string }) =>
      readSuccess(rpc.api.sandboxes.fx.providers.$post({ json })),
  },
  directApi: {
    list: () => readSuccess(rpc.api['direct-api'].$get()),
    create: (json: {
      kind?: 'openai' | 'jev';
      name: string;
      baseUrl: string;
      modelId?: string;
      apiKey?: string;
      allowInsecureTls?: boolean;
      enabled?: boolean;
    }) => readSuccess(rpc.api['direct-api'].$post({ json })),
    update: (
      id: string,
      json: {
        name?: string;
        baseUrl?: string;
        modelId?: string | null;
        apiKey?: string | null;
        allowInsecureTls?: boolean;
        enabled?: boolean;
      },
    ) => readSuccess(rpc.api['direct-api'][':id'].$patch({ param: idParam(id), json })),
    delete: (id: string) =>
      readSuccess(rpc.api['direct-api'][':id'].$delete({ param: idParam(id) })),
    discover: (id: string) =>
      readSuccess(rpc.api['direct-api'][':id'].discover.$post({ param: idParam(id) })),
  },
  titleGeneration: {
    get: () => readSuccess(rpc.api.settings['title-generation'].$get()),
    update: (json: { primary?: string; fallback?: string }) =>
      readSuccess(rpc.api.settings['title-generation'].$patch({ json })),
  },
  routers: {
    list: () => readSuccess(rpc.api.routers.$get()),
    create: (json: {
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
    }) => readSuccess(rpc.api.routers.$post({ json })),
    update: (
      id: string,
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
      },
    ) => readSuccess(rpc.api.routers[':id'].$patch({ param: idParam(id), json })),
    delete: (id: string) =>
      readSuccess(rpc.api.routers[':id'].$delete({ param: idParam(id) })),
  },
  bearerTokens: {
    list: () => readSuccess(rpc.api.settings.tokens.$get()),
    create: (json: { tokenType?: 'mcp' | 'api'; agentProfileId?: string; label: string }) =>
      readSuccess(rpc.api.settings.tokens.$post({ json })),
    delete: (id: string) =>
      readSuccess(rpc.api.settings.tokens[':id'].$delete({ param: idParam(id) })),
  },
  theme: {
    get: () => readSuccess(rpc.api.settings.theme.$get()),
    save: (json: { scheme: string; themeId: string; customThemes?: unknown[] }) =>
      readSuccess(rpc.api.settings.theme.$put({ json })),
  },
  search: (q: string, signal?: AbortSignal) =>
    readSuccess(rpc.api.search.$get({ query: { q } }, { init: { signal } })),
  mcp: {
    async request(token: string, body: McpRequest, sessionId?: string) {
      const response = await rpc.api.mcp.$post(
        { json: body },
        { headers: mcpHeaders(token, sessionId) },
      );
      const reply = response.headers
        .get('Content-Type')
        ?.includes('application/json')
        ? ((await response.json()) as McpReply)
        : null;
      if (!response.ok && !reply)
        throw new Error(`MCP request failed (${response.status})`);
      return { reply, sessionId: response.headers.get('Mcp-Session-Id') };
    },
    async close(token: string, sessionId: string) {
      const response = await rpc.api.mcp.$delete(
        {},
        { headers: mcpHeaders(token, sessionId) },
      );
      if (!response.ok)
        throw new Error(`MCP session close failed (${response.status})`);
    },
  },
  events: subscribeToEvents,
  skillSources: {
    list: () => fetchJson<SkillSource[]>('/api/skill-sources'),
    createGit: (input: { name: string; repoUrl: string; branch?: string; token?: string }) =>
      fetchJson<{ source: SkillSource; skills: Skill[] }>('/api/skill-sources', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    delete: (id: string) =>
      fetchJson<void>(`/api/skill-sources/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    checkUpdates: (id: string) =>
      fetchJson<SkillUpdateCheck>(`/api/skill-sources/${encodeURIComponent(id)}/check-updates`, {
        method: 'POST',
      }),
    applyUpdate: (id: string) =>
      fetchJson<{ source: SkillSource; skills: Skill[] }>(
        `/api/skill-sources/${encodeURIComponent(id)}/apply-update`,
        { method: 'POST' },
      ),
  },
  skills: {
    list: () => fetchJson<Skill[]>('/api/skills'),
    importManual: (input: {
      name?: string;
      slug?: string;
      description?: string;
      content: string;
      minContextTier?: 'compact' | 'standard' | 'full';
    }) =>
      fetchJson<Skill>('/api/skills/manual', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    delete: (id: string) =>
      fetchJson<void>(`/api/skills/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  },
  listSkillSources: () => fetchJson<SkillSource[]>('/api/skill-sources'),
  createGitSkillSource: (input: { name: string; repoUrl: string; branch?: string; token?: string }) =>
    fetchJson<{ source: SkillSource; skills: Skill[] }>('/api/skill-sources', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  deleteSkillSource: (id: string) =>
    fetchJson<void>(`/api/skill-sources/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  checkSkillSourceUpdates: (id: string) =>
    fetchJson<SkillUpdateCheck>(`/api/skill-sources/${encodeURIComponent(id)}/check-updates`, {
      method: 'POST',
    }),
  applySkillSourceUpdate: (id: string) =>
    fetchJson<{ source: SkillSource; skills: Skill[] }>(
      `/api/skill-sources/${encodeURIComponent(id)}/apply-update`,
      { method: 'POST' },
    ),
  listSkills: () => fetchJson<Skill[]>('/api/skills'),
  importManualSkill: (input: {
    name?: string;
    slug?: string;
    description?: string;
    content: string;
    minContextTier?: 'compact' | 'standard' | 'full';
  }) =>
    fetchJson<Skill>('/api/skills/manual', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  deleteSkill: (id: string) =>
    fetchJson<void>(`/api/skills/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  getAgentSkills: (agentId: string) =>
    fetchJson<Skill[]>(`/api/agents/${encodeURIComponent(agentId)}/skills`),
  setAgentSkills: (agentId: string, skillIds: string[]) =>
    fetchJson<Skill[]>(`/api/agents/${encodeURIComponent(agentId)}/skills`, {
      method: 'PUT',
      body: JSON.stringify({ skillIds }),
    }),
  compactSession: (sessionId: string) =>
    fetchJson<CompactSessionResponse>(`/api/sessions/${encodeURIComponent(sessionId)}/compact`, {
      method: 'POST',
    }),
};

type MessageEvents = {
  text_delta: { delta: string };
  thinking_delta: { type: 'thinking_delta'; text: string };
  tool_call_start: {
    type: 'tool_call_start';
    id: string;
    data: Record<string, unknown>;
  };
  tool_call_result: {
    type: 'tool_call_result';
    id: string;
    data: Record<string, unknown>;
  };
  approval_required: { type: 'approval_required'; id: string; data: unknown };
  approval_resolved: { type: 'approval_resolved'; id: string; data: unknown };
  handoff_started: { type: 'handoff_started'; data?: unknown };
  handoff_completed: { type: 'handoff_completed'; data?: unknown };
  routing_started: { routerId: string; routerName: string };
  routing_completed: {
    routerId: string;
    routerName: string;
    targetAgentId: string;
    targetAgentName: string;
    fallback?: boolean;
  };
  session_title: { type: 'session_title'; title: string };
  done: { message: Message };
  error: { error: string };
};

type EventArgs<Events> = {
  [Name in keyof Events]: [event: Name, data: Events[Name]];
}[keyof Events];

type WorkspaceEvents = {
  connected: { ts: number };
  handoff: { sessionId: string; from: string; to: string; tier: string };
  'sandbox:status': { harness: HarnessType; status: 'running' | 'stopped' };
  'approval:created': ApprovalRequest;
  'approval:resolved':
    | { id: string; status: ApprovalDecision }
    | (ApprovalRequest & { choice: ApprovalDecision | 'expired' });
};

function subscribeToEvents<Name extends keyof WorkspaceEvents>(
  name: Name,
  onEvent: (data: WorkspaceEvents[Name]) => void,
) {
  const source = new EventSource(rpc.api.events.$path(), { withCredentials: true });
  source.addEventListener(name, (event: MessageEvent<string>) => {
    onEvent(JSON.parse(event.data) as WorkspaceEvents[Name]);
  });
  return () => source.close();
}

export async function streamMessage(
  id: string,
  content: string,
  onEvent: (...args: EventArgs<MessageEvents>) => void,
  options?: { invokedSkillIds?: string[] },
) {
  const response = await fetch(`/api/sessions/${encodeURIComponent(id)}/messages`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    },
    body: JSON.stringify({
      content,
      ...(options?.invokedSkillIds?.length ? { invokedSkillIds: options.invokedSkillIds } : {}),
    }),
  });
  if (!response.ok || !response.body)
    throw new Error(`Message failed (${response.status})`);

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  function dispatch(block: string) {
    let event = 'message';
    const data: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
    }
    if (!data.length) return;

    const payload: unknown = JSON.parse(data.join('\n'));
    if (event === 'tool_call_start' || event === 'tool_call_result') {
      const { id, data } = payload as { id: string; data: unknown };
      const details =
        data && typeof data === 'object' && !Array.isArray(data)
          ? (data as Record<string, unknown>)
          : { value: data };
      if (event === 'tool_call_start')
        onEvent(event, { type: event, id, data: details });
      else onEvent(event, { type: event, id, data: details });
      return;
    }
    onEvent(...([event, payload] as EventArgs<MessageEvents>));
    if (event === 'error')
      throw new Error((payload as MessageEvents['error']).error);
  }

  try {
    while (true) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      for (let boundary; (boundary = /\r?\n\r?\n/.exec(buffer));) {
        dispatch(buffer.slice(0, boundary.index));
        buffer = buffer.slice(boundary.index + boundary[0].length);
      }
      if (done) break;
    }
    if (buffer.trim()) dispatch(buffer);
  } finally {
    await reader.cancel();
    reader.releaseLock();
  }
}
