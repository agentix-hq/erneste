import { Database } from 'bun:sqlite';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import * as schema from './schema';

const BOOTSTRAP_SQL = `
CREATE TABLE IF NOT EXISTS user (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  email_verified INTEGER NOT NULL DEFAULT 0,
  image TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS session (
  id TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL,
  token TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  ip_address TEXT,
  user_agent TEXT,
  user_id TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS account (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  provider_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  access_token TEXT,
  refresh_token TEXT,
  id_token TEXT,
  access_token_expires_at INTEGER,
  refresh_token_expires_at INTEGER,
  scope TEXT,
  password TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS verification (
  id TEXT PRIMARY KEY,
  identifier TEXT NOT NULL,
  value TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER,
  updated_at INTEGER
);
CREATE TABLE IF NOT EXISTS agent_profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  hat_color TEXT NOT NULL DEFAULT '#d9622b',
  hat_glyph TEXT NOT NULL DEFAULT 'search',
  default_harness TEXT NOT NULL DEFAULT 'antigravity',
  default_model TEXT NOT NULL DEFAULT 'gemini-4-neon',
  context_tier TEXT NOT NULL DEFAULT 'full',
  description TEXT NOT NULL DEFAULT '',
  instructions TEXT NOT NULL DEFAULT '',
  meta_capabilities_json TEXT NOT NULL DEFAULT '[]',
  pinned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS chat_sessions (
  id TEXT PRIMARY KEY,
  agent_profile_id TEXT NOT NULL,
  title TEXT NOT NULL,
  harness TEXT NOT NULL DEFAULT 'antigravity',
  model TEXT NOT NULL DEFAULT 'gemini-4-neon',
  thinking_level TEXT NOT NULL DEFAULT 'Low',
  context_tier TEXT NOT NULL DEFAULT 'full',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  tool_calls_json TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS permission_rules (
  id TEXT PRIMARY KEY,
  agent_profile_id TEXT NOT NULL,
  tool_pattern TEXT NOT NULL,
  action TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS tool_policies (
  id TEXT PRIMARY KEY,
  agent_profile_id TEXT NOT NULL,
  name TEXT NOT NULL,
  icon TEXT,
  parent_policy_id TEXT,
  default_context_tier TEXT,
  fallback_action TEXT NOT NULL DEFAULT 'allow',
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS harness_hooks (
  id TEXT PRIMARY KEY,
  connection_id TEXT NOT NULL,
  name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  trigger TEXT NOT NULL,
  model_pattern TEXT,
  action TEXT NOT NULL,
  provider_id TEXT,
  model TEXT,
  webhook_url TEXT,
  webhook_method TEXT NOT NULL DEFAULT 'POST',
  webhook_headers_json TEXT NOT NULL DEFAULT '{}',
  webhook_body_template TEXT,
  timeout_ms INTEGER NOT NULL DEFAULT 10000,
  last_status TEXT,
  last_duration_ms INTEGER,
  last_error TEXT,
  last_run_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS tool_policy_rules (
  id TEXT PRIMARY KEY,
  policy_id TEXT NOT NULL,
  tool_pattern TEXT NOT NULL,
  action_override TEXT
);
CREATE TABLE IF NOT EXISTS approval_requests (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  agent_profile_id TEXT NOT NULL,
  tool_name TEXT NOT NULL,
  args_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  agent_profile_id TEXT NOT NULL,
  session_id TEXT,
  tool_name TEXT NOT NULL,
  decision TEXT NOT NULL,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS remote_mcps (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  auth_mode TEXT NOT NULL DEFAULT 'none',
  auth_config_enc TEXT,
  oauth_json TEXT NOT NULL DEFAULT '{}',
  proxy_ref TEXT,
  allow_insecure_certs INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS plugins (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  config_json TEXT NOT NULL DEFAULT '{}',
  proxy_ref TEXT,
  version TEXT,
  sha256 TEXT,
  registry_id TEXT,
  trust_state TEXT,
  publisher_key_id TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS trusted_publisher_keys (
  id TEXT PRIMARY KEY,
  publisher_name TEXT NOT NULL,
  key_id TEXT NOT NULL,
  algorithm TEXT NOT NULL DEFAULT 'ed25519',
  public_key_pem TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS approved_plugin_artifacts (
  id TEXT PRIMARY KEY,
  registry_source TEXT NOT NULL,
  plugin_id TEXT NOT NULL,
  version TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  approved_by_user_id TEXT NOT NULL,
  approved_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS approved_plugin_artifacts_tuple_idx
  ON approved_plugin_artifacts(registry_source, plugin_id, version, sha256);
CREATE TABLE IF NOT EXISTS plugin_registries (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  source TEXT NOT NULL,
  allow_insecure_certs INTEGER NOT NULL DEFAULT 0,
  last_synced_at TEXT,
  plugin_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS web_search_providers (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  endpoint TEXT NOT NULL DEFAULT '',
  token_enc TEXT,
  active INTEGER NOT NULL DEFAULT 0,
  proxy_ref TEXT,
  allow_insecure_certs INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS tool_proxies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  username_enc TEXT,
  password_enc TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS tool_proxy_groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  strategy TEXT NOT NULL DEFAULT 'failover',
  proxy_ids_json TEXT NOT NULL DEFAULT '[]',
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS connectors (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'offline',
  exposed_tools_json TEXT NOT NULL DEFAULT '[]',
  last_seen_at TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS bearer_tokens (
  id TEXT PRIMARY KEY,
  token_type TEXT NOT NULL DEFAULT 'mcp',
  scope TEXT NOT NULL DEFAULT 'full',
  user_id TEXT,
  agent_profile_id TEXT NOT NULL,
  label TEXT NOT NULL,
  token_prefix TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS direct_api_providers (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL DEFAULT 'openai',
  name TEXT NOT NULL,
  base_url TEXT NOT NULL,
  model_id TEXT,
  api_key_enc TEXT,
  allow_insecure_tls INTEGER NOT NULL DEFAULT 0,
  models_json TEXT NOT NULL DEFAULT '[]',
  warmup_config_json TEXT NOT NULL DEFAULT '{}',
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS routers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  instructions TEXT NOT NULL DEFAULT '',
  engine_type TEXT NOT NULL DEFAULT 'harness',
  harness TEXT NOT NULL DEFAULT 'codex',
  model TEXT NOT NULL DEFAULT '',
  direct_provider_id TEXT,
  whitelist_agent_ids_json TEXT NOT NULL DEFAULT '[]',
  blacklist_agent_ids_json TEXT NOT NULL DEFAULT '[]',
  agent_overrides_json TEXT NOT NULL DEFAULT '{}',
  fallback_agent_id TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS usage_records (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  agent_profile_id TEXT NOT NULL,
  harness TEXT NOT NULL,
  model TEXT NOT NULL DEFAULT '',
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cache_read_input_tokens INTEGER NOT NULL DEFAULT 0,
  cache_creation_input_tokens INTEGER NOT NULL DEFAULT 0,
  total_cost_usd TEXT,
  duration_ms INTEGER,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS bots (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  hat_color TEXT NOT NULL DEFAULT '#d9622b',
  hat_glyph TEXT NOT NULL DEFAULT 'bot',
  project_id TEXT,
  agent_profile_id TEXT,
  default_harness TEXT NOT NULL DEFAULT 'antigravity',
  default_model TEXT NOT NULL DEFAULT 'gemini-4-neon',
  context_tier TEXT NOT NULL DEFAULT 'full',
  instructions TEXT NOT NULL DEFAULT '',
  allowed_tools_json TEXT NOT NULL DEFAULT '[]',
  main_session_id TEXT NOT NULL,
  max_concurrent_subagents INTEGER NOT NULL DEFAULT 4,
  pinned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS bot_subagent_threads (
  id TEXT PRIMARY KEY,
  bot_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'running',
  allowed_tools_json TEXT NOT NULL DEFAULT '[]',
  summary TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS scheduled_tasks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  project_id TEXT,
  schedule_kind TEXT NOT NULL,
  schedule_expr TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  instructions TEXT NOT NULL DEFAULT '',
  goal_label TEXT,
  session_mode TEXT NOT NULL DEFAULT 'fresh',
  reused_session_id TEXT,
  delivery_rule TEXT NOT NULL DEFAULT 'on_change',
  enabled INTEGER NOT NULL DEFAULT 1,
  state TEXT NOT NULL DEFAULT 'upcoming',
  next_run_at TEXT,
  last_run_at TEXT,
  last_output_hash TEXT,
  blocker_kind TEXT,
  blocker_message TEXT,
  created_by TEXT NOT NULL DEFAULT 'user',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS task_runs (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  session_id TEXT,
  status TEXT NOT NULL,
  missed_count INTEGER NOT NULL DEFAULT 0,
  notified INTEGER NOT NULL DEFAULT 0,
  compacted TEXT NOT NULL DEFAULT 'skipped',
  output_summary TEXT,
  error_message TEXT,
  started_at TEXT NOT NULL,
  finished_at TEXT
);
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  bot_id TEXT,
  task_id TEXT,
  run_id TEXT,
  kind TEXT NOT NULL DEFAULT 'info',
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  action_type TEXT,
  read_at TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS run_usage_records (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  message_id TEXT,
  harness TEXT NOT NULL,
  model TEXT NOT NULL DEFAULT '',
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cache_read_tokens INTEGER NOT NULL DEFAULT 0,
  cache_write_tokens INTEGER NOT NULL DEFAULT 0,
  raw_usage_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS model_pricing (
  harness TEXT NOT NULL,
  model_id TEXT NOT NULL,
  input_per_million_usd TEXT NOT NULL DEFAULT '0',
  output_per_million_usd TEXT NOT NULL DEFAULT '0',
  cache_read_per_million_usd TEXT,
  cache_write_per_million_usd TEXT,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS model_pricing_harness_model_idx ON model_pricing (harness, model_id);
CREATE TABLE IF NOT EXISTS harness_provider_logins (
  id TEXT PRIMARY KEY,
  harness TEXT NOT NULL,
  provider TEXT NOT NULL,
  label TEXT NOT NULL,
  auth_kind TEXT NOT NULL DEFAULT 'api_key',
  encrypted_secret TEXT,
  base_url TEXT,
  status TEXT NOT NULL DEFAULT 'disconnected',
  last_checked_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS skill_sources (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  repo_url TEXT,
  branch TEXT,
  allow_insecure_certs INTEGER NOT NULL DEFAULT 0,
  encrypted_token TEXT,
  pinned_commit TEXT,
  latest_commit TEXT,
  last_checked_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS skills (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES skill_sources(id),
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL,
  source_path TEXT,
  min_context_tier TEXT NOT NULL DEFAULT 'standard',
  pinned_commit TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_skills_source_slug ON skills(source_id, slug);
CREATE TABLE IF NOT EXISTS skill_assignments (
  id TEXT PRIMARY KEY,
  owner_type TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  skill_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_skill_assignments_owner_skill ON skill_assignments(owner_type, owner_id, skill_id);
CREATE TABLE IF NOT EXISTS skill_opt_outs (
  id TEXT PRIMARY KEY,
  owner_type TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  skill_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_skill_opt_outs_owner_skill ON skill_opt_outs(owner_type, owner_id, skill_id);
CREATE TABLE IF NOT EXISTS router_presets (
  id TEXT PRIMARY KEY,
  router_id TEXT NOT NULL,
  name TEXT NOT NULL,
  routing_provider_id TEXT,
  routing_harness TEXT,
  routing_model TEXT NOT NULL DEFAULT '',
  policy TEXT NOT NULL DEFAULT 'any',
  agent_model_overrides_json TEXT NOT NULL DEFAULT '{}',
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS test_pipeline_runs (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  suite_name TEXT NOT NULL,
  suite_snapshot_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  summary_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  finished_at TEXT
);
CREATE TABLE IF NOT EXISTS test_pipeline_results (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  case_id TEXT NOT NULL,
  prompt TEXT NOT NULL,
  expected_agent TEXT NOT NULL,
  actual_agent TEXT,
  outcome TEXT NOT NULL,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  error_message TEXT
);
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  icon TEXT,
  color TEXT,
  pinned INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS project_agent_overrides (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  agent_profile_id TEXT NOT NULL,
  removed INTEGER NOT NULL DEFAULT 0,
  overrides_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS project_agent_overrides_project_agent_idx
  ON project_agent_overrides (project_id, agent_profile_id);
CREATE TABLE IF NOT EXISTS session_filter_presets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'sessions',
  name TEXT NOT NULL,
  criteria_json TEXT NOT NULL DEFAULT '{}',
  is_default INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sidebar_labels (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#e5993e',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sidebar_label_assignments (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  label_id TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS sidebar_label_assignments_unique_idx
  ON sidebar_label_assignments (user_id, label_id, entity_type, entity_id);
CREATE TABLE IF NOT EXISTS bot_triggers (
  id TEXT PRIMARY KEY,
  bot_id TEXT NOT NULL REFERENCES bots(id),
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'webhook',
  event_filter TEXT,
  secret_hash TEXT NOT NULL,
  secret_enc TEXT,
  prompt_template TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1,
  last_triggered_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS bot_trigger_deliveries (
  id TEXT PRIMARY KEY,
  trigger_id TEXT NOT NULL,
  bot_id TEXT NOT NULL,
  event_type TEXT,
  status TEXT NOT NULL,
  http_status INTEGER NOT NULL DEFAULT 200,
  message_id TEXT,
  payload_preview TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL
);
`;

