import { z } from 'zod';
export * from './diff';

export const ContextTierSchema = z.enum(['compact', 'standard', 'full']);
export type ContextTier = z.infer<typeof ContextTierSchema>;
export const HarnessTypeSchema = z.enum(['opencode', 'antigravity', 'codex', 'fx', 'pi', 'claude']);
export type HarnessType = z.infer<typeof HarnessTypeSchema>;
export const MetaCapabilitySchema = z.enum([
  'profiles.read',
  'profiles.write',
  'tools.read',
  'tools.write',
  'connectors.read',
  'permissions.read',
  'permissions.write',
]);
export type MetaCapability = z.infer<typeof MetaCapabilitySchema>;
const id = z.string().min(1);
const timestamp = z.string();
export const AgentProfileSchema = z.object({ id, name: z.string().min(1), hatColor: z.string(), hatGlyph: z.string(), defaultHarness: HarnessTypeSchema, defaultModel: z.string(), contextTier: ContextTierSchema, instructions: z.string(), metaCapabilities: z.array(MetaCapabilitySchema).default([]), pinned: z.boolean(), createdAt: timestamp, updatedAt: timestamp });
export type AgentProfile = z.infer<typeof AgentProfileSchema>;
export const SessionSchema = z.object({ id, agentProfileId: id, projectId: z.string().nullable().optional(), archived: z.boolean().optional(), title: z.string(), harness: HarnessTypeSchema, model: z.string(), thinkingLevel: z.string(), contextTier: ContextTierSchema, createdAt: timestamp, updatedAt: timestamp });
export type Session = z.infer<typeof SessionSchema>;
export const ProjectSchema = z.object({
  id,
  name: z.string().min(1),
  description: z.string().default(''),
  icon: z.string().nullable().optional(),
  color: z.string().nullable().optional(),
  pinned: z.boolean().default(false),
  archived: z.boolean().default(false),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type Project = z.infer<typeof ProjectSchema>;
export const ProjectAgentOverrideFieldsSchema = z.object({
  name: z.string().min(1).nullable().optional(),
  description: z.string().nullable().optional(),
  hatColor: z.string().nullable().optional(),
  hatGlyph: z.string().nullable().optional(),
  defaultHarness: HarnessTypeSchema.nullable().optional(),
  defaultModel: z.string().nullable().optional(),
  contextTier: ContextTierSchema.nullable().optional(),
  guardianReview: z.string().nullable().optional(),
  instructions: z.string().nullable().optional(),
});
export type ProjectAgentOverrideFields = z.infer<typeof ProjectAgentOverrideFieldsSchema>;
export const ProjectAgentOverrideSchema = z.object({
  id,
  projectId: id,
  agentProfileId: id,
  removed: z.boolean().default(false),
  overrides: ProjectAgentOverrideFieldsSchema.nullable().optional(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type ProjectAgentOverride = z.infer<typeof ProjectAgentOverrideSchema>;
export const SessionStatusSchema = z.enum(['active', 'idle', 'waiting_approval', 'archived']);
export type SessionStatus = z.infer<typeof SessionStatusSchema>;
export const FilterPresetScopeSchema = z.enum(['sessions', 'bots', 'agents', 'projects']);
export type FilterPresetScope = z.infer<typeof FilterPresetScopeSchema>;
export const SessionSortOrderSchema = z.enum(['updated_desc', 'created_desc', 'created_asc', 'title_asc']);
export type SessionSortOrder = z.infer<typeof SessionSortOrderSchema>;
export const LabelEntityTypeSchema = z.enum(['session', 'project', 'bot', 'agent']);
export type LabelEntityType = z.infer<typeof LabelEntityTypeSchema>;
export const SidebarLabelSchema = z.object({
  id,
  userId: id,
  name: z.string().min(1),
  color: z.string().min(1),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type SidebarLabel = z.infer<typeof SidebarLabelSchema>;
export const SidebarLabelAssignmentSchema = z.object({
  id,
  userId: id,
  labelId: id,
  entityType: LabelEntityTypeSchema,
  entityId: id,
  createdAt: timestamp,
});
export type SidebarLabelAssignment = z.infer<typeof SidebarLabelAssignmentSchema>;
export const SessionFilterCriteriaSchema = z.object({
  projectIds: z.array(z.string()).optional(),
  agentProfileIds: z.array(z.string()).optional(),
  statuses: z.array(SessionStatusSchema).optional(),
  labelIds: z.array(z.string()).optional(),
  keyword: z.string().optional(),
  sortOrder: SessionSortOrderSchema.optional(),
  harnesses: z.array(z.string()).optional(),
  contextTiers: z.array(ContextTierSchema).optional(),
  overriddenOnly: z.boolean().optional(),
});
export type SessionFilterCriteria = z.infer<typeof SessionFilterCriteriaSchema>;
export const SessionFilterPresetSchema = z.object({
  id,
  userId: id,
  scope: FilterPresetScopeSchema.default('sessions'),
  name: z.string().min(1),
  criteria: SessionFilterCriteriaSchema,
  isDefault: z.boolean().default(false),
  sortOrder: z.number().int().default(0),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type SessionFilterPreset = z.infer<typeof SessionFilterPresetSchema>;
export const LibraryFileSchema = z.object({
  path: z.string(),
  name: z.string(),
  size: z.number().int().nonnegative(),
  mimeType: z.string(),
  updatedAt: timestamp,
  scope: z.enum(['project', 'session']),
  ownerId: id,
  projectId: z.string().nullable().optional(),
  sessionId: z.string().nullable().optional(),
});
export type LibraryFile = z.infer<typeof LibraryFileSchema>;
export const MessageSchema = z.object({ id, sessionId: id, role: z.enum(['user', 'assistant', 'system']), content: z.string(), toolCalls: z.array(z.unknown()), createdAt: timestamp });
export type Message = z.infer<typeof MessageSchema>;
export const ApprovalRequestSchema = z.object({ id, sessionId: id, agentProfileId: id, toolName: z.string(), argsJson: z.string(), status: z.enum(['pending', 'approved_once', 'approved_session', 'denied', 'expired']), expiresAt: timestamp, createdAt: timestamp });
export type ApprovalRequest = z.infer<typeof ApprovalRequestSchema>;
export const PermissionRuleSchema = z.object({ id, agentProfileId: id, toolPattern: z.string(), action: z.enum(['allow', 'ask', 'deny']), createdAt: timestamp });
export type PermissionRule = z.infer<typeof PermissionRuleSchema>;

export const ToolAccessKindSchema = z.enum(['read', 'write', 'destructive']);
export type ToolAccessKind = z.infer<typeof ToolAccessKindSchema>;

export const ToolPolicyQuickModeSchema = z.enum(['read-only', 'ask', 'write']);
export type ToolPolicyQuickMode = z.infer<typeof ToolPolicyQuickModeSchema>;

export const ToolPolicyRuleSchema = z.object({
  id,
  policyId: id,
  toolPattern: z.string(),
  actionOverride: z.enum(['allow', 'ask', 'deny']).nullable().optional(),
});
export type ToolPolicyRule = z.infer<typeof ToolPolicyRuleSchema>;

export const ToolPolicySchema = z.object({
  id,
  agentProfileId: id,
  name: z.string(),
  icon: z.string().nullable().optional(),
  parentPolicyId: z.string().nullable().optional(),
  defaultContextTier: ContextTierSchema.nullable().optional(),
  fallbackAction: z.enum(['allow', 'ask', 'deny']),
  isDefault: z.boolean(),
  rules: z.array(ToolPolicyRuleSchema).default([]),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type ToolPolicy = z.infer<typeof ToolPolicySchema>;

export const RouterAgentOverrideSchema = z.object({
  harness: HarnessTypeSchema.nullable().optional(),
  model: z.string().nullable().optional(),
  toolPolicyId: z.string().nullable().optional(),
});
export type RouterAgentOverride = z.infer<typeof RouterAgentOverrideSchema>;

export const HarnessHookTriggerSchema = z.enum(['on_connect', 'on_stop', 'on_model_select']);
export type HarnessHookTrigger = z.infer<typeof HarnessHookTriggerSchema>;

export const HarnessHookActionSchema = z.enum(['preload_model', 'unload_model', 'http_webhook']);
export type HarnessHookAction = z.infer<typeof HarnessHookActionSchema>;

export const HarnessHookSchema = z.object({
  id,
  connectionId: z.string(),
  name: z.string().min(1),
  enabled: z.boolean().default(true),
  trigger: HarnessHookTriggerSchema,
  modelPattern: z.string().nullable().optional(),
  action: HarnessHookActionSchema,
  providerId: z.string().nullable().optional(),
  model: z.string().nullable().optional(),
  webhookUrl: z.string().nullable().optional(),
  webhookMethod: z.enum(['POST', 'PUT', 'GET', 'PATCH', 'DELETE']).default('POST'),
  webhookHeaders: z.record(z.string(), z.string()).default({}),
  webhookBodyTemplate: z.string().nullable().optional(),
  timeoutMs: z.number().int().min(500).max(60_000).default(10_000),
  lastStatus: z.enum(['ok', 'error']).nullable().optional(),
  lastDurationMs: z.number().int().nullable().optional(),
  lastError: z.string().nullable().optional(),
  lastRunAt: z.string().nullable().optional(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type HarnessHook = z.infer<typeof HarnessHookSchema>;

export const AuditLogEntrySchema = z.object({ id, agentProfileId: id, sessionId: id.optional(), toolName: z.string(), action: z.string(), createdAt: timestamp });
export type AuditLogEntry = z.infer<typeof AuditLogEntrySchema>;
export const RemoteMcpConfigSchema = z.object({ id, name: z.string(), url: z.string(), enabled: z.boolean(), icon: z.string().nullable().optional() });
export type RemoteMcpConfig = z.infer<typeof RemoteMcpConfigSchema>;
export const PluginConfigSchema = z.object({ id, name: z.string(), enabled: z.boolean(), icon: z.string().nullable().optional(), config: z.record(z.string(), z.unknown()) });
export type PluginConfig = z.infer<typeof PluginConfigSchema>;
export const WebSearchConfigSchema = z.object({ id, name: z.string(), provider: z.enum(['searxng', 'firecrawl', 'exa']), enabled: z.boolean(), config: z.record(z.string(), z.unknown()) });
export type WebSearchConfig = z.infer<typeof WebSearchConfigSchema>;
export const ConnectorRecordSchema = z.object({ id, name: z.string(), online: z.boolean(), tools: z.array(z.string()), createdAt: timestamp });
export type ConnectorRecord = z.infer<typeof ConnectorRecordSchema>;
export const ExternalBearerTokenSchema = z.object({ id, agentProfileId: id, name: z.string(), createdAt: timestamp });
export type ExternalBearerToken = z.infer<typeof ExternalBearerTokenSchema>;
export const HarnessAuthStatusSchema = z.object({ harness: HarnessTypeSchema, authenticated: z.boolean() });
export type HarnessAuthStatus = z.infer<typeof HarnessAuthStatusSchema>;

// Scheduled Tasks (#15)
export const ScheduleTargetTypeSchema = z.enum(['bot', 'agent']);
export type ScheduleTargetType = z.infer<typeof ScheduleTargetTypeSchema>;
export const ScheduleKindSchema = z.enum(['once', 'interval', 'cron']);
export type ScheduleKind = z.infer<typeof ScheduleKindSchema>;
export const SessionModeSchema = z.enum(['fresh', 'reused']);
export type SessionMode = z.infer<typeof SessionModeSchema>;
export const DeliveryRuleSchema = z.enum(['always', 'on_change', 'only_needs_you']);
export type DeliveryRule = z.infer<typeof DeliveryRuleSchema>;
export const ScheduledTaskStateSchema = z.enum(['upcoming', 'in_progress', 'needs_you', 'done', 'paused']);
export type ScheduledTaskState = z.infer<typeof ScheduledTaskStateSchema>;
export const TaskRunStatusSchema = z.enum(['running', 'succeeded', 'failed', 'cancelled', 'needs_you', 'dry_run']);
export type TaskRunStatus = z.infer<typeof TaskRunStatusSchema>;
export const CompactionStatusSchema = z.enum(['yes', 'unsupported', 'skipped', 'failed']);
export type CompactionStatus = z.infer<typeof CompactionStatusSchema>;
export const BlockerActionTypeSchema = z.enum(['approve_once', 'answer', 'reconnect']);
export type BlockerActionType = z.infer<typeof BlockerActionTypeSchema>;

export const ScheduledTaskSchema = z.object({
  id,
  title: z.string().min(1),
  targetType: ScheduleTargetTypeSchema,
  targetId: id,
  projectId: z.string().nullable().default(null),
  scheduleKind: ScheduleKindSchema,
  scheduleExpr: z.string().min(1),
  timezone: z.string().min(1).default('UTC'),
  instructions: z.string().default(''),
  goalLabel: z.string().nullable().default(null),
  sessionMode: SessionModeSchema.default('fresh'),
  reusedSessionId: z.string().nullable().default(null),
  deliveryRule: DeliveryRuleSchema.default('on_change'),
  enabled: z.boolean().default(true),
  state: ScheduledTaskStateSchema.default('upcoming'),
  nextRunAt: z.string().nullable().default(null),
  lastRunAt: z.string().nullable().default(null),
  lastOutputHash: z.string().nullable().default(null),
  blockerKind: BlockerActionTypeSchema.nullable().default(null),
  blockerMessage: z.string().nullable().default(null),
  createdBy: z.enum(['user', 'bot']).default('user'),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type ScheduledTask = z.infer<typeof ScheduledTaskSchema>;

export const TaskRunSchema = z.object({
  id,
  taskId: id,
  sessionId: z.string().nullable().default(null),
  status: TaskRunStatusSchema,
  missedCount: z.number().int().min(0).default(0),
  notified: z.boolean().default(false),
  compacted: CompactionStatusSchema.default('skipped'),
  outputSummary: z.string().nullable().default(null),
  errorMessage: z.string().nullable().default(null),
  startedAt: timestamp,
  finishedAt: z.string().nullable().default(null),
});
export type TaskRun = z.infer<typeof TaskRunSchema>;

// Bots & Notifications (#18)
export const BotSubagentStatusSchema = z.enum(['running', 'waiting', 'completed', 'stopped', 'failed']);
export type BotSubagentStatus = z.infer<typeof BotSubagentStatusSchema>;
export const NotificationKindSchema = z.enum(['info', 'change', 'needs_you', 'error']);
export type NotificationKind = z.infer<typeof NotificationKindSchema>;

export const BotSchema = z.object({
  id,
  name: z.string().min(1),
  description: z.string().default(''),
  hatColor: z.string().default('#d9622b'),
  hatGlyph: z.string().default('bot'),
  projectId: z.string().nullable().default(null),
  agentProfileId: z.string().nullable().default(null),
  defaultHarness: HarnessTypeSchema.default('antigravity'),
  defaultModel: z.string().default('gemini-4-neon'),
  contextTier: ContextTierSchema.default('full'),
  instructions: z.string().default(''),
  allowedTools: z.array(z.string()).default([]),
  mainSessionId: id,
  maxConcurrentSubagents: z.number().int().min(1).max(32).default(4),
  pinned: z.boolean().default(false),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type Bot = z.infer<typeof BotSchema>;

export const BotSubagentThreadSchema = z.object({
  id,
  botId: id,
  sessionId: id,
  title: z.string().min(1),
  status: BotSubagentStatusSchema.default('running'),
  allowedTools: z.array(z.string()).default([]),
  summary: z.string().nullable().default(null),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type BotSubagentThread = z.infer<typeof BotSubagentThreadSchema>;

export const NotificationSchema = z.object({
  id,
  userId: z.string().nullable().default(null),
  botId: z.string().nullable().default(null),
  taskId: z.string().nullable().default(null),
  runId: z.string().nullable().default(null),
  kind: NotificationKindSchema.default('info'),
  title: z.string().min(1),
  body: z.string().default(''),
  actionType: BlockerActionTypeSchema.nullable().default(null),
  readAt: z.string().nullable().default(null),
  createdAt: timestamp,
});
export type Notification = z.infer<typeof NotificationSchema>;
export * from './model-resolver';
export * from './test-pipelines';

export const SkillSourceKindSchema = z.enum(['manual', 'git', 'builtin']);
export type SkillSourceKind = z.infer<typeof SkillSourceKindSchema>;

export const SkillSourceSchema = z.object({
  id,
  name: z.string().min(1),
  kind: SkillSourceKindSchema,
  repoUrl: z.string().nullable(),
  branch: z.string().nullable(),
  allowInsecureCerts: z.boolean().optional(),
  hasToken: z.boolean(),
  pinnedCommit: z.string().nullable(),
  latestCommit: z.string().nullable(),
  lastCheckedAt: z.string().nullable(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type SkillSource = z.infer<typeof SkillSourceSchema>;

export const SkillSchema = z.object({
  id,
  sourceId: id,
  slug: z.string().min(1),
  name: z.string().min(1),
  description: z.string(),
  content: z.string(),
  sourcePath: z.string().nullable(),
  minContextTier: ContextTierSchema,
  pinnedCommit: z.string().nullable(),
  isBuiltin: z.boolean().optional(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type Skill = z.infer<typeof SkillSchema>;

export const SkillAssignmentOwnerTypeSchema = z.enum(['agent', 'bot']);
export type SkillAssignmentOwnerType = z.infer<typeof SkillAssignmentOwnerTypeSchema>;

export const SkillAssignmentSchema = z.object({
  id,
  ownerType: SkillAssignmentOwnerTypeSchema,
  ownerId: id,
  skillId: id,
  createdAt: timestamp,
});
export type SkillAssignment = z.infer<typeof SkillAssignmentSchema>;

export const SkillDiffEntrySchema = z.object({
  slug: z.string(),
  sourcePath: z.string(),
  status: z.enum(['added', 'modified', 'removed']),
  diff: z.string(),
});
export type SkillDiffEntry = z.infer<typeof SkillDiffEntrySchema>;

export const SkillUpdateCheckSchema = z.object({
  sourceId: id,
  hasUpdate: z.boolean(),
  pinnedCommit: z.string().nullable(),
  latestCommit: z.string().nullable(),
  diffs: z.array(SkillDiffEntrySchema),
});
export type SkillUpdateCheck = z.infer<typeof SkillUpdateCheckSchema>;
