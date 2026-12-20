import type { Session } from '../lib/api';

const MAX_RECENT_SESSIONS = 9;

function formatRelativeTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay === 1) return 'Yesterday';
  if (diffDay < 7) return `${diffDay}d ago`;
  const diffWeek = Math.floor(diffDay / 7);
  if (diffWeek < 5) return `${diffWeek}w ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function RecentSessionsGrid({
  sessions,
  agentProfileId,
  routerId,
  excludeSessionId,
  onSelectSession,
}: {
  sessions: Session[];
  agentProfileId?: string;
  routerId?: string | null;
  excludeSessionId?: string;
  onSelectSession: (id: string) => void;
}) {
  const recentSessions = sessions
    .filter((s) => {
      if (s.archived || s.status === 'archived') return false;
      if (excludeSessionId && s.id === excludeSessionId) return false;
      if (routerId) return s.routerId === routerId;
      if (agentProfileId) return s.agentProfileId === agentProfileId;
      return false;
    })
    .slice(0, MAX_RECENT_SESSIONS);

  if (recentSessions.length === 0) return null;

  return (
    <div className="mt-6 space-y-2.5">
      <div className="flex items-center justify-between px-0.5">
        <h2 className="text-[11px] font-medium text-[var(--muted)]">
          Recent sessions
        </h2>
      </div>
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        {recentSessions.map((session) => {
          const isRunning = session.status === 'active';
          const isWaiting = session.status === 'waiting_approval';
          const snippet =
            session.summary?.trim() ||
            session.lastMessagePreview?.trim() ||
            [session.harness, session.model].filter(Boolean).join(' · ');

          return (
            <button
              key={session.id}
              type="button"
              onClick={() => onSelectSession(session.id)}
              className="group flex flex-col justify-between gap-1.5 rounded-lg border border-[var(--border)]/70 bg-[var(--card)]/50 p-3 text-left transition-colors hover:border-[var(--border)] hover:bg-[var(--card)]"
            >
              <div className="flex w-full items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  {(isRunning || isWaiting) && (
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        isRunning ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
                      }`}
                      title={isRunning ? 'Running' : 'Needs approval'}
                    />
                  )}
                  <span className="line-clamp-1 text-xs font-medium text-[var(--text)]">
                    {session.title || 'Untitled session'}
                  </span>
                </div>
                <span className="shrink-0 text-[10px] text-[var(--muted)]">
                  {formatRelativeTime(session.updatedAt)}
                </span>
              </div>

              {snippet && (
                <p className="line-clamp-2 text-[11px] leading-relaxed text-[var(--muted)]">
                  {snippet}
                </p>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
