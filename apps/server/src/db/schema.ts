import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

// Better Auth tables
export const user = sqliteTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: integer('email_verified', { mode: 'boolean' }).notNull().default(false),
  image: text('image'),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
});

export const session = sqliteTable('session', {
  id: text('id').primaryKey(),
  expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
  token: text('token').notNull().unique(),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  userId: text('user_id').notNull(),
});

export const account = sqliteTable('account', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: text('user_id').notNull(),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: integer('access_token_expires_at', { mode: 'timestamp' }),
  refreshTokenExpiresAt: integer('refresh_token_expires_at', { mode: 'timestamp' }),
  scope: text('scope'),
  password: text('password'),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
});

export const verification = sqliteTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
  createdAt: integer('created_at', { mode: 'timestamp' }),
  updatedAt: integer('updated_at', { mode: 'timestamp' }),
});

// Erneste domain tables
export const agentProfiles = sqliteTable('agent_profiles', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  hatColor: text('hat_color').notNull().default('#d9622b'),
  hatGlyph: text('hat_glyph').notNull().default('search'),
  defaultHarness: text('default_harness').notNull().default('antigravity'),
  defaultModel: text('default_model').notNull().default('gemini-4-neon'),
  contextTier: text('context_tier').notNull().default('full'),
  guardianReview: text('guardian_review').notNull().default('default'),
  instructions: text('instructions').notNull().default(''),
  metaCapabilitiesJson: text('meta_capabilities_json').notNull().default('[]'),
  pinned: integer('pinned', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const chatSessions = sqliteTable('chat_sessions', {
  id: text('id').primaryKey(),
  agentProfileId: text('agent_profile_id').notNull(),
  title: text('title').notNull(),
  harness: text('harness').notNull().default('antigravity'),
  model: text('model').notNull().default('gemini-4-neon'),
  thinkingLevel: text('thinking_level').notNull().default('Low'),
  contextTier: text('context_tier').notNull().default('full'),
  guardianReview: integer('guardian_review', { mode: 'boolean' }).notNull().default(true),
  routerId: text('router_id'),
  routedToAgentId: text('routed_to_agent_id'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const messages = sqliteTable('messages', {
  id: text('id').primaryKey(),
  sessionId: text('session_id').notNull(),
  role: text('role').notNull(),
  content: text('content').notNull(),
  toolCallsJson: text('tool_calls_json'),
  createdAt: text('created_at').notNull(),
});

export const permissionRules = sqliteTable('permission_rules', {
  id: text('id').primaryKey(),
  agentProfileId: text('agent_profile_id').notNull(),
  toolPattern: text('tool_pattern').notNull(),
  action: text('action').notNull(),
  createdAt: text('created_at').notNull(),
});

export const approvalRequests = sqliteTable('approval_requests', {
  id: text('id').primaryKey(),
  sessionId: text('session_id').notNull(),
  agentProfileId: text('agent_profile_id').notNull(),
  toolName: text('tool_name').notNull(),
  argsJson: text('args_json').notNull(),
  status: text('status').notNull().default('pending'),
  expiresAt: text('expires_at').notNull(),
  createdAt: text('created_at').notNull(),
});

export const auditLogs = sqliteTable('audit_logs', {
  id: text('id').primaryKey(),
  agentProfileId: text('agent_profile_id').notNull(),
  sessionId: text('session_id'),
  toolName: text('tool_name').notNull(),
  decision: text('decision').notNull(),
  latencyMs: integer('latency_ms').notNull().default(0),
  createdAt: text('created_at').notNull(),
});

export const remoteMcps = sqliteTable('remote_mcps', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  url: text('url').notNull(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  oauthJson: text('oauth_json').notNull().default('{}'),
  proxyRef: text('proxy_ref'),
  createdAt: text('created_at').notNull(),
});

export const plugins = sqliteTable('plugins', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  configJson: text('config_json').notNull().default('{}'),
  proxyRef: text('proxy_ref'),
  createdAt: text('created_at').notNull(),
});

export const pluginRegistries = sqliteTable('plugin_registries', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  source: text('source').notNull(),
  lastSyncedAt: text('last_synced_at'),
  pluginCount: integer('plugin_count').notNull().default(0),
  createdAt: text('created_at').notNull(),
});

export const webSearchProviders = sqliteTable('web_search_providers', {
  id: text('id').primaryKey(),
  kind: text('kind').notNull(),
  name: text('name').notNull(),
  endpoint: text('endpoint').notNull().default(''),
  tokenEnc: text('token_enc'),
  active: integer('active', { mode: 'boolean' }).notNull().default(false),
  proxyRef: text('proxy_ref'),
  createdAt: text('created_at').notNull(),
});

export const toolProxies = sqliteTable('tool_proxies', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  url: text('url').notNull(),
  usernameEnc: text('username_enc'),
  passwordEnc: text('password_enc'),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  createdAt: text('created_at').notNull(),
});

export const toolProxyGroups = sqliteTable('tool_proxy_groups', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  strategy: text('strategy').notNull().default('failover'),
  proxyIdsJson: text('proxy_ids_json').notNull().default('[]'),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  createdAt: text('created_at').notNull(),
});

export const connectors = sqliteTable('connectors', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  tokenHash: text('token_hash').notNull(),
  status: text('status').notNull().default('offline'),
  exposedToolsJson: text('exposed_tools_json').notNull().default('[]'),
  lastSeenAt: text('last_seen_at'),
  createdAt: text('created_at').notNull(),
});

