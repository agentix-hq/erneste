import { useState } from 'react';
import type { Notification } from '../../../components/NotificationsView';

/** Option A: Priority Triage Split (Needs You Pinned Above Flat Feed) */
export function NotificationsVariantA({ notifications }: { notifications: Notification[] }) {
  const [readIds, setReadIds] = useState<string[]>([]);
  const urgent = notifications.filter((n) => n.kind === 'needs_you' || n.kind === 'error');
  const ambient = notifications.filter((n) => n.kind !== 'needs_you' && n.kind !== 'error');

  return (
    <div className="space-y-4 text-xs">
      <div className="space-y-1.5">
        <div className="text-xs font-medium text-[var(--muted)]">
          Requires action ({urgent.length})
        </div>
        <div className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)] bg-[var(--card)]">
          {urgent.map((n) => (
            <div key={n.id} className="flex items-start justify-between gap-3 px-3.5 py-2.5">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                      n.kind === 'error' ? 'bg-red-400' : 'bg-amber-400'
                    }`}
                  />
                  <span className="font-medium text-[var(--text)]">{n.title}</span>
                </div>
                <p className="mt-0.5 pl-3.5 text-[11px] text-[var(--muted)]">{n.body}</p>
              </div>
              {n.actionType && (
                <button
                  type="button"
                  onClick={() => setReadIds((p) => [...p, n.id])}
                  className="shrink-0 rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-[11px] text-[var(--text)] hover:border-[var(--accent)]"
                >
                  {readIds.includes(n.id) ? 'Done' : n.actionType.replace('_', ' ')}
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="text-xs font-medium text-[var(--muted)]">
          Activity ({ambient.length})
        </div>
        <div className="divide-y divide-[var(--border)] border-y border-[var(--border)]">
          {ambient.map((n) => (
            <div key={n.id} className="flex items-baseline justify-between gap-3 py-2">
              <div className="min-w-0">
                <span className="font-medium text-[var(--text)]">{n.title}</span>
                <span className="ml-2 text-[var(--muted)]">{n.body}</span>
              </div>
              <span className="shrink-0 font-mono text-[10px] text-[var(--muted)]">{n.kind}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
