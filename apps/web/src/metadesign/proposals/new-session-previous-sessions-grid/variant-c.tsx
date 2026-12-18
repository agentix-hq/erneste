import { useState } from 'react';
import { ArrowUpRight, Search } from 'lucide-react';
import { NewSessionFrame, statusDotClass, statusLabel } from './shared';

type FilterTab = 'recent' | 'active' | 'archived';

export function PreviousSessionsGridVariantC() {
  const [filter, setFilter] = useState<FilterTab>('recent');
  const [query, setQuery] = useState('');

  return (
    <NewSessionFrame>
      {({ agent, sessions, onOpenSession }) => {
        const filtered = sessions.filter((s) => {
          if (filter === 'active') {
            if (s.archived || (s.status !== 'running' && s.status !== 'waiting')) return false;
          } else if (filter === 'archived') {
            if (!s.archived) return false;
          } else {
            if (s.archived) return false;
          }
          if (query.trim()) {
            const q = query.trim().toLowerCase();
            return (
              s.title.toLowerCase().includes(q) ||
              s.lastSnippet.toLowerCase().includes(q) ||
              s.model.toLowerCase().includes(q)
            );
          }
          return true;
        });

        return (
          <div className="mt-5">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-md border border-[var(--border)] bg-[var(--side)] p-0.5 text-[11px]">
                {(
                  [
                    ['recent', 'Recent'],
                    ['active', 'Active'],
                    ['archived', 'Archived'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setFilter(key)}
                    className={`rounded px-2 py-0.5 transition-colors ${
                      filter === key
                        ? 'bg-[var(--card)] font-medium text-[var(--text)]'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="relative flex-1 sm:max-w-[200px]">
                <Search
                  size={12}
                  className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[var(--muted)]"
                />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={`Filter ${agent.name}...`}
                  className="h-7 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] pl-6 pr-2 text-[11px] text-[var(--text)] placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>
            </div>

            {filtered.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[var(--border)] px-4 py-5 text-center text-xs text-[var(--muted)]">
                No matching {filter} sessions for {agent.name}.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {filtered.map((session) => (
                  <button
                    key={session.id}
                    type="button"
                    onClick={() => onOpenSession(session)}
                    className="group relative flex flex-col gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)]/70 p-3 text-left transition-colors hover:border-[var(--accent)]/60 hover:bg-[var(--card)]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className={`h-2 w-2 shrink-0 rounded-full ${statusDotClass(session.status)}`}
                          title={statusLabel(session.status)}
                        />
                        <span className="truncate text-xs font-medium text-[var(--text)]">
                          {session.title}
                        </span>
                      </div>
                      <ArrowUpRight
                        size={13}
                        className="shrink-0 text-[var(--muted)] opacity-0 transition-opacity group-hover:opacity-100"
                      />
                    </div>
                    <p className="line-clamp-2 text-[11px] leading-relaxed text-[var(--muted)]">
                      {session.lastSnippet}
                    </p>
                    <div className="mt-auto flex items-center justify-between pt-1 text-[10px] text-[var(--muted)]">
                      <span className="rounded bg-[var(--bg)] px-1.5 py-0.5 font-mono">
                        {session.harness} · {session.model}
                      </span>
                      <span>{session.updatedAgo}</span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      }}
    </NewSessionFrame>
  );
}
