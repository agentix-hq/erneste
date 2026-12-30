import { integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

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
  projectId: text('project_id'),
  archived: integer('archived', { mode: 'boolean' }).notNull().default(false),
  title: text('title').notNull(),
  harness: text('harness').notNull().default('antigravity'),
  model: text('model').notNull().default('gemini-4-neon'),
  thinkingLevel: text('thinking_level').notNull().default('Low'),
  contextTier: text('context_tier').notNull().default('standard'),
  contextTierOverride: text('context_tier_override'),
  guardianReview: integer('guardian_review', { mode: 'boolean' }).notNull().default(true),
  routerId: text('router_id'),
  presetId: text('preset_id'),
  routedToAgentId: text('routed_to_agent_id'),
  compactedSummary: text('compacted_summary'),
  compactedAtMessageId: text('compacted_at_message_id'),
  harnessSessionId: text('harness_session_id'),
  summary: text('summary'),
  pausedReason: text('paused_reason'),
  pausedAt: text('paused_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const projects = sqliteTable('projects', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  icon: text('icon'),
  color: text('color'),
  pinned: integer('pinned', { mode: 'boolean' }).notNull().default(false),
  archived: integer('archived', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const projectAgentOverrides = sqliteTable(
  'project_agent_overrides',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').notNull(),
    agentProfileId: text('agent_profile_id').notNull(),
    removed: integer('removed', { mode: 'boolean' }).notNull().default(false),
    overridesJson: text('overrides_json'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [uniqueIndex('project_agent_overrides_project_agent_idx').on(table.projectId, table.agentProfileId)],
);

export const sessionFilterPresets = sqliteTable('session_filter_presets', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  scope: text('scope').notNull().default('sessions'),
  name: text('name').notNull(),
  criteriaJson: text('criteria_json').notNull().default('{}'),
  isDefault: integer('is_default', { mode: 'boolean' }).notNull().default(false),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const sidebarLabels = sqliteTable('sidebar_labels', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  name: text('name').notNull(),
  color: text('color').notNull().default('#e5993e'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const sidebarLabelAssignments = sqliteTable(
  'sidebar_label_assignments',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    labelId: text('label_id').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('sidebar_label_assignments_unique_idx').on(
      table.userId,
      table.labelId,
      table.entityType,
      table.entityId,
    ),
  ],
);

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

export const toolPolicies = sqliteTable('tool_policies', {
  id: text('id').primaryKey(),
  agentProfileId: text('agent_profile_id').notNull(),
  name: text('name').notNull(),
  icon: text('icon'),
  parentPolicyId: text('parent_policy_id'),
  defaultContextTier: text('default_context_tier'),
  fallbackAction: text('fallback_action').notNull().default('allow'),
  isDefault: integer('is_default', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const toolPolicyRules = sqliteTable('tool_policy_rules', {
  id: text('id').primaryKey(),
  policyId: text('policy_id').notNull(),
  toolPattern: text('tool_pattern').notNull(),
  actionOverride: text('action_override'),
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
  authMode: text('auth_mode').notNull().default('none'),
  authConfigEnc: text('auth_config_enc'),
  oauthJson: text('oauth_json').notNull().default('{}'),
  proxyRef: text('proxy_ref'),
  allowInsecureCerts: integer('allow_insecure_certs', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at').notNull(),
});

export const plugins = sqliteTable('plugins', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  configJson: text('config_json').notNull().default('{}'),
  proxyRef: text('proxy_ref'),
  version: text('version'),
  sha256: text('sha256'),
  registryId: text('registry_id'),
  trustState: text('trust_state'),
  publisherKeyId: text('publisher_key_id'),
  createdAt: text('created_at').notNull(),
});

export const trustedPublisherKeys = sqliteTable('trusted_publisher_keys', {
  id: text('id').primaryKey(),
  publisherName: text('publisher_name').notNull(),
  keyId: text('key_id').notNull(),
  algorithm: text('algorithm').notNull().default('ed25519'),
  publicKeyPem: text('public_key_pem').notNull(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  createdAt: text('created_at').notNull(),
});

export const approvedPluginArtifacts = sqliteTable(
  'approved_plugin_artifacts',
  {
    id: text('id').primaryKey(),
    registrySource: text('registry_source').notNull(),
    pluginId: text('plugin_id').notNull(),
    version: text('version').notNull(),
    sha256: text('sha256').notNull(),
    approvedByUserId: text('approved_by_user_id').notNull(),
    approvedAt: text('approved_at').notNull(),
  },
  (t) => [
    uniqueIndex('approved_plugin_artifacts_tuple_idx').on(
      t.registrySource,
      t.pluginId,
      t.version,
      t.sha256,
    ),
  ],
);

export const pluginRegistries = sqliteTable('plugin_registries', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  source: text('source').notNull(),
  allowInsecureCerts: integer('allow_insecure_certs', { mode: 'boolean' }).notNull().default(false),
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
  allowInsecureCerts: integer('allow_insecure_certs', { mode: 'boolean' }).notNull().default(false),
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
  scope: text('scope').notNull().default('full'),
  userId: text('user_id'),
  agentProfileId: text('agent_profile_id').notNull(),
  sessionId: text('session_id'),
  label: text('label').notNull(),
  tokenPrefix: text('token_prefix').notNull(),
  tokenHash: text('token_hash').notNull(),
  createdAt: text('created_at').notNull(),
});

export const workspaceFileVersions = sqliteTable('workspace_file_versions', {
  id: text('id').primaryKey(),
  sessionId: text('session_id').notNull(),
  messageId: text('message_id'),
  path: text('path').notNull(),
  versionNumber: integer('version_number').notNull(),
  operation: text('operation').notNull(),
  beforeContent: text('before_content'),
  afterContent: text('after_content'),
  diffHunksJson: text('diff_hunks_json').notNull(),
  addedLines: integer('added_lines').notNull().default(0),
  removedLines: integer('removed_lines').notNull().default(0),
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
  lastAuthJson: text('last_auth_json'),
  defaultContextTier: text('default_context_tier').notNull().default('standard'),
  added: integer('added', { mode: 'boolean' }).notNull().default(false),
  isDefault: integer('is_default', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const harnessHooks = sqliteTable('harness_hooks', {
  id: text('id').primaryKey(),
  connectionId: text('connection_id').notNull(),
  name: text('name').notNull(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  trigger: text('trigger').notNull(),
  modelPattern: text('model_pattern'),
  action: text('action').notNull(),
  providerId: text('provider_id'),
  model: text('model'),
  webhookUrl: text('webhook_url'),
  webhookMethod: text('webhook_method').notNull().default('POST'),
  webhookHeadersJson: text('webhook_headers_json').notNull().default('{}'),
  webhookBodyTemplate: text('webhook_body_template'),
  timeoutMs: integer('timeout_ms').notNull().default(10000),
  lastStatus: text('last_status'),
  lastDurationMs: integer('last_duration_ms'),
  lastError: text('last_error'),
  lastRunAt: text('last_run_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const harnessModelPreferences = sqliteTable(
  'harness_model_preferences',
  {
    connectionId: text('connection_id').notNull(),
    modelId: text('model_id').notNull(),
    contextTier: text('context_tier').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [uniqueIndex('harness_model_prefs_conn_model_idx').on(table.connectionId, table.modelId)],
);

export const modelPricing = sqliteTable(
  'model_pricing',
  {
    harness: text('harness').notNull(),
    modelId: text('model_id').notNull(),
    inputPerMillionUsd: text('input_per_million_usd').notNull().default('0'),
    outputPerMillionUsd: text('output_per_million_usd').notNull().default('0'),
    cacheReadPerMillionUsd: text('cache_read_per_million_usd'),
    cacheWritePerMillionUsd: text('cache_write_per_million_usd'),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [uniqueIndex('model_pricing_harness_model_idx').on(table.harness, table.modelId)],
);

export const sandboxProxyProfiles = sqliteTable('sandbox_proxy_profiles', {
  connectionId: text('connection_id').primaryKey(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(false),
  tokenHash: text('token_hash'),
  tokenPrefix: text('token_prefix'),
  allowedProvidersJson: text('allowed_providers_json').notNull().default('{}'),
  revokedAt: text('revoked_at'),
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
  warmupConfigJson: text('warmup_config_json').notNull().default('{}'),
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
  agentOverridesJson: text('agent_overrides_json').notNull().default('{}'),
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

export const runUsageRecords = sqliteTable('run_usage_records', {
  id: text('id').primaryKey(),
  sessionId: text('session_id').notNull(),
  messageId: text('message_id'),
  harness: text('harness').notNull(),
  model: text('model').notNull().default(''),
  inputTokens: integer('input_tokens').notNull().default(0),
  outputTokens: integer('output_tokens').notNull().default(0),
  cacheReadTokens: integer('cache_read_tokens').notNull().default(0),
  cacheWriteTokens: integer('cache_write_tokens').notNull().default(0),
  rawUsageJson: text('raw_usage_json').notNull().default('{}'),
  createdAt: text('created_at').notNull(),
});

export const harnessProviderLogins = sqliteTable('harness_provider_logins', {
  id: text('id').primaryKey(),
  harness: text('harness').notNull(),
  provider: text('provider').notNull(),
  label: text('label').notNull(),
  authKind: text('auth_kind').notNull().default('api_key'),
  encryptedSecret: text('encrypted_secret'),
  baseUrl: text('base_url'),
  status: text('status').notNull().default('disconnected'),
  lastCheckedAt: text('last_checked_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const skillSources = sqliteTable('skill_sources', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  kind: text('kind').notNull(),
  repoUrl: text('repo_url'),
  branch: text('branch'),
  allowInsecureCerts: integer('allow_insecure_certs', { mode: 'boolean' }).notNull().default(false),
  encryptedToken: text('encrypted_token'),
  pinnedCommit: text('pinned_commit'),
  latestCommit: text('latest_commit'),
  lastCheckedAt: text('last_checked_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const skills = sqliteTable('skills', {
  id: text('id').primaryKey(),
  sourceId: text('source_id')
    .notNull()
    .references(() => skillSources.id),
  slug: text('slug').notNull(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  content: text('content').notNull(),
  sourcePath: text('source_path'),
  minContextTier: text('min_context_tier').notNull().default('standard'),
  pinnedCommit: text('pinned_commit'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const skillAssignments = sqliteTable('skill_assignments', {
  id: text('id').primaryKey(),
  ownerType: text('owner_type').notNull(),
  ownerId: text('owner_id').notNull(),
  skillId: text('skill_id').notNull(),
  createdAt: text('created_at').notNull(),
});

export const skillOptOuts = sqliteTable('skill_opt_outs', {
  id: text('id').primaryKey(),
  ownerType: text('owner_type').notNull(),
  ownerId: text('owner_id').notNull(),
  skillId: text('skill_id').notNull(),
  createdAt: text('created_at').notNull(),
});

export const routerPresets = sqliteTable('router_presets', {
  id: text('id').primaryKey(),
  routerId: text('router_id').notNull(),
  name: text('name').notNull(),
  routingProviderId: text('routing_provider_id'),
  routingHarness: text('routing_harness'),
  routingModel: text('routing_model').notNull().default(''),
  policy: text('policy').notNull().default('any'),
  agentModelOverridesJson: text('agent_model_overrides_json').notNull().default('{}'),
  isDefault: integer('is_default', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const testPipelineRuns = sqliteTable('test_pipeline_runs', {
  id: text('id').primaryKey(),
  userId: text('user_id'),
  suiteName: text('suite_name').notNull(),
  suiteSnapshotJson: text('suite_snapshot_json').notNull(),
  status: text('status').notNull().default('queued'),
  summaryJson: text('summary_json').notNull().default('{}'),
  createdAt: text('created_at').notNull(),
  finishedAt: text('finished_at'),
});

export const testPipelineResults = sqliteTable('test_pipeline_results', {
  id: text('id').primaryKey(),
  runId: text('run_id').notNull(),
  variantId: text('variant_id').notNull(),
  caseId: text('case_id').notNull(),
  prompt: text('prompt').notNull(),
  expectedAgent: text('expected_agent').notNull(),
  actualAgent: text('actual_agent'),
  outcome: text('outcome').notNull(),
  latencyMs: integer('latency_ms').notNull().default(0),
  errorMessage: text('error_message'),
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

export const botTriggers = sqliteTable('bot_triggers', {
  id: text('id').primaryKey(),
  botId: text('bot_id')
    .notNull()
    .references(() => bots.id),
  name: text('name').notNull(),
  kind: text('kind').notNull().default('webhook'),
  eventFilter: text('event_filter'),
  secretHash: text('secret_hash').notNull(),
  secretEnc: text('secret_enc'),
  promptTemplate: text('prompt_template').notNull().default(''),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  lastTriggeredAt: text('last_triggered_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const botTriggerDeliveries = sqliteTable('bot_trigger_deliveries', {
  id: text('id').primaryKey(),
  triggerId: text('trigger_id').notNull(),
  botId: text('bot_id').notNull(),
  eventType: text('event_type'),
  status: text('status').notNull(),
  httpStatus: integer('http_status').notNull().default(200),
  messageId: text('message_id'),
  payloadPreview: text('payload_preview'),
  errorMessage: text('error_message'),
  createdAt: text('created_at').notNull(),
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

export const wakeWordModels = sqliteTable('wake_word_models', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  filePath: text('file_path').notNull(),
  sha256: text('sha256').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  defaultThreshold: text('default_threshold').notNull().default('0.5'),
  engine: text('engine').notNull().default('openwakeword_onnx'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const voicePipelines = sqliteTable('voice_pipelines', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  isDefault: integer('is_default', { mode: 'boolean' }).notNull().default(false),
  wakeWordIdsJson: text('wake_word_ids_json').notNull().default('[]'),
  wakeThresholdOverride: text('wake_threshold_override'),
  sttProviderId: text('stt_provider_id'),
  ttsProviderId: text('tts_provider_id'),
  ttsVoice: text('tts_voice'),
  staticCommandSetIdsJson: text('static_command_set_ids_json').notNull().default('[]'),
  useDecisionClassifier: integer('use_decision_classifier', { mode: 'boolean' }).notNull().default(false),
  targetKind: text('target_kind').notNull(), // 'agent' | 'router'
  targetJson: text('target_json').notNull(), // validated VoicePipelineTarget
  permissionScope: text('permission_scope').notNull().default('read_only_ask'),
  sensitiveToolsJson: text('sensitive_tools_json').notNull().default('[]'),
  instructionsAppend: text('instructions_append'),
  sessionIdleTimeoutMs: integer('session_idle_timeout_ms').notNull().default(600_000),
  approvalTimeoutMs: integer('approval_timeout_ms').notNull().default(90_000),
  vadSilenceMs: integer('vad_silence_ms').notNull().default(1_200),
  maxCaptureMs: integer('max_capture_ms').notNull().default(15_000),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const voiceSatellites = sqliteTable('voice_satellites', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  tokenHash: text('token_hash'),
  pairingCodeHash: text('pairing_code_hash'),
  pairingExpiresAt: text('pairing_expires_at'),
  status: text('status').notNull().default('pending'), // 'pending' | 'paired' | 'revoked'
  enabledPipelineIdsJson: text('enabled_pipeline_ids_json'), // null => all enabled
  capabilitiesJson: text('capabilities_json').notNull().default('{}'),
  lastSeenAt: text('last_seen_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const voiceSatelliteSessions = sqliteTable('voice_satellite_sessions', {
  id: text('id').primaryKey(),
  satelliteId: text('satellite_id').notNull(),
  pipelineId: text('pipeline_id').notNull(),
  resolvedAgentProfileId: text('resolved_agent_profile_id').notNull(),
  sessionId: text('session_id').notNull(),
  lastActiveAt: text('last_active_at').notNull(),
});

export const views = sqliteTable('views', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  creatorProfileId: text('creator_profile_id'),
  projectId: text('project_id'),
  sessionId: text('session_id'),
  hasQuery: integer('has_query', { mode: 'boolean' }).notNull().default(false),
  defaultInputsJson: text('default_inputs_json').notNull().default('{}'),
  toolPermissionsJson: text('tool_permissions_json').notNull().default('{}'),
  scheduleJson: text('schedule_json').notNull().default('{}'),
  shareLatest: integer('share_latest', { mode: 'boolean' }).notNull().default(false),
  shareSpecificVersions: integer('share_specific_versions', { mode: 'boolean' })
    .notNull()
    .default(false),
  publicSlug: text('public_slug').unique(),
  lastRefreshedAt: text('last_refreshed_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const viewCacheEntries = sqliteTable(
  'view_cache_entries',
  {
    id: text('id').primaryKey(),
    viewId: text('view_id').notNull(),
    inputsKey: text('inputs_key').notNull(),
    dataJson: text('data_json').notNull(),
    fetchedAt: text('fetched_at').notNull(),
  },
  (table) => [uniqueIndex('view_cache_view_inputs_idx').on(table.viewId, table.inputsKey)],
);

export const viewSnapshots = sqliteTable('view_snapshots', {
  id: text('id').primaryKey(),
  viewId: text('view_id').notNull(),
  versionNumber: integer('version_number').notNull(),
  commitSha: text('commit_sha').notNull(),
  bundleCode: text('bundle_code').notNull(),
  frozenDataJson: text('frozen_data_json').notNull().default('null'),
  frozenInputsJson: text('frozen_inputs_json').notNull().default('{}'),
  shareToken: text('share_token').notNull().unique(),
  revokedAt: text('revoked_at'),
  createdAt: text('created_at').notNull(),
});
