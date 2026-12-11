import { z } from 'zod';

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
export const SessionSchema = z.object({ id, agentProfileId: id, title: z.string(), harness: HarnessTypeSchema, model: z.string(), thinkingLevel: z.string(), contextTier: ContextTierSchema, createdAt: timestamp, updatedAt: timestamp });
export type Session = z.infer<typeof SessionSchema>;
export const MessageSchema = z.object({ id, sessionId: id, role: z.enum(['user', 'assistant', 'system']), content: z.string(), toolCalls: z.array(z.unknown()), createdAt: timestamp });
export type Message = z.infer<typeof MessageSchema>;
export const ApprovalRequestSchema = z.object({ id, sessionId: id, agentProfileId: id, toolName: z.string(), argsJson: z.string(), status: z.enum(['pending', 'approved_once', 'approved_session', 'denied', 'expired']), expiresAt: timestamp, createdAt: timestamp });
export type ApprovalRequest = z.infer<typeof ApprovalRequestSchema>;
export const PermissionRuleSchema = z.object({ id, agentProfileId: id, toolPattern: z.string(), action: z.enum(['allow', 'ask', 'deny']), createdAt: timestamp });
export type PermissionRule = z.infer<typeof PermissionRuleSchema>;

export const AuditLogEntrySchema = z.object({ id, agentProfileId: id, sessionId: id.optional(), toolName: z.string(), action: z.string(), createdAt: timestamp });
export type AuditLogEntry = z.infer<typeof AuditLogEntrySchema>;
export const RemoteMcpConfigSchema = z.object({ id, name: z.string(), url: z.string(), enabled: z.boolean() });
export type RemoteMcpConfig = z.infer<typeof RemoteMcpConfigSchema>;
export const PluginConfigSchema = z.object({ id, name: z.string(), enabled: z.boolean(), config: z.record(z.string(), z.unknown()) });
export type PluginConfig = z.infer<typeof PluginConfigSchema>;
export const WebSearchConfigSchema = z.object({ id, name: z.string(), provider: z.enum(['searxng', 'firecrawl', 'exa']), enabled: z.boolean(), config: z.record(z.string(), z.unknown()) });
export type WebSearchConfig = z.infer<typeof WebSearchConfigSchema>;
export const ConnectorRecordSchema = z.object({ id, name: z.string(), online: z.boolean(), tools: z.array(z.string()), createdAt: timestamp });
export type ConnectorRecord = z.infer<typeof ConnectorRecordSchema>;
export const ExternalBearerTokenSchema = z.object({ id, agentProfileId: id, name: z.string(), createdAt: timestamp });
export type ExternalBearerToken = z.infer<typeof ExternalBearerTokenSchema>;
export const HarnessAuthStatusSchema = z.object({ harness: HarnessTypeSchema, authenticated: z.boolean() });
export type HarnessAuthStatus = z.infer<typeof HarnessAuthStatusSchema>;

export const SkillSourceKindSchema = z.enum(['manual', 'git']);
export type SkillSourceKind = z.infer<typeof SkillSourceKindSchema>;

export const SkillSourceSchema = z.object({
  id,
  name: z.string().min(1),
  kind: SkillSourceKindSchema,
  repoUrl: z.string().nullable(),
  branch: z.string().nullable(),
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
