import { useEffect, useState } from 'react';
import {
  Plus,
  Search,
  MoreHorizontal,
  ChevronRight,
  ChevronDown,
  PanelLeftClose,
  PanelLeftOpen,
  History,
  FolderOpen,
  FolderKanban,
  Filter,
  Bell,
  CalendarClock,
  Bot as BotIcon,
  Settings,
  CircleArrowUp,
} from 'lucide-react';
import { HatIcon } from './HatIcon';
import { SessionActions } from './SessionActions';
import { SessionFiltersBar } from './SessionFiltersBar';
import { UpdateModal, type UpdateVersionState } from './UpdateModal';
import { Popover, PopoverTrigger, PopoverContent, PopoverPortal } from './ui/popover';
import { Marker, type MarkerStatus } from './ui/marker';
import {
  ernesteApi,
  type Agent,
  type Project,
  type Session,
  type SessionFilterCriteria,
  type SessionFilterPreset,
} from '../lib/api';
import type { Bot } from './BotWorkspace';

export const accountChangedEvent = 'erneste:account-changed';

export type ActiveView = 'chat' | 'project' | 'library';

export function resolveInitialSessionFilter(presets: SessionFilterPreset[]): {
  activePresetId: string | null;
  activeCriteria: SessionFilterCriteria;
} {
  const defaultPreset = presets.find((p) => p.isDefault);
  if (!defaultPreset) {
    return { activePresetId: null, activeCriteria: {} };
  }
  return {
    activePresetId: defaultPreset.id,
    activeCriteria: defaultPreset.criteria ?? {},
  };
}

export function hasActiveSessionFilter(
  activePresetId: string | null,
  criteria: SessionFilterCriteria,
): boolean {
  return Boolean(
    activePresetId ||
      (criteria.projectIds && criteria.projectIds.length > 0) ||
      (criteria.agentProfileIds && criteria.agentProfileIds.length > 0) ||
      (criteria.statuses && criteria.statuses.length > 0),
  );
}

export function selectSessionFilterPreset(
  currentPresetId: string | null,
  preset: SessionFilterPreset | null,
): {
  activePresetId: string | null;
  activeCriteria: SessionFilterCriteria;
} {
  if (!preset || currentPresetId === preset.id) {
    return { activePresetId: null, activeCriteria: {} };
  }
  return {
    activePresetId: preset.id,
    activeCriteria: preset.criteria ?? {},
  };
}

