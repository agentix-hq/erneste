import { useEffect, useState } from 'react';
import { Plus, Search, Settings, MoreHorizontal, ArrowRight } from 'lucide-react';
import { HatIcon } from './HatIcon';
import { Popover, PopoverTrigger, PopoverContent, PopoverPortal } from './ui/popover';
import { ernesteApi, type Agent, type Session } from '../lib/api';

export const accountChangedEvent = 'erneste:account-changed';

export function Sidebar({
  agents,
  sessions,
  agentId,
  sessionId,
  onAgent,
  onSession,
  onDelete,
  onRename,
  onFork,
  onNew,
  onAgentNew,
  onMoreAgents,
  onAgentEdit,
  onAgentDelete,
  onAgentUnpin,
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
  onRename: (id: string, title: string) => void;
  onFork: (id: string) => void;
  onNew: () => void;
  onAgentNew: () => void;
  onMoreAgents: () => void;
  onAgentEdit: (id: string) => void;
  onAgentDelete: (id: string) => void;
  onAgentUnpin: (id: string) => void;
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
      void ernesteApi.auth.session(controller.signal)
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
        <span>Erneste</span>
        <button aria-label="New session" onClick={onNew}>
          <Plus size={16} />
        </button>
      </div>
      <div className="sidecontent">
        <div className="label" title="Pinned agents">Agents</div>
        {agents
          .filter((a) => a.pinned)
          .map((a) => (
            <div className={'sessionrow group' + (agentId === a.id ? ' sessionrow-selected' : '')} key={a.id}>
              <button
                className={'sideitem ' + (agentId === a.id ? 'active' : '')}
                aria-current={agentId === a.id || undefined}
                aria-label={a.name}
                onClick={() => onAgent(a.id)}
              >
                <HatIcon color={a.hatColor} glyph={a.hatGlyph} size={23} />
                {a.name}
              </button>
              <Popover>
                <PopoverTrigger asChild>
                  <button type="button" className="session-menu-trigger" aria-label={`Actions for ${a.name}`}>
                    <MoreHorizontal size={16} />
                  </button>
                </PopoverTrigger>
                <PopoverPortal>
                  <PopoverContent className="session-action-menu" side="right" align="start" sideOffset={4}>
                    <button type="button" onClick={() => onAgentEdit(a.id)}>Edit</button>
                    <button type="button" onClick={() => onAgentUnpin(a.id)}>Unpin</button>
                    <button type="button" className="session-action-delete" onClick={() => onAgentDelete(a.id)}>Delete</button>
                  </PopoverContent>
                </PopoverPortal>
              </Popover>
            </div>
          ))}
        <button className="sideitem muted" onClick={onMoreAgents}>
          <ArrowRight size={15} /> More agents
        </button>
        <button className="sideitem muted" onClick={onAgentNew}>
          <Plus size={15} /> New agent
        </button>
        {groups.map(
          ({ label, sessions: rows }) =>
            rows.length > 0 && (
              <div key={label}>
                <div className="label space">{label}</div>
                {rows.map((s) => (
                  <div className={'sessionrow group' + (sessionId === s.id ? ' sessionrow-selected' : '')} key={s.id}>
                    <button
                      className={
                        'session ' + (sessionId === s.id ? 'chosen' : '')
                      }
                      aria-current={sessionId === s.id || undefined}
                      onClick={() => onSession(s.id)}
                    >
                      {s.title}
                    </button>
                    <Popover>
                      <PopoverTrigger asChild>
                        <button className="session-menu-trigger" aria-label={`Actions for ${s.title}`}>
                          <MoreHorizontal size={16} />
                        </button>
                      </PopoverTrigger>
                      <PopoverPortal>
                        <PopoverContent className="session-action-menu" side="right" align="start" sideOffset={4}>
                          <button type="button" onClick={() => {
                            const title = window.prompt('Rename session', s.title)?.trim();
                            if (title && title !== s.title) onRename(s.id, title);
                          }}>Rename</button>
                          <button type="button" onClick={() => onFork(s.id)}>Fork session</button>
                          <a href={ernesteApi.sessions.exportMarkdownUrl(s.id)} download={`${s.title.replace(/[^a-z0-9-_]+/gi, '_')}.md`}>Export Markdown</a>
                          <button type="button" className="session-action-delete" onClick={() => onDelete(s.id)}>Delete</button>
                        </PopoverContent>
                      </PopoverPortal>
                    </Popover>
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
