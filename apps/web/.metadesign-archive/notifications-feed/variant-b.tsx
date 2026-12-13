import { useState } from 'react';
import type { Notification } from '../../../components/NotificationsView';

/** Option B: Dense Inbox Table (Linear-Style Rows, No Cards) */
export function NotificationsVariantB({ notifications }: { notifications: Notification[] }) {
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const rows = filter === 'unread' ? notifications.filter((n) => !n.readAt) : notifications;

  return (
    <div className="text-xs">
      <div className="mb-2 flex items-center justify-between border-b border-[var(--border)] pb-2">
        <div className="flex gap-3">
          {(['all', 'unread'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`capitalize ${
                filter === tab
                  ? 'font-medium text-[var(--text)]'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
        <span className="font-mono text-[10px] text-[var(--muted)]">{rows.length} items</span>
      </div>

      <div className="divide-y divide-[var(--border)]">
        {rows.map((n) => (
          <div key={n.id} className="grid grid-cols-[12px_1fr_auto] items-center gap-2.5 py-2">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                !n.readAt ? 'bg-[var(--accent)]' : 'bg-transparent'
              }`}
            />
            <div className="min-w-0 truncate">
              <span className="font-medium text-[var(--text)]">{n.title}</span>
              <span className="ml-2 text-[var(--muted)]">— {n.body}</span>
            </div>
            <span className="font-mono text-[10px] text-[var(--muted)]">{n.kind}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
