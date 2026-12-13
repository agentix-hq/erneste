import type { ScheduledTask } from '../../../components/ScheduledTasksView';

/** Option C: Cron Table Row (Built for Lists of 10+ Tasks) */
export function TaskCardVariantC({ task }: { task: ScheduledTask }) {
  return (
    <div className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--card)] text-xs">
      <div className="grid grid-cols-[1fr_92px_88px_72px] items-center gap-2 border-b border-[var(--border)] bg-[var(--side)] px-3 py-1.5 text-[10px] font-medium uppercase tracking-wider text-[var(--muted)]">
        <span>Task</span>
        <span>Cadence</span>
        <span>State</span>
        <span className="text-right">Action</span>
      </div>
      <div className="grid grid-cols-[1fr_92px_88px_72px] items-center gap-2 px-3 py-2.5">
        <div className="min-w-0">
          <div className="truncate font-medium text-[var(--text)]">{task.title}</div>
          <div className="truncate text-[11px] text-[var(--muted)]">Security Bot</div>
        </div>
        <span className="font-mono text-[11px] text-[var(--muted)]">{task.scheduleExpr}</span>
        <span className="font-mono text-[11px] text-amber-400">needs you</span>
        <div className="text-right">
          <button
            type="button"
            className="rounded bg-[var(--accent)] px-2 py-1 text-[11px] font-medium text-white"
          >
            Approve
          </button>
        </div>
      </div>
    </div>
  );
}
