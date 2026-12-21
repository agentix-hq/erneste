import { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Bell,
  Bot as BotIcon,
  CalendarClock,
  ChevronDown,
  CircleArrowUp,
  FolderOpen,
  History,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings,
  X,
} from 'lucide-react';
import { HatIcon } from './HatIcon';
import { SessionActions } from './SessionActions';
import { UpdateModal, type UpdateVersionState } from './UpdateModal';
import { Popover, PopoverContent, PopoverPortal, PopoverTrigger } from './ui/popover';
import { Marker, type MarkerStatus } from './ui/marker';
import {
  LabelPickerPopover,
  SectionFilterBadgeRow,
  SectionFilterPopover,
} from './SectionFilterControls';
import {
  filterAgentsForSidebar,
  filterBotsForSidebar,
  filterProjectsForSidebar,
  getShowSidebarCreateButtons,
  hasActiveFilterCriteria,
  loadCollapsedSections,
  saveCollapsedSections,
  sidebarShowCreateButtonsEvent,
  type SidebarSectionKey,
} from './sidebar-helpers';
import {
  ernesteApi,
  type Agent,
  type FilterPresetScope,
  type LabelEntityType,
  type Project,
  type ResolvedProjectAgent,
  type Session,
  type SessionFilterCriteria,
  type SessionFilterPreset,
  type SidebarLabel,
} from '../lib/api';
import type { Bot } from './BotWorkspace';

export const accountChangedEvent = 'erneste:account-changed';

export type ActiveView = 'chat' | 'project' | 'library' | 'sessions' | 'archived';

