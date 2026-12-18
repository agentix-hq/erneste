import { NewSessionFrame, statusDotClass, statusLabel } from './shared';
import type { MockPreviousSession } from './fixtures';

function SessionGridCard({
  session,
  onOpen,
}: {
  session: MockPreviousSession;
  onOpen: (s: MockPreviousSession) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpen(session)}
      className="group flex flex-col justify-between gap-1.5 rounded-lg border border-[var(--border)]/70 bg-[var(--card)]/50 p-3 text-left transition-colors hover:border-[var(--border)] hover:bg-[var(--card)]"
    >
      <div className="flex w-full items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          {(session.status === 'running' || session.status === 'waiting') && (
            <span
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusDotClass(session.status)}`}
              title={statusLabel(session.status)}
            />
          )}
          <span className="line-clamp-1 text-xs font-medium text-[var(--text)]">
            {session.title}
          </span>
        </div>
        <span className="shrink-0 text-[10px] text-[var(--muted)]">
          {session.updatedAgo}
        </span>
      </div>

      <p className="line-clamp-2 text-[11px] leading-relaxed text-[var(--muted)]">
        {session.lastSnippet}
      </p>
    </button>
  );
}

export function PreviousSessionsGridVariantD() {
  return (
    <NewSessionFrame>
      {({ agent, sessions, onOpenSession }) => {
        const activeSessions = sessions.filter((s) => !s.archived);

        if (activeSessions.length === 0) {
          return (
            <div className="mt-6 rounded-lg border border-dashed border-[var(--border)] px-4 py-6 text-center text-xs text-[var(--muted)]">
              No previous sessions for{' '}
              <span className="font-medium text-[var(--text)]">{agent.name}</span> yet.
            </div>
          );
        }

        return (
          <div className="mt-6 space-y-2.5">
            <div className="flex items-center justify-between px-0.5">
              <h2 className="text-[11px] font-medium text-[var(--muted)]">
                Recent sessions
              </h2>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {activeSessions.map((session) => (
                <SessionGridCard
                  key={session.id}
                  session={session}
                  onOpen={onOpenSession}
                />
              ))}
            </div>
          </div>
        );
      }}
    </NewSessionFrame>
  );
}
