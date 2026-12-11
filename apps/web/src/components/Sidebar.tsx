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
  Pencil,
  PinOff,
  Trash2,
  X,
} from 'lucide-react';
import { HatIcon } from './HatIcon';
import { SessionActions } from './SessionActions';
import { SessionFiltersBar } from './SessionFiltersBar';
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

function PinnedAgentMenu({
  agent,
  onEdit,
  onUnpin,
  onDelete,
}: {
  agent: Agent;
  onEdit: (id: string) => void;
  onUnpin: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="session-menu-trigger"
          aria-label={`Actions for ${agent.name}`}
          title={`Actions for ${agent.name}`}
        >
          <MoreHorizontal size={15} />
        </button>
      </PopoverTrigger>
      <PopoverPortal>
        <PopoverContent
          className="session-action-menu"
          side="right"
          align="start"
          sideOffset={6}
        >
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onEdit(agent.id);
            }}
          >
            <Pencil size={13} className="text-[var(--muted)]" />
            <span>Edit</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onUnpin(agent.id);
            }}
          >
            <PinOff size={13} className="text-[var(--muted)]" />
            <span>Unpin</span>
          </button>
          <div className="my-1 h-px bg-[var(--border)]" role="separator" />
          <button
            type="button"
            className="session-action-delete"
            onClick={() => {
              setOpen(false);
              onDelete(agent.id);
            }}
          >
            <Trash2 size={13} />
            <span>Delete</span>
          </button>
        </PopoverContent>
      </PopoverPortal>
    </Popover>
  );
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
  mobileOpen = false,
  onMobileClose,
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
  mobileOpen?: boolean;
  onMobileClose?: () => void;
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
  const [visibleSessions, setVisibleSessions] = useState(8);
  const [collapsed, setCollapsed] = useState(
    () => typeof localStorage !== 'undefined' && localStorage.getItem('erneste:sidebar-collapsed') === '1',
  );
  const [recentPopoverOpen, setRecentPopoverOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const isCollapsed = collapsed && !mobileOpen;

  function toggleCollapsed() {
    setCollapsed((current) => {
      const next = !current;
      if (next) localStorage.setItem('erneste:sidebar-collapsed', '1');
      else localStorage.removeItem('erneste:sidebar-collapsed');
      return next;
    });
  }

  function wrapNav(fn?: () => void) {
    return () => {
      fn?.();
      onMobileClose?.();
    };
  }

  useEffect(() => {
    let request: AbortController | undefined;

    function loadAccount() {
      request?.abort();
      const controller = new AbortController();
      request = controller;
      void ernesteApi.auth
        .session(controller.signal)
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
  const pinnedAgents = agents.filter((a) => a.pinned);
  const filterActive = hasActiveSessionFilter(activePresetId, activeFilterCriteria);

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 backdrop-blur-[2px] md:hidden"
          onClick={onMobileClose}
          aria-hidden="true"
        />
      )}
      <aside
        aria-label="Workspace sidebar"
        data-collapsed={isCollapsed || undefined}
        className={
          'workspace-sidebar transition-[width,transform] duration-150 ' +
          (isCollapsed ? 'w-16! min-w-16! max-w-16!' : 'w-64!') +
          ' ' +
          (mobileOpen
            ? 'fixed inset-y-0 left-0 z-50 flex translate-x-0 shadow-2xl md:static md:shadow-none'
            : 'hidden md:flex')
        }
      >
        <div
          className={
            'brand ' +
            (isCollapsed ? 'flex-col justify-center gap-1.5 px-0! h-auto py-3' : 'justify-between')
          }
        >
          <div className="flex items-center gap-2 overflow-hidden">
            <HatIcon size={26} />
            {!isCollapsed && <span className="brand-wordmark truncate">Erneste</span>}
          </div>
          {mobileOpen ? (
            <button
              type="button"
              onClick={onMobileClose}
              aria-label="Close sidebar"
              className="flex size-7 shrink-0 items-center justify-center rounded-md text-[var(--muted)] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text)] md:hidden"
            >
              <X size={16} />
            </button>
          ) : (
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="flex size-7 shrink-0 items-center justify-center rounded-md text-[var(--muted)] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
            >
              {isCollapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
            </button>
          )}
        </div>

        <div className={'sidecontent ' + (isCollapsed ? 'items-center px-2!' : '')}>
          {/* Primary actions */}
          <div className={isCollapsed ? 'flex flex-col items-center gap-1' : 'mb-1 space-y-1'}>
            <button
              type="button"
              className={
                'flex w-full items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--card)] text-[13px] font-medium text-[var(--text)] transition-colors hover:border-[var(--accent-border)] hover:bg-[var(--surface-hover)] ' +
                (isCollapsed ? 'size-9 justify-center p-0' : 'px-2.5 py-2')
              }
              aria-label="New session"
              title="New session"
              onClick={wrapNav(onNew)}
            >
              <Plus size={15} className="shrink-0 text-[var(--accent)]" />
              {!isCollapsed && <span>New session</span>}
            </button>

            <button
              type="button"
              className={'sideitem ' + (isCollapsed ? 'size-9 justify-center p-0!' : '')}
              aria-label="Search"
              aria-keyshortcuts="Meta+K Control+K"
              title="Search… (⌘K)"
              onClick={wrapNav(onSearch)}
            >
              <Search size={15} className="shrink-0 text-[var(--muted)]" />
              {!isCollapsed && (
                <>
                  <span className="flex-1 text-left text-[var(--muted)]">Search</span>
                  <kbd>⌘K</kbd>
                </>
              )}
            </button>
          </div>

          {/* Workspace navigation */}
          {onNotifications && (
            <button
              type="button"
              className={
                'sideitem relative ' +
                (notificationsActive ? 'active ' : '') +
                (isCollapsed ? 'size-9 justify-center p-0!' : '')
              }
              aria-label="Notifications"
              aria-current={notificationsActive ? 'page' : undefined}
              title="Notifications"
              onClick={wrapNav(onNotifications)}
            >
              <Bell size={15} className="shrink-0" />
              {!isCollapsed && <span className="flex-1 text-left">Notifications</span>}
              {unreadNotifications > 0 && (
                <span
                  className={
                    isCollapsed
                      ? 'absolute right-1.5 top-1.5 size-2 rounded-full bg-[var(--accent)]'
                      : 'rounded-full bg-[var(--accent)] px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white'
                  }
                >
                  {isCollapsed ? '' : unreadNotifications > 99 ? '99+' : unreadNotifications}
                </span>
              )}
            </button>
          )}
          {onLibrary && (
            <button
              type="button"
              className={
                'sideitem ' +
                (activeView === 'library' ? 'active ' : '') +
                (isCollapsed ? 'size-9 justify-center p-0!' : '')
              }
              aria-current={activeView === 'library' ? 'page' : undefined}
              aria-label="Library"
              title="Library"
              onClick={wrapNav(onLibrary)}
            >
              <FolderOpen size={15} className="shrink-0" />
              {!isCollapsed && <span className="flex-1 text-left">Library</span>}
            </button>
          )}
          {onScheduledTasks && (
            <button
              type="button"
              className={
                'sideitem ' +
                (scheduledTasksActive ? 'active ' : '') +
                (isCollapsed ? 'size-9 justify-center p-0!' : '')
              }
              aria-label="Scheduled Tasks"
              aria-current={scheduledTasksActive ? 'page' : undefined}
              title="Scheduled Tasks"
              onClick={wrapNav(onScheduledTasks)}
            >
              <CalendarClock size={15} className="shrink-0" />
              {!isCollapsed && <span className="flex-1 text-left">Scheduled Tasks</span>}
            </button>
          )}

          {/* Bots */}
          {onBot && (
            <>
              {isCollapsed ? (
                <div className="my-2 h-px w-8 shrink-0 bg-[var(--border)]" role="separator" />
              ) : (
                <div className="label flex items-center justify-between pr-1" title="Persistent Assistants">
                  <span>Bots</span>
                  {onBotNew && (
                    <button
                      type="button"
                      onClick={wrapNav(onBotNew)}
                      aria-label="New bot"
                      title="New bot"
                      className="inline-flex size-5 items-center justify-center rounded text-[var(--muted)] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
                    >
                      <Plus size={12} />
                    </button>
                  )}
                </div>
              )}
              {bots.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  className={
                    'sideitem ' +
                    (activeBotId === b.id ? 'active ' : '') +
                    (isCollapsed ? 'size-9 justify-center p-0!' : '')
                  }
                  aria-current={activeBotId === b.id ? 'page' : undefined}
                  title={b.name}
                  onClick={wrapNav(() => onBot(b.id))}
                >
                  <BotIcon size={15} className="shrink-0" style={{ color: b.hatColor || 'var(--accent)' }} />
                  {!isCollapsed && <span className="flex-1 truncate text-left">{b.name}</span>}
                </button>
              ))}
              {bots.length === 0 && onBotNew && !isCollapsed && (
                <button
                  type="button"
                  className="sideitem muted"
                  title="New bot"
                  onClick={wrapNav(onBotNew)}
                >
                  <Plus size={14} />
                  <span>New bot</span>
                </button>
              )}
            </>
          )}

          {/* Pinned Agents */}
          {isCollapsed ? (
            <div className="my-2 h-px w-8 shrink-0 bg-[var(--border)]" role="separator" />
          ) : (
            <div className="label flex items-center justify-between pr-1" title="Pinned agents">
              <span>Agents</span>
              <button
                type="button"
                onClick={wrapNav(onAgentNew)}
                aria-label="New agent"
                title="New agent"
                className="inline-flex size-5 items-center justify-center rounded text-[var(--muted)] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
              >
                <Plus size={12} />
              </button>
            </div>
          )}
          {pinnedAgents.map((a) => (
            <div
              className={'sessionrow group' + (agentId === a.id ? ' sessionrow-selected' : '')}
              key={a.id}
            >
              <button
                type="button"
                className={
                  'sideitem ' +
                  (agentId === a.id ? 'active ' : '') +
                  (isCollapsed ? 'size-9 justify-center p-0!' : '')
                }
                aria-current={agentId === a.id || undefined}
                aria-label={a.name}
                title={a.name}
                onClick={wrapNav(() => onAgent(a.id))}
              >
                <HatIcon color={a.hatColor} glyph={a.hatGlyph} size={21} />
                {!isCollapsed && <span className="truncate">{a.name}</span>}
              </button>
              {!isCollapsed && (
                <PinnedAgentMenu
                  agent={a}
                  onEdit={onAgentEdit}
                  onUnpin={onAgentUnpin}
                  onDelete={onAgentDelete}
                />
              )}
            </div>
          ))}
          <button
            type="button"
            className={
              'sideitem muted' +
              (moreAgentsActive ? ' active' : '') +
              (isCollapsed ? ' size-9 justify-center p-0!' : '')
            }
            aria-current={moreAgentsActive ? 'page' : undefined}
            title="All agents & routers"
            onClick={wrapNav(onMoreAgents)}
          >
            <ChevronRight size={14} className="shrink-0" />
            {!isCollapsed && <span>All agents &amp; routers</span>}
          </button>

          {/* Projects */}
          {(onProject || onAllProjects) && (
            <>
              {isCollapsed ? (
                <div className="my-2 h-px w-8 shrink-0 bg-[var(--border)]" role="separator" />
              ) : (
                <div className="label flex items-center justify-between pr-1" title="Pinned projects">
                  <span>Projects</span>
                  {onAllProjects && (
                    <button
                      type="button"
                      onClick={wrapNav(onAllProjects)}
                      aria-label="Manage projects"
                      title="All projects"
                      className="inline-flex size-5 items-center justify-center rounded text-[var(--muted)] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
                    >
                      <FolderKanban size={12} />
                    </button>
                  )}
                </div>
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
                      (isCollapsed ? 'size-9 justify-center p-0!' : '')
                    }
                    aria-current={isSelected ? 'page' : undefined}
                    aria-label={p.name}
                    title={p.name}
                    onClick={wrapNav(() => onProject?.(p.id))}
                  >
                    <span
                      className="size-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: p.color || 'var(--accent)' }}
                    />
                    {!isCollapsed && <span className="truncate">{p.name}</span>}
                  </button>
                );
              })}
              {onAllProjects && (pinnedProjects.length === 0 || isCollapsed) && (
                <button
                  type="button"
                  className={'sideitem muted' + (isCollapsed ? ' size-9 justify-center p-0!' : '')}
                  aria-label="All Projects"
                  title="All Projects"
                  onClick={wrapNav(onAllProjects)}
                >
                  <FolderKanban size={14} className="shrink-0" />
                  {!isCollapsed && <span>All Projects</span>}
                </button>
              )}
            </>
          )}

          {/* Collapsed Recent Sessions Popover */}
          {isCollapsed && (
            <>
              <div className="my-2 h-px w-8 shrink-0 bg-[var(--border)]" role="separator" />
              <Popover open={recentPopoverOpen} onOpenChange={setRecentPopoverOpen}>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    className="sideitem muted size-9 justify-center p-0!"
                    aria-label="Recent sessions"
                    title="Recent sessions"
                  >
                    <History size={15} />
                  </button>
                </PopoverTrigger>
                <PopoverPortal>
                  <PopoverContent
                    side="right"
                    align="start"
                    sideOffset={8}
                    className="w-64 max-h-96 overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--side)] p-2 shadow-xl"
                  >
                    <div className="mb-1.5 px-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                      Recent sessions
                    </div>
                    {displayedSessions.length === 0 ? (
                      <div className="px-2 py-3 text-xs text-[var(--muted)]">
                        No recent sessions
                      </div>
                    ) : (
                      <>
                        {displayedSessions.map((s) => (
                          <div
                            className={
                              'sessionrow group' + (sessionId === s.id ? ' sessionrow-selected' : '')
                            }
                            key={s.id}
                          >
                            <button
                              type="button"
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
                                    ? 'Waiting to send...'
                                    : sessionStatuses?.[s.id] === 'streaming'
                                      ? 'Streaming...'
                                      : sessionStatuses?.[s.id] === 'error'
                                        ? 'Error'
                                        : 'Ready'
                                }
                                className="mr-1"
                              />
                              <span className="truncate">{s.title}</span>
                            </button>
                            <SessionActions
                              session={s}
                              onRename={onRename}
                              onFork={onFork}
                              onDelete={onDelete}
                            />
                          </div>
                        ))}
                        {hasMoreSessions && (
                          <button
                            type="button"
                            className="sideitem muted mt-1"
                            onClick={() => setVisibleSessions((count) => count + 8)}
                          >
                            <ChevronDown size={14} /> More sessions
                          </button>
                        )}
                      </>
                    )}
                  </PopoverContent>
                </PopoverPortal>
              </Popover>
            </>
          )}

          {/* Expanded Recent Sessions */}
          {!isCollapsed && (displayedSessions.length > 0 || filterActive || filtersOpen) && (
            <div className="mt-1">
              <div className="label flex items-center justify-between pr-1">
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
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]')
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
                <div className="px-2 py-2 text-xs text-[var(--muted)]">
                  No sessions match filter
                </div>
              ) : (
                displayedSessions.map((s) => (
                  <div
                    className={
                      'sessionrow group' + (sessionId === s.id ? ' sessionrow-selected' : '')
                    }
                    key={s.id}
                  >
                    <button
                      type="button"
                      className={'session ' + (sessionId === s.id ? 'chosen' : '')}
                      aria-current={sessionId === s.id || undefined}
                      onClick={wrapNav(() => onSession(s.id))}
                    >
                      <Marker
                        compact
                        status={sessionStatuses?.[s.id] ?? 'idle'}
                        title={
                          sessionStatuses?.[s.id] === 'waiting'
                            ? 'Waiting to send...'
                            : sessionStatuses?.[s.id] === 'streaming'
                              ? 'Streaming...'
                              : sessionStatuses?.[s.id] === 'error'
                                ? 'Error'
                                : 'Ready'
                        }
                        className="mr-0.5"
                      />
                      <span className="truncate">{s.title}</span>
                      {s.archived && (
                        <span className="ml-auto shrink-0 rounded border border-[var(--border)] px-1 py-0.5 text-[9px] text-[var(--muted)]">
                          Archived
                        </span>
                      )}
                    </button>
                    <SessionActions
                      session={s}
                      onRename={onRename}
                      onFork={onFork}
                      onDelete={onDelete}
                    />
                  </div>
                ))
              )}
              {hasMoreSessions && (
                <button
                  type="button"
                  className="sideitem muted"
                  onClick={() => setVisibleSessions((count) => count + 8)}
                >
                  <ChevronDown size={14} /> Show more
                </button>
              )}
            </div>
          )}
        </div>

        <div className={'sidebottom ' + (isCollapsed ? 'flex flex-col items-center px-2!' : '')}>
          {isCollapsed ? (
            <button
              type="button"
              className="profile justify-center px-0!"
              aria-label="Open settings"
              title={`${userName || 'Operator'} · Settings`}
              onClick={wrapNav(onSettings)}
            >
              <span className="avatar overflow-hidden">
                {userImage ? (
                  <img src={userImage} alt="" className="size-full object-cover" />
                ) : (
                  initials
                )}
              </span>
            </button>
          ) : (
            <button
              type="button"
              className="profile"
              aria-label="Open settings"
              onClick={wrapNav(onSettings)}
            >
              <span className="avatar overflow-hidden">
                {userImage ? (
                  <img src={userImage} alt="" className="size-full object-cover" />
                ) : (
                  initials
                )}
              </span>
              <span className="truncate font-medium">{userName || 'Operator'}</span>
              <Settings size={14} className="shrink-0 text-[var(--muted)]" />
            </button>
          )}
        </div>
      </aside>
    </>
  );
}