export function resolveInitialSessionFilter(presets: SessionFilterPreset[]): {
  activePresetId: string | null;
  activeCriteria: SessionFilterCriteria;
} {
  const defaultPreset = presets.find(
    (p) => (p.scope ?? 'sessions') === 'sessions' && p.isDefault,
  );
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
  return hasActiveFilterCriteria(activePresetId, criteria);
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

function SectionCollapseCaret({
  collapsed,
  label,
  onClick,
}: {
  collapsed: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={!collapsed}
      aria-label={collapsed ? `Expand ${label}` : `Collapse ${label}`}
      className={
        'inline-flex size-4 shrink-0 items-center justify-center rounded-full! border border-[var(--border)] bg-[var(--card)] text-[var(--muted)] transition-opacity duration-150 hover:text-[var(--text)] ' +
        (collapsed ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100')
      }
    >
      <ChevronDown
        size={10}
        className={'transition-transform duration-150 ' + (collapsed ? '-rotate-90' : 'rotate-0')}
      />
    </button>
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
  scopedProjectId = null,
  filterPresets = [],
  activePresetId = null,
  activeFilterCriteria = {},
  labels = [],
  labelMaps,
  onAgent,
  onBot,
  onBotNew,
  onNotifications,
  onScheduledTasks,
  onProject,
  onProjectNew,
  onClearProjectScope,
  onAllProjects,
  onAllSessions,
  onArchivedSessions,
  onLibrary,
  onSession,
  onDelete,
  onRename,
  onFork,
  onArchive,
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
  onOverwriteFilterPreset,
  onDeleteFilterPreset,
  onToggleDefaultFilterPreset,
  onClearFilter,
  onCreateLabel,
  onUpdateLabel,
  onDeleteLabel,
  onToggleEntityLabel,
}: {
  agents: Array<Agent | ResolvedProjectAgent>;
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
  scopedProjectId?: string | null;
  filterPresets?: SessionFilterPreset[];
  activePresetId?: string | null;
  activeFilterCriteria?: SessionFilterCriteria;
  labels?: SidebarLabel[];
  labelMaps?: Record<LabelEntityType, Record<string, string[]>>;
  onAgent: (id: string) => void;
  onBot?: (id: string) => void;
  onBotNew?: () => void;
  onNotifications?: () => void;
  onScheduledTasks?: () => void;
  onProject?: (id: string) => void;
  onProjectNew?: () => void;
  onClearProjectScope?: () => void;
  onAllProjects?: () => void;
  onAllSessions?: () => void;
  onArchivedSessions?: () => void;
  onLibrary?: () => void;
  onSession: (id: string) => void;
  onDelete: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onFork: (id: string) => void;
  onArchive?: (id: string, archived: boolean) => void;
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
    scope?: FilterPresetScope;
    name: string;
    criteria: SessionFilterCriteria;
    isDefault: boolean;
  }) => Promise<void> | void;
  onOverwriteFilterPreset?: (
    presetId: string,
    criteria: SessionFilterCriteria,
  ) => Promise<void> | void;
  onDeleteFilterPreset?: (id: string) => Promise<void> | void;
  onToggleDefaultFilterPreset?: (preset: SessionFilterPreset) => Promise<void> | void;
  onClearFilter?: () => void;
  onCreateLabel?: (name: string, color: string) => Promise<void> | void;
  onUpdateLabel?: (id: string, patch: { name?: string; color?: string }) => Promise<void> | void;
  onDeleteLabel?: (id: string) => Promise<void> | void;
  onToggleEntityLabel?: (
    entityType: LabelEntityType,
    entityId: string,
    labelId: string,
  ) => Promise<void> | void;
}) {
  const [userName, setUserName] = useState('');
  const [visibleSessions, setVisibleSessions] = useState(6);
  const [collapsed, setCollapsed] = useState(
    () => localStorage.getItem('erneste:sidebar-collapsed') === '1',
  );
  const [recentPopoverOpen, setRecentPopoverOpen] = useState(false);
  const [versionInfo, setVersionInfo] = useState<UpdateVersionState | null>(null);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [showCreateButtons, setShowCreateButtons] = useState(() => getShowSidebarCreateButtons());
  const [collapsedSections, setCollapsedSections] = useState<Record<SidebarSectionKey, boolean>>(
    () => loadCollapsedSections(),
  );

  // Local client-side criteria for Projects, Bots, Agents
  const [projectCriteria, setProjectCriteria] = useState<SessionFilterCriteria>({});
  const [botCriteria, setBotCriteria] = useState<SessionFilterCriteria>({});
  const [agentCriteria, setAgentCriteria] = useState<SessionFilterCriteria>({});
  const [activeBotPresetId, setActiveBotPresetId] = useState<string | null>(null);
  const [activeAgentPresetId, setActiveAgentPresetId] = useState<string | null>(null);

  useEffect(() => {
    const onChange = (ev: Event) => {
      const detail = (ev as CustomEvent<boolean>).detail;
      setShowCreateButtons(typeof detail === 'boolean' ? detail : getShowSidebarCreateButtons());
    };
    window.addEventListener(sidebarShowCreateButtonsEvent, onChange);
    return () => window.removeEventListener(sidebarShowCreateButtonsEvent, onChange);
  }, []);

  function toggleSection(section: SidebarSectionKey) {
    setCollapsedSections((prev) => {
      const next = { ...prev, [section]: !prev[section] };
      saveCollapsedSections(next);
      return next;
    });
  }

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
      void ernesteApi.auth
        .session(controller.signal)
        .then((session) => {
          if (!controller.signal.aborted) {
            setUserName(session?.user?.name.trim() || '');
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setUserName('');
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

  const botPresets = useMemo(
    () => filterPresets.filter((p) => p.scope === 'bots'),
    [filterPresets],
  );
  const agentPresets = useMemo(
    () => filterPresets.filter((p) => p.scope === 'agents'),
    [filterPresets],
  );
  const sessionPresets = useMemo(
    () => filterPresets.filter((p) => (p.scope ?? 'sessions') === 'sessions'),
    [filterPresets],
  );

  const pinnedProjects = useMemo(
    () => projects.filter((p) => p.pinned && !p.archived),
    [projects],
  );
  const visibleProjects = useMemo(
    () =>
      filterProjectsForSidebar({
        projects: pinnedProjects,
        labelIds: projectCriteria.labelIds,
        labelMap: labelMaps?.project ?? {},
      }),
    [pinnedProjects, projectCriteria.labelIds, labelMaps?.project],
  );
  const visibleBots = useMemo(
    () =>
      filterBotsForSidebar({
        bots,
        scopedProjectId,
        criteria: botCriteria,
        labelMap: labelMaps?.bot ?? {},
      }),
    [bots, scopedProjectId, botCriteria, labelMaps?.bot],
  );
  const pinnedAgents = useMemo(
    () => agents.filter((a) => a.pinned),
    [agents],
  );
  const visibleAgents = useMemo(
    () =>
      filterAgentsForSidebar({
        agents: pinnedAgents,
        scopedProjectId,
        criteria: agentCriteria,
        labelMap: labelMaps?.agent ?? {},
      }),
    [pinnedAgents, scopedProjectId, agentCriteria, labelMaps?.agent],
  );

  const displayedSessions = sessions.slice(0, visibleSessions);
  const hasMoreSessions = sessions.length > visibleSessions;
  const sessionFilterActive = hasActiveFilterCriteria(activePresetId, activeFilterCriteria);
  const projectFilterActive = hasActiveFilterCriteria(null, projectCriteria);
  const botFilterActive = hasActiveFilterCriteria(activeBotPresetId, botCriteria);
  const agentFilterActive = hasActiveFilterCriteria(activeAgentPresetId, agentCriteria);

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
      <div
        className={
          'brand ' +
          (collapsed ? 'flex-col justify-center gap-2 px-0!' : 'h-[52px]! justify-between')
        }
      >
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

      <div className={'sidecontent ' + (collapsed ? 'items-center px-2!' : 'pt-0! pb-2!')}>
        {/* 1. Projects (Top) */}
        {(onProject || onAllProjects) && (
          <>
            {collapsed ? (
              <div className="my-1 h-px w-8 shrink-0 bg-[var(--border)]" role="separator" />
            ) : (
              <div
                className="label group mx-0! mt-0! flex items-center justify-between px-1.5! py-1!"
                title="Pinned projects"
              >
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={onAllProjects}
                    title="View all projects"
                    className="cursor-pointer text-left tracking-inherit transition-colors hover:text-[var(--text)]"
                  >
                    Projects
                  </button>
                  <SectionCollapseCaret
                    collapsed={collapsedSections.projects}
                    label="Projects"
                    onClick={() => toggleSection('projects')}
                  />
                </div>
                <div className="flex items-center gap-0.5">
                  <SectionFilterPopover
                    scope="projects"
                    hasActive={projectFilterActive}
                    presets={[]}
                    criteria={projectCriteria}
                    labels={labels}
                    onChangeCriteria={setProjectCriteria}
                    onClearCriteria={() => setProjectCriteria({})}
                    onCreateLabel={onCreateLabel}
                    onUpdateLabel={onUpdateLabel}
                    onDeleteLabel={onDeleteLabel}
                  />
                  {showCreateButtons && (onProjectNew || onAllProjects) && (
                    <button
                      type="button"
                      aria-label="New project"
                      title="New project"
                      onClick={onProjectNew ?? onAllProjects}
                      className="inline-flex size-6 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--card)] hover:text-[var(--text)]"
                    >
                      <Plus size={13} />
                    </button>
                  )}
                </div>
              </div>
            )}
            {(!collapsedSections.projects || collapsed) &&
              (visibleProjects.length === 0 && !collapsed ? (
                <div className="px-2 py-1.5 text-[11px] text-[var(--muted)] opacity-70">
                  {projectFilterActive ? 'No projects match label' : 'No pinned projects'}
                </div>
              ) : (
                visibleProjects.map((p) => {
                  const isScoped = scopedProjectId === p.id;
                  const isSelected = isScoped || (activeView === 'project' && activeProjectId === p.id);
                  return (
                    <div
                      key={p.id}
                      className={
                        'sessionrow group' + (isSelected ? ' sessionrow-selected' : '')
                      }
                    >
                      <button
                        type="button"
                        className={
                          'sideitem min-w-0 flex-1 overflow-hidden ' +
                          (isSelected ? 'active ' : '') +
                          (collapsed ? 'justify-center px-0!' : '')
                        }
                        aria-current={isSelected ? 'page' : undefined}
                        aria-label={p.name}
                        title={p.name}
                        onClick={() => onProject?.(p.id)}
                      >
                        <span className="inline-flex w-6 shrink-0 items-center justify-center">
                          <span
                            className="size-2.5 rounded-full"
                            style={{ backgroundColor: p.color || 'var(--accent)' }}
                          />
                        </span>
                        {!collapsed && <span className="truncate">{p.name}</span>}
                      </button>
                      {!collapsed && (
                        <div className="flex shrink-0 items-center justify-end gap-0.5 pr-1.5">
                          {onToggleEntityLabel && (
                            <LabelPickerPopover
                              entityTitle="Project"
                              itemName={p.name}
                              labels={labels}
                              assignedIds={labelMaps?.project?.[p.id]}
                              onToggle={(labelId) =>
                                void onToggleEntityLabel('project', p.id, labelId)
                              }
                            />
                          )}
                          {isScoped && onClearProjectScope && (
                            <button
                              type="button"
                              onClick={onClearProjectScope}
                              title="Clear project scope"
                              aria-label={`Clear project scope (${p.name})`}
                              className="inline-flex size-6 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--card)] hover:text-[var(--text)]"
                            >
                              <X size={12} />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              ))}
          </>
        )}

        {/* 2. Bots */}
        {onBot && (
          <>
            {collapsed ? (
              <div className="my-1 h-px w-8 shrink-0 bg-[var(--border)]" role="separator" />
            ) : (
              <div
                className="label group mx-0! mt-2! flex items-center justify-between px-1.5! py-1!"
                title="Persistent Assistants"
              >
                <div className="flex items-center gap-1.5">
                  <span>Bots</span>
                  <SectionCollapseCaret
                    collapsed={collapsedSections.bots}
                    label="Bots"
                    onClick={() => toggleSection('bots')}
                  />
                </div>
                <div className="flex items-center gap-0.5">
                  <SectionFilterPopover
                    scope="bots"
                    hasActive={botFilterActive}
                    presets={botPresets}
                    criteria={botCriteria}
                    labels={labels}
                    onChangeCriteria={(next) => {
                      setBotCriteria(next);
                      setActiveBotPresetId(null);
                    }}
                    onClearCriteria={() => {
                      setBotCriteria({});
                      setActiveBotPresetId(null);
                    }}
                    onSavePreset={
                      onSaveFilterPreset
                        ? (input) => onSaveFilterPreset({ ...input, scope: 'bots' })
                        : undefined
                    }
                    onOverwritePreset={onOverwriteFilterPreset}
                    onCreateLabel={onCreateLabel}
                    onUpdateLabel={onUpdateLabel}
                    onDeleteLabel={onDeleteLabel}
                  />
                  {showCreateButtons && onBotNew && (
                    <button
                      type="button"
                      aria-label="New bot"
                      title="New bot"
                      onClick={onBotNew}
                      className="inline-flex size-6 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--card)] hover:text-[var(--text)]"
                    >
                      <Plus size={13} />
                    </button>
                  )}
                </div>
              </div>
            )}
            {(!collapsedSections.bots || collapsed) && (
              <>
                {!collapsed && (
                  <SectionFilterBadgeRow
                    presets={botPresets}
                    activePresetId={activeBotPresetId}
                    hasActiveCustom={!activeBotPresetId && botFilterActive}
                    onSelect={(preset) => {
                      if (activeBotPresetId === preset.id) {
                        setActiveBotPresetId(null);
                        setBotCriteria({});
                      } else {
                        setActiveBotPresetId(preset.id);
                        setBotCriteria(preset.criteria ?? {});
                      }
                    }}
                    onClear={() => {
                      setActiveBotPresetId(null);
                      setBotCriteria({});
                    }}
                    onToggleDefault={onToggleDefaultFilterPreset}
                    onDelete={onDeleteFilterPreset}
                  />
                )}
                {visibleBots.length === 0 && !collapsed ? (
                  <div className="px-2 py-2 text-center text-[11px] text-[var(--muted)] opacity-70">
                    {scopedProjectId ? 'No bots in this project' : 'Add a bot to get started'}
                  </div>
                ) : (
                  visibleBots.map((b) => (
                    <div key={b.id} className="sessionrow group">
                      <button
                        className={
                          'sideitem min-w-0 flex-1 overflow-hidden ' +
                          (activeBotId === b.id ? 'active ' : '') +
                          (collapsed ? 'justify-center px-0!' : '')
                        }
                        aria-current={activeBotId === b.id ? 'page' : undefined}
                        title={b.projectId ? `${b.name} (Project: ${b.projectId})` : b.name}
                        onClick={() => onBot(b.id)}
                      >
                        <span className="inline-flex w-6 shrink-0 items-center justify-center">
                          <BotIcon size={16} style={{ color: b.hatColor || 'var(--accent)' }} />
                        </span>
                        {!collapsed && (
                          <span className="flex-1 truncate text-left">{b.name}</span>
                        )}
                      </button>
                      {!collapsed && onToggleEntityLabel && (
                        <div className="flex shrink-0 items-center justify-end pr-1.5">
                          <LabelPickerPopover
                            entityTitle="Bot"
                            itemName={b.name}
                            labels={labels}
                            assignedIds={labelMaps?.bot?.[b.id]}
                            onToggle={(labelId) =>
                              void onToggleEntityLabel('bot', b.id, labelId)
                            }
                          />
                        </div>
                      )}
                    </div>
                  ))
                )}
              </>
            )}
          </>
        )}

        {/* 3. Agents */}
        {collapsed ? (
          <div className="my-1 h-px w-8 shrink-0 bg-[var(--border)]" role="separator" />
        ) : (
          <div
            className="label group mx-0! mt-2! flex items-center justify-between px-1.5! py-1!"
            title="Pinned agents"
          >
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onMoreAgents}
                title="View all agents"
                className={
                  'cursor-pointer text-left tracking-inherit transition-colors hover:text-[var(--text)] ' +
                  (moreAgentsActive ? 'text-[var(--text)]' : '')
                }
              >
                Agents
              </button>
              <SectionCollapseCaret
                collapsed={collapsedSections.agents}
                label="Agents"
                onClick={() => toggleSection('agents')}
              />
            </div>
            <div className="flex items-center gap-0.5">
              <SectionFilterPopover
                scope="agents"
                hasActive={agentFilterActive}
                presets={agentPresets}
                criteria={agentCriteria}
                labels={labels}
                onChangeCriteria={(next) => {
                  setAgentCriteria(next);
                  setActiveAgentPresetId(null);
                }}
                onClearCriteria={() => {
                  setAgentCriteria({});
                  setActiveAgentPresetId(null);
                }}
                onSavePreset={
                  onSaveFilterPreset
                    ? (input) => onSaveFilterPreset({ ...input, scope: 'agents' })
                    : undefined
                }
                onOverwritePreset={onOverwriteFilterPreset}
                onCreateLabel={onCreateLabel}
                onUpdateLabel={onUpdateLabel}
                onDeleteLabel={onDeleteLabel}
              />
              {showCreateButtons && (
                <button
                  type="button"
                  aria-label="New agent"
                  title="New agent"
                  onClick={onAgentNew}
                  className="inline-flex size-6 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--card)] hover:text-[var(--text)]"
                >
                  <Plus size={13} />
                </button>
              )}
            </div>
          </div>
        )}
        {(!collapsedSections.agents || collapsed) && (
          <>
            {!collapsed && (
              <SectionFilterBadgeRow
                presets={agentPresets}
                activePresetId={activeAgentPresetId}
                hasActiveCustom={!activeAgentPresetId && agentFilterActive}
                onSelect={(preset) => {
                  if (activeAgentPresetId === preset.id) {
                    setActiveAgentPresetId(null);
                    setAgentCriteria({});
                  } else {
                    setActiveAgentPresetId(preset.id);
                    setAgentCriteria(preset.criteria ?? {});
                  }
                }}
                onClear={() => {
                  setActiveAgentPresetId(null);
                  setAgentCriteria({});
                }}
                onToggleDefault={onToggleDefaultFilterPreset}
                onDelete={onDeleteFilterPreset}
              />
            )}
            {visibleAgents.length === 0 && !collapsed ? (
              <div className="px-2 py-2 text-center text-[11px] text-[var(--muted)] opacity-70">
                No agents match filter
              </div>
            ) : (
              visibleAgents.map((a) => {
                const isOverridden = 'isOverridden' in a && Boolean(a.isOverridden);
                return (
                  <div
                    className={'sessionrow group' + (agentId === a.id ? ' sessionrow-selected' : '')}
                    key={a.id}
                  >
                    <button
                      className={
                        'sideitem min-w-0 flex-1 overflow-hidden ' +
                        (agentId === a.id ? 'active ' : '') +
                        (collapsed ? 'justify-center px-0!' : '')
                      }
                      aria-current={agentId === a.id || undefined}
                      aria-label={a.name}
                      title={isOverridden ? `${a.name} (Project override)` : a.name}
                      onClick={() => onAgent(a.id)}
                    >
                      <span className="inline-flex w-6 shrink-0 items-center justify-center">
                        <HatIcon color={a.hatColor} glyph={a.hatGlyph} size={23} />
                      </span>
                      {!collapsed && <span className="truncate">{a.name}</span>}
                    </button>
                    {!collapsed && (
                      <div className="relative flex shrink-0 items-center justify-end gap-0.5 pr-1.5">
                        {onToggleEntityLabel && (
                          <LabelPickerPopover
                            entityTitle="Agent"
                            itemName={a.name}
                            labels={labels}
                            assignedIds={labelMaps?.agent?.[a.id]}
                            onToggle={(labelId) =>
                              void onToggleEntityLabel('agent', a.id, labelId)
                            }
                          />
                        )}
                        <Popover>
                          <PopoverTrigger asChild>
                            <button
                              type="button"
                              className="session-menu-trigger h-6! w-6! flex-none!"
                              aria-label={`Actions for ${a.name}`}
                            >
                              <MoreHorizontal size={14} />
                            </button>
                          </PopoverTrigger>
                          <PopoverPortal>
                            <PopoverContent
                              className="session-action-menu"
                              side="right"
                              align="start"
                              sideOffset={4}
                            >
                              <button type="button" onClick={() => onAgentEdit(a.id)}>
                                Edit
                              </button>
                              <button type="button" onClick={() => onAgentUnpin(a.id)}>
                                Unpin
                              </button>
                              <button
                                type="button"
                                className="session-action-delete"
                                onClick={() => onAgentDelete(a.id)}
                              >
                                Delete
                              </button>
                            </PopoverContent>
                          </PopoverPortal>
                        </Popover>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </>
        )}

        {/* 4. Recent sessions */}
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
                          className={
                            'sessionrow group' + (sessionId === s.id ? ' sessionrow-selected' : '')
                          }
                          key={s.id}
                        >
                          <button
                            className={'session min-w-0 flex-1 overflow-hidden ' + (sessionId === s.id ? 'chosen' : '')}
                            aria-current={sessionId === s.id || undefined}
                            onClick={() => {
                              onSession(s.id);
                              setRecentPopoverOpen(false);
                            }}
                          >
                            <Marker
                              compact
                              status={sessionStatuses?.[s.id] ?? 'idle'}
                              className="mr-2"
                            />
                            <span className="truncate">{s.title}</span>
                          </button>
                          <SessionActions
                            session={s}
                            onRename={onRename}
                            onFork={onFork}
                            onArchive={onArchive}
                            onDelete={onDelete}
                          />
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

        {!collapsed && (
          <div>
            <div className="label group mx-0! mt-2! flex items-center justify-between px-1.5! py-1!">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onAllSessions}
                  title="View all sessions"
                  aria-pressed={activeView === 'sessions'}
                  className={
                    'cursor-pointer text-left tracking-inherit transition-colors hover:text-[var(--text)] ' +
                    (activeView === 'sessions' ? 'text-[var(--text)]' : '')
                  }
                >
                  Recent sessions
                </button>
                <SectionCollapseCaret
                  collapsed={collapsedSections.sessions}
                  label="Recent sessions"
                  onClick={() => toggleSection('sessions')}
                />
              </div>
              <div className="flex items-center gap-0.5">
                {onArchivedSessions && (
                  <button
                    type="button"
                    onClick={onArchivedSessions}
                    aria-pressed={activeView === 'archived'}
                    aria-label="Archived sessions"
                    title="Archived sessions"
                    className={
                      'relative inline-flex size-6 items-center justify-center rounded transition-colors ' +
                      (activeView === 'archived'
                        ? 'bg-[var(--accent)]/15 text-[var(--accent)]'
                        : 'text-[var(--muted-foreground)] hover:bg-white/5 hover:text-[var(--text)]')
                    }
                  >
                    <Archive size={11} />
                  </button>
                )}
                {onApplyCustomFilter && onClearFilter && (
                  <SectionFilterPopover
                    scope="sessions"
                    hasActive={sessionFilterActive}
                    presets={sessionPresets}
                    criteria={activeFilterCriteria}
                    projects={projects}
                    agents={agents.filter((a): a is Agent => true)}
                    labels={labels}
                    scopedProjectId={scopedProjectId}
                    onChangeCriteria={onApplyCustomFilter}
                    onClearCriteria={onClearFilter}
                    onSavePreset={
                      onSaveFilterPreset
                        ? (input) => onSaveFilterPreset({ ...input, scope: 'sessions' })
                        : undefined
                    }
                    onOverwritePreset={onOverwriteFilterPreset}
                    onCreateLabel={onCreateLabel}
                    onUpdateLabel={onUpdateLabel}
                    onDeleteLabel={onDeleteLabel}
                  />
                )}
              </div>
            </div>
            {!collapsedSections.sessions && (
              <>
                <SectionFilterBadgeRow
                  presets={sessionPresets}
                  activePresetId={activePresetId}
                  hasActiveCustom={!activePresetId && sessionFilterActive}
                  onSelect={(preset) => onSelectFilterPreset?.(activePresetId === preset.id ? null : preset)}
                  onClear={() => onClearFilter?.()}
                  onToggleDefault={onToggleDefaultFilterPreset}
                  onDelete={onDeleteFilterPreset}
                />
                {displayedSessions.length === 0 ? (
                  <div className="px-2 py-2 text-xs text-[var(--muted-foreground)]">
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
                        className={
                          'session min-w-0 flex-1 overflow-hidden ' +
                          (sessionId === s.id ? 'chosen' : '')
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
                      <div className="relative flex shrink-0 items-center justify-end gap-0.5 pr-1.5">
                        {onToggleEntityLabel && (
                          <LabelPickerPopover
                            entityTitle="Session"
                            itemName={s.title}
                            labels={labels}
                            assignedIds={labelMaps?.session?.[s.id]}
                            onToggle={(labelId) =>
                              void onToggleEntityLabel('session', s.id, labelId)
                            }
                          />
                        )}
                        {onArchive && !s.archived && s.status !== 'archived' && (
                          <button
                            type="button"
                            onClick={() => onArchive(s.id, true)}
                            title="Archive session"
                            aria-label={`Archive ${s.title}`}
                            className="hidden size-6 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--card)] hover:text-[var(--text)] group-hover:inline-flex"
                          >
                            <Archive size={11} />
                          </button>
                        )}
                        <span className="inline-flex size-6 shrink-0 items-center justify-center group-hover:hidden">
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
                    <span className="inline-flex w-6 shrink-0 items-center justify-center">
                      <ChevronDown size={15} />
                    </span>
                    <span>More sessions</span>
                  </button>
                )}
              </>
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
      <UpdateModal open={updateModalOpen} onOpenChange={setUpdateModalOpen} info={versionInfo} />
    </aside>
  );
}
