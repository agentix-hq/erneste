import { useEffect, useState } from 'react';
import { Pencil, Plus, Search, Settings, Trash2 } from 'lucide-react';
import { HatIcon } from './HatIcon';
import { api, type Agent, type Session } from '../lib/api';

export const accountChangedEvent = 'erneste:account-changed';

export function Sidebar({
  agents,
  sessions,
  agentId,
  sessionId,
  onAgent,
  onSession,
  onDelete,
  onNew,
  onAgentNew,
  onAgentEdit,
  onSettings,
  onSearch,
}: {
  agents: Agent[];
  sessions: Session[];
  agentId: string;
  sessionId: string;
  onAgent: (id: string) => void;
  onSession: (id: string) => void;
  onDelete: (id: string) => void;
  onNew: () => void;
  onAgentNew: () => void;
  onAgentEdit: () => void;
  onSettings: () => void;
  onSearch: () => void;
}) {
  const [userName, setUserName] = useState('');

  useEffect(() => {
    let request: AbortController | undefined;

    function loadAccount() {
      request?.abort();
      const controller = new AbortController();
      request = controller;
      void api<{ user?: { name: string } } | null>('/auth/get-session', {
        signal: controller.signal,
      })
        .then((session) => {
          if (!controller.signal.aborted) {
            setUserName(session?.user?.name.trim() || '');
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) setUserName('');
        });
    }

    loadAccount();
    window.addEventListener(accountChangedEvent, loadAccount);
    return () => {
      request?.abort();
      window.removeEventListener(accountChangedEvent, loadAccount);
    };
  }, []);

  const initials = userName
    ? userName
        .split(/\s+/)
        .slice(0, 2)
        .map((word) => Array.from(word)[0])
        .join('')
        .toUpperCase()
    : 'OP';
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const groups = [
    { label: 'Today', sessions: [] as Session[] },
    { label: 'Yesterday', sessions: [] as Session[] },
    { label: 'Earlier', sessions: [] as Session[] },
  ];

  for (const session of sessions) {
    const date = new Date(
      session.updatedAt || session.createdAt,
    ).toDateString();
    const group =
      date === today.toDateString()
        ? groups[0]
        : date === yesterday.toDateString()
          ? groups[1]
          : groups[2];
    group.sessions.push(session);
  }

  return (
    <aside
      aria-label="Workspace sidebar"
      className="min-[651px]:w-64! [&_button]:rounded-md [&_button]:focus-visible:ring-2 [&_button]:focus-visible:ring-[var(--accent)]"
    >
      <div className="brand">
        <HatIcon />
        <span className="max-[650px]:sr-only">Erneste</span>
        <button aria-label="New session" onClick={onNew}>
          <Plus size={16} />
        </button>
      </div>
      <div className="sidecontent">
        <div className="label">Pinned agents</div>
        {agents
          .filter((a) => a.pinned)
          .map((a) => (
            <div className="sessionrow group" key={a.id}>
              <button
                className={'sideitem ' + (agentId === a.id ? 'active' : '')}
                aria-current={agentId === a.id || undefined}
                aria-label={a.name}
                onClick={() => onAgent(a.id)}
              >
                <HatIcon color={a.hatColor} glyph={a.hatGlyph} size={23} />
                {a.name}
              </button>
              <button
                className="p-1 opacity-100 [@media(hover:hover)]:opacity-0 group-hover:opacity-100! group-focus-within:opacity-100!"
                aria-label={`Edit ${a.name}`}
                onClick={() => {
                  onAgent(a.id);
                  onAgentEdit();
                }}
              >
                <Pencil size={14} />
              </button>
            </div>
          ))}
        <button className="sideitem muted" onClick={onAgentNew}>
          <Plus size={15} /> New Agent
        </button>
        {groups.map(
          ({ label, sessions: rows }) =>
            rows.length > 0 && (
              <div key={label}>
                <div className="label space">{label}</div>
                {rows.map((s) => (
                  <div className="sessionrow group" key={s.id}>
                    <button
                      className={
                        'session ' + (sessionId === s.id ? 'chosen' : '')
                      }
                      aria-current={sessionId === s.id || undefined}
                      onClick={() => onSession(s.id)}
                    >
                      {s.title}
                    </button>
                    <button
                      className="p-1 opacity-100 [@media(hover:hover)]:opacity-0 group-hover:opacity-100! group-focus-within:opacity-100!"
                      aria-label={`Delete ${s.title}`}
                      onClick={() => onDelete(s.id)}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>
            ),
        )}
      </div>
      <div className="sidebottom">
        <button
          className="searchbutton"
          aria-label="Search"
          aria-keyshortcuts="Meta+K Control+K"
          onClick={onSearch}
        >
          <Search size={14} /> Search... <kbd>⌘ K</kbd>
        </button>
        <button
          className="profile"
          aria-label="Open settings"
          onClick={onSettings}
        >
          <span className="avatar">{initials}</span>
          <span>
            {userName || 'Operator'}<small>Settings</small>
          </span>
          <Settings size={15} />
        </button>
      </div>
    </aside>
  );
}
