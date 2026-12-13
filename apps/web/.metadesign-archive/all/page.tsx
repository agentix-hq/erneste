import { ApprovalCardProposalPage } from '../approval-card/page';
import { SessionFiltersProposalPage } from '../session-filters/page';
import { NotificationsFeedProposalPage } from '../notifications-feed/page';
import { ScheduledTaskCardProposalPage } from '../scheduled-task-card/page';

const ROWS = [
  { id: 'approval-card', label: 'ApprovalCard', Component: ApprovalCardProposalPage },
  { id: 'session-filters', label: 'SessionFiltersBar', Component: SessionFiltersProposalPage },
  { id: 'notifications-feed', label: 'NotificationsView', Component: NotificationsFeedProposalPage },
  { id: 'scheduled-task-card', label: 'TaskCard', Component: ScheduledTaskCardProposalPage },
];

export function AllProposalsPage() {
  return (
    <div className="space-y-12">
      <header className="h-auto flex-col items-start gap-2 border-b border-[var(--border)] px-0 pb-6">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold tracking-tight text-[var(--text)]">
            App-Wide UI Proposals
          </h1>
          <span className="rounded border border-[var(--border)] bg-[var(--card)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted)]">
            {ROWS.length} components · 13 variants
          </span>
        </div>
        <p className="text-xs text-[var(--muted)]">
          Side-by-side Before / After comparisons for every major Erneste surface, stacked for single-page review.
        </p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {ROWS.map((row) => (
            <a
              key={row.id}
              href={`#${row.id}`}
              className="rounded-md border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[11px] text-[var(--muted)] transition-colors hover:border-[var(--accent)] hover:text-[var(--text)]"
            >
              {row.label}
            </a>
          ))}
        </div>
      </header>

      <div className="divide-y divide-[var(--border)]">
        {ROWS.map(({ id, Component }) => (
          <div key={id} id={id} className="scroll-mt-6 py-10 first:pt-0 last:pb-0">
            <Component />
          </div>
        ))}
      </div>
    </div>
  );
}
