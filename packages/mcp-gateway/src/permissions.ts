export type Decision = 'allow' | 'ask' | 'deny';
export interface Rule {
  pattern: string;
  decision: Decision;
}
export interface ProfilePolicy {
  rules: Rule[];
  defaultDecision?: Decision;
}

export interface ToolPolicyRuleInput {
  toolPattern: string;
  actionOverride?: Decision | null;
}

export interface ToolPolicyInput {
  id: string;
  parentPolicyId?: string | null;
  fallbackAction: Decision;
  rules: ToolPolicyRuleInput[];
}

export type ToolPolicyQuickMode = 'read-only' | 'ask' | 'write';
export type ToolAccessKind = 'read' | 'write' | 'destructive';
export type VoicePermissionScope = 'read_only_ask' | 'read_only_deny' | 'inherit';

function matchesGlob(pattern: string, value: string): boolean {
  const escaped = pattern
    .split('*')
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${escaped}$`).test(value);
}

/**
 * Overlay a voice permission scope onto a resolved base ProfilePolicy.
 * - `inherit`: returns the base policy unchanged.
 * - `read_only_ask`: `deny` stays `deny`; explicitly `read` tools keep their base
 *   decision unless matched by `sensitiveTools` (escalated `allow` -> `ask`);
 *   `write`, `destructive`, and untagged tools escalate `allow` -> `ask` (fail-closed).
 * - `read_only_deny`: same classification, escalating non-read/untagged/sensitive to `deny`.
 */
export function applyVoicePermissionScope(
  basePolicy: ProfilePolicy,
  options: {
    scope: VoicePermissionScope;
    sensitiveTools?: string[];
    toolAccessMap?: ReadonlyMap<string, ToolAccessKind>;
  },
): ProfilePolicy {
  if (options.scope === 'inherit') {
    return basePolicy;
  }

  const sensitivePatterns = (options.sensitiveTools ?? [])
    .map((p) => p.trim())
    .filter(Boolean);
  const escalateTo: Decision = options.scope === 'read_only_deny' ? 'deny' : 'ask';
  const toolAccessMap = options.toolAccessMap;

  const isSensitive = (toolName: string) =>
    sensitivePatterns.some((pattern) => matchesGlob(pattern, toolName));

  const overlayRules: Rule[] = [
    ...sensitivePatterns.map((pattern) => ({
      pattern,
      decision: escalateTo,
    })),
    ...basePolicy.rules.map((rule) => {
      if (rule.decision === 'deny') return rule;
      if (isSensitive(rule.pattern)) {
        return { pattern: rule.pattern, decision: escalateTo };
      }
      const access = toolAccessMap?.get(rule.pattern);
      if (access === 'read') {
        return rule;
      }
      // write, destructive, or untagged tools fail closed under voice overlay
      if (rule.decision === 'allow') {
        return { pattern: rule.pattern, decision: escalateTo };
      }
      return rule;
    }),
  ];

  // Put explicit deny/ask sensitive rules ahead of broad rules
  const orderedRules: Rule[] = [];
  const seen = new Set<string>();
  for (const r of overlayRules) {
    if (seen.has(r.pattern) && r.decision !== 'deny') continue;
    seen.add(r.pattern);
    orderedRules.push(r);
  }

  return {
    rules: orderedRules,
    defaultDecision:
      basePolicy.defaultDecision === 'allow'
        ? escalateTo
        : (basePolicy.defaultDecision ?? 'deny'),
  };
}

function patternSpecificity(pattern: string): number {
  if (pattern === '*') return 0;
  if (pattern.includes('*')) return 1;
  return 2;
}

/**
 * Resolve a Tool Policy (including any parent fork chain) into a flat, ordered
 * ProfilePolicy. Child rules override parent rules; within the same level,
 * exact tool names take precedence over wildcards. Unmatched tools fail closed
 * to `deny`.
 */
export function resolveToolPolicy(
  policies: ToolPolicyInput[],
  targetPolicyId: string,
  options?: {
    quickMode?: ToolPolicyQuickMode | null;
    toolAccessMap?: ReadonlyMap<string, ToolAccessKind>;
  },
): ProfilePolicy {
  const byId = new Map(policies.map((p) => [p.id, p]));
  const chain: ToolPolicyInput[] = [];
  const visited = new Set<string>();

  let cursorId: string | null | undefined = targetPolicyId;
  while (cursorId) {
    if (visited.has(cursorId)) {
      throw new Error(`Circular tool policy inheritance detected at "${cursorId}"`);
    }
    const policy = byId.get(cursorId);
    if (!policy) break;
    visited.add(cursorId);
    chain.push(policy);
    cursorId = policy.parentPolicyId;
  }

  // Merge child-first (so child wins over parent) and exact-before-wildcard within each level
  const merged = new Map<string, Decision>();
  for (const policy of chain) {
    const sortedRules = [...policy.rules].sort(
      (a, b) => patternSpecificity(b.toolPattern) - patternSpecificity(a.toolPattern),
    );
    for (const rule of sortedRules) {
      if (!merged.has(rule.toolPattern)) {
        merged.set(rule.toolPattern, rule.actionOverride ?? policy.fallbackAction);
      }
    }
  }

  const quickMode = options?.quickMode ?? null;
  const toolAccessMap = options?.toolAccessMap;

  const rules: Rule[] = [...merged.entries()]
    .sort((a, b) => patternSpecificity(b[0]) - patternSpecificity(a[0]))
    .map(([pattern, decision]) => {
      if (!quickMode) return { pattern, decision };
      if (quickMode === 'ask') {
        return { pattern, decision: decision === 'allow' ? 'ask' : decision };
      }
      if (quickMode === 'read-only') {
        const access = toolAccessMap?.get(pattern);
        if (access && access !== 'read') {
          return { pattern, decision: 'deny' as Decision };
        }
        return { pattern, decision };
      }
      if (quickMode === 'write') {
        const access = toolAccessMap?.get(pattern);
        if (access === 'destructive') {
          return { pattern, decision: decision === 'allow' ? 'ask' : decision };
        }
        return { pattern, decision: decision === 'deny' ? 'deny' : 'allow' };
      }
      return { pattern, decision };
    });

  return { rules, defaultDecision: 'deny' };
}

/** Evaluate rules in order, denying unmatched tools by default. */
export function evaluatePolicy(
  policy: ProfilePolicy,
  toolName: string,
): Decision {
  for (const rule of policy.rules) {
    const pattern = rule.pattern
      .split('*')
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('.*');
    if (new RegExp(`^${pattern}$`).test(toolName)) return rule.decision;
  }
  return policy.defaultDecision ?? 'deny';
}

export interface ApprovalRequest {
  id: string;
  profileId: string;
  sessionId: string;
  tool: string;
  metadata?: unknown;
  createdAt: number;
}
export type ApprovalChoice = 'approved_once' | 'approved_session' | 'denied';
type LegacyChoice = 'once' | 'session' | 'deny';
type Outcome = ApprovalChoice | 'expired';
export interface AuditEntry {
  agentProfileId: string;
  sessionId: string;
  toolName: string;
  decision: string;
  latencyMs: number;
  timestamp: string;
}
type RequestDetails = Omit<ApprovalRequest, 'id' | 'createdAt'>;
export interface AuditLogRecord extends AuditEntry {
  request: RequestDetails;
}
type Listener = (event: string, data: unknown) => void;

/** Coordinates interactive approvals and caches session-scoped grants. */
export class ApprovalManager {
  readonly pending = new Map<string, ApprovalRequest>();
  private resolvers = new Map<string, (choice: Outcome) => void>();
  private sessionAllows = new Set<string>();
  private listeners = new Set<Listener>();
  constructor(
    private options: {
      timeoutMs?: number;
      emit?: Listener;
      onAudit?: (entry: AuditEntry) => void;
      audit?: (entry: AuditLogRecord) => void;
    } = {},
  ) {}

  /** Subscribe to approval events; returns an unsubscribe function. */
  onEvent(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  private emit(event: string, data: unknown): void {
    this.options.emit?.(event, data);
    for (const listener of this.listeners) listener(event, data);
  }
  /** Return currently unresolved requests. */
  listPending(): ApprovalRequest[] {
    return [...this.pending.values()];
  }
  /** Resolve a pending request, returning false if it has already settled. */
  decide(id: string, choice: ApprovalChoice): boolean {
    if (!['approved_once', 'approved_session', 'denied'].includes(choice))
      return false;
    const finish = this.resolvers.get(id);
    if (!finish) return false;
    finish(choice);
    return true;
  }
  /** Compatibility alias for older clients. */
  resolve(id: string, choice: LegacyChoice): boolean {
    return this.decide(
      id,
      choice === 'once'
        ? 'approved_once'
        : choice === 'session'
          ? 'approved_session'
          : 'denied',
    );
  }
  /** Request approval, failing closed when the timeout expires. */
  async requestApproval(request: RequestDetails): Promise<boolean> {
    const key = JSON.stringify([
      request.profileId,
      request.sessionId,
      request.tool,
    ]);
    if (this.sessionAllows.has(key)) return true;
    const approval: ApprovalRequest = {
      ...request,
      id: crypto.randomUUID(),
      createdAt: Date.now(),
    };
    this.pending.set(approval.id, approval);
    const choice = await new Promise<Outcome>((resolve) => {
      const finish = (value: Outcome) => {
        clearTimeout(timer);
        this.resolvers.delete(approval.id);
        this.pending.delete(approval.id);
        this.emit('approval:resolved', { ...approval, choice: value });
        resolve(value);
      };
      const timer = setTimeout(
        () => finish('expired'),
        this.options.timeoutMs ?? 300_000,
      );
      this.resolvers.set(approval.id, finish);
      this.emit('approval:created', approval);
    });
    if (choice === 'approved_session') this.sessionAllows.add(key);
    return choice === 'approved_once' || choice === 'approved_session';
  }
    /** Apply policy and record the authorization outcome. */
  async authorize(
    policy: ProfilePolicy,
    request: RequestDetails,
  ): Promise<boolean> {
    const start = Date.now();
    const decision = evaluatePolicy(policy, request.tool);
    const allowed =
      decision === 'allow' ||
      (decision === 'ask' && (await this.requestApproval(request)));
    const entry: AuditEntry = {
      agentProfileId: request.profileId,
      sessionId: request.sessionId,
      toolName: request.tool,
      decision:
        decision === 'ask'
          ? allowed
            ? 'ask->approved'
            : 'ask->denied'
          : decision,
      latencyMs: Date.now() - start,
      timestamp: new Date().toISOString(),
    };
    this.options.onAudit?.(entry);
    this.options.audit?.({ ...entry, request });
    return allowed;
  }
}

export function resolveToolPolicyContextTier(
  policies: Array<{
    id: string;
    parentPolicyId?: string | null;
    defaultContextTier?: 'compact' | 'standard' | 'full' | null;
  }>,
  policyId: string,
): 'compact' | 'standard' | 'full' | null {
  const byId = new Map(policies.map((p) => [p.id, p]));
  const visited = new Set<string>();
  let cur = byId.get(policyId);
  while (cur && !visited.has(cur.id)) {
    visited.add(cur.id);
    if (
      cur.defaultContextTier === 'compact' ||
      cur.defaultContextTier === 'standard' ||
      cur.defaultContextTier === 'full'
    ) {
      return cur.defaultContextTier;
    }
    cur = cur.parentPolicyId ? byId.get(cur.parentPolicyId) : undefined;
  }
  return null;
}
