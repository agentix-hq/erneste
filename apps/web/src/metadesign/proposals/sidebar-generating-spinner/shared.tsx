import { useState, type ReactNode } from 'react';
import { AlertCircle, Bell, Check, ChevronDown, Filter, MoreHorizontal } from 'lucide-react';
import {
  DEFAULT_SELECTED_SESSION_ID,
  SIDEBAR_SESSION_FIXTURES,
  statusTitle,
  type SidebarSessionFixture,
  type SidebarStatus,
} from './fixtures';

export function MonochromeStatusIndicator({
  status,
  spinner,
}: {
  status: SidebarStatus;
  spinner: ReactNode;
}) {
  const label = statusTitle(status);
  const baseClass = 'inline-flex size-3.5 shrink-0 items-center justify-center';

  if (status === 'streaming') {
    return (
      <span
        role="status"
        aria-label={label}
        title={label}
        className={`${baseClass} text-[var(--muted)]`}
      >
        {spinner}
      </span>
    );
  }

  if (status === 'waiting') {
    return (
      <span
        role="status"
        aria-label={label}
        title={label}
        className={`${baseClass} text-yellow-500`}
      >
        <Bell size={13} strokeWidth={1.9} aria-hidden="true" />
      </span>
    );
  }

  if (status === 'error') {
    return (
      <span
        role="status"
        aria-label={label}
        title={label}
        className={`${baseClass} text-orange-500`}
      >
        <AlertCircle size={13} strokeWidth={1.9} aria-hidden="true" />
      </span>
    );
  }

  if (status === 'done') {
    return (
      <span
        role="status"
        aria-label={label}
        title={label}
        className={`${baseClass} text-blue-500`}
      >
        <Check size={13} strokeWidth={2.1} aria-hidden="true" />
      </span>
    );
  }

  return (
    <span aria-label={label} title={label} className={`${baseClass} text-[var(--muted)]`}>
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current opacity-35" />
    </span>
  );
}

export function SidebarSessionsFrame({
  renderIndicator,
  sessions = SIDEBAR_SESSION_FIXTURES,
}: {
  renderIndicator: (status: SidebarStatus) => ReactNode;
  sessions?: SidebarSessionFixture[];
}) {
  const [selectedId, setSelectedId] = useState(DEFAULT_SELECTED_SESSION_ID);

  return (
    <div className="mx-auto flex w-full max-w-[264px] flex-col gap-3">
      <aside
        aria-label="Recent sessions preview"
        style={{ width: 256, minWidth: 256, height: 'auto' }}
        className="relative overflow-hidden rounded-lg border border-[var(--border)] [&_button]:rounded-md [&_button]:focus-visible:ring-2 [&_button]:focus-visible:ring-[var(--accent)]"
      >
        <div className="sidecontent" style={{ overflow: 'visible', paddingTop: 10, paddingBottom: 10 }}>
          <div>
            <div className="label flex items-center justify-between pr-1" style={{ marginTop: 0 }}>
              <span>Recent sessions</span>
              <button
                type="button"
                aria-label="Filter recent sessions"
                title="Filter recent sessions"
                className="relative inline-flex size-5 items-center justify-center rounded text-[var(--muted-foreground)] transition-colors hover:bg-white/5 hover:text-[var(--text)]"
              >
                <Filter size={12} />
              </button>
            </div>

            {sessions.map((s) => (
              <div
                className={'sessionrow group' + (selectedId === s.id ? ' sessionrow-selected' : '')}
                key={s.id}
              >
                <button
                  type="button"
                  className={'session ' + (selectedId === s.id ? 'chosen' : '')}
                  aria-current={selectedId === s.id || undefined}
                  onClick={() => setSelectedId(s.id)}
                >
                  <span className="truncate">{s.title}</span>
                  {s.archived && (
                    <span className="ml-1.5 shrink-0 rounded border border-[var(--border)] px-1 py-0.2 text-[9px] text-[var(--muted-foreground)]">
                      Archived
                    </span>
                  )}
                </button>
                <div className="relative flex h-6 w-6 shrink-0 items-center justify-center">
                  <span className="inline-flex items-center justify-center transition-opacity group-hover:opacity-0">
                    {renderIndicator(s.status)}
                  </span>
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-[var(--muted)] opacity-0 transition-opacity group-hover:opacity-100">
                    <MoreHorizontal size={14} />
                  </div>
                </div>
              </div>
            ))}

            <button type="button" className="sideitem muted">
              <ChevronDown size={15} /> More sessions
            </button>
          </div>
        </div>
      </aside>

      <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[10px] text-[var(--muted)]">
        <span className="inline-flex items-center gap-1.5">
          {renderIndicator('streaming')}
          <span>Generating</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          {renderIndicator('waiting')}
          <span>Approval</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          {renderIndicator('done')}
          <span>Done</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          {renderIndicator('error')}
          <span>Failed</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          {renderIndicator('idle')}
          <span>Idle</span>
        </span>
      </div>
    </div>
  );
}
