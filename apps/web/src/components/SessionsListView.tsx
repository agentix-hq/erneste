import { useMemo, useState } from 'react';
import { Archive, ArchiveRestore, FolderOpen, Search, Trash2, X } from 'lucide-react';
import type { Agent, Project, Session, SessionSortOrder } from '../lib/api';
import { SESSION_SORT_ORDER_OPTIONS, SESSION_STATUS_OPTIONS } from './SectionFilterControls';

export function SessionsListView({
  mode,
  sessions,
  projects,
  agents,
  onSelectSession,
  onArchive,
  onDelete,
  onClose,
}: {
  mode: 'all' | 'archived';
  sessions: Session[];
  projects: Project[];
  agents: Agent[];
  onSelectSession: (id: string) => void;
  onArchive: (id: string, archived: boolean) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}) {
  const [keyword, setKeyword] = useState('');
  const [projectId, setProjectId] = useState<string>('all');
  const [agentId, setAgentId] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [sortOrder, setSortOrder] = useState<SessionSortOrder>('updated_desc');

  const isArchivedView = mode === 'archived';

  const baseList = useMemo(
    () =>
      isArchivedView
        ? sessions.filter((s) => s.archived || s.status === 'archived')
        : sessions,
    [sessions, isArchivedView],
  );

  const filtered = useMemo(() => {
    let list = [...baseList];
    if (projectId !== 'all') {
      list = list.filter((s) => s.projectId === projectId);
    }
    if (agentId !== 'all') {
      list = list.filter((s) => s.agentProfileId === agentId);
    }
    if (!isArchivedView && statusFilter !== 'all') {
      list = list.filter((s) => s.status === statusFilter);
    }
    const kw = keyword.trim().toLowerCase();
    if (kw) {
      list = list.filter((s) => (s.title ?? '').toLowerCase().includes(kw));
    }
    list.sort((a, b) => {
      if (sortOrder === 'title_asc') return (a.title ?? '').localeCompare(b.title ?? '');
      if (sortOrder === 'created_desc') return (b.createdAt ?? '').localeCompare(a.createdAt ?? '');
      if (sortOrder === 'created_asc') return (a.createdAt ?? '').localeCompare(b.createdAt ?? '');
      return (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '');
    });
    return list;
  }, [baseList, isArchivedView, projectId, agentId, statusFilter, keyword, sortOrder]);

  return (
    <div className="flex h-full min-w-0 flex-1 flex-col bg-[var(--bg)] text-[var(--text)]">
      <div className="flex items-center justify-between border-b border-[var(--border)] px-6 py-4">
        <div className="flex items-center gap-2.5">
          {isArchivedView ? (
            <Archive size={18} className="text-[var(--muted)]" />
          ) : (
            <FolderOpen size={18} className="text-[var(--muted)]" />
          )}
          <h1 className="text-lg font-semibold">
            {isArchivedView ? 'Archived sessions' : 'All sessions'}
          </h1>
          <span className="rounded-full border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 text-xs text-[var(--muted)]">
            {baseList.length}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={`Close ${isArchivedView ? 'archived' : 'all'} sessions view`}
          className="inline-flex size-8 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--card)] hover:text-[var(--text)]"
        >
          <X size={16} />
        </button>
      </div>

      {/* Filter & sort toolbar */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] bg-[var(--card)]/40 px-6 py-3 text-xs">
        <div className="relative min-w-[200px] flex-1">
          <Search
            size={14}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--muted)]"
          />
          <input
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder={isArchivedView ? 'Search archived sessions...' : 'Search all sessions...'}
            className="w-full rounded-md border border-[var(--border)] bg-[var(--bg)] py-1.5 pl-8 pr-7 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
          />
          {keyword && (
            <button
              type="button"
              onClick={() => setKeyword('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--muted)] hover:text-[var(--text)]"
            >
              <X size={12} />
            </button>
          )}
        </div>
        <select
          value={projectId}
          onChange={(e) => setProjectId(e.target.value)}
          aria-label="Filter sessions by project"
          className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
        >
          <option value="all">All projects</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <select
          value={agentId}
          onChange={(e) => setAgentId(e.target.value)}
          aria-label="Filter sessions by agent"
          className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
        >
          <option value="all">All agents</option>
          {agents.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        {!isArchivedView && (
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter sessions by status"
            className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
          >
            <option value="all">All statuses</option>
            {SESSION_STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        )}
        <select
          value={sortOrder}
          onChange={(e) => setSortOrder(e.target.value as SessionSortOrder)}
          aria-label="Sort sessions"
          className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
        >
          {SESSION_SORT_ORDER_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      {/* Sessions list */}
      <div className="flex-1 overflow-y-auto px-6 py-4">
        {filtered.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-sm text-[var(--muted)]">
            {isArchivedView ? (
              <Archive size={28} className="opacity-40" />
            ) : (
              <FolderOpen size={28} className="opacity-40" />
            )}
            <p>{isArchivedView ? 'No archived sessions match' : 'No sessions match'}</p>
          </div>
        ) : (
          <div className="mx-auto max-w-4xl space-y-2">
            {filtered.map((s) => {
              const proj = projects.find((p) => p.id === s.projectId);
              const agent = agents.find((a) => a.id === s.agentProfileId);
              const isArchived = Boolean(s.archived || s.status === 'archived');
              return (
                <div
                  key={s.id}
                  className="group flex items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--card)]/70 px-4 py-3 transition-colors hover:border-[var(--accent)]/40"
                >
                  <button
                    type="button"
                    onClick={() => onSelectSession(s.id)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium text-[var(--text)]">
                        {s.title}
                      </span>
                      {!isArchivedView && s.status && (
                        <span className="shrink-0 rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 text-[10px] capitalize text-[var(--muted)]">
                          {s.status.replace('_', ' ')}
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-[var(--muted)]">
                      {proj && (
                        <span className="inline-flex items-center gap-1">
                          <span
                            className="size-1.5 rounded-full"
                            style={{ backgroundColor: proj.color || 'var(--accent)' }}
                          />
                          {proj.name}
                        </span>
                      )}
                      {agent && <span>· {agent.name}</span>}
                      <span>· {s.harness}</span>
                    </div>
                  </button>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {isArchived ? (
                      <button
                        type="button"
                        onClick={() => onArchive(s.id, false)}
                        title="Unarchive session"
                        aria-label={`Unarchive ${s.title}`}
                        className="inline-flex size-7 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:border-[var(--accent)]/60 hover:text-[var(--text)]"
                      >
                        <ArchiveRestore size={13} />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onArchive(s.id, true)}
                        title="Archive session"
                        aria-label={`Archive ${s.title}`}
                        className="inline-flex size-7 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:border-[var(--accent)]/60 hover:text-[var(--text)]"
                      >
                        <Archive size={13} />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onDelete(s.id)}
                      title="Delete session"
                      aria-label={`Delete ${s.title}`}
                      className="inline-flex size-7 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:border-red-500/40 hover:text-red-400"
                    >
                      <Trash2 size={13} />
                    </button>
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
