import { useEffect, useState } from 'react';
import { Check, Clock, ShieldAlert, X } from 'lucide-react';
import { ernesteApi, type Approval } from '../lib/api';
import { Button } from './ui/button';

export function ApprovalCard({
  approval,
  onChange,
  onError,
}: {
  approval: Approval;
  onChange: () => void;
  onError: (s: string) => void;
}) {
  const [now, setNow] = useState(Date.now());
  const [submitting, setSubmitting] = useState(false);
  const pending = approval.status === 'pending';

  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= Date.parse(approval.expiresAt)) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [pending, approval.expiresAt]);

  const seconds = Math.max(
    0,
    Math.ceil((new Date(approval.expiresAt).getTime() - now) / 1000),
  );

  let args = approval.argsJson;
  try {
    args = JSON.stringify(JSON.parse(args), null, 2);
  } catch {
    /* Preserve unparseable arguments. */
  }

  async function decide(
    decision: 'approved_once' | 'approved_session' | 'denied',
  ) {
    if (submitting || seconds <= 0) return;
    setSubmitting(true);
    try {
      await ernesteApi.approvals.decide(approval.id, decision);
      onChange();
    } catch (error) {
      onError(String(error));
    } finally {
      setSubmitting(false);
    }
  }

  const resolvedLabel = approval.status.replaceAll('_', ' ');

  return (
    <div
      role="region"
      aria-label={`Tool approval for ${approval.toolName}`}
      className="my-2 rounded-xl border border-amber-500/40 bg-[var(--card)] p-4 shadow-sm"
    >
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/35 bg-amber-500/15 px-2 py-0.5 font-medium text-amber-500 dark:text-amber-300">
          <ShieldAlert size={13} />
          Approval Required
        </span>
        <span className="font-mono text-[12.5px] font-medium text-[var(--text)]">
          {approval.toolName}
        </span>
        {pending && (
          <time className="ml-auto inline-flex items-center gap-1 font-mono text-[11px] text-amber-600 dark:text-amber-400">
            <Clock size={12} />
            {seconds <= 0
              ? 'Expired'
              : `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')} left`}
          </time>
        )}
      </div>

      <pre className="my-3 max-h-60 overflow-auto rounded-lg border border-[var(--border)] bg-[var(--code-bg)] p-3 font-mono text-xs leading-relaxed text-[var(--text)]">
        {args}
      </pre>

      {pending ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            disabled={submitting || seconds <= 0}
            onClick={() => void decide('approved_once')}
          >
            <Check size={13} />
            Approve Once
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={submitting || seconds <= 0}
            onClick={() => void decide('approved_session')}
          >
            Approve for Session
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="text-red-500 hover:bg-red-500/10 hover:text-red-500 dark:text-red-400"
            disabled={submitting || seconds <= 0}
            onClick={() => void decide('denied')}
          >
            <X size={13} />
            Deny
          </Button>
        </div>
      ) : (
        <span className="inline-flex items-center rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-0.5 text-[11px] font-medium capitalize text-[var(--muted)]">
          {resolvedLabel}
        </span>
      )}
    </div>
  );
}