export const bearerTokens = sqliteTable('bearer_tokens', {
  id: text('id').primaryKey(),
  tokenType: text('token_type').notNull().default('mcp'),
  userId: text('user_id'),
  agentProfileId: text('agent_profile_id').notNull(),
  label: text('label').notNull(),
  tokenPrefix: text('token_prefix').notNull(),
  tokenHash: text('token_hash').notNull(),
  createdAt: text('created_at').notNull(),
});

export const appSettings = sqliteTable('app_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const harnessConnections = sqliteTable('harness_connections', {
  id: text('id').primaryKey(),
  kind: text('kind').notNull(),
  name: text('name').notNull(),
  egressDomainsJson: text('egress_domains_json').notNull().default('[]'),
  usagePollMinutes: integer('usage_poll_minutes').notNull().default(5),
  added: integer('added', { mode: 'boolean' }).notNull().default(false),
  isDefault: integer('is_default', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const directApiProviders = sqliteTable('direct_api_providers', {
  id: text('id').primaryKey(),
  kind: text('kind').notNull().default('openai'),
  name: text('name').notNull(),
  baseUrl: text('base_url').notNull(),
  modelId: text('model_id'),
  apiKeyEnc: text('api_key_enc'),
  allowInsecureTls: integer('allow_insecure_tls', { mode: 'boolean' }).notNull().default(false),
  modelsJson: text('models_json').notNull().default('[]'),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  createdAt: text('created_at').notNull(),
});

export const routers = sqliteTable('routers', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  instructions: text('instructions').notNull().default(''),
  engineType: text('engine_type').notNull().default('harness'),
  harness: text('harness').notNull().default('codex'),
  model: text('model').notNull().default(''),
  directProviderId: text('direct_provider_id'),
  whitelistAgentIdsJson: text('whitelist_agent_ids_json').notNull().default('[]'),
  blacklistAgentIdsJson: text('blacklist_agent_ids_json').notNull().default('[]'),
  fallbackAgentId: text('fallback_agent_id'),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const usageRecords = sqliteTable('usage_records', {
  id: text('id').primaryKey(),
  sessionId: text('session_id').notNull(),
  agentProfileId: text('agent_profile_id').notNull(),
  harness: text('harness').notNull(),
  model: text('model').notNull().default(''),
  inputTokens: integer('input_tokens').notNull().default(0),
  outputTokens: integer('output_tokens').notNull().default(0),
  cacheReadInputTokens: integer('cache_read_input_tokens').notNull().default(0),
  cacheCreationInputTokens: integer('cache_creation_input_tokens').notNull().default(0),
  totalCostUsd: text('total_cost_usd'),
  durationMs: integer('duration_ms'),
  createdAt: text('created_at').notNull(),
});

export const bots = sqliteTable('bots', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  hatColor: text('hat_color').notNull().default('#d9622b'),
  hatGlyph: text('hat_glyph').notNull().default('bot'),
  projectId: text('project_id'),
  agentProfileId: text('agent_profile_id'),
  defaultHarness: text('default_harness').notNull().default('antigravity'),
  defaultModel: text('default_model').notNull().default('gemini-4-neon'),
  contextTier: text('context_tier').notNull().default('full'),
  instructions: text('instructions').notNull().default(''),
  allowedToolsJson: text('allowed_tools_json').notNull().default('[]'),
  mainSessionId: text('main_session_id').notNull(),
  maxConcurrentSubagents: integer('max_concurrent_subagents').notNull().default(4),
  pinned: integer('pinned', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const botSubagentThreads = sqliteTable('bot_subagent_threads', {
  id: text('id').primaryKey(),
  botId: text('bot_id').notNull(),
  sessionId: text('session_id').notNull(),
  title: text('title').notNull(),
  status: text('status').notNull().default('running'),
  allowedToolsJson: text('allowed_tools_json').notNull().default('[]'),
  summary: text('summary'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const scheduledTasks = sqliteTable('scheduled_tasks', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  targetType: text('target_type').notNull(),
  targetId: text('target_id').notNull(),
  projectId: text('project_id'),
  scheduleKind: text('schedule_kind').notNull(),
  scheduleExpr: text('schedule_expr').notNull(),
  timezone: text('timezone').notNull().default('UTC'),
  instructions: text('instructions').notNull().default(''),
  goalLabel: text('goal_label'),
  sessionMode: text('session_mode').notNull().default('fresh'),
  reusedSessionId: text('reused_session_id'),
  deliveryRule: text('delivery_rule').notNull().default('on_change'),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  state: text('state').notNull().default('upcoming'),
  nextRunAt: text('next_run_at'),
  lastRunAt: text('last_run_at'),
  lastOutputHash: text('last_output_hash'),
  blockerKind: text('blocker_kind'),
  blockerMessage: text('blocker_message'),
  createdBy: text('created_by').notNull().default('user'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const taskRuns = sqliteTable('task_runs', {
  id: text('id').primaryKey(),
  taskId: text('task_id').notNull(),
  sessionId: text('session_id'),
  status: text('status').notNull(),
  missedCount: integer('missed_count').notNull().default(0),
  notified: integer('notified', { mode: 'boolean' }).notNull().default(false),
  compacted: text('compacted').notNull().default('skipped'),
  outputSummary: text('output_summary'),
  errorMessage: text('error_message'),
  startedAt: text('started_at').notNull(),
  finishedAt: text('finished_at'),
});

export const notifications = sqliteTable('notifications', {
  id: text('id').primaryKey(),
  userId: text('user_id'),
  botId: text('bot_id'),
  taskId: text('task_id'),
  runId: text('run_id'),
  kind: text('kind').notNull().default('info'),
  title: text('title').notNull(),
  body: text('body').notNull().default(''),
  actionType: text('action_type'),
  readAt: text('read_at'),
  createdAt: text('created_at').notNull(),
});
