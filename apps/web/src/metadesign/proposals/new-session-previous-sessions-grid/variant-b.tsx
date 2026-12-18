import { NewSessionFrame, statusDotClass, statusLabel } from './shared';

export function PreviousSessionsGridVariantB() {
  return (
    <NewSessionFrame>
      {({ agent, sessions, onOpenSession }) => {
        const activeSessions = sessions.filter((s) => !s.archived).slice(0, 6);

        if (activeSessions.length === 0) {
          return (
            <div className="mt-4 text-center text-[11px] text-[var(--muted)]">
              No previous sessions for {agent.name}.
            </div>
          );
        }

        return (
          <div className="mt-4">
            <div className="mb-2 flex items-center justify-between px-0.5">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                Recent · {agent.name}
              </span>
              <span className="font-mono text-[10px] text-[var(--muted)]">
                {activeSessions.length} shown
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {activeSessions.map((session) => (
                <button
                  key={session.id}
                  type="button"
                  onClick={() => onOpenSession(session)}
                  className="group flex flex-col justify-between rounded-lg border border-[var(--border)] bg-[var(--side)]/70 p-2.5 text-left transition-colors hover:border-[var(--accent)]/60 hover:bg-[var(--card)]"
                >
                  <div>
                    <div className="mb-1.5 flex items-center justify-between gap-1.5">
                      <span
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusDotClass(session.status)}`}
                        title={statusLabel(session.status)}
                      />
                      <span className="text-[10px] text-[var(--muted)]">{session.updatedAgo}</span>
                    </div>
                    <div className="line-clamp-2 text-xs font-medium leading-snug text-[var(--text)] group-hover:text-[var(--accent)]">
                      {session.title}
                    </div>
                  </div>

                  <div className="mt-2.5 flex items-center justify-between gap-1 border-t border-[var(--border)]/50 pt-1.5 text-[10px] text-[var(--muted)]">
                    <span className="truncate font-mono">{session.harness}</span>
                    <span className="shrink-0">{session.messageCount} msgs</span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        );
      }}
    </NewSessionFrame>
  );
}
