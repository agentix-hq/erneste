import type { Notification } from '../../../components/NotificationsView';

/** Option C: Grouped by Source (Bot / System) */
export function NotificationsVariantC({ notifications }: { notifications: Notification[] }) {
  const groups = new Map<string, Notification[]>();
  for (const n of notifications) {
    const key = n.botId ? `Bot: ${n.botId}` : 'System';
    groups.set(key, [...(groups.get(key) ?? []), n]);
  }

  return (
    <div className="space-y-4 text-xs">
      {Array.from(groups.entries()).map(([source, items]) => (
        <div key={source} className="space-y-1">
          <div className="font-mono text-[10px] text-[var(--muted)]">{source}</div>
          <div className="divide-y divide-[var(--border)] rounded-md border border-[var(--border)] bg-[var(--card)]">
            {items.map((n) => (
              <div key={n.id} className="px-3 py-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-[var(--text)]">{n.title}</span>
                  <span className="font-mono text-[10px] text-[var(--muted)]">{n.kind}</span>
                </div>
                <p className="mt-0.5 text-[11px] text-[var(--muted)]">{n.body}</p>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
