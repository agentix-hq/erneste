import { useState } from 'react';
import { Clock, MessageSquare } from 'lucide-react';
import { NewSessionFrame, statusDotClass, statusLabel } from './shared';

const INITIAL_LIMIT = 4;

export function PreviousSessionsGridVariantA() {
  const [expanded, setExpanded] = useState(false);

  return (
    <NewSessionFrame>
      {({ agent, sessions, onOpenSession }) => {
        const activeSessions = sessions.filter((s) => !s.archived);
        const visible = expanded ? activeSessions : activeSessions.slice(0, INITIAL_LIMIT);
        const hasMore = activeSessions.length > INITIAL_LIMIT;

        if (activeSessions.length === 0) {
          return (
            <div className="mt-5 rounded-lg border border-dashed border-[var(--border)] px-4 py-5 text-center text-xs text-[var(--muted)]">
              No previous sessions for <span className="font-medium text-[var(--text)]">{agent.name}</span> yet. Start a conversation above.
            </div>
          );
        }

        return (
          <div className="mt-5">
            <div className="mb-2.5 flex items-center justify-between px-0.5">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--muted)]">
                <Clock size={12} />
                <span>Previous sessions with {agent.name}</span>
                <span className="font-mono text-[10px] opacity-70">({activeSessions.length})</span>
              </div>
              {hasMore && (
                <button
                  type="button"
                  onClick={() => setExpanded((e) => !e)}
                  className="text-[11px] text-[var(--muted)] transition-colors hover:text-[var(--text)]"
                >
                  {expanded ? 'Show less' : `Show all (${activeSessions.length})`}
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {visible.map((session) => (
                <button
                  key={session.id}
                  type="button"
                  onClick={() => onOpenSession(session)}
                  className="group flex flex-col gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)]/60 p-3 text-left transition-colors hover:border-[var(--accent)]/60 hover:bg-[var(--card)]"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${statusDotClass(session.status)}`}
                      title={statusLabel(session.status)}
                    />
                    <span className="min-w-0 flex-1 truncate text-xs font-medium text-[var(--text)] group-hover:text-[var(--accent)]">
                      {session.title}
                    </span>
                  </div>
                  <p className="line-clamp-1 text-[11px] text-[var(--muted)]">
                    {session.lastSnippet}
                  </p>
                  <div className="mt-0.5 flex items-center justify-between text-[10px] text-[var(--muted)]">
                    <span className="truncate font-mono">{session.model}</span>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="inline-flex items-center gap-0.5">
                        <MessageSquare size={10} />
                        {session.messageCount}
                      </span>
                      <span>{session.updatedAgo}</span>
                    </div>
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
