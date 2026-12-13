import { useState } from 'react';
import type { Approval } from '../../../lib/api';

/** Option C: Ultra-Compact Inline Transcript Bar */
export function ApprovalCardVariantC({ approval }: { approval: Approval }) {
  const [showArgs, setShowArgs] = useState(false);
  const [decision, setDecision] = useState<string | null>(null);

  return (
    <div className="rounded-md border border-[var(--border)] bg-[var(--side)] px-3 py-2 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono font-medium text-[var(--text)]">{approval.toolName}</span>
        <button
          type="button"
          onClick={() => setShowArgs((v) => !v)}
          className="text-[11px] text-[var(--muted)] underline decoration-[var(--border)] underline-offset-2 hover:text-[var(--text)]"
        >
          {showArgs ? 'hide args' : '5 args'}
        </button>
        <span className="ml-auto font-mono text-[11px] text-[var(--muted)]">04:35</span>
        {decision ? (
          <span className="font-mono text-[11px] text-[var(--text)]">{decision}</span>
        ) : (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setDecision('approved_once')}
              className="rounded bg-[var(--accent)] px-2 py-1 text-[11px] font-medium text-white"
            >
              Allow
            </button>
            <button
              type="button"
              onClick={() => setDecision('approved_session')}
              className="rounded border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-[11px] text-[var(--text)]"
            >
              Session
            </button>
            <button
              type="button"
              onClick={() => setDecision('denied')}
              className="rounded px-2 py-1 text-[11px] text-red-400 hover:bg-[var(--card)]"
            >
              Deny
            </button>
          </div>
        )}
      </div>
      {showArgs && (
        <pre className="mt-2 overflow-x-auto rounded border border-[var(--border)] bg-[var(--bg)] p-2 font-mono text-[11px] text-[var(--muted)]">
          {approval.argsJson}
        </pre>
      )}
    </div>
  );
}
