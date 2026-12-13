import { useState } from 'react';
import type { ScheduledTask } from '../../../components/ScheduledTasksView';

/** Option A: Flat Row + Inline Blocker Banner (Zero Badge Soup) */
export function TaskCardVariantA({ task }: { task: ScheduledTask }) {
  const [resolved, setResolved] = useState(false);

  return (
    <div className="border-y border-[var(--border)] py-3 text-xs">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-medium text-[var(--text)]">{task.title}</span>
            <span className="font-mono text-[10px] text-[var(--muted)]">{task.scheduleExpr}</span>
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--muted)]">
            Security Bot · {task.deliveryRule.replace('_', ' ')} · next in 3h
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            className="rounded border border-[var(--border)] px-2 py-1 text-[11px] text-[var(--muted)] hover:text-[var(--text)]"
          >
            Run
          </button>
          <button
            type="button"
            className="rounded border border-[var(--border)] px-2 py-1 text-[11px] text-[var(--muted)] hover:text-[var(--text)]"
          >
            Pause
          </button>
        </div>
      </div>

      {task.blockerMessage && !resolved && (
        <div className="mt-2.5 flex items-center justify-between gap-3 border-l-2 border-amber-500 bg-[var(--card)] px-3 py-2">
          <span className="text-[11px] text-[var(--text)]">{task.blockerMessage}</span>
          <button
            type="button"
            onClick={() => setResolved(true)}
            className="shrink-0 rounded bg-[var(--accent)] px-2.5 py-1 text-[11px] font-medium text-white"
          >
            Approve
          </button>
        </div>
      )}
    </div>
  );
}
