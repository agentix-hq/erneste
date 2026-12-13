import { useState } from 'react';
import { NotificationsView } from '../../../components/NotificationsView';
import { ProposalShell } from '../../components/ProposalShell';
import { NOTIFICATIONS_FIXTURE } from './fixtures';
import { NotificationsVariantA } from './variant-a';
import { NotificationsVariantB } from './variant-b';
import { NotificationsVariantC } from './variant-c';

export function NotificationsFeedProposalPage() {
  const [items, setItems] = useState(NOTIFICATIONS_FIXTURE);
  const [browserOn, setBrowserOn] = useState(false);

  return (
    <ProposalShell
      title="NotificationsView"
      sourcePath="src/components/NotificationsView.tsx"
      whereUsed="Main workspace panel when Notifications (Inbox) is selected from the Sidebar."
      summary="Remove per-item cards, decorative icons/sparkles, and colored kind pills so urgent blockers stand out."
      issues={[
        'Every notification is wrapped in its own bordered card with colored badge pills and icons (Sparkles, Info, AlertTriangle).',
        'Urgent needs_you blockers are mixed chronologically with low-priority info logs.',
        'Large header chrome and multiple filter buttons push actual notifications down.',
      ]}
      before={
        <div className="max-h-96 overflow-y-auto rounded border border-[var(--border)]">
          <NotificationsView
            notifications={items}
            unreadCount={items.filter((n) => !n.readAt).length}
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
      }
      variants={[
        {
          id: 'a',
          label: 'Option A: Triage Split',
          preferred: true,
          note: 'Pins actionable blockers/errors in a clean top section and renders ambient updates as a flat list below.',
          render: () => <NotificationsVariantA notifications={NOTIFICATIONS_FIXTURE} />,
        },
        {
          id: 'b',
          label: 'Option B: Dense Inbox',
          note: 'Single-line scannable rows with an unread dot and monospace kind label—zero cards, zero pills.',
          render: () => <NotificationsVariantB notifications={NOTIFICATIONS_FIXTURE} />,
        },
        {
          id: 'c',
          label: 'Option C: By Source',
          note: 'Groups notifications by originating Bot or System so noisy bots can be scanned together.',
          render: () => <NotificationsVariantC notifications={NOTIFICATIONS_FIXTURE} />,
        },
      ]}
    />
  );
}
