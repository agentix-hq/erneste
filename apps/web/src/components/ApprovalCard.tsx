import { useEffect, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { ernesteApi, type Approval } from '../lib/api';

export function ApprovalCard({
  approval,
  onChange,
  onError,
  onAddToAgent,
}: {
  approval: Approval;
  onChange: () => void;
  onError: (s: string) => void;
  onAddToAgent?: (toolName: string) => void;
}) {
  const [now, setNow] = useState(Date.now());
  const [submitting, setSubmitting] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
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
    setMenuOpen(false);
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

  return (
    <div className="rounded-md border border-[var(--border)] bg-[var(--side)] px-3 py-2 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono font-medium text-[var(--text)]">
          {approval.toolName}
        </span>

        <button
          type="button"
          onClick={() => setShowDetails((v) => !v)}
          className="rounded border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 text-[11px] text-[var(--muted)] hover:text-[var(--text)]"
        >
          {showDetails ? 'Hide details' : 'Show details'}
        </button>

        {pending && (
          <time className="ml-auto font-mono text-[11px] text-[var(--muted)]">
            {seconds <= 0
              ? 'Expired'
              : `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`}
          </time>
        )}

        {pending ? (
          <div className="relative inline-flex items-stretch">
            <button
              type="button"
              disabled={submitting || seconds <= 0}
              onClick={() => void decide('approved_once')}
              className="rounded-l-md bg-[var(--accent)] px-2.5 py-1 text-[11px] font-medium text-white hover:brightness-110 disabled:opacity-45"
            >
              Allow this time
            </button>
            <button
              type="button"
              aria-label="More approval options"
              aria-expanded={menuOpen}
              disabled={submitting || seconds <= 0}
              onClick={() => setMenuOpen((v) => !v)}
              className="-ml-px inline-flex items-center justify-center rounded-r-md border border-[var(--border)] bg-[var(--card)] px-1.5 py-1 text-[var(--text)] hover:bg-[var(--bg)] disabled:opacity-45"
            >
              <ChevronDown size={13} />
            </button>

            {menuOpen && (
              <div className="absolute right-0 top-full z-20 mt-1 w-44 overflow-hidden rounded-md border border-[var(--border)] bg-[var(--card)] p-1 shadow-lg">
                <button
                  type="button"
                  onClick={() => void decide('approved_session')}
                  className="flex w-full items-center rounded px-2 py-1.5 text-left text-[11px] text-[var(--text)] hover:bg-[var(--side)]"
                >
                  Allow in this session
                </button>
                {onAddToAgent && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onAddToAgent(approval.toolName);
                    }}
                    className="flex w-full items-center rounded px-2 py-1.5 text-left text-[11px] text-[var(--text)] hover:bg-[var(--side)]"
                  >
                    Add to agent…
                  </button>
                )}
                <div className="my-1 h-px bg-[var(--border)]" />
                <button
                  type="button"
                  onClick={() => void decide('denied')}
                  className="flex w-full items-center rounded px-2 py-1.5 text-left text-[11px] text-red-400 hover:bg-[var(--side)]"
                >
                  Deny
                </button>
              </div>
            )}
          </div>
        ) : (
          <span className="ml-auto font-mono text-[11px] text-[var(--muted)]">
            {approval.status.replaceAll('_', ' ')}
          </span>
        )}
      </div>

      {showDetails && (
        <pre className="mt-2 overflow-x-auto rounded border border-[var(--border)] bg-[var(--bg)] p-2.5 font-mono text-[11px] text-[var(--muted)]">
          {args}
        </pre>
      )}
    </div>
  );
}
