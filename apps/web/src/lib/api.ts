import { hc } from 'hono/client';
import { demoFetch, isDemoMode } from './demo-mode';
import type { AppType } from '../../../server/src/app';
import type { ApprovalRequest } from '../../../../packages/mcp-gateway/src/permissions';
import type * as Schema from '../../../server/src/db/schema';
import type { HarnessType } from '../../../../packages/acp-bridge/src/types';
import type {
  ExpandedTestMatrixItem,
  MetaCapability,
  ProviderWarmupConfig,
  RouterPresetConfig,
  TestPipelineResultRow,
  TestPipelineSummary,
  TestSuiteV1,
} from '../../../../packages/shared/src/index';

export type {
  ExpandedTestMatrixItem,
  ProviderWarmupConfig,
  RouterPresetConfig,
  TestPipelineResultRow,
  TestPipelineSummary,
  TestSuiteV1,
};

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
export type AgentProfile = Agent;

export type SessionStatus = 'active' | 'idle' | 'waiting_approval' | 'archived';

export type FilterPresetScope = 'sessions' | 'bots' | 'agents' | 'projects';

export type SessionSortOrder = 'updated_desc' | 'created_desc' | 'created_asc' | 'title_asc';

export type LabelEntityType = 'session' | 'project' | 'bot' | 'agent';

export interface SidebarLabel {
  id: string;
  userId: string;
  name: string;
  color: string;
  createdAt: string;
  updatedAt: string;
}

export interface SidebarLabelAssignment {
  id: string;
  userId: string;
  labelId: string;
  entityType: LabelEntityType;
  entityId: string;
  createdAt: string;
}

export interface SessionFilterCriteria {
  projectIds?: string[];
  agentProfileIds?: string[];
  statuses?: SessionStatus[];
  labelIds?: string[];
  keyword?: string;
  sortOrder?: SessionSortOrder;
  harnesses?: string[];
  contextTiers?: Array<'compact' | 'standard' | 'full'>;
  overriddenOnly?: boolean;
}

