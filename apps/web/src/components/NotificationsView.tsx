import { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Bell,
  BellOff,
  Bot as BotIcon,
  Check,
  CheckCheck,
  Info,
  Sparkles,
} from 'lucide-react';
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

const KIND_META: Record<
  NotificationKind,
  { label: string; className: string; Icon: typeof Info }
> = {
  info: {
    label: 'Info',
    className: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    Icon: Info,
  },
  change: {
    label: 'Change',
    className: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    Icon: Sparkles,
  },
  needs_you: {
    label: 'Needs you',
    className: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    Icon: AlertTriangle,
  },
  error: {
    label: 'Error',
    className: 'bg-red-500/15 text-red-300 border-red-500/30',
    Icon: AlertCircle,
  },
};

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

  const visibleNotifications = useMemo(() => {
    if (!unreadOnly) return notifications;
    return notifications.filter((n) => !n.readAt);
  }, [notifications, unreadOnly]);

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--bg)] text-[var(--text)]">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-6 py-5 sm:px-8">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="font-['Instrument_Serif',Georgia,serif] text-3xl font-normal tracking-tight text-[var(--text)]">
              Notifications
            </h1>
            {unreadCount > 0 && (
              <span className="inline-flex items-center rounded-full bg-[var(--accent)] px-2 py-0.5 text-[11px] font-medium text-white">
                {unreadCount} unread
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-[var(--muted)]">
            Updates, changes, and blockers from your Bots and Scheduled Tasks
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setUnreadOnly((v) => !v)}
            className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
              unreadOnly
                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                : 'border-[var(--border)] bg-[var(--card)] text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            Unread only
          </button>

          <button
            type="button"
            onClick={onToggleBrowserNotifications}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
              browserNotificationsEnabled
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-500 dark:text-emerald-300'
                : 'border-[var(--border)] bg-[var(--card)] text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            {browserNotificationsEnabled ? <Bell size={13} /> : <BellOff size={13} />}
            Browser alerts: {browserNotificationsEnabled ? 'On' : 'Off'}
          </button>

          <button
            type="button"
            disabled={unreadCount === 0}
            onClick={onMarkAllRead}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--surface-hover)] disabled:opacity-40"
          >
            <CheckCheck size={14} />
            Mark all read
          </button>
        </div>
      </div>

      {/* List */}
      <div className="flex-1 overflow-y-auto px-6 py-4">
        {visibleNotifications.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[var(--border)] py-16 text-center">
            <Bell size={24} className="mb-2 text-[var(--muted)]" />
            <p className="text-[13px] text-[var(--text)]">
              {unreadOnly ? 'No unread notifications' : 'No notifications yet'}
            </p>
            <p className="mt-1 text-[12px] text-[var(--muted)]">
              When a Bot or scheduled task needs you or detects a change, it will appear here.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {visibleNotifications.map((item) => {
              const isUnread = !item.readAt;
              const meta = KIND_META[item.kind] ?? KIND_META.info;
              const KindIcon = meta.Icon;

              return (
                <div
                  key={item.id}
                  className={`rounded-lg border p-4 transition-colors ${
                    isUnread
                      ? 'border-[var(--accent)]/40 bg-[var(--card)]'
                      : 'border-[var(--border)] bg-[var(--card)]/60 opacity-85'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        {isUnread && (
                          <span
                            className="size-2 shrink-0 rounded-full bg-[var(--accent)]"
                            aria-label="Unread"
                          />
                        )}
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${meta.className}`}
                        >
                          <KindIcon size={10} />
                          {meta.label}
                        </span>
                        <h3 className="text-[13px] font-medium text-[var(--text)]">{item.title}</h3>
                        <span className="text-[11px] text-[var(--muted)]">
                          {formatTimestamp(item.createdAt)}
                        </span>
                      </div>

                      {item.body && (
                        <p className="whitespace-pre-wrap text-[12px] leading-relaxed text-[var(--muted)]">
                          {item.body}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {item.botId && onSelectBot && (
                        <button
                          type="button"
                          onClick={() => onSelectBot(item.botId!)}
                          className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-[11px] text-[var(--text)] transition-colors hover:bg-[var(--surface-subtle)]"
                        >
                          <BotIcon size={12} />
                          Open Bot
                        </button>
                      )}
                      {isUnread && (
                        <button
                          type="button"
                          onClick={() => onMarkRead(item.id)}
                          className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-[11px] text-[var(--muted)] hover:text-[var(--text)]"
                        >
                          <Check size={12} />
                          Mark read
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

export default NotificationsView;