export function createDb(dbPath = process.env.ERNESTE_DB_PATH ?? 'erneste.sqlite') {
  const sqlite = new Database(dbPath, { create: true });
  sqlite.exec(BOOTSTRAP_SQL);
  const cols = sqlite.query('PRAGMA table_info(agent_profiles)').all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === 'description')) {
    sqlite.exec("ALTER TABLE agent_profiles ADD COLUMN description TEXT NOT NULL DEFAULT ''");
  }
  if (!cols.some((c) => c.name === 'meta_capabilities_json')) {
    sqlite.exec("ALTER TABLE agent_profiles ADD COLUMN meta_capabilities_json TEXT NOT NULL DEFAULT '[]'");
  }
  if (!cols.some((c) => c.name === 'guardian_review')) {
    sqlite.exec("ALTER TABLE agent_profiles ADD COLUMN guardian_review TEXT NOT NULL DEFAULT 'default'");
  }
  const sessCols = sqlite.query('PRAGMA table_info(chat_sessions)').all() as Array<{ name: string }>;
  if (!sessCols.some((c) => c.name === 'guardian_review')) {
    sqlite.exec('ALTER TABLE chat_sessions ADD COLUMN guardian_review INTEGER NOT NULL DEFAULT 1');
  }
  if (!sessCols.some((c) => c.name === 'router_id')) {
    sqlite.exec('ALTER TABLE chat_sessions ADD COLUMN router_id TEXT');
  }
  if (!sessCols.some((c) => c.name === 'preset_id')) {
    sqlite.exec('ALTER TABLE chat_sessions ADD COLUMN preset_id TEXT');
  }
  if (!sessCols.some((c) => c.name === 'routed_to_agent_id')) {
    sqlite.exec('ALTER TABLE chat_sessions ADD COLUMN routed_to_agent_id TEXT');
  }
  if (!sessCols.some((c) => c.name === 'compacted_summary')) {
    sqlite.exec('ALTER TABLE chat_sessions ADD COLUMN compacted_summary TEXT');
  }
  if (!sessCols.some((c) => c.name === 'compacted_at_message_id')) {
    sqlite.exec('ALTER TABLE chat_sessions ADD COLUMN compacted_at_message_id TEXT');
  }
  if (!sessCols.some((c) => c.name === 'project_id')) {
    sqlite.exec('ALTER TABLE chat_sessions ADD COLUMN project_id TEXT');
  }
  if (!sessCols.some((c) => c.name === 'archived')) {
    sqlite.exec('ALTER TABLE chat_sessions ADD COLUMN archived INTEGER NOT NULL DEFAULT 0');
  }
  const mcpCols = sqlite.query('PRAGMA table_info(remote_mcps)').all() as Array<{ name: string }>;
  const searchCols = sqlite.query('PRAGMA table_info(web_search_providers)').all() as Array<{ name: string }>;
  const pluginCols = sqlite.query('PRAGMA table_info(plugins)').all() as Array<{ name: string }>;
  if (!searchCols.some((c) => c.name === 'token_enc')) sqlite.exec('ALTER TABLE web_search_providers ADD COLUMN token_enc TEXT');
  if (!searchCols.some((c) => c.name === 'proxy_ref')) sqlite.exec('ALTER TABLE web_search_providers ADD COLUMN proxy_ref TEXT');
  if (!searchCols.some((c) => c.name === 'allow_insecure_certs')) sqlite.exec('ALTER TABLE web_search_providers ADD COLUMN allow_insecure_certs INTEGER NOT NULL DEFAULT 0');
  const registryCols = sqlite.query('PRAGMA table_info(plugin_registries)').all() as Array<{ name: string }>;
  if (!registryCols.some((c) => c.name === 'allow_insecure_certs')) sqlite.exec('ALTER TABLE plugin_registries ADD COLUMN allow_insecure_certs INTEGER NOT NULL DEFAULT 0');
  const skillSourceCols = sqlite.query('PRAGMA table_info(skill_sources)').all() as Array<{ name: string }>;
  if (skillSourceCols.length > 0 && !skillSourceCols.some((c) => c.name === 'allow_insecure_certs')) sqlite.exec('ALTER TABLE skill_sources ADD COLUMN allow_insecure_certs INTEGER NOT NULL DEFAULT 0');
  if (!mcpCols.some((c) => c.name === 'auth_mode')) {
    sqlite.exec("ALTER TABLE remote_mcps ADD COLUMN auth_mode TEXT NOT NULL DEFAULT 'none'");
  }
  if (!mcpCols.some((c) => c.name === 'auth_config_enc')) {
    sqlite.exec('ALTER TABLE remote_mcps ADD COLUMN auth_config_enc TEXT');
  }
  if (!mcpCols.some((c) => c.name === 'oauth_json')) {
    sqlite.exec("ALTER TABLE remote_mcps ADD COLUMN oauth_json TEXT NOT NULL DEFAULT '{}'");
  }
  if (!mcpCols.some((c) => c.name === 'proxy_ref')) {
    sqlite.exec('ALTER TABLE remote_mcps ADD COLUMN proxy_ref TEXT');
  }
  if (!mcpCols.some((c) => c.name === 'allow_insecure_certs')) {
    sqlite.exec('ALTER TABLE remote_mcps ADD COLUMN allow_insecure_certs INTEGER NOT NULL DEFAULT 0');
  }
  if (!pluginCols.some((c) => c.name === 'proxy_ref')) {
    sqlite.exec('ALTER TABLE plugins ADD COLUMN proxy_ref TEXT');
  }
  if (!pluginCols.some((c) => c.name === 'version')) {
    sqlite.exec('ALTER TABLE plugins ADD COLUMN version TEXT');
  }
  if (!pluginCols.some((c) => c.name === 'sha256')) {
    sqlite.exec('ALTER TABLE plugins ADD COLUMN sha256 TEXT');
  }
  if (!pluginCols.some((c) => c.name === 'registry_id')) {
    sqlite.exec('ALTER TABLE plugins ADD COLUMN registry_id TEXT');
  }
  if (!pluginCols.some((c) => c.name === 'trust_state')) {
    sqlite.exec('ALTER TABLE plugins ADD COLUMN trust_state TEXT');
  }
  if (!pluginCols.some((c) => c.name === 'publisher_key_id')) {
    sqlite.exec('ALTER TABLE plugins ADD COLUMN publisher_key_id TEXT');
  }
  const routerCols = sqlite.query('PRAGMA table_info(routers)').all() as { name: string }[];
  if (!routerCols.some((c) => c.name === 'agent_overrides_json')) {
    sqlite.exec("ALTER TABLE routers ADD COLUMN agent_overrides_json TEXT NOT NULL DEFAULT '{}'");
  }
  const tokenCols = sqlite.query('PRAGMA table_info(bearer_tokens)').all() as { name: string }[];
  if (!tokenCols.some((c) => c.name === 'token_type')) {
    sqlite.exec("ALTER TABLE bearer_tokens ADD COLUMN token_type TEXT NOT NULL DEFAULT 'mcp'");
  }
  if (!tokenCols.some((c) => c.name === 'user_id')) {
    sqlite.exec('ALTER TABLE bearer_tokens ADD COLUMN user_id TEXT');
  }
  if (!tokenCols.some((c) => c.name === 'scope')) {
    sqlite.exec("ALTER TABLE bearer_tokens ADD COLUMN scope TEXT NOT NULL DEFAULT 'full'");
  }
  if (!tokenCols.some((c) => c.name === 'session_id')) {
    sqlite.exec('ALTER TABLE bearer_tokens ADD COLUMN session_id TEXT');
  }
  const providerLoginCols = sqlite.query('PRAGMA table_info(harness_provider_logins)').all() as { name: string }[];
  if (providerLoginCols.length > 0 && !providerLoginCols.some((c) => c.name === 'base_url')) {
    sqlite.exec('ALTER TABLE harness_provider_logins ADD COLUMN base_url TEXT');
  }
  const filterPresetCols = sqlite.query('PRAGMA table_info(session_filter_presets)').all() as { name: string }[];
  if (filterPresetCols.length > 0 && !filterPresetCols.some((c) => c.name === 'scope')) {
    sqlite.exec("ALTER TABLE session_filter_presets ADD COLUMN scope TEXT NOT NULL DEFAULT 'sessions'");
  }
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS workspace_file_versions (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      message_id TEXT,
      path TEXT NOT NULL,
      version_number INTEGER NOT NULL,
      operation TEXT NOT NULL,
      before_content TEXT,
      after_content TEXT,
      diff_hunks_json TEXT NOT NULL,
      added_lines INTEGER NOT NULL DEFAULT 0,
      removed_lines INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_workspace_file_versions_session_path
      ON workspace_file_versions(session_id, path, version_number);
    CREATE INDEX IF NOT EXISTS idx_workspace_file_versions_message
      ON workspace_file_versions(message_id);
    CREATE TABLE IF NOT EXISTS wake_word_models (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      file_path TEXT NOT NULL,
      sha256 TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      default_threshold TEXT NOT NULL DEFAULT '0.5',
      engine TEXT NOT NULL DEFAULT 'openwakeword_onnx',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS voice_pipelines (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      is_default INTEGER NOT NULL DEFAULT 0,
      wake_word_ids_json TEXT NOT NULL DEFAULT '[]',
      wake_threshold_override TEXT,
      stt_provider_id TEXT,
      tts_provider_id TEXT,
      tts_voice TEXT,
      static_command_set_ids_json TEXT NOT NULL DEFAULT '[]',
      use_decision_classifier INTEGER NOT NULL DEFAULT 0,
      target_kind TEXT NOT NULL,
      target_json TEXT NOT NULL,
      permission_scope TEXT NOT NULL DEFAULT 'read_only_ask',
      sensitive_tools_json TEXT NOT NULL DEFAULT '[]',
      instructions_append TEXT,
      session_idle_timeout_ms INTEGER NOT NULL DEFAULT 600000,
      approval_timeout_ms INTEGER NOT NULL DEFAULT 90000,
      vad_silence_ms INTEGER NOT NULL DEFAULT 1200,
      max_capture_ms INTEGER NOT NULL DEFAULT 15000,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS voice_satellites (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      token_hash TEXT,
      pairing_code_hash TEXT,
      pairing_expires_at TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      enabled_pipeline_ids_json TEXT,
      capabilities_json TEXT NOT NULL DEFAULT '{}',
      last_seen_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS voice_satellite_sessions (
      id TEXT PRIMARY KEY,
      satellite_id TEXT NOT NULL,
      pipeline_id TEXT NOT NULL,
      resolved_agent_profile_id TEXT NOT NULL,
      session_id TEXT NOT NULL,
      last_active_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS views (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      creator_profile_id TEXT,
      project_id TEXT,
      session_id TEXT,
      has_query INTEGER NOT NULL DEFAULT 0,
      default_inputs_json TEXT NOT NULL DEFAULT '{}',
      tool_permissions_json TEXT NOT NULL DEFAULT '{}',
      schedule_json TEXT NOT NULL DEFAULT '{}',
      share_latest INTEGER NOT NULL DEFAULT 0,
      share_specific_versions INTEGER NOT NULL DEFAULT 0,
      public_slug TEXT UNIQUE,
      last_refreshed_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS view_cache_entries (
      id TEXT PRIMARY KEY,
      view_id TEXT NOT NULL,
      inputs_key TEXT NOT NULL,
      data_json TEXT NOT NULL,
      fetched_at TEXT NOT NULL,
      UNIQUE(view_id, inputs_key)
    );
    CREATE TABLE IF NOT EXISTS view_snapshots (
      id TEXT PRIMARY KEY,
      view_id TEXT NOT NULL,
      version_number INTEGER NOT NULL,
      commit_sha TEXT NOT NULL,
      bundle_code TEXT NOT NULL,
      frozen_data_json TEXT NOT NULL DEFAULT 'null',
      frozen_inputs_json TEXT NOT NULL DEFAULT '{}',
      share_token TEXT NOT NULL UNIQUE,
      revoked_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_view_snapshots_view_ver
      ON view_snapshots(view_id, version_number DESC);
  `);
  const dpCols = sqlite.query('PRAGMA table_info(direct_api_providers)').all() as { name: string }[];
  if (!dpCols.some((c) => c.name === 'warmup_config_json')) {
    sqlite.exec("ALTER TABLE direct_api_providers ADD COLUMN warmup_config_json TEXT NOT NULL DEFAULT '{}'");
  }
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS harness_connections (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      name TEXT NOT NULL,
      egress_domains_json TEXT NOT NULL DEFAULT '[]',
      usage_poll_minutes INTEGER NOT NULL DEFAULT 5,
      last_auth_json TEXT,
      added INTEGER NOT NULL DEFAULT 0,
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  const harnessConnCols = sqlite.query('PRAGMA table_info(harness_connections)').all() as Array<{ name: string }>;
  if (!harnessConnCols.some((c) => c.name === 'last_auth_json')) {
    sqlite.exec('ALTER TABLE harness_connections ADD COLUMN last_auth_json TEXT');
  }
  if (!harnessConnCols.some((c) => c.name === 'default_context_tier')) {
    sqlite.exec("ALTER TABLE harness_connections ADD COLUMN default_context_tier TEXT NOT NULL DEFAULT 'standard'");
  }
  const chatSessionCols = sqlite.query('PRAGMA table_info(chat_sessions)').all() as Array<{ name: string }>;
  if (!chatSessionCols.some((c) => c.name === 'context_tier_override')) {
    sqlite.exec('ALTER TABLE chat_sessions ADD COLUMN context_tier_override TEXT');
  }
  if (!chatSessionCols.some((c) => c.name === 'harness_session_id')) {
    sqlite.exec('ALTER TABLE chat_sessions ADD COLUMN harness_session_id TEXT');
  }
  if (!chatSessionCols.some((c) => c.name === 'paused_reason')) {
    sqlite.exec('ALTER TABLE chat_sessions ADD COLUMN paused_reason TEXT');
  }
  if (!chatSessionCols.some((c) => c.name === 'paused_at')) {
    sqlite.exec('ALTER TABLE chat_sessions ADD COLUMN paused_at TEXT');
  }
  if (!chatSessionCols.some((c) => c.name === 'summary')) {
    sqlite.exec('ALTER TABLE chat_sessions ADD COLUMN summary TEXT');
  }
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS harness_model_preferences (
      connection_id TEXT NOT NULL,
      model_id TEXT NOT NULL,
      context_tier TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (connection_id, model_id)
    );
  `);
  const existingConnCount = (sqlite.query('SELECT COUNT(*) as c FROM harness_connections').get() as { c: number }).c;
  if (existingConnCount === 0) {
    const addedRow = sqlite.query("SELECT value FROM app_settings WHERE key = 'added_harnesses'").get() as { value?: string } | null;
    let addedList: string[] = [];
    try {
      const parsed = JSON.parse(addedRow?.value ?? '[]');
      if (Array.isArray(parsed)) addedList = parsed.filter((x): x is string => typeof x === 'string');
    } catch {}
    const now = new Date().toISOString();
    const defaults: Array<[string, string]> = [
      ['codex', 'Codex'],
      ['antigravity', 'Antigravity'],
      ['claude', 'Claude Code'],
      ['opencode', 'OpenCode'],
      ['pi', 'Pi'],
      ['fx', 'fx'],
    ];
    for (const [id, name] of defaults) {
      sqlite
        .query(
          'INSERT OR IGNORE INTO harness_connections (id, kind, name, egress_domains_json, usage_poll_minutes, added, is_default, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        )
        .run(id, id, name, '[]', 5, addedList.includes(id) ? 1 : 0, 1, now, now);
    }
  }
  const toolPolicyCols = sqlite.query('PRAGMA table_info(tool_policies)').all() as Array<{ name: string }>;
  if (!toolPolicyCols.some((c) => c.name === 'icon')) {
    sqlite.exec('ALTER TABLE tool_policies ADD COLUMN icon TEXT');
  }
  if (!toolPolicyCols.some((c) => c.name === 'parent_policy_id')) {
    sqlite.exec('ALTER TABLE tool_policies ADD COLUMN parent_policy_id TEXT');
  }
  if (!toolPolicyCols.some((c) => c.name === 'default_context_tier')) {
    sqlite.exec('ALTER TABLE tool_policies ADD COLUMN default_context_tier TEXT');
  }
  if (!toolPolicyCols.some((c) => c.name === 'fallback_action')) {
    sqlite.exec("ALTER TABLE tool_policies ADD COLUMN fallback_action TEXT NOT NULL DEFAULT 'allow'");
  }
  if (!toolPolicyCols.some((c) => c.name === 'is_default')) {
    sqlite.exec('ALTER TABLE tool_policies ADD COLUMN is_default INTEGER NOT NULL DEFAULT 0');
  }

  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS sandbox_proxy_profiles (
      connection_id TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL DEFAULT 0,
      token_hash TEXT,
      token_prefix TEXT,
      allowed_providers_json TEXT NOT NULL DEFAULT '{}',
      revoked_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  const db = drizzle(sqlite, { schema });
  seedDefaults(db);
  migrateLegacyPermissionsToDefaultPolicy(sqlite);
  return db;
}

export const META_CAPABILITY_TO_TOOL: Record<string, string> = {
  'profiles.read': 'erneste-meta.list_profiles',
  'profiles.write': 'erneste-meta.upsert_profile',
  'tools.read': 'erneste-meta.list_tools',
  'tools.write': 'erneste-meta.manage_tools',
  'connectors.read': 'erneste-meta.list_connectors',
  'permissions.read': 'erneste-meta.list_permissions',
  'permissions.write': 'erneste-meta.manage_permissions',
};

/**
 * Idempotently converts legacy per-agent `permission_rules` and
 * `meta_capabilities_json` into a default Tool Policy named "Default"
 * for any Agent Profile that does not yet have any Tool Policies.
 */
export function migrateLegacyPermissionsToDefaultPolicy(sqlite: Database): number {
  const agentsWithoutPolicies = sqlite
    .query(
      `SELECT ap.id, ap.meta_capabilities_json
       FROM agent_profiles ap
       WHERE NOT EXISTS (
         SELECT 1 FROM tool_policies tp WHERE tp.agent_profile_id = ap.id
       )`,
    )
    .all() as Array<{ id: string; meta_capabilities_json: string | null }>;

  if (agentsWithoutPolicies.length === 0) return 0;

  const selectRules = sqlite.query(
    'SELECT tool_pattern, action FROM permission_rules WHERE agent_profile_id = ?',
  );
  const insertPolicy = sqlite.query(
    `INSERT OR IGNORE INTO tool_policies
      (id, agent_profile_id, name, icon, parent_policy_id, default_context_tier, fallback_action, is_default, created_at, updated_at)
     VALUES (?, ?, 'Default', NULL, NULL, NULL, ?, 1, ?, ?)`,
  );
  const insertRule = sqlite.query(
    `INSERT OR IGNORE INTO tool_policy_rules (id, policy_id, tool_pattern, action_override)
     VALUES (?, ?, ?, ?)`,
  );

  const now = new Date().toISOString();
  let migratedCount = 0;

  sqlite.transaction(() => {
    for (const agent of agentsWithoutPolicies) {
      const legacyRules = selectRules.all(agent.id) as Array<{
        tool_pattern: string;
        action: string;
      }>;

      let metaCaps: string[] = [];
      try {
        const parsed = JSON.parse(agent.meta_capabilities_json || '[]');
        if (Array.isArray(parsed)) {
          metaCaps = parsed.filter((c): c is string => typeof c === 'string');
        }
      } catch {
        metaCaps = [];
      }

      const combined = new Map<string, 'allow' | 'ask' | 'deny'>();
      for (const r of legacyRules) {
        const action =
          r.action === 'allow' || r.action === 'ask' || r.action === 'deny'
            ? r.action
            : 'ask';
        combined.set(r.tool_pattern, action);
      }
      for (const cap of metaCaps) {
        const toolPattern = META_CAPABILITY_TO_TOOL[cap];
        if (toolPattern && !combined.has(toolPattern)) {
          combined.set(toolPattern, 'allow');
        }
      }

      if (combined.size === 0) continue;

      const actions = new Set(combined.values());
      const fallbackAction: 'allow' | 'ask' | 'deny' =
        actions.size === 1 ? [...actions][0] : 'ask';

      const policyId = `tp-default-${agent.id}`;
      insertPolicy.run(policyId, agent.id, fallbackAction, now, now);

      let idx = 0;
      for (const [toolPattern, action] of combined.entries()) {
        const override = action === fallbackAction ? null : action;
        insertRule.run(`${policyId}-r${idx++}`, policyId, toolPattern, override);
      }
      migratedCount++;
    }
  })();

  return migratedCount;
}

export type ErnesteDb = ReturnType<typeof createDb>;

function seedDefaults(db: ReturnType<typeof drizzle<typeof schema>>) {
  const existing = db.select().from(schema.agentProfiles).all();
  if (existing.length > 0) return;

  const now = new Date().toISOString();
  db.insert(schema.agentProfiles)
    .values([
      {
        id: 'agent-research',
        name: 'Research',
        hatColor: '#d9622b',
        hatGlyph: 'search',
        defaultHarness: 'antigravity',
        defaultModel: 'gemini-4-neon',
        contextTier: 'full',
        instructions: 'Use web_search for technical discovery and cite sources concisely.',
        pinned: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'agent-smart-home',
        name: 'Smart Home',
        hatColor: '#2f855a',
        hatGlyph: 'home',
        defaultHarness: 'opencode',
        defaultModel: 'opencode/deepseek-v4.1-flash-free',
        contextTier: 'standard',
        instructions: 'Confirm state changes before modifying physical devices.',
        pinned: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'agent-kb',
        name: 'Knowledge Base',
        hatColor: '#3182ce',
        hatGlyph: 'book',
        defaultHarness: 'codex',
        defaultModel: 'gpt-6.1-terra',
        contextTier: 'compact',
        instructions: 'Keep notes structured in Markdown with clear headings.',
        pinned: true,
        createdAt: now,
        updatedAt: now,
      },
    ])
    .run();

  db.insert(schema.permissionRules)
    .values([
      { id: 'rule-1', agentProfileId: 'agent-research', toolPattern: 'web_search', action: 'allow', createdAt: now },
      { id: 'rule-2', agentProfileId: 'agent-research', toolPattern: 'obsidian.*', action: 'ask', createdAt: now },
      { id: 'rule-3', agentProfileId: 'agent-smart-home', toolPattern: 'smart_home.list_devices', action: 'allow', createdAt: now },
      { id: 'rule-4', agentProfileId: 'agent-smart-home', toolPattern: 'smart_home.set_device_state', action: 'ask', createdAt: now },
    ])
    .run();

  db.insert(schema.chatSessions)
    .values([
      {
        id: 'session-firecrawl-exa',
        agentProfileId: 'agent-research',
        title: 'Compare Firecrawl vs Exa MCP',
        harness: 'antigravity',
        model: 'gemini-4-neon',
        thinkingLevel: 'Low',
        contextTier: 'full',
        createdAt: now,
        updatedAt: now,
      },
    ])
    .run();

  db.insert(schema.messages)
    .values([
      {
        id: 'msg-1',
        sessionId: 'session-firecrawl-exa',
        role: 'user',
        content: 'Compare Firecrawl free MCP and Exa free MCP for our Erneste web_search provider, then append the summary to my Obsidian Erneste note.',
        createdAt: now,
      },
      {
        id: 'msg-2',
        sessionId: 'session-firecrawl-exa',
        role: 'assistant',
        content:
          'Both complement SearXNG well inside Erneste’s provider-agnostic `web_search` facade:\n- **Exa free MCP** excels at semantic/neural discovery and finding high-signal technical docs.\n- **Firecrawl free MCP** excels at clean Markdown extraction and scraping JS-heavy pages.',
        toolCallsJson: JSON.stringify([
          {
            id: 'tc-1',
            toolName: 'web_search',
            permission: 'allow',
            provider: 'SearXNG',
            summary: '4 results · 340ms',
          },
        ]),
        createdAt: now,
      },
    ])
    .run();

  db.insert(schema.approvalRequests)
    .values([
      {
        id: 'appr-1',
        sessionId: 'session-firecrawl-exa',
        agentProfileId: 'agent-research',
        toolName: 'execute -> obsidian.append_note',
        argsJson: JSON.stringify({
          path: 'Projects/Erneste.md',
          section: 'Web Search',
          content: '## Search Providers...',
        }),
        status: 'pending',
        expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
        createdAt: now,
      },
    ])
    .run();

  db.insert(schema.plugins)
    .values([
      { id: 'plugin-obsidian', name: 'obsidian', enabled: true, configJson: JSON.stringify({ vaultPath: '/notes' }), createdAt: now },
      { id: 'plugin-home-assistant', name: 'home-assistant', enabled: false, configJson: JSON.stringify({ endpoint: 'http://homeassistant.local:8123' }), createdAt: now },
    ])
    .run();

  db.insert(schema.webSearchProviders)
    .values([
      { id: 'ws-searxng', kind: 'searxng', name: 'SearXNG (Self-Hosted)', endpoint: 'http://searxng.home.lab', active: true, createdAt: now },
      { id: 'ws-firecrawl', kind: 'firecrawl', name: 'Firecrawl Free MCP', endpoint: 'https://mcp.firecrawl.dev/v2/mcp', active: false, createdAt: now },
      { id: 'ws-exa', kind: 'exa', name: 'Exa Free MCP', endpoint: 'https://mcp.exa.ai/mcp', active: false, createdAt: now },
    ])
    .run();
}
