import { useState } from 'react';
import { NotificationsView, type Notification } from '../../components/NotificationsView';

const FIXTURE_NOTIFICATIONS: Notification[] = [
  {
    id: 'n1',
    userId: 'u1',
    botId: 'bot_ops',
    taskId: 'task_1',
    runId: 'run_1',
    kind: 'needs_you',
    title: 'Nightly Backup Bot needs approval',
    body: 'Requested docker.prune_volumes on homelab-nas before continuing.',
    actionType: 'approve_once',
    readAt: null,
    createdAt: new Date(Date.now() - 8 * 60 * 1000).toISOString(),
  },
  {
    id: 'n2',
    userId: 'u1',
    botId: 'bot_pr',
    taskId: 'task_2',
    runId: 'run_2',
    kind: 'change',
    title: '2 new PRs ready for review',
    body: 'feat/metadesign and fix/oauth-refresh passed CI checks.',
    actionType: null,
    readAt: null,
    createdAt: new Date(Date.now() - 42 * 60 * 1000).toISOString(),
  },
  {
    id: 'n3',
    userId: 'u1',
    botId: null,
    taskId: 'task_3',
    runId: 'run_3',
    kind: 'error',
    title: 'Codex sandbox failed to start',
    body: 'Exit code 125: container image pull timed out after 30s.',
    actionType: 'reconnect',
    readAt: new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString(),
    createdAt: new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString(),
  },
];

export function NotificationsViewShowcase() {
  const [items, setItems] = useState<Notification[]>(FIXTURE_NOTIFICATIONS);
  const [browserOn, setBrowserOn] = useState(false);

  const unreadCount = items.filter((n) => !n.readAt).length;

  return (
    <div className="space-y-6">
      <header className="h-auto flex-col items-start gap-1 border-b border-[var(--border)] px-0 pb-5">
        <h1 className="text-xl font-semibold tracking-tight text-[var(--text)]">
          NotificationsView
        </h1>
        <p className="text-xs text-[var(--muted)]">
          Chronological inbox for bot blockers, detected changes, and execution errors.
        </p>
      </header>

      <div className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--bg)]">
        <NotificationsView
          notifications={items}
          unreadCount={unreadCount}
          onMarkRead={(id) =>
            setItems((prev) =>
              prev.map((n) => (n.id === id ? { ...n, readAt: new Date().toISOString() } : n)),
            )
          }
          onMarkAllRead={() =>
            setItems((prev) => prev.map((n) => ({ ...n, readAt: new Date().toISOString() })))
          }
          browserNotificationsEnabled={browserOn}
          onToggleBrowserNotifications={() => setBrowserOn((v) => !v)}
        />
      </div>
    </div>
  );
}
