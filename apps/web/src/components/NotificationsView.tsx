import { useMemo, useState } from 'react';
import { Bell, BellOff, Check, CheckCheck } from 'lucide-react';
import type { BlockerActionType } from './ScheduledTasksView';

export type NotificationKind = 'info' | 'change' | 'needs_you' | 'error';

export interface Notification {
  id: string;
  userId: string | null;
  botId: string | null;
  taskId: string | null;
  runId: string | null;
  kind: NotificationKind;
  title: string;
  body: string;
  actionType: BlockerActionType | null;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationsViewProps {
  notifications: Notification[];
  unreadCount: number;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onSelectBot?: (botId: string) => void;
  browserNotificationsEnabled: boolean;
  onToggleBrowserNotifications: () => void;
}

function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function NotificationsView({
  notifications,
  unreadCount,
  onMarkRead,
  onMarkAllRead,
  onSelectBot,
  browserNotificationsEnabled,
  onToggleBrowserNotifications,
}: NotificationsViewProps) {
  const [unreadOnly, setUnreadOnly] = useState(false);

  const visible = useMemo(
    () => (unreadOnly ? notifications.filter((n) => !n.readAt) : notifications),
    [notifications, unreadOnly],
  );

  const urgent = useMemo(
    () => visible.filter((n) => n.kind === 'needs_you' || n.kind === 'error'),
    [visible],
  );

  const ambient = useMemo(
    () => visible.filter((n) => n.kind !== 'needs_you' && n.kind !== 'error'),
    [visible],
  );

  return (
    <div className="mx-auto flex h-full w-full max-w-3xl flex-col px-6 py-6 text-xs">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-4">
        <div className="flex items-center gap-3">
          <h1 className="text-base font-semibold text-[var(--text)]">Notifications</h1>
          <div className="inline-flex rounded-md border border-[var(--border)] bg-[var(--side)] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setUnreadOnly(false)}
              className={`rounded px-2 py-0.5 ${
                !unreadOnly
                  ? 'bg-[var(--card)] font-medium text-[var(--text)]'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setUnreadOnly(true)}
              className={`rounded px-2 py-0.5 ${
                unreadOnly
                  ? 'bg-[var(--card)] font-medium text-[var(--text)]'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              Unread ({unreadCount})
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleBrowserNotifications}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[11px] text-[var(--muted)] hover:text-[var(--text)]"
          >
            {browserNotificationsEnabled ? <Bell size={12} /> : <BellOff size={12} />}
            <span>{browserNotificationsEnabled ? 'Alerts on' : 'Alerts off'}</span>
          </button>
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={onMarkAllRead}
              className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[11px] text-[var(--text)] hover:border-[var(--accent)]"
            >
              <CheckCheck size={12} />
              <span>Mark all read</span>
            </button>
          )}
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="py-12 text-center text-xs text-[var(--muted)]">
          {unreadOnly ? 'No unread notifications.' : 'No notifications yet.'}
        </div>
      ) : (
        <div className="space-y-6">
          {urgent.length > 0 && (
            <section className="space-y-1.5">
              <div className="text-xs font-medium text-[var(--muted)]">
                Requires action ({urgent.length})
              </div>
              <div className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)] bg-[var(--card)]">
                {urgent.map((n) => (
                  <div
                    key={n.id}
                    className={`flex items-start justify-between gap-3 px-3.5 py-2.5 ${
                      n.readAt ? 'opacity-70' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                            n.kind === 'error' ? 'bg-red-400' : 'bg-amber-400'
                          }`}
                        />
                        <span className="font-medium text-[var(--text)]">{n.title}</span>
                        <span className="font-mono text-[10px] text-[var(--muted)]">
                          {formatTimestamp(n.createdAt)}
                        </span>
                      </div>
                      <p className="mt-0.5 pl-3.5 text-[11px] text-[var(--muted)]">{n.body}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {n.botId && onSelectBot && (
                        <button
                          type="button"
                          onClick={() => onSelectBot(n.botId!)}
                          className="rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-[11px] text-[var(--text)] hover:border-[var(--accent)]"
                        >
                          Open bot
                        </button>
                      )}
                      {!n.readAt && (
                        <button
                          type="button"
                          onClick={() => onMarkRead(n.id)}
                          className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-[11px] text-[var(--muted)] hover:text-[var(--text)]"
                          title="Mark read"
                        >
                          <Check size={11} />
                          <span>{n.actionType ? n.actionType.replace('_', ' ') : 'Done'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {ambient.length > 0 && (
            <section className="space-y-1.5">
              <div className="text-xs font-medium text-[var(--muted)]">
                Activity ({ambient.length})
              </div>
              <div className="divide-y divide-[var(--border)] border-y border-[var(--border)]">
                {ambient.map((n) => (
                  <div
                    key={n.id}
                    className={`flex items-baseline justify-between gap-3 py-2 ${
                      n.readAt ? 'opacity-70' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <span className="font-medium text-[var(--text)]">{n.title}</span>
                      <span className="ml-2 text-[var(--muted)]">{n.body}</span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="font-mono text-[10px] text-[var(--muted)]">
                        {formatTimestamp(n.createdAt)}
                      </span>
                      {!n.readAt && (
                        <button
                          type="button"
                          onClick={() => onMarkRead(n.id)}
                          className="text-[11px] text-[var(--muted)] hover:text-[var(--text)]"
                          title="Mark read"
                        >
                          <Check size={12} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
