import { useState } from 'react';
import type { Approval } from '../../../lib/api';
import { Button } from '../../../components/ui/button';

/** Option B: Key-Value Parameter Table (No Raw JSON Wall) */
export function ApprovalCardVariantB({ approval }: { approval: Approval }) {
  const [decision, setDecision] = useState<string | null>(null);
  const entries = (() => {
    try {
      return Object.entries(JSON.parse(approval.argsJson) as Record<string, unknown>);
    } catch {
      return [['payload', approval.argsJson]];
    }
  })();

  return (
    <div className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--card)]">
      <div className="flex items-center justify-between border-b border-[var(--border)] px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-amber-500" />
          <span className="font-mono text-xs font-medium text-[var(--text)]">
            {approval.toolName}
          </span>
        </div>
        <span className="font-mono text-[11px] text-amber-500">04:35</span>
      </div>

      <dl className="divide-y divide-[var(--border)] text-xs">
        {entries.map(([key, value]) => (
          <div key={key} className="grid grid-cols-[100px_1fr] gap-2 px-3.5 py-1.5">
            <dt className="font-mono text-[11px] text-[var(--muted)]">{key}</dt>
            <dd className="truncate font-mono text-[11px] text-[var(--text)]">
              {typeof value === 'string' ? value : JSON.stringify(value)}
            </dd>
          </div>
        ))}
      </dl>

      <div className="flex items-center justify-end gap-2 border-t border-[var(--border)] bg-[var(--side)] px-3.5 py-2">
        {decision ? (
          <span className="font-mono text-xs text-[var(--muted)]">{decision}</span>
        ) : (
          <>
            <Button size="sm" variant="ghost" className="mr-auto text-red-400" onClick={() => setDecision('denied')}>
              Deny
            </Button>
            <Button size="sm" variant="outline" onClick={() => setDecision('approved_session')}>
              Session
            </Button>
            <Button size="sm" className="bg-[var(--accent)] text-white" onClick={() => setDecision('approved_once')}>
              Approve Once
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
