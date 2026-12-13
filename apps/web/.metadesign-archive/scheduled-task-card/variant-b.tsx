import { useState } from 'react';
import {
  ArrowUpRight,
  MoreHorizontal,
  Plus,
  Minus,
  Play,
  Pause,
  CirclePlay,
} from 'lucide-react';
import type { ScheduledTask } from '../../../components/ScheduledTasksView';

const PAST_RUNS = [
  {
    id: 'run_prev_1',
    status: 'succeeded',
    dot: 'bg-emerald-400',
    when: '2d ago',
    output: '0 critical CVEs found across 4 workspace packages.',
  },
  {
    id: 'run_prev_2',
    status: 'succeeded',
    dot: 'bg-emerald-400',
    when: '3d ago',
    output: 'Flagged 1 moderate advisory in undici; skipped auto-PR.',
  },
  {
    id: 'run_prev_3',
    status: 'failed',
    dot: 'bg-red-400',
    when: '4d ago',
    output: 'Lockfile fetch timed out after 30s.',
  },
  {
    id: 'run_prev_4',
    status: 'succeeded',
    dot: 'bg-emerald-400',
    when: '5d ago',
    output: '0 critical CVEs found across 4 workspace packages.',
  },
  {
    id: 'run_prev_5',
    status: 'succeeded',
    dot: 'bg-emerald-400',
    when: '6d ago',
    output: 'Updated audit baseline hash; no new findings.',
  },
];

/** Option B: Single-Column Spec + Top-Right Icon Actions + Latest/Next Run */
export function TaskCardVariantB({ task }: { task: ScheduledTask }) {
  const [enabled, setEnabled] = useState(task.enabled);
  const [menuOpen, setMenuOpen] = useState(false);
  const [runsExpanded, setRunsExpanded] = useState(false);

  const statusDot =
    task.state === 'needs_you'
      ? 'bg-amber-400'
      : !enabled
        ? 'bg-[var(--muted)]'
        : 'bg-emerald-400';

  const statusLabel =
    task.state === 'needs_you'
      ? 'needs you'
      : !enabled
        ? 'paused'
        : 'succeeded';

  return (
    <div className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--card)] p-3.5 text-xs">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-medium text-[var(--text)]">{task.title}</div>
          <p className="mt-0.5 text-[11px] text-[var(--muted)]">{task.instructions}</p>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            aria-label="Run task now"
            title="Run now"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] hover:border-[var(--accent)]"
          >
            <Play size={12} />
          </button>
          <button
            type="button"
            aria-label={enabled ? 'Disable task' : 'Enable task'}
            title={enabled ? 'Disable task' : 'Enable task'}
            onClick={() => setEnabled((v) => !v)}
            className={`inline-flex h-7 w-7 items-center justify-center rounded-md border transition-colors ${
              enabled
                ? 'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--text)]'
                : 'border-[var(--accent)]/60 bg-[var(--accent)]/10 text-[var(--accent)]'
            }`}
          >
            {enabled ? <Pause size={12} /> : <CirclePlay size={12} />}
          </button>
          <div className="relative">
            <button
              type="button"
              aria-label="Task options"
              aria-expanded={menuOpen}
              title="More options"
              onClick={() => setMenuOpen((v) => !v)}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--text)]"
            >
              <MoreHorizontal size={13} />
            </button>
            {menuOpen && (
              <div className="absolute right-0 top-full z-20 mt-1 w-36 overflow-hidden rounded-md border border-[var(--border)] bg-[var(--side)] p-1 shadow-lg">
                <button
                  type="button"
                  onClick={() => setMenuOpen(false)}
                  className="flex w-full items-center rounded px-2 py-1.5 text-left text-[11px] text-[var(--text)] hover:bg-[var(--card)]"
                >
                  Edit task…
                </button>
                <button
                  type="button"
                  onClick={() => setMenuOpen(false)}
                  className="flex w-full items-center rounded px-2 py-1.5 text-left text-[11px] text-red-400 hover:bg-[var(--card)]"
                >
                  Delete task
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[10px] text-[var(--muted)]">
        <span>cron: {task.scheduleExpr}</span>
        <span>next: {enabled ? 'in 3h' : 'paused'}</span>
        <span>target: Security Bot</span>
        <span>notify: {task.deliveryRule}</span>
      </div>

      <div className="space-y-1 pt-0.5">
        <div>
          <a
            href={`#session-${task.reusedSessionId ?? 'latest'}`}
            onClick={(e) => e.preventDefault()}
            className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text)] underline decoration-[var(--border)] underline-offset-2 hover:decoration-[var(--accent)]"
          >
            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusDot}`} />
            <span>Latest run</span>
            <span className="text-[var(--muted)]">· {statusLabel} · 21h ago</span>
            <ArrowUpRight size={11} className="text-[var(--muted)]" />
          </a>
        </div>

        <div>
          <button
            type="button"
            onClick={() => setRunsExpanded((v) => !v)}
            className="inline-flex items-center gap-1 text-[11px] text-[var(--muted)] hover:text-[var(--text)]"
          >
            {runsExpanded ? <Minus size={11} /> : <Plus size={11} />}
            <span>{runsExpanded ? 'Hide runs' : 'More runs'}</span>
          </button>
        </div>

        {runsExpanded && (
          <div className="max-h-20 space-y-1 overflow-y-auto pr-1 pt-0.5">
            {PAST_RUNS.map((run) => (
              <a
                key={run.id}
                href={`#session-${run.id}`}
                onClick={(e) => e.preventDefault()}
                className="flex items-center gap-1.5 text-[11px] text-[var(--muted)] hover:text-[var(--text)]"
              >
                <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${run.dot}`} />
                <span className="shrink-0 text-[var(--text)] underline decoration-[var(--border)] underline-offset-2">
                  {run.when}
                </span>
                <span className="min-w-0 truncate">· {run.output}</span>
                <ArrowUpRight size={10} className="shrink-0 opacity-70" />
              </a>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