export interface SessionFilterPreset {
  id: string;
  userId: string;
  scope?: FilterPresetScope;
  name: string;
  criteria: SessionFilterCriteria;
  isDefault: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface Project {
  id: string;
  name: string;
  description: string;
  icon?: string | null;
  color?: string | null;
  pinned: boolean;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
  sessionCount?: number;
  fileCount?: number;
}

export interface ResolvedProjectAgent extends AgentProfile {
  isOverridden: boolean;
  overriddenFields: string[];
  removed?: boolean;
}

export interface LibraryFile {
  path: string;
  name: string;
  size: number;
  mimeType: string;
  updatedAt: string;
  scope: 'project' | 'session';
  ownerId: string;
  projectId?: string | null;
  sessionId?: string | null;
  ownerName?: string;
}

export interface Session {
  id: string;
  agentProfileId: string;
  projectId?: string | null;
  archived?: boolean;
  status?: SessionStatus;
  title: string;
  harness: string;
  model: string;
  thinkingLevel: string;
  contextTier: string;
  contextTierOverride?: string | null;
  guardianReview?: boolean;
  routerId?: string | null;
  routedToAgentId?: string | null;
  harnessSessionId?: string | null;
  pausedReason?: string | null;
  pausedAt?: string | null;
  lastMessagePreview?: string | null;
  summary?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InternalGenerationConfig {
  enabled: boolean;
  engineType: 'direct-openai' | 'harness';
  providerId?: string;
  harness?: string;
  model?: string;
  systemPrompt: string;
  timeoutMs: number;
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
export interface RunUsageRecord {
  id: string;
  sessionId: string;
  messageId: string | null;
  harness: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  rawUsageJson: string;
  createdAt: string;
}
export interface EditedFileSummary {
  path: string;
  operation: 'new' | 'edit' | 'delete';
  addedLines: number;
  removedLines: number;
  versionNumber: number;
  messageId: string | null;
}

export interface WorkspaceFileVersionEntry {
  id: string;
  sessionId: string;
  messageId: string | null;
  path: string;
  versionNumber: number;
  operation: 'new' | 'edit' | 'delete';
  beforeContent: string | null;
  afterContent: string | null;
  hunks: Array<{
    header: string;
    lines: Array<{
      type: 'context' | 'add' | 'remove';
      text: string;
      oldLine?: number;
      newLine?: number;
    }>;
  }>;
  patch: string;
  addedLines: number;
  removedLines: number;
  createdAt: string;
}

export interface WorkspaceFileHistoryResponse {
  path: string;
  currentContent: string | null;
  exists: boolean;
  versions: WorkspaceFileVersionEntry[];
}

export interface SessionUsageResponse {
  sessionId: string;
  totals: {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
  };
  runs: RunUsageRecord[];
}
export type StatisticsRange = '24h' | '7d' | '30d' | '90d';
export interface ModelPricingEntry {
  harness: string;
  modelId: string;
  inputPerMillionUsd: number;
  outputPerMillionUsd: number;
  cacheReadPerMillionUsd: number | null;
  cacheWritePerMillionUsd: number | null;
  updatedAt: string;
}
export interface StatisticsResponse {
  range: StatisticsRange;
  harness: string | null;
  since: string;
  bucketUnit: 'hour' | 'day';
  totals: {
    sessions: number;
    records: number;
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
    processedTokens: number;
    costUsd: number;
    inputCostUsd: number;
    outputCostUsd: number;
    cacheReadCostUsd: number;
    cacheWriteCostUsd: number;
    cacheSavingsUsd: number;
    reportedCostFallbackUsd: number;
  };
  byHarness: Array<{
    harness: string;
    sessions: number;
    records: number;
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
    processedTokens: number;
    costUsd: number;
    shareCost: number;
    shareTokens: number;
  }>;
  series: Array<{
    bucket: string;
    label: string;
    totalCostUsd: number;
    totalTokens: number;
    byHarness: Record<string, { costUsd: number; tokens: number }>;
  }>;
  byModel: Array<{
    harness: string;
    model: string;
    sessions: number;
    records: number;
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
    processedTokens: number;
    costUsd: number;
    shareCost: number;
    shareTokens: number;
    hasPricing: boolean;
  }>;
  byBucket: Array<{
    bucket: string;
    label: string;
    sessions: number;
    records: number;
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
    processedTokens: number;
    costUsd: number;
  }>;
  pricing: ModelPricingEntry[];
}
export interface AntigravityQuotaWindow {
  label: string;
  usedPercent: number;
  remainingPercent: number;
  resetsAt?: string;
}
export interface AntigravityQuotaResponse {
  harness: 'antigravity';
  connectionId: string;
  authenticated: boolean;
  summary: string;
  windows: AntigravityQuotaWindow[];
  fetchedAt: string;
}
export interface Sandbox {
  harness: string;
  kind?: HarnessType;
  name?: string;
  isDefault?: boolean;
  defaultContextTier?: 'compact' | 'standard' | 'full';
  modelContextTiers?: Record<string, 'compact' | 'standard' | 'full'>;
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

export type ProviderLoginHarness = 'fx' | 'pi' | 'opencode';
export type ProviderLoginAuthKind = 'oauth_native' | 'api_key';
export type ProviderLoginStatus = 'connected' | 'disconnected' | 'expired' | 'error';

export interface ProviderLoginItem {
  id: string;
  harness: ProviderLoginHarness;
  provider: string;
  label: string;
  authKind: ProviderLoginAuthKind;
  hasSecret: boolean;
  baseUrl?: string | null;
  status: ProviderLoginStatus;
  lastCheckedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProviderLoginDependent {
  id: string;
  name: string;
  kind: 'agent' | 'bot';
  harness: string;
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
  isBuiltin?: boolean;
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

export interface PluginCatalogField {
  name: string;
  required?: boolean;
  default?: string;
  description?: string;
}

export interface PluginRegistryItem {
  id: string;
  name: string;
  source: string;
  pluginCount?: number;
  lastSyncedAt?: string | null;
  lastSyncError?: string | null;
  createdAt?: string;
}

export interface PluginCatalogItem {
  registryId: string;
  registryName: string;
  registrySource: string;
  pluginId: string;
  name: string;
  description?: string;
  version: string;
  signed: boolean;
  keyId?: string | null;
  publisherName?: string | null;
  sha256?: string;
  requestedAccess?: string[];
  configFields?: PluginCatalogField[];
  secretFields?: PluginCatalogField[];
}

export interface PluginCatalogGroup {
  registryId: string;
  registryName: string;
  registrySource: string;
  plugins: PluginCatalogItem[];
}

export type PluginTrustState =
  | 'verified'
  | 'unsigned_requires_approval'
  | 'blocked_hash_mismatch'
  | 'blocked_invalid_signature';

export interface PluginInstallPreview {
  registryId: string;
  registryName?: string;
  registrySource: string;
  pluginId: string;
  name?: string;
  version: string;
  trustState: PluginTrustState;
  reason?: string;
  sha256: string;
  expectedSha256?: string;
  publisherName?: string | null;
  keyId?: string | null;
  alreadyApproved?: boolean;
  requestedAccess?: string[];
  configFields?: PluginCatalogField[];
  secretFields?: PluginCatalogField[];
}

export interface TrustedPublisherKeyItem {
  id: string;
  publisherName: string;
  keyId: string;
  algorithm: string;
  publicKeyPem: string;
  createdAt?: string;
}

export interface ApprovedPluginArtifactItem {
  id: string;
  registrySource: string;
  pluginId: string;
  version: string;
  sha256: string;
  approvedAt?: string;
  createdAt?: string;
}

export const rpc = hc<AppType>('', { init: { credentials: 'include' }, fetch: demoFetch });

async function fetchJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const response = await demoFetch(path, {
    credentials: 'include',
    ...init,
    headers,
  });
  return readJson<T>(Promise.resolve(response));
}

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

async function requestJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return readJson<T>(demoFetch(url, { credentials: 'include', ...init, headers }));
}

export type ProjectCreateInput = {
  name: string;
  description?: string;
  icon?: string | null;
  color?: string | null;
  pinned?: boolean;
};

export type ProjectUpdateInput = Partial<ProjectCreateInput> & {
  archived?: boolean;
};

export type ProjectAgentOverrideInput = {
  removed?: boolean;
  overrides?: Partial<
    Pick<
      AgentProfile,
      'name' | 'description' | 'defaultHarness' | 'defaultModel' | 'contextTier' | 'guardianReview' | 'instructions'
    >
  >;
};

export type SessionFilterCreateInput = {
  scope?: FilterPresetScope;
  name: string;
  criteria: SessionFilterCriteria;
  isDefault?: boolean;
  sortOrder?: number;
};

export type SessionFilterUpdateInput = Partial<SessionFilterCreateInput>;

export function listProjects() {
  return requestJson<{ projects: Project[] }>('/api/projects');
}

export function createProject(data: ProjectCreateInput) {
  return requestJson<{ project: Project }>('/api/projects', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export function getProject(id: string) {
  return requestJson<{
    project: Project;
    agents?: ResolvedProjectAgent[];
    sessions?: Session[];
  }>(`/api/projects/${encodeURIComponent(id)}`);
}

export function updateProject(id: string, data: ProjectUpdateInput) {
  return requestJson<{ project: Project }>(`/api/projects/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
}

export function deleteProject(id: string) {
  return requestJson<{ deleted: boolean; archivedSessions?: number }>(
    `/api/projects/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
}

export function getProjectAgents(projectId: string) {
  return requestJson<{ agents: ResolvedProjectAgent[]; removedAgents?: ResolvedProjectAgent[] }>(
    `/api/projects/${encodeURIComponent(projectId)}/agents`,
  );
}

export function upsertProjectAgentOverride(
  projectId: string,
  agentId: string,
  data: ProjectAgentOverrideInput,
) {
  return requestJson<{ agent?: ResolvedProjectAgent; ok?: boolean }>(
    `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}`,
    {
      method: 'PUT',
      body: JSON.stringify(data),
    },
  );
}

export function resetProjectAgentOverride(projectId: string, agentId: string) {
  return requestJson<{ reset?: boolean; ok?: boolean }>(
    `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}`,
    { method: 'DELETE' },
  );
}

export function listLibraryFiles(params?: { projectId?: string; q?: string }) {
  const qs = new URLSearchParams();
  if (params?.projectId) qs.set('projectId', params.projectId);
  if (params?.q) qs.set('q', params.q);
  const query = qs.toString();
  return requestJson<{ files: LibraryFile[] }>(`/api/library/files${query ? `?${query}` : ''}`);
}

export function getLibraryFileContentUrl(
  scope: 'project' | 'session',
  ownerId: string,
  path: string,
  download = false,
) {
  const qs = new URLSearchParams({ scope, ownerId, path });
  if (download) qs.set('download', '1');
  return `/api/library/files/content?${qs.toString()}`;
}

export async function fetchLibraryFileText(
  scope: 'project' | 'session',
  ownerId: string,
  path: string,
): Promise<string> {
  const res = await fetch(getLibraryFileContentUrl(scope, ownerId, path, false), {
    credentials: 'include',
  });
  if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
  return res.text();
}

export async function uploadLibraryFile(
  scope: 'project' | 'session',
  ownerId: string,
  file: File,
  path?: string,
) {
  const form = new FormData();
  form.append('scope', scope);
  form.append('ownerId', ownerId);
  form.append('file', file);
  if (path) form.append('path', path);
  return requestJson<{ file: LibraryFile }>('/api/library/files/upload', {
    method: 'POST',
    body: form,
  });
}

export function deleteLibraryFile(scope: 'project' | 'session', ownerId: string, path: string) {
  return requestJson<{ deleted: boolean }>('/api/library/files', {
    method: 'DELETE',
    body: JSON.stringify({ scope, ownerId, path }),
  });
}

export async function listSessionFilters(
  scope?: FilterPresetScope,
): Promise<{ filters: SessionFilterPreset[] }> {
  const qs = scope ? `?scope=${encodeURIComponent(scope)}` : '';
  const res = await requestJson<{ presets?: SessionFilterPreset[]; filters?: SessionFilterPreset[] }>(
    `/api/session-filters${qs}`,
  );
  return { filters: res.presets ?? res.filters ?? [] };
}

export async function createSessionFilter(
  data: SessionFilterCreateInput,
): Promise<{ filter: SessionFilterPreset }> {
  const res = await requestJson<{ preset?: SessionFilterPreset; filter?: SessionFilterPreset }>(
    '/api/session-filters',
    {
      method: 'POST',
      body: JSON.stringify(data),
    },
  );
  const filter = res.preset ?? res.filter;
  if (!filter) throw new Error('Invalid session filter response');
  return { filter };
}

export async function updateSessionFilter(
  id: string,
  data: SessionFilterUpdateInput,
): Promise<{ filter: SessionFilterPreset }> {
  const res = await requestJson<{ preset?: SessionFilterPreset; filter?: SessionFilterPreset }>(
    `/api/session-filters/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(data),
    },
  );
  const filter = res.preset ?? res.filter;
  if (!filter) throw new Error('Invalid session filter response');
  return { filter };
}

export function deleteSessionFilter(id: string) {
  return requestJson<{ deleted: boolean }>(
    `/api/session-filters/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
}

export function listSessions(filters?: SessionFilterCriteria) {
  if (!filters) return readSuccess(rpc.api.sessions.$get());
  const qs = new URLSearchParams();
  for (const projectId of filters.projectIds ?? []) qs.append('projectId', projectId);
  for (const agentProfileId of filters.agentProfileIds ?? []) qs.append('agentProfileId', agentProfileId);
  for (const status of filters.statuses ?? []) qs.append('status', status);
  for (const labelId of filters.labelIds ?? []) qs.append('labelId', labelId);
  if (filters.keyword?.trim()) qs.set('q', filters.keyword.trim());
  if (filters.sortOrder && filters.sortOrder !== 'updated_desc') qs.set('sort', filters.sortOrder);
  const query = qs.toString();
  if (!query) return readSuccess(rpc.api.sessions.$get());
  return requestJson<{ sessions: Session[] }>(`/api/sessions?${query}`);
}

export function archiveSession(id: string, archived: boolean) {
  return requestJson<{ session: Session }>(`/api/sessions/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ archived }),
  });
}

export function listLabels() {
  return requestJson<{ labels: SidebarLabel[]; assignments: SidebarLabelAssignment[] }>('/api/labels');
}

export function createLabel(input: { name: string; color: string }) {
  return requestJson<{ label: SidebarLabel }>('/api/labels', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateLabel(id: string, input: { name?: string; color?: string }) {
  return requestJson<{ label: SidebarLabel }>(`/api/labels/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function deleteLabel(id: string) {
  return requestJson<{ deleted: boolean }>(`/api/labels/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function toggleLabelAssignment(input: {
  labelId: string;
  entityType: LabelEntityType;
  entityId: string;
}) {
  return requestJson<{ assigned: boolean; labelIds: string[] }>('/api/labels/toggle', {
    method: 'POST',
    body: JSON.stringify(input),
  });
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
export type RemoteMcpAuthMode = 'none' | 'bearer' | 'headers' | 'oauth';
type RemoteMcpInput = Partial<Pick<typeof Schema.remoteMcps.$inferSelect, 'name' | 'url' | 'enabled' | 'proxyRef' | 'allowInsecureCerts'>> & {
  authMode?: RemoteMcpAuthMode;
  bearerToken?: string;
  headers?: Record<string, string>;
};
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

export interface SandboxProxyProfile {
  connectionId: string;
  enabled: boolean;
  hasToken: boolean;
  tokenPrefix: string | null;
  allowedProviders: Record<string, string[] | '*'>;
  revokedAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface SandboxProxyProviderSummary {
  id: string;
  slug: string;
  name: string;
  kind: string;
  baseUrl: string;
  enabled: boolean;
  models: string[];
}

export const ernesteApi = {
  health: () => readSuccess(rpc.api.health.$get()),
  system: {
    version: () =>
      requestJson<{
        currentVersion: string;
        gitSha: string;
        channel: 'stable' | 'dev';
        latestVersion: string | null;
        updateAvailable: boolean;
        releaseNotes: string | null;
        releaseUrl: string | null;
        publishedAt: string | null;
        canSelfUpdate: boolean;
        checkedAt: string | null;
      }>('/api/system/version'),
    checkUpdate: () =>
      requestJson<{
        currentVersion: string;
        gitSha: string;
        channel: 'stable' | 'dev';
        latestVersion: string | null;
        updateAvailable: boolean;
        releaseNotes: string | null;
        releaseUrl: string | null;
        publishedAt: string | null;
        canSelfUpdate: boolean;
        checkedAt: string | null;
      }>('/api/system/check-update', { method: 'POST' }),
    setUpdateChannel: (channel: 'stable' | 'dev') =>
      requestJson<{
        currentVersion: string;
        gitSha: string;
        channel: 'stable' | 'dev';
        latestVersion: string | null;
        updateAvailable: boolean;
        releaseNotes: string | null;
        releaseUrl: string | null;
        publishedAt: string | null;
        canSelfUpdate: boolean;
        checkedAt: string | null;
      }>('/api/system/update-channel', {
        method: 'PATCH',
        body: JSON.stringify({ channel }),
      }),
    applyUpdate: (version: string) =>
      requestJson<{
        started: boolean;
        backupPath: string | null;
        command: string;
        message: string;
      }>('/api/system/apply-update', {
        method: 'POST',
        body: JSON.stringify({ version }),
      }),
  },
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
  toolPolicies: {
    list: (agentId: string, signal?: AbortSignal) =>
      requestJson<{
        policies: Array<{
          id: string;
          agentProfileId: string;
          name: string;
          icon?: string | null;
          parentPolicyId?: string | null;
          fallbackAction: 'allow' | 'ask' | 'deny';
          isDefault: boolean;
          rules: Array<{
            id: string;
            policyId: string;
            toolPattern: string;
            actionOverride?: 'allow' | 'ask' | 'deny' | null;
          }>;
        }>;
      }>(`/api/agents/${encodeURIComponent(agentId)}/tool-policies`, { signal }),
    create: (
      agentId: string,
      json: {
        name: string;
        icon?: string | null;
        parentPolicyId?: string | null;
        fallbackAction: 'allow' | 'ask' | 'deny';
        isDefault?: boolean;
        rules: Array<{ toolPattern: string; actionOverride?: 'allow' | 'ask' | 'deny' | null }>;
      },
    ) =>
      requestJson<{ policy: unknown }>(`/api/agents/${encodeURIComponent(agentId)}/tool-policies`, {
        method: 'POST',
        body: JSON.stringify(json),
      }),
    update: (
      agentId: string,
      policyId: string,
      json: Partial<{
        name: string;
        icon: string | null;
        parentPolicyId: string | null;
        fallbackAction: 'allow' | 'ask' | 'deny';
        isDefault: boolean;
        rules: Array<{ toolPattern: string; actionOverride?: 'allow' | 'ask' | 'deny' | null }>;
      }>,
    ) =>
      requestJson<{ policy: unknown }>(
        `/api/agents/${encodeURIComponent(agentId)}/tool-policies/${encodeURIComponent(policyId)}`,
        {
          method: 'PATCH',
          body: JSON.stringify(json),
        },
      ),
    delete: (agentId: string, policyId: string) =>
      requestJson<{ deleted: boolean }>(
        `/api/agents/${encodeURIComponent(agentId)}/tool-policies/${encodeURIComponent(policyId)}`,
        { method: 'DELETE' },
      ),
  },
  sessions: {
    list: listSessions,
    create: (json: SessionInput & { agentProfileId?: string; projectId?: string | null }) =>
      requestJson<{ session: Session }>('/api/sessions', {
        method: 'POST',
        body: JSON.stringify(json),
      }),
    get: (id: string, signal?: AbortSignal) =>
      readSuccess(rpc.api.sessions[':id'].$get({ param: idParam(id) }, { init: { signal } })),
    update: (id: string, json: SessionInput) =>
      readSuccess(rpc.api.sessions[':id'].$patch({ param: idParam(id), json })),
    delete: (id: string) =>
      readSuccess(rpc.api.sessions[':id'].$delete({ param: idParam(id) })),
    fork: (id: string, upToMessageId?: string) =>
      readSuccess(rpc.api.sessions[':id'].fork.$post({ param: idParam(id), json: { upToMessageId } })),
    regenerate: (id: string, messageId?: string) =>
      readSuccess(rpc.api.sessions[':id'].regenerate.$post({ param: idParam(id), json: { messageId } })),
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
    cancel: (sessionId: string) =>
      fetchJson<{ cancelled: boolean; hadActiveTurn: boolean }>(
        `/api/sessions/${encodeURIComponent(sessionId)}/cancel`,
        { method: 'POST' },
      ),
    usage: (sessionId: string, signal?: AbortSignal): Promise<SessionUsageResponse> =>
      readJson<SessionUsageResponse>(
        fetch(`/api/sessions/${encodeURIComponent(sessionId)}/usage`, {
          credentials: 'include',
          signal,
        }),
      ),
    compact: (sessionId: string) =>
      fetchJson<CompactSessionResponse>(`/api/sessions/${encodeURIComponent(sessionId)}/compact`, {
        method: 'POST',
      }),
    fileHistory: (sessionId: string, path: string, signal?: AbortSignal) =>
      readJson<WorkspaceFileHistoryResponse>(
        fetch(
          `/api/sessions/${encodeURIComponent(sessionId)}/file-history?path=${encodeURIComponent(path)}`,
          { credentials: 'include', signal },
        ),
      ),
  },
  harnesses: {
    antigravityQuota: (
      opts?: { connectionId?: string; refresh?: boolean; signal?: AbortSignal },
    ): Promise<AntigravityQuotaResponse> => {
      const params = new URLSearchParams();
      if (opts?.connectionId) params.set('connectionId', opts.connectionId);
      if (opts?.refresh) params.set('refresh', '1');
      const qs = params.toString();
      return readJson<AntigravityQuotaResponse>(
        fetch(`/api/harnesses/antigravity/quota${qs ? `?${qs}` : ''}`, {
          credentials: 'include',
          signal: opts?.signal,
        }),
      );
    },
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
  pluginRegistries: {
    list: () => fetchJson<{ registries: PluginRegistryItem[] }>('/api/plugin-registries'),
    create: (json: { name: string; source: string; allowInsecureCerts?: boolean }) =>
      fetchJson<{ registry: PluginRegistryItem }>('/api/plugin-registries', {
        method: 'POST',
        body: JSON.stringify(json),
      }),
    sync: (id: string) =>
      fetchJson<{ ok: boolean; registry?: PluginRegistryItem; pluginCount?: number }>(
        `/api/plugin-registries/${encodeURIComponent(id)}/sync`,
        { method: 'POST' },
      ),
    remove: (id: string) =>
      fetchJson<{ ok: boolean }>(`/api/plugin-registries/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }),
  },
  pluginTrust: {
    listKeys: () => fetchJson<{ keys: TrustedPublisherKeyItem[] }>('/api/plugin-trust/keys'),
    addKey: (json: {
      publisherName: string;
      keyId: string;
      algorithm: string;
      publicKeyPem: string;
    }) =>
      fetchJson<{ key: TrustedPublisherKeyItem }>('/api/plugin-trust/keys', {
        method: 'POST',
        body: JSON.stringify(json),
      }),
    removeKey: (id: string) =>
      fetchJson<{ ok: boolean }>(`/api/plugin-trust/keys/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }),
    listApprovals: () =>
      fetchJson<{ approvals: ApprovedPluginArtifactItem[] }>('/api/plugin-trust/approvals'),
    revokeApproval: (id: string) =>
      fetchJson<{ ok: boolean }>(`/api/plugin-trust/approvals/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }),
  },
  pluginCatalog: {
    list: () => fetchJson<{ groups: PluginCatalogGroup[] }>('/api/plugin-catalog'),
  },
  pluginInstall: {
    preview: (json: { registryId: string; pluginId: string; version?: string }) =>
      fetchJson<PluginInstallPreview>('/api/plugins/install/preview', {
        method: 'POST',
        body: JSON.stringify(json),
      }),
    install: (json: {
      registryId: string;
      pluginId: string;
      version?: string;
      config: Record<string, string>;
      secrets: Record<string, string>;
      proxyRef?: string | null;
      approveUnsigned?: boolean;
      expectedSha256?: string;
    }) =>
      fetchJson<{ plugin: Plugin }>('/api/plugins/install', {
        method: 'POST',
        body: JSON.stringify(json),
      }),
  },
  webSearch: {
    list: () => readSuccess(rpc.api.tools['web-search'].$get()),
    create: (json: { name: string; kind: string; endpoint?: string; token?: string; proxyRef?: string | null; allowInsecureCerts?: boolean }) => readSuccess(rpc.api.tools['web-search'].$post({ json })),
    update: (id: string, json: Partial<Pick<WebSearchProvider, 'active' | 'endpoint' | 'proxyRef' | 'allowInsecureCerts'>> & { token?: string | null }) =>
      readSuccess(rpc.api.tools['web-search'][':id'].$patch({ param: idParam(id), json })),
  },
  auditLogs: () => readSuccess(rpc.api['audit-logs'].$get()),
  modelPricing: {
    list: () => fetchJson<{ pricing: ModelPricingEntry[] }>('/api/model-pricing'),
    upsert: (json: {
      harness: string;
      modelId: string;
      inputPerMillionUsd: number;
      outputPerMillionUsd: number;
      cacheReadPerMillionUsd?: number | null;
      cacheWritePerMillionUsd?: number | null;
    }) =>
      fetchJson<{ pricing: ModelPricingEntry }>('/api/model-pricing', {
        method: 'PUT',
        body: JSON.stringify(json),
      }),
    delete: (harness: string, modelId: string) =>
      fetchJson<{ deleted: boolean }>(
        `/api/model-pricing?harness=${encodeURIComponent(harness)}&modelId=${encodeURIComponent(modelId)}`,
        { method: 'DELETE' },
      ),
  },
  statistics: {
    get: (opts?: { range?: StatisticsRange; harness?: string | null; signal?: AbortSignal }) => {
      const params = new URLSearchParams();
      if (opts?.range) params.set('range', opts.range);
      if (opts?.harness) params.set('harness', opts.harness);
      const qs = params.toString();
      return readJson<StatisticsResponse>(
        fetch(`/api/statistics${qs ? `?${qs}` : ''}`, {
          credentials: 'include',
          signal: opts?.signal,
        }),
      );
    },
  },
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
    updateConnection: (
      harness: string,
      json: {
        name?: string;
        egressDomains?: string[];
        usagePollMinutes?: number;
        defaultContextTier?: 'compact' | 'standard' | 'full';
      },
    ) =>
      readSuccess(rpc.api.sandboxes[':harness'].$patch({ param: { harness }, json })),
    setModelContextTier: (
      harness: string,
      json: { modelId: string; contextTier: 'compact' | 'standard' | 'full' | null },
    ) =>
      readSuccess(
        rpc.api.sandboxes[':harness']['model-context-tier'].$put({
          param: { harness },
          json,
        }),
      ),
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
    refreshModels: (harness: string) =>
      readSuccess(rpc.api.sandboxes[':harness'].models.refresh.$post({ param: { harness } })),
    getProxyProfile: (harness: string) =>
      readJson<{ profile: SandboxProxyProfile; providers: SandboxProxyProviderSummary[] }>(
        fetch(`/api/sandboxes/${encodeURIComponent(harness)}/proxy-profile`, { credentials: 'include' }),
      ),
    updateProxyProfile: (
      harness: string,
      json: { enabled?: boolean; allowedProviders?: Record<string, string[] | '*'> },
    ) =>
      readJson<{ profile: SandboxProxyProfile; providers: SandboxProxyProviderSummary[]; token?: string }>(
        fetch(`/api/sandboxes/${encodeURIComponent(harness)}/proxy-profile`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify(json),
        }),
      ),
    rotateProxyProfileToken: (harness: string) =>
      readJson<{ profile: SandboxProxyProfile; token: string }>(
        fetch(`/api/sandboxes/${encodeURIComponent(harness)}/proxy-profile/rotate`, {
          method: 'POST',
          credentials: 'include',
        }),
      ),
    revokeProxyProfileToken: (harness: string) =>
      readJson<{ profile: SandboxProxyProfile }>(
        fetch(`/api/sandboxes/${encodeURIComponent(harness)}/proxy-profile/revoke`, {
          method: 'POST',
          credentials: 'include',
        }),
      ),
    logs: (harness: string, tail = 100) =>
      readSuccess(rpc.api.sandboxes[':harness'].logs.$get({ param: { harness }, query: { tail: String(tail) } })),
    getAntigravityUsageSettings: () =>
      readSuccess(rpc.api.sandboxes.antigravity['usage-settings'].$get()),
    updateAntigravityUsageSettings: (pollIntervalMinutes: number) =>
      readSuccess(rpc.api.sandboxes.antigravity['usage-settings'].$patch({ json: { pollIntervalMinutes } })),
    addFxProvider: (json: { name: string; baseUrl: string; apiKey?: string }) =>
      readSuccess(rpc.api.sandboxes.fx.providers.$post({ json })),
  },
  providerLogins: {
    list: (harness: ProviderLoginHarness) =>
      readJson<{ logins: ProviderLoginItem[] }>(
        fetch(`/api/harnesses/${encodeURIComponent(harness)}/provider-logins`, {
          credentials: 'include',
        }),
      ),
    create: (
      harness: ProviderLoginHarness,
      json: {
        provider: string;
        label: string;
        authKind: ProviderLoginAuthKind;
        secret?: string;
        baseUrl?: string | null;
      },
    ) =>
      readJson<{
        login: ProviderLoginItem;
        authFlow?: { started: boolean; message: string; url?: string };
      }>(
        fetch(`/api/harnesses/${encodeURIComponent(harness)}/provider-logins`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(json),
        }),
      ),
    update: (
      harness: ProviderLoginHarness,
      id: string,
      json: {
        provider?: string;
        label?: string;
        secret?: string;
        baseUrl?: string | null;
        reconnect?: boolean;
      },
    ) =>
      readJson<{
        login: ProviderLoginItem;
        authFlow?: { started: boolean; message: string; url?: string };
      }>(
        fetch(
          `/api/harnesses/${encodeURIComponent(harness)}/provider-logins/${encodeURIComponent(id)}`,
          {
            method: 'PATCH',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(json),
          },
        ),
      ),
    dependents: (harness: ProviderLoginHarness, id: string) =>
      readJson<{ dependents: ProviderLoginDependent[] }>(
        fetch(
          `/api/harnesses/${encodeURIComponent(harness)}/provider-logins/${encodeURIComponent(id)}/dependents`,
          { credentials: 'include' },
        ),
      ),
    remove: (harness: ProviderLoginHarness, id: string, force = false) =>
      readJson<{ ok: true; id: string }>(
        fetch(
          `/api/harnesses/${encodeURIComponent(harness)}/provider-logins/${encodeURIComponent(id)}${force ? '?force=true' : ''}`,
          {
            method: 'DELETE',
            credentials: 'include',
          },
        ),
      ),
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
      warmupConfig?: ProviderWarmupConfig;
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
        warmupConfig?: ProviderWarmupConfig;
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
  internalGeneration: {
    get: () =>
      readJson<{ summary: InternalGenerationConfig; followUps: InternalGenerationConfig }>(
        fetch('/api/settings/internal-generation', { credentials: 'same-origin' }),
      ),
    update: (json: {
      summary?: Partial<InternalGenerationConfig>;
      followUps?: Partial<InternalGenerationConfig>;
    }) =>
      readJson<{ summary: InternalGenerationConfig; followUps: InternalGenerationConfig }>(
        fetch('/api/settings/internal-generation', {
          method: 'PATCH',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(json),
        }),
      ),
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
    presets: {
      list: (routerId: string) =>
        fetchJson<{ presets: RouterPresetConfig[] }>(`/api/routers/${encodeURIComponent(routerId)}/presets`),
      create: (
        routerId: string,
        json: {
          name: string;
          routingProviderId?: string | null;
          routingHarness?: string | null;
          routingModel?: string;
          policy?: 'any' | 'local_only';
          agentModelOverrides?: Record<string, { providerId?: string | null; harness?: string | null; model: string }>;
          isDefault?: boolean;
        },
      ) =>
        fetchJson<{ preset: RouterPresetConfig }>(`/api/routers/${encodeURIComponent(routerId)}/presets`, {
          method: 'POST',
          body: JSON.stringify(json),
        }),
      update: (
        routerId: string,
        presetId: string,
        json: {
          name?: string;
          routingProviderId?: string | null;
          routingHarness?: string | null;
          routingModel?: string;
          policy?: 'any' | 'local_only';
          agentModelOverrides?: Record<string, { providerId?: string | null; harness?: string | null; model: string }>;
          isDefault?: boolean;
        },
      ) =>
        fetchJson<{ preset: RouterPresetConfig }>(
          `/api/routers/${encodeURIComponent(routerId)}/presets/${encodeURIComponent(presetId)}`,
          { method: 'PATCH', body: JSON.stringify(json) },
        ),
      delete: (routerId: string, presetId: string) =>
        fetchJson<{ deleted: boolean }>(
          `/api/routers/${encodeURIComponent(routerId)}/presets/${encodeURIComponent(presetId)}`,
          { method: 'DELETE' },
        ),
    },
  },
  models: {
    preloadStatus: (params: { routerId?: string; presetId?: string; providerId?: string; model?: string }) => {
      const qs = new URLSearchParams();
      if (params.routerId) qs.set('routerId', params.routerId);
      if (params.presetId) qs.set('presetId', params.presetId);
      if (params.providerId) qs.set('providerId', params.providerId);
      if (params.model) qs.set('model', params.model);
      return fetchJson<{
        canPreload: boolean;
        skipReason?: string;
        providerId: string | null;
        model: string;
        state: { status: 'idle' | 'loading' | 'ready' | 'error'; updatedAt: string; error?: string };
      }>(`/api/models/preload/status?${qs.toString()}`);
    },
    preload: (json: { routerId?: string; presetId?: string; providerId?: string; model?: string }) =>
      fetchJson<{
        status: 'already_warm' | 'ready' | 'unsupported' | 'error';
        providerId?: string | null;
        model?: string;
        reason?: string;
        error?: string;
      }>('/api/models/preload', {
        method: 'POST',
        body: JSON.stringify(json),
      }),
  },
  testPipelines: {
    validate: (suite: unknown) =>
      fetchJson<{
        valid: boolean;
        suite?: TestSuiteV1;
        expanded?: ExpandedTestMatrixItem[];
        totalRuns?: number;
        effectiveSettings?: unknown[];
        errors?: string[];
      }>('/api/test-pipelines/validate', {
        method: 'POST',
        body: JSON.stringify(suite),
      }),
    run: (suite: TestSuiteV1) =>
      fetchJson<{
        runId: string;
        run: { id: string; suiteName: string; status: string; createdAt: string; finishedAt?: string | null };
        summary: TestPipelineSummary;
        results: TestPipelineResultRow[];
      }>('/api/test-pipelines/runs', {
        method: 'POST',
        body: JSON.stringify(suite),
      }),
    listRuns: () =>
      fetchJson<{
        runs: Array<{
          id: string;
          suiteName: string;
          status: string;
          summary: TestPipelineSummary;
          createdAt: string;
          finishedAt: string | null;
        }>;
      }>('/api/test-pipelines/runs'),
    getRun: (id: string) =>
      fetchJson<{
        run: { id: string; suiteName: string; status: string; createdAt: string; finishedAt: string | null };
        summary: TestPipelineSummary;
        results: TestPipelineResultRow[];
      }>(`/api/test-pipelines/runs/${encodeURIComponent(id)}`),
    rerun: (id: string) =>
      fetchJson<{
        runId: string;
        run: { id: string; suiteName: string; status: string; createdAt: string; finishedAt?: string | null };
        summary: TestPipelineSummary;
        results: TestPipelineResultRow[];
      }>(`/api/test-pipelines/runs/${encodeURIComponent(id)}/rerun`, {
        method: 'POST',
        body: JSON.stringify({}),
      }),
  },
  bearerTokens: {
    list: () => readSuccess(rpc.api.settings.tokens.$get()),
    create: (json: { tokenType?: 'mcp' | 'api'; scope?: 'full' | 'mcp' | 'test'; agentProfileId?: string; label: string }) =>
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
  projects: {
    list: listProjects,
    create: createProject,
    get: getProject,
    update: updateProject,
    delete: deleteProject,
    agents: {
      list: getProjectAgents,
      upsertOverride: upsertProjectAgentOverride,
      resetOverride: resetProjectAgentOverride,
    },
  },
  library: {
    listFiles: listLibraryFiles,
    getContentUrl: getLibraryFileContentUrl,
    fetchText: fetchLibraryFileText,
    uploadFile: uploadLibraryFile,
    deleteFile: deleteLibraryFile,
  },
  sessionFilters: {
    list: listSessionFilters,
    create: createSessionFilter,
    update: updateSessionFilter,
    delete: deleteSessionFilter,
  },
  labels: {
    list: listLabels,
    create: createLabel,
    update: updateLabel,
    delete: deleteLabel,
    toggle: toggleLabelAssignment,
  },
  events: subscribeToEvents,
  skillSources: {
    list: () => fetchJson<SkillSource[]>('/api/skill-sources'),
    createGit: (input: { name: string; repoUrl: string; branch?: string; token?: string; allowInsecureCerts?: boolean }) =>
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
  paused: { sessionId: string; reason: string; pausedAt: string; error: string; message?: Message };
  resumed: { sessionId: string; harnessSessionId: string; hasPendingWork?: boolean };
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
  'session:paused': { sessionId: string; reason: string; pausedAt: string; error?: string };
  'session:summary': { sessionId: string; summary: string };
  'session:follow_ups': { sessionId: string; messageId: string; suggestions: string[] };
  'session:resumed': { sessionId: string; harnessSessionId?: string; resumedAt?: string };
  'approval:created': ApprovalRequest;
  'approval:resolved':
    | { id: string; status: ApprovalDecision }
    | (ApprovalRequest & { choice: ApprovalDecision | 'expired' });
};

function subscribeToEvents<Name extends keyof WorkspaceEvents>(
  name: Name,
  onEvent: (data: WorkspaceEvents[Name]) => void,
) {
  if (isDemoMode()) return () => {};
  const source = new EventSource(rpc.api.events.$path(), { withCredentials: true });
  source.addEventListener(name, (event: MessageEvent<string>) => {
    onEvent(JSON.parse(event.data) as WorkspaceEvents[Name]);
  });
  return () => source.close();
}

async function consumeSseMessageStream(
  response: Response,
  onEvent: (...args: EventArgs<MessageEvents>) => void,
) {
  if (!response.body) throw new Error(`Stream failed (${response.status})`);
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

export async function streamMessage(
  id: string,
  content: string,
  onEvent: (...args: EventArgs<MessageEvents>) => void,
  options?: { invokedSkillIds?: string[]; signal?: AbortSignal },
) {
  const response = await demoFetch(`/api/sessions/${encodeURIComponent(id)}/messages`, {
    method: 'POST',
    credentials: 'include',
    signal: options?.signal,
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
  await consumeSseMessageStream(response, onEvent);
}

export async function resumeSession(
  id: string,
  onEvent: (...args: EventArgs<MessageEvents>) => void,
  options?: { signal?: AbortSignal },
) {
  const response = await demoFetch(`/api/sessions/${encodeURIComponent(id)}/resume`, {
    method: 'POST',
    credentials: 'include',
    signal: options?.signal,
    headers: {
      Accept: 'text/event-stream',
    },
  });
  if (!response.ok || !response.body) {
    const errText = await response.text().catch(() => '');
    throw new Error(errText || `Resume failed (${response.status})`);
  }
  await consumeSseMessageStream(response, onEvent);
}