export function Sidebar({
  agents,
  bots = [],
  activeBotId = '',
  projects = [],
  sessions,
  sessionStatuses,
  agentId,
  sessionId,
  unreadNotifications = 0,
  notificationsActive = false,
  scheduledTasksActive = false,
  activeView = 'chat',
  activeProjectId = null,
  filterPresets = [],
  activePresetId = null,
  activeFilterCriteria = {},
  onAgent,
  onBot,
  onBotNew,
  onNotifications,
  onScheduledTasks,
  onProject,
  onAllProjects,
  onLibrary,
  onSession,
  onDelete,
  onRename,
  onFork,
  onNew,
  onAgentNew,
  onMoreAgents,
  moreAgentsActive,
  onAgentEdit,
  onAgentDelete,
  onAgentUnpin,
  onSettings,
  onSearch,
  onSelectFilterPreset,
  onApplyCustomFilter,
  onSaveFilterPreset,
  onDeleteFilterPreset,
  onToggleDefaultFilterPreset,
  onClearFilter,
}: {
  agents: Agent[];
  bots?: Bot[];
  activeBotId?: string;
  projects?: Project[];
  sessions: Session[];
  sessionStatuses?: Record<string, MarkerStatus>;
  agentId: string;
  sessionId: string;
  unreadNotifications?: number;
  notificationsActive?: boolean;
  scheduledTasksActive?: boolean;
  activeView?: ActiveView;
  activeProjectId?: string | null;
  filterPresets?: SessionFilterPreset[];
  activePresetId?: string | null;
  activeFilterCriteria?: SessionFilterCriteria;
  onAgent: (id: string) => void;
  onBot?: (id: string) => void;
  onBotNew?: () => void;
  onNotifications?: () => void;
  onScheduledTasks?: () => void;
  onProject?: (id: string) => void;
  onAllProjects?: () => void;
  onLibrary?: () => void;
  onSession: (id: string) => void;
  onDelete: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onFork: (id: string) => void;
  onNew: () => void;
  onAgentNew: () => void;
  onMoreAgents: () => void;
  moreAgentsActive: boolean;
  onAgentEdit: (id: string) => void;
  onAgentDelete: (id: string) => void;
  onAgentUnpin: (id: string) => void;
  onSettings: () => void;
  onSearch: () => void;
  onSelectFilterPreset?: (preset: SessionFilterPreset | null) => void;
  onApplyCustomFilter?: (criteria: SessionFilterCriteria) => void;
  onSaveFilterPreset?: (input: {
    name: string;
    criteria: SessionFilterCriteria;
    isDefault: boolean;
  }) => Promise<void> | void;
  onDeleteFilterPreset?: (id: string) => Promise<void> | void;
  onToggleDefaultFilterPreset?: (preset: SessionFilterPreset) => Promise<void> | void;
  onClearFilter?: () => void;
}) {
  const [userName, setUserName] = useState('');
  const [userImage, setUserImage] = useState<string | null>(null);
  const [visibleSessions, setVisibleSessions] = useState(6);
  const [collapsed, setCollapsed] = useState(
    () => localStorage.getItem('erneste:sidebar-collapsed') === '1',
  );
  const [recentPopoverOpen, setRecentPopoverOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [versionInfo, setVersionInfo] = useState<UpdateVersionState | null>(null);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);

  useEffect(() => {
    let active = true;
    ernesteApi.system
      .version()
      .then((info) => {
        if (active) setVersionInfo(info);
      })
      .catch(() => {
        // ignore version check error
      });
    return () => {
      active = false;
    };
  }, []);

  function toggleCollapsed() {
    setCollapsed((current) => {
      const next = !current;
      if (next) localStorage.setItem('erneste:sidebar-collapsed', '1');
      else localStorage.removeItem('erneste:sidebar-collapsed');
      return next;
    });
  }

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
            setUserImage(session?.user?.image ?? null);
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setUserName('');
            setUserImage(null);
          }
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
  const displayedSessions = sessions.slice(0, visibleSessions);
  const hasMoreSessions = sessions.length > visibleSessions;
  const pinnedProjects = projects.filter((p) => p.pinned && !p.archived);
  const filterActive = hasActiveSessionFilter(activePresetId, activeFilterCriteria);

  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('erneste:sidebar-width'));
      if (Number.isFinite(saved) && saved >= 180 && saved <= 440) return saved;
    } catch {
      // ignore storage errors
    }
    return 256;
  });
  const [resizing, setResizing] = useState(false);

  function startResize(e: React.PointerEvent<HTMLDivElement>) {
    if (collapsed) return;
    e.preventDefault();
    setResizing(true);
    const startX = e.clientX;
    const startWidth = sidebarWidth;
    let latestWidth = startWidth;
    const onMove = (ev: PointerEvent) => {
      latestWidth = Math.max(180, Math.min(440, Math.round(startWidth + (ev.clientX - startX))));
      setSidebarWidth(latestWidth);
    };
    const onUp = () => {
      setResizing(false);
      try {
        localStorage.setItem('erneste:sidebar-width', String(latestWidth));
      } catch {
        // ignore storage errors
      }
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  return (
    <aside
      aria-label="Workspace sidebar"
      data-collapsed={collapsed || undefined}
      style={!collapsed ? { width: sidebarWidth, minWidth: sidebarWidth } : undefined}
      className={
        (collapsed ? 'w-16! min-w-16! max-w-16!' : '') +
        (resizing ? ' select-none' : ' transition-[width] duration-150') +
        ' relative overflow-hidden [&_button]:rounded-md [&_button]:focus-visible:ring-2 [&_button]:focus-visible:ring-[var(--accent)]'
      }
    >
      {!collapsed && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize sidebar"
          onPointerDown={startResize}
          className={`absolute top-0 right-0 z-20 h-full w-1.5 cursor-col-resize transition-colors ${
            resizing ? 'bg-[var(--accent)]/60' : 'hover:bg-[var(--accent)]/35'
          }`}
        />
      )}
      <div className={'brand ' + (collapsed ? 'flex-col justify-center gap-2 px-0!' : 'justify-between')}>
        <div
          role="button"
          tabIndex={0}
          onClick={onNew}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onNew();
            }
          }}
          aria-label="New session"
          title="New session"
          className="flex cursor-pointer items-center gap-2.5 overflow-hidden"
        >
          <HatIcon />
          {!collapsed && <span className="truncate">Erneste</span>}
        </div>
        <button
          type="button"
          onClick={toggleCollapsed}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="flex size-7 shrink-0 items-center justify-center rounded-md text-[var(--muted-foreground)] hover:bg-white/5 hover:text-[var(--text)]"
        >
          {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
        </button>
      </div>
      <div className={'sidecontent ' + (collapsed ? 'items-center px-2!' : '')}>
        {onBot && (
          <>
            {collapsed ? (
              <div className="my-1 h-px w-8 shrink-0 bg-[var(--border)]" role="separator" />
            ) : (
              <div className="label flex items-center justify-between" title="Persistent Assistants">
                <span>Bots</span>
                {onBotNew && (
                  <button
                    type="button"
                    aria-label="New bot"
                    title="New bot"
                    onClick={onBotNew}
                    className="rounded p-0.5 text-[var(--muted)] hover:bg-[var(--card)] hover:text-[var(--text)]"
                  >
                    <Plus size={13} />
                  </button>
                )}
              </div>
            )}
            {bots.length === 0 && !collapsed ? (
              <div className="px-2 py-2 text-center text-[11px] text-[var(--muted)] opacity-70">
                Add a bot to get started
              </div>
            ) : (
              bots.map((b) => (
                <button
                  key={b.id}
                  className={
                    'sideitem ' +
                    (activeBotId === b.id ? 'active ' : '') +
                    (collapsed ? 'justify-center px-0!' : '')
                  }
                  aria-current={activeBotId === b.id ? 'page' : undefined}
                  title={b.projectId ? `${b.name} (Project: ${b.projectId})` : b.name}
                  onClick={() => onBot(b.id)}
                >
                  <BotIcon size={16} style={{ color: b.hatColor || 'var(--accent)' }} />
                  {!collapsed && (
                    <span className="flex-1 truncate text-left">{b.name}</span>
                  )}
                </button>
              ))
            )}
          </>
        )}
        {collapsed ? (
          <div className="my-1 h-px w-8 shrink-0 bg-[var(--border)]" role="separator" />
        ) : (
          <div className="label flex items-center justify-between" title="Pinned agents">
            <span>Agents</span>
            <button
              type="button"
              aria-label="New agent"
              title="New agent"
              onClick={onAgentNew}
              className="rounded p-0.5 text-[var(--muted)] hover:bg-[var(--card)] hover:text-[var(--text)]"
            >
              <Plus size={13} />
            </button>
          </div>
        )}
        {agents
          .filter((a) => a.pinned)
          .map((a) => (
            <div className={'sessionrow group' + (agentId === a.id ? ' sessionrow-selected' : '')} key={a.id}>
              <button
                className={
                  'sideitem ' +
                  (agentId === a.id ? 'active ' : '') +
                  (collapsed ? 'justify-center px-0!' : '')
                }
                aria-current={agentId === a.id || undefined}
                aria-label={a.name}
                title={a.name}
                onClick={() => onAgent(a.id)}
              >
                <HatIcon color={a.hatColor} glyph={a.hatGlyph} size={23} />
                {!collapsed && <span className="truncate">{a.name}</span>}
              </button>
              {!collapsed && (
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
              )}
            </div>
          ))}
        <button
          className={
            'sideitem muted' +
            (moreAgentsActive ? ' selected' : '') +
            (collapsed ? ' justify-center px-0!' : '')
          }
          aria-current={moreAgentsActive ? 'page' : undefined}
          title="More agents"
          onClick={onMoreAgents}
        >
          <ChevronRight size={15} /> {!collapsed && 'More agents'}
        </button>
        {(onProject || onAllProjects) && (
          <>
            {collapsed ? (
              <div className="my-1 h-px w-8 shrink-0 bg-[var(--border)]" role="separator" />
            ) : (
              <div className="label space" title="Pinned projects">Projects</div>
            )}
            {pinnedProjects.map((p) => {
              const isSelected = activeView === 'project' && activeProjectId === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  className={
                    'sideitem ' +
                    (isSelected ? 'active ' : '') +
                    (collapsed ? 'justify-center px-0!' : '')
                  }
                  aria-current={isSelected ? 'page' : undefined}
                  aria-label={p.name}
                  title={p.name}
                  onClick={() => onProject?.(p.id)}
                >
                  <span
                    className="size-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: p.color || 'var(--accent)' }}
                  />
                  {!collapsed && <span className="truncate">{p.name}</span>}
                </button>
              );
            })}
            {onAllProjects && (
              <button
                type="button"
                className={'sideitem muted' + (collapsed ? ' justify-center px-0!' : '')}
                aria-label="All Projects"
                title="All Projects"
                onClick={onAllProjects}
              >
                <FolderKanban size={15} /> {!collapsed && 'All Projects'}
              </button>
            )}
          </>
        )}
        {collapsed && (
          <>
            <div className="my-1 h-px w-8 shrink-0 bg-[var(--border)]" role="separator" />
            <Popover open={recentPopoverOpen} onOpenChange={setRecentPopoverOpen}>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className="sideitem muted justify-center px-0!"
                  aria-label="Recent sessions"
                  title="Recent sessions"
                >
                  <History size={16} />
                </button>
              </PopoverTrigger>
              <PopoverPortal>
                <PopoverContent
                  side="right"
                  align="start"
                  sideOffset={8}
                  className="w-64 max-h-96 overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 shadow-xl"
                >
                  <div className="mb-1.5 px-2 text-xs font-medium text-[var(--muted-foreground)]">
                    Recent sessions
                  </div>
                  {displayedSessions.length === 0 ? (
                    <div className="px-2 py-3 text-xs text-[var(--muted-foreground)]">
                      No recent sessions
                    </div>
                  ) : (
                    <>
                      {displayedSessions.map((s) => (
                        <div
                          className={'sessionrow group' + (sessionId === s.id ? ' sessionrow-selected' : '')}
                          key={s.id}
                        >
                          <button
                            className={'session ' + (sessionId === s.id ? 'chosen' : '')}
                            aria-current={sessionId === s.id || undefined}
                            onClick={() => {
                              onSession(s.id);
                              setRecentPopoverOpen(false);
                            }}
                          >
                            <Marker
                              compact
                              status={sessionStatuses?.[s.id] ?? 'idle'}
                              title={
                                sessionStatuses?.[s.id] === 'waiting'
                                  ? 'Waiting for tool approval'
                                  : sessionStatuses?.[s.id] === 'streaming'
                                    ? 'Generating...'
                                    : sessionStatuses?.[s.id] === 'error'
                                      ? 'Failed'
                                      : sessionStatuses?.[s.id] === 'done'
                                        ? 'Done'
                                        : 'Idle'
                              }
                              className="mr-2"
                            />
                            <span className="truncate">{s.title}</span>
                          </button>
                          <SessionActions session={s} onRename={onRename} onFork={onFork} onDelete={onDelete} />
                        </div>
                      ))}
                      {hasMoreSessions && (
                        <button
                          type="button"
                          className="sideitem muted mt-1"
                          onClick={() => setVisibleSessions((count) => count + 6)}
                        >
                          <ChevronDown size={15} /> More sessions
                        </button>
                      )}
                    </>
                  )}
                </PopoverContent>
              </PopoverPortal>
            </Popover>
          </>
        )}
        {!collapsed && (displayedSessions.length > 0 || filterActive || filtersOpen) && (
          <div>
            <div className="label space flex items-center justify-between pr-1">
              <span>Recent sessions</span>
              {onSelectFilterPreset && (
                <button
                  type="button"
                  onClick={() => setFiltersOpen((v) => !v)}
                  aria-expanded={filtersOpen}
                  aria-label="Filter recent sessions"
                  title={filterActive ? 'Filters active' : 'Filter recent sessions'}
                  className={
                    'relative inline-flex size-5 items-center justify-center rounded transition-colors ' +
                    (filtersOpen || filterActive
                      ? 'bg-[var(--accent)]/15 text-[var(--accent)]'
                      : 'text-[var(--muted-foreground)] hover:bg-white/5 hover:text-[var(--text)]')
                  }
                >
                  <Filter size={12} />
                  {filterActive && (
                    <span
                      className="absolute -right-0.5 -top-0.5 size-1.5 rounded-full bg-[var(--accent)]"
                      aria-label="Active filter"
                    />
                  )}
                </button>
              )}
            </div>
            {onSelectFilterPreset &&
              onApplyCustomFilter &&
              onSaveFilterPreset &&
              onDeleteFilterPreset &&
              onToggleDefaultFilterPreset &&
              onClearFilter && (
                <SessionFiltersBar
                  open={filtersOpen}
                  presets={filterPresets}
                  activePresetId={activePresetId}
                  activeCriteria={activeFilterCriteria}
                  projects={projects}
                  agents={agents}
                  hideProjectPicker={false}
                  onSelectPreset={onSelectFilterPreset}
                  onApplyCustom={onApplyCustomFilter}
                  onSavePreset={onSaveFilterPreset}
                  onDeletePreset={onDeleteFilterPreset}
                  onToggleDefaultPreset={onToggleDefaultFilterPreset}
                  onClear={onClearFilter}
                />
              )}
            {displayedSessions.length === 0 ? (
              <div className="px-2 py-2 text-xs text-[var(--muted-foreground)]">
                No sessions match filter
              </div>
            ) : (
              displayedSessions.map((s) => (
                <div className={'sessionrow group' + (sessionId === s.id ? ' sessionrow-selected' : '')} key={s.id}>
                  <button
                    className={
                      'session ' + (sessionId === s.id ? 'chosen' : '')
                    }
                    aria-current={sessionId === s.id || undefined}
                    onClick={() => onSession(s.id)}
                  >
                    <span className="truncate">{s.title}</span>
                    {s.archived && (
                      <span className="ml-1.5 shrink-0 rounded border border-[var(--border)] px-1 py-0.2 text-[9px] text-[var(--muted-foreground)]">
                        Archived
                      </span>
                    )}
                  </button>
                  <div className="relative flex h-6 w-6 shrink-0 items-center justify-center">
                    <span className="transition-opacity group-hover:opacity-0">
                      <Marker
                        compact
                        status={sessionStatuses?.[s.id] ?? 'idle'}
                        title={
                          sessionStatuses?.[s.id] === 'waiting'
                            ? 'Waiting for tool approval'
                            : sessionStatuses?.[s.id] === 'streaming'
                              ? 'Generating...'
                              : sessionStatuses?.[s.id] === 'error'
                                ? 'Failed'
                                : sessionStatuses?.[s.id] === 'done'
                                  ? 'Done'
                                  : 'Idle'
                        }
                      />
                    </span>
                    <div className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity group-hover:opacity-100">
                      <SessionActions session={s} onRename={onRename} onFork={onFork} onDelete={onDelete} />
                    </div>
                  </div>
                </div>
              ))
            )}
            {hasMoreSessions && (
              <button
                type="button"
                className="sideitem muted"
                onClick={() => setVisibleSessions((count) => count + 6)}
              >
                <ChevronDown size={15} /> More sessions
              </button>
            )}
          </div>
        )}
      </div>
      <div
        className={
          'sidebottom ' +
          (collapsed
            ? 'flex flex-col items-center gap-1.5 px-2! py-2!'
            : 'flex items-center justify-between px-2.5! py-2!')
        }
      >
        <div className={'flex items-center ' + (collapsed ? 'flex-col gap-1.5' : 'gap-1')}>
          <button
            type="button"
            aria-label="Open settings"
            title={userName ? `Settings (${userName})` : 'Settings'}
            onClick={onSettings}
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--muted)] transition-colors hover:bg-[var(--card)] hover:text-[var(--text)]"
          >
            <Settings size={15} />
          </button>
          {onScheduledTasks && (
            <button
              type="button"
              aria-label="Scheduled Tasks"
              aria-current={scheduledTasksActive ? 'page' : undefined}
              title="Scheduled Tasks"
              onClick={onScheduledTasks}
              className={
                'inline-flex h-8 w-8 items-center justify-center rounded-md transition-colors ' +
                (scheduledTasksActive
                  ? 'bg-[var(--card)] text-[var(--text)]'
                  : 'text-[var(--muted)] hover:bg-[var(--card)] hover:text-[var(--text)]')
              }
            >
              <CalendarClock size={15} />
            </button>
          )}
          {onLibrary && (
            <button
              type="button"
              aria-label="Library"
              aria-current={activeView === 'library' ? 'page' : undefined}
              title="Library"
              onClick={onLibrary}
              className={
                'inline-flex h-8 w-8 items-center justify-center rounded-md transition-colors ' +
                (activeView === 'library'
                  ? 'bg-[var(--card)] text-[var(--text)]'
                  : 'text-[var(--muted)] hover:bg-[var(--card)] hover:text-[var(--text)]')
              }
            >
              <FolderOpen size={15} />
            </button>
          )}
        </div>

        <div className={'flex items-center ' + (collapsed ? 'flex-col gap-1.5' : 'gap-1.5')}>
          <button
            type="button"
            aria-label="Search"
            aria-keyshortcuts="Meta+K Control+K"
            title="Search... (Ctrl+K)"
            onClick={onSearch}
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--muted)] transition-colors hover:bg-[var(--card)] hover:text-[var(--text)]"
          >
            <Search size={15} />
          </button>
          {onNotifications && (
            <button
              type="button"
              aria-label="Notifications"
              aria-current={notificationsActive ? 'page' : undefined}
              title={
                unreadNotifications > 0
                  ? `Notifications (${unreadNotifications} unread)`
                  : 'Notifications'
              }
              onClick={onNotifications}
              className={
                'relative inline-flex h-8 w-8 items-center justify-center rounded-full border transition-colors ' +
                (notificationsActive
                  ? 'border-[var(--accent)] bg-[var(--card)] text-[var(--text)]'
                  : 'border-[var(--border)] bg-[var(--card)] text-[var(--text)] hover:border-[var(--accent)]/60')
              }
            >
              <Bell size={14} />
              {unreadNotifications > 0 && (
                <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[var(--accent)]" />
              )}
            </button>
          )}
          {versionInfo?.updateAvailable && (
            <button
              type="button"
              aria-label={`Update available: v${versionInfo.latestVersion}`}
              title={`Update available: v${versionInfo.latestVersion}`}
              onClick={() => setUpdateModalOpen(true)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--card)] text-[var(--text)] transition-colors hover:border-[var(--accent)]/60"
            >
              <CircleArrowUp size={15} />
            </button>
          )}
        </div>
      </div>
      <UpdateModal
        open={updateModalOpen}
        onOpenChange={setUpdateModalOpen}
        info={versionInfo}
      />
    </aside>
  );
}
