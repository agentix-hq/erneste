export type Decision = 'allow' | 'ask' | 'deny';
export interface Rule { pattern: string; decision: Decision }
export interface ProfilePolicy { rules: Rule[]; defaultDecision?: Decision }
export function evaluatePolicy(policy: ProfilePolicy, tool: string): Decision {
  for (const rule of policy.rules) {
    const pattern = rule.pattern.split('*').map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*');
    if (new RegExp(`^${pattern}$`).test(tool)) return rule.decision;
  }
  return policy.defaultDecision ?? 'deny';
}
export interface ApprovalRequest { id: string; profileId: string; sessionId: string; tool: string; metadata?: unknown; createdAt: number }
export type ApprovalChoice = 'once' | 'session' | 'deny';
export type AuditDecision = 'allow' | 'ask->approved' | 'ask->denied' | 'ask->expired' | 'deny';
export class ApprovalManager {
  readonly pending = new Map<string, ApprovalRequest>();
  private resolvers = new Map<string, (choice: ApprovalChoice | 'expired') => void>();
  private sessionAllows = new Set<string>();
  constructor(private options: { timeoutMs?: number; emit?: (event: string, data: unknown) => void; audit?: (entry: { decision: AuditDecision; latencyMs: number; request: Omit<ApprovalRequest, 'id' | 'createdAt'> }) => void } = {}) {}
  resolve(id: string, choice: ApprovalChoice): boolean { const fn = this.resolvers.get(id); if (!fn) return false; fn(choice); return true; }
  async authorize(policy: ProfilePolicy, request: Omit<ApprovalRequest, 'id' | 'createdAt'>): Promise<boolean> {
    const start = Date.now(); const key = JSON.stringify([request.profileId, request.sessionId, request.tool]);
    const decision = evaluatePolicy(policy, request.tool);
    let result: AuditDecision;
    if (decision === 'deny') result = 'deny';
    else if (decision === 'allow' || this.sessionAllows.has(key)) result = 'allow';
    else {
      const approval: ApprovalRequest = { ...request, id: crypto.randomUUID(), createdAt: start };
      this.pending.set(approval.id, approval);
      const choice = await new Promise<ApprovalChoice | 'expired'>(resolve => {
        const timer = setTimeout(() => finish('expired'), this.options.timeoutMs ?? 300000);
        const finish = (value: ApprovalChoice | 'expired') => { clearTimeout(timer); this.resolvers.delete(approval.id); this.pending.delete(approval.id); this.options.emit?.('approval:resolved', { ...approval, choice: value }); resolve(value); };
        this.resolvers.set(approval.id, finish); this.options.emit?.('approval:created', approval);
      });
      if (choice === 'session') this.sessionAllows.add(key);
      result = choice === 'expired' ? 'ask->expired' : choice === 'deny' ? 'ask->denied' : 'ask->approved';
    }
    this.options.audit?.({ decision: result, latencyMs: Date.now() - start, request });
    return result === 'allow' || result === 'ask->approved';
  }
}
