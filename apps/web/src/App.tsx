import { useCallback, useEffect, useRef, useState } from 'react';
import { isDemoMode } from './lib/demo-mode';
import {
  archiveSession,
  createLabel,
  createSessionFilter,
  deleteLabel,
  deleteSessionFilter,
  ernesteApi,
  getProjectAgents,
  listLabels,
  listProjects,
  listSessionFilters,
  listSessions,
  rpc,
  resumeSession,
  streamMessage,
  toggleLabelAssignment,
  updateLabel,
  updateSessionFilter,
  type Agent,
  type Approval,
  type DirectApiProvider,
  type EditedFileSummary,
  type FilterPresetScope,
  type LabelEntityType,
  type Message,
  type Project,
  type ResolvedProjectAgent,
  type RouterConfig,
  type Sandbox,
  type Session,
  type SessionFilterCriteria,
  type SessionFilterPreset,
  type SidebarLabel,
  type SidebarLabelAssignment,
} from './lib/api';
import {
  Sidebar,
  resolveInitialSessionFilter,
  selectSessionFilterPreset,
  type ActiveView,
} from './components/Sidebar';
import { HatIcon } from './components/HatIcon';
import { applyTheme, saveThemes, selectTheme, selectedTheme, type AppTheme } from './lib/themes';
import { Pin, Radio, Route } from 'lucide-react';
import { listPipelines, type VoicePipeline } from './lib/voice-pipelines';
import { ChatWorkspace, type RoutingStatus } from './components/ChatWorkspace';
import {
  SettingsModal,
  resolveSettingsTab,
  settingsTabToSlug,
} from './components/SettingsModal';
import { AgentProfileModal } from './components/AgentProfileModal';
import { RouterModal } from './components/RouterModal';
import { CommandPalette } from './components/CommandPalette';
import { OnboardingWizard } from './components/OnboardingWizard';
import { ScheduledTasksView } from './components/ScheduledTasksView';
import { BotWorkspace, type Bot } from './components/BotWorkspace';
import { NotificationsView, type Notification as ErnesteNotification } from './components/NotificationsView';
import { BotModal } from './components/BotModal';
import { ProjectView } from './components/ProjectView';
import { LibraryView } from './components/LibraryView';
import { ProjectsModal } from './components/ProjectsModal';
import { SessionsListView } from './components/SessionsListView';
import {
  buildLabelMap,
  filterSessionsForList,
  mergeScopedSessionCriteria,
} from './components/sidebar-helpers';

type Modal = 'settings' | 'agent' | 'edit-agent' | 'search' | null;
type SessionDetail = {
  session: Session;
  messages: Message[];
  approvals: Approval[];
  editedFilesByMessage?: Record<string, EditedFileSummary[]>;
};
type PendingTurn = { user: Message; assistant: Message };

const defaultAgentCacheKey = 'erneste:default-agent-cache';

function readCachedDefaultAgent(): Agent | undefined {
  try {
    const raw = localStorage.getItem(defaultAgentCacheKey);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as Agent;
    return parsed && typeof parsed === 'object' && parsed.id ? parsed : undefined;
  } catch {
    return undefined;
  }
}

export default function App() {
  const cachedDefaultAgent = readCachedDefaultAgent();
  const [agents, setAgents] = useState<Agent[]>(() =>
    cachedDefaultAgent ? [cachedDefaultAgent] : [],
  );
  const [sessions, setSessions] = useState<Session[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [sessionFilterPresets, setSessionFilterPresets] = useState<SessionFilterPreset[]>([]);
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [activeFilterCriteria, setActiveFilterCriteria] = useState<SessionFilterCriteria>({});
  const [activeView, setActiveView] = useState<ActiveView>('chat');
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [scopedProjectId, setScopedProjectId] = useState<string | null>(null);
  const scopedProjectIdRef = useRef<string | null>(null);
  scopedProjectIdRef.current = scopedProjectId;
  const [scopedProjectAgents, setScopedProjectAgents] = useState<ResolvedProjectAgent[] | null>(
    null,
  );
  const [labels, setLabels] = useState<SidebarLabel[]>([]);
  const [labelAssignments, setLabelAssignments] = useState<SidebarLabelAssignment[]>([]);
  const [libraryFilter, setLibraryFilter] = useState<string>('all');
  const [projectsModalOpen, setProjectsModalOpen] = useState(false);
  const [sandboxes, setSandboxes] = useState<Sandbox[]>([]);
  const [routers, setRouters] = useState<RouterConfig[]>([]);
  const [pipelines, setPipelines] = useState<VoicePipeline[]>([]);
  const [directProviders, setDirectProviders] = useState<DirectApiProvider[]>([]);
  const [routerModal, setRouterModal] = useState<null | { router?: RouterConfig }>(null);
  const [routingStates, setRoutingStates] = useState<Record<string, RoutingStatus>>({});
  const [agentId, setAgentId] = useState(
    () => localStorage.getItem('erneste:default-agent') || cachedDefaultAgent?.id || '',
  );
  const [showAgents, setShowAgents] = useState(false);
  const [bots, setBots] = useState<Bot[]>([]);
  const [activeBotId, setActiveBotId] = useState('');
  const activeBot = bots.find((b) => b.id === activeBotId) ?? null;
  const [showScheduledTasks, setShowScheduledTasks] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [notifications, setNotifications] = useState<ErnesteNotification[]>([]);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [workspaceRefreshKey, setWorkspaceRefreshKey] = useState(0);
  const [browserNotificationsEnabled, setBrowserNotificationsEnabled] = useState(
    () => localStorage.getItem('erneste:browser-notifications') === '1',
  );
  const [botModal, setBotModal] = useState<null | { bot?: Bot }>(null);
  const [sessionId, setSessionId] = useState('');
  useEffect(() => {
    if (activeBot && sessionId !== activeBot.mainSessionId) {
      selectSession(activeBot.mainSessionId);
    }
  }, [activeBot, sessionId]);
  const [draftSession, setDraftSession] = useState<Session | undefined>(() => {
    const savedAgentId =
      localStorage.getItem('erneste:default-agent') || cachedDefaultAgent?.id || '';
    const savedHarness = localStorage.getItem('erneste:default-harness');
    const savedModel = localStorage.getItem('erneste:default-model');
    const profileHarness =
      cachedDefaultAgent?.defaultHarness && cachedDefaultAgent.defaultHarness !== 'default'
        ? cachedDefaultAgent.defaultHarness
        : '';
    const profileModel =
      cachedDefaultAgent?.defaultModel && cachedDefaultAgent.defaultModel !== 'default'
        ? cachedDefaultAgent.defaultModel
        : '';
    return {
      id: '',
      agentProfileId: savedAgentId,
      title: 'New Session',
      harness: profileHarness || savedHarness || 'antigravity',
      model: profileModel || savedModel || '',
      thinkingLevel: 'Low',
      contextTier: cachedDefaultAgent?.contextTier || 'standard',
      guardianReview:
        cachedDefaultAgent?.guardianReview === 'on'
          ? true
          : cachedDefaultAgent?.guardianReview === 'off'
            ? false
            : localStorage.getItem('erneste:default-guardian-review') !== '0',
      createdAt: '',
      updatedAt: '',
    };
  });
  const [detail, setDetail] = useState<SessionDetail>();
  const [pending, setPending] = useState<Record<string, PendingTurn>>({});
  const [completedCalls, setCompletedCalls] = useState<Record<string, string>>(
    {},
  );
  const [completedThinking, setCompletedThinking] = useState<
    Record<string, string>
  >({});
  const initialSettingsMatch =
    typeof window !== 'undefined'
      ? window.location.pathname.match(/^\/settings(?:\/([^/]+))?\/?$/i)
      : null;
  const [modal, setModal] = useState<Modal>(() => (initialSettingsMatch ? 'settings' : null));
  const [settingsTab, setSettingsTab] = useState<string>(() =>
    resolveSettingsTab(initialSettingsMatch?.[1]),
  );
  const [reopenOnboarding, setReopenOnboarding] = useState(false);
  const [notice, setNotice] = useState('');
  const [offline, setOffline] = useState(false);
  const [onboarding, setOnboarding] = useState<{
    checked: boolean;
    hasOwner: boolean;
    signedIn: boolean;
    completed: boolean;
  }>({ checked: false, hasOwner: false, signedIn: false, completed: false });
  const request = useRef<AbortController | null>(null);
  const streamControllers = useRef<Record<string, AbortController>>({});
  const selectedSession = useRef('');
  const activeFilterCriteriaRef = useRef<SessionFilterCriteria>({});
  const initializedFiltersRef = useRef(false);

  const fetchFilteredSessions = useCallback(async (criteria: SessionFilterCriteria) => {
    try {
      const merged = mergeScopedSessionCriteria(criteria, scopedProjectIdRef.current);
      const history = await listSessions(merged);
      setSessions(history.sessions);
    } catch (error) {
      setNotice(String(error));
    }
  }, []);

  const refreshLabels = useCallback(async () => {
    try {
      const res = await listLabels();
      setLabels(res.labels ?? []);
      setLabelAssignments(res.assignments ?? []);
    } catch {
      // ignore transient label error
    }
  }, []);

  useEffect(() => {
    if (!scopedProjectId) {
      setScopedProjectAgents(null);
      return;
    }
    let cancelled = false;
    void getProjectAgents(scopedProjectId)
      .then((res) => {
        if (!cancelled) setScopedProjectAgents(res.agents ?? []);
      })
      .catch(() => {
        if (!cancelled) setScopedProjectAgents(null);
      });
    return () => {
      cancelled = true;
    };
  }, [scopedProjectId]);

  const refreshFilterPresets = useCallback(async () => {
    try {
      const res = await listSessionFilters();
      setSessionFilterPresets(res.filters ?? []);
    } catch (error) {
      setNotice(String(error));
    }
  }, []);

  const refresh = useCallback(async () => {
    try {
      const [profiles, instances, rts, dapi, projectsRes, filtersRes, botsRes, notifRes] = await Promise.all([
        ernesteApi.agents.list(),
        ernesteApi.sandboxes.list(),
        ernesteApi.routers.list().catch(() => ({ routers: [] })),
        ernesteApi.directApi.list().catch(() => ({ providers: [] })),
        listProjects().catch(() => ({ projects: [] })),
        listSessionFilters().catch(() => ({ filters: [] })),
        fetch('/api/bots').then((r) => (r.ok ? r.json() : { bots: [] })).catch(() => ({ bots: [] })),
        fetch('/api/notifications').then((r) => (r.ok ? r.json() : { notifications: [], unreadCount: 0 })).catch(() => ({ notifications: [], unreadCount: 0 })),
      ]);

      const presets = filtersRes.filters ?? [];
      setSessionFilterPresets(presets);

      let criteriaToUse = activeFilterCriteriaRef.current;
      if (!initializedFiltersRef.current) {
        initializedFiltersRef.current = true;
        const resolved = resolveInitialSessionFilter(presets);
        criteriaToUse = resolved.activeCriteria;
        activeFilterCriteriaRef.current = resolved.activeCriteria;
        setActivePresetId(resolved.activePresetId);
        setActiveFilterCriteria(resolved.activeCriteria);
      }

      const history = await listSessions(
        mergeScopedSessionCriteria(criteriaToUse, scopedProjectIdRef.current),
      );
      void refreshLabels();

      setAgents(profiles.agents);
      setSessions(history.sessions);
      setProjects(projectsRes.projects ?? []);
      setSandboxes(instances.sandboxes);
      setRouters(rts.routers as RouterConfig[]);
      void listPipelines().then((p) => setPipelines(p.pipelines ?? [])).catch(() => {});
      setDirectProviders(dapi.providers as DirectApiProvider[]);
      setBots((botsRes.bots ?? []) as Bot[]);
      setNotifications((notifRes.notifications ?? []) as ErnesteNotification[]);
      setUnreadNotifications(Number(notifRes.unreadCount ?? 0));
      const savedDefault = localStorage.getItem('erneste:default-agent');
      const defaultAgent =
        (savedDefault ? profiles.agents.find((a) => a.id === savedDefault) : undefined) ??
        profiles.agents[0];
      if (defaultAgent) {
        if (!savedDefault || !profiles.agents.some((a) => a.id === savedDefault)) {
          localStorage.setItem('erneste:default-agent', defaultAgent.id);
        }
        try {
          localStorage.setItem(defaultAgentCacheKey, JSON.stringify(defaultAgent));
        } catch {
          // ignore storage quota errors
        }
      }
      setAgentId((id) => id || defaultAgent?.id || '');
      setOffline(false);
    } catch {
      setOffline(true);
    }
  }, []);

  const loadSession = useCallback(async () => {
    const id = selectedSession.current;
    if (!id) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    try {
      const result = await ernesteApi.sessions.get(id, controller.signal);
      if (!controller.signal.aborted) setDetail(result);
    } catch (error) {
      if (!controller.signal.aborted) setNotice(String(error));
    }
  }, []);

  useEffect(() => {
    Promise.all([
      ernesteApi.onboarding.status(),
      ernesteApi.auth.session().catch(() => null),
    ])
      .then(([status, authSession]) => {
        setOnboarding({
          checked: true,
          hasOwner: status.hasOwner,
          signedIn: Boolean(authSession?.user),
          completed: status.completed,
        });
      })
      .catch(() => {
        setOnboarding({
          checked: true,
          hasOwner: false,
          signedIn: false,
          completed: false,
        });
      });
  }, []);

  useEffect(() => {
    void refresh();
    if (typeof EventSource === 'undefined' || isDemoMode()) return;
    const source = new EventSource(rpc.api.events.$path(), { withCredentials: true });
    function sync() {
      void refresh();
      void loadSession();
    }
    source.addEventListener('connected', sync);
    source.addEventListener('handoff', sync);
    source.addEventListener('sandbox:status', () => void refresh());
    source.addEventListener('session:summary', (event) => {
      try {
        const data = JSON.parse((event as MessageEvent).data) as {
          sessionId?: string;
          summary?: string;
        };
        if (data.sessionId && typeof data.summary === 'string') {
          setSessions((prev) =>
            prev.map((s) => (s.id === data.sessionId ? { ...s, summary: data.summary } : s)),
          );
        }
      } catch {}
    });
    source.addEventListener('session:follow_ups', (event) => {
      try {
        const data = JSON.parse((event as MessageEvent).data) as {
          sessionId?: string;
          messageId?: string;
          suggestions?: string[];
        };
        if (data.sessionId && data.messageId && Array.isArray(data.suggestions)) {
          window.dispatchEvent(new CustomEvent('erneste:follow-ups', { detail: data }));
        }
      } catch {}
    });
    source.addEventListener('session:paused', (event) => {
      try {
        const data = JSON.parse((event as MessageEvent).data) as {
          sessionId?: string;
          reason?: string;
          pausedAt?: string;
        };
        if (data.sessionId && data.sessionId === selectedSession.current) {
          setDetail((prev) =>
            prev && prev.session.id === data.sessionId
              ? {
                  ...prev,
                  session: {
                    ...prev.session,
                    pausedReason: data.reason ?? 'paused_after_crash',
                    pausedAt: data.pausedAt ?? new Date().toISOString(),
                  },
                }
              : prev,
          );
          void loadSession();
        }
      } catch {}
    });
    source.addEventListener('session:resumed', (event) => {
      try {
        const data = JSON.parse((event as MessageEvent).data) as { sessionId?: string };
        if (data.sessionId && data.sessionId === selectedSession.current) {
          setDetail((prev) =>
            prev && prev.session.id === data.sessionId
              ? {
                  ...prev,
                  session: { ...prev.session, pausedReason: null, pausedAt: null },
                }
              : prev,
          );
        }
      } catch {}
    });
    source.addEventListener('approval:created', loadSession);
    source.addEventListener('approval:resolved', loadSession);
    source.addEventListener('workspace:file_edited', (event) => {
      try {
        const data = JSON.parse((event as MessageEvent).data) as { sessionId?: string };
        if (data.sessionId && data.sessionId === selectedSession.current) {
          setWorkspaceRefreshKey((k) => k + 1);
        }
      } catch {}
    });
    source.addEventListener('notification:created', (event) => {
      try {
        const data = JSON.parse((event as MessageEvent).data) as {
          notification?: ErnesteNotification;
          unreadCount?: number;
        };
        if (typeof data.unreadCount === 'number') setUnreadNotifications(data.unreadCount);
        if (data.notification) {
          setNotifications((prev) => [data.notification!, ...prev.filter((n) => n.id !== data.notification!.id)]);
          setNotice(`${data.notification.title}${data.notification.body ? `: ${data.notification.body}` : ''}`);
          if (
            localStorage.getItem('erneste:browser-notifications') === '1' &&
            typeof window !== 'undefined' &&
            'Notification' in window &&
            window.Notification.permission === 'granted'
          ) {
            new window.Notification(data.notification.title, { body: data.notification.body || undefined });
          }
        }
      } catch {}
    });
    source.addEventListener('notification:unread_count', (event) => {
      try {
        const data = JSON.parse((event as MessageEvent).data) as { unreadCount?: number };
        if (typeof data.unreadCount === 'number') setUnreadNotifications(data.unreadCount);
      } catch {}
    });
    source.onerror = () => setOffline(true);
    return () => {
      source.close();
      request.current?.abort();
    };
  }, [refresh, loadSession]);

  useEffect(() => {
    const applyAppearance = () => applyTheme(localStorage.getItem('theme') || 'Dark', selectedTheme());
    applyAppearance();
    void ernesteApi.theme
      .get()
      .then((res) => {
        if (!res.theme) return;
        const { scheme, themeId, customThemes } = res.theme;
        if (Array.isArray(customThemes) && customThemes.length > 0) {
          saveThemes(customThemes as AppTheme[]);
        }
        if (scheme) localStorage.setItem('theme', scheme);
        if (themeId) selectTheme(themeId);
        else applyAppearance();
      })
      .catch(() => {});
    const media = window.matchMedia('(prefers-color-scheme: light)');
    media.addEventListener('change', applyAppearance);
    return () => media.removeEventListener('change', applyAppearance);
  }, []);

  useEffect(() => {
    if (reopenOnboarding || !onboarding.completed || !onboarding.signedIn) return;
    function openSearch(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setModal('search');
      }
    }
    window.addEventListener('keydown', openSearch);
    return () => window.removeEventListener('keydown', openSearch);
  }, [reopenOnboarding, onboarding.completed, onboarding.signedIn]);

  function selectSession(id: string) {
    request.current?.abort();
    selectedSession.current = id;
    setSessionId(id);
    if (id) setDraftSession(undefined);
    setNotice('');
    if (id && window.location.pathname === '/new') window.history.pushState(null, '', '/');
    void loadSession();
  }

  function selectAgent(id: string) {
    setAgentId(id);
    selectSession('');
    setDraftSession(undefined);
  }

  const currentDetail = detail?.session.id === sessionId ? detail : undefined;
  const session =
    currentDetail?.session ?? sessions.find((item) => item.id === sessionId) ?? (!sessionId ? draftSession : undefined);
  const agent = agents.find(
    (item) => item.id === (session?.agentProfileId ?? agentId),
  );

  function createSession(profile?: Agent, updateUrl = true, projectId?: string | null) {
    const savedAgentId = localStorage.getItem('erneste:default-agent');
    const resolvedProfile =
      profile ??
      (savedAgentId ? agents.find((a) => a.id === savedAgentId) : undefined) ??
      agent;
    if (!resolvedProfile) {
      setNotice('Create an Agent Profile first.');
      return;
    }
    const savedHarness = localStorage.getItem('erneste:default-harness');
    const savedModel = localStorage.getItem('erneste:default-model');
    const profileHarness =
      resolvedProfile.defaultHarness && resolvedProfile.defaultHarness !== 'default'
        ? resolvedProfile.defaultHarness
        : '';
    const profileModel =
      resolvedProfile.defaultModel && resolvedProfile.defaultModel !== 'default'
        ? resolvedProfile.defaultModel
        : '';
    const resolvedHarness =
      profileHarness ||
      savedHarness ||
      sandboxes.find((s) => s.added)?.harness ||
      'antigravity';
    const fallbackModel = sandboxes.find((s) => s.harness === resolvedHarness)?.models[0];
    const fallbackModelId =
      typeof fallbackModel === 'string' ? fallbackModel : (fallbackModel?.id ?? '');
    const resolvedModel =
      profileModel ||
      (!profileHarness || resolvedHarness === savedHarness ? savedModel : '') ||
      fallbackModelId;
    const globalGuardianReview = localStorage.getItem('erneste:default-guardian-review') !== '0';
    const resolvedGuardianReview =
      resolvedProfile.guardianReview === 'on'
        ? true
        : resolvedProfile.guardianReview === 'off'
          ? false
          : globalGuardianReview;
    selectSession('');
    setAgentId(resolvedProfile.id);
    setDraftSession({
      id: '',
      agentProfileId: resolvedProfile.id,
      projectId: projectId ?? null,
      title: 'New Session',
      harness: resolvedHarness,
      model: resolvedModel,
      thinkingLevel: 'Low',
      contextTier: resolvedProfile.contextTier,
      guardianReview: resolvedGuardianReview,
      createdAt: '',
      updatedAt: '',
    });
    if (updateUrl) window.history.pushState(null, '', `/new?agent=${encodeURIComponent(resolvedProfile.name)}`);
  }

  const initializedDefaultSession = useRef(false);

  useEffect(() => {
    if (initializedDefaultSession.current || agents.length === 0 || sandboxes.length === 0) return;
    if (sessionId || window.location.pathname === '/new') {
      initializedDefaultSession.current = true;
      return;
    }
    initializedDefaultSession.current = true;
    createSession(undefined, false);
  }, [agents, sandboxes, sessionId]);

  useEffect(() => {
    function syncNewSessionFromUrl() {
      if (window.location.pathname !== '/new') return;
      const name = new URLSearchParams(window.location.search).get('agent');
      const profile = agents.find((item) => item.name === name);
      if (profile && (sessionId || draftSession?.agentProfileId !== profile.id)) {
        setShowAgents(false);
        createSession(profile, false);
      }
    }
    syncNewSessionFromUrl();
    window.addEventListener('popstate', syncNewSessionFromUrl);
    return () => window.removeEventListener('popstate', syncNewSessionFromUrl);
  }, [agents, sessionId, draftSession?.agentProfileId]);

  async function deleteSession(id: string) {
    try {
      await ernesteApi.sessions.delete(id);
      if (selectedSession.current === id) selectSession('');
      await refresh();
    } catch (error) {
      setNotice(String(error));
    }
  }

  async function changeSession(changes: Partial<Session>) {
    if (!sessionId) {
      setDraftSession((draft) => draft ? { ...draft, ...changes } : draft);
      return;
    }
    try {
      await ernesteApi.sessions.update(sessionId, changes);
      await Promise.all([refresh(), loadSession()]);
    } catch (error) {
      setNotice(String(error));
    }
  }

  async function stopSession(id: string) {
    if (!id) return;
    await ernesteApi.sessions.cancel(id).catch(() => {});
    const controller = streamControllers.current[id];
    if (controller && !controller.signal.aborted) {
      controller.abort();
    }
  }

  async function send(content: string, options?: { invokedSkillIds?: string[] }) {
    let id = sessionId;
    if (!id) {
      if (!draftSession) return;
      try {
        const result = await ernesteApi.sessions.create({
          agentProfileId: draftSession.agentProfileId,
          projectId: draftSession.projectId ?? null,
          harness: draftSession.harness,
          model: draftSession.model,
          thinkingLevel: draftSession.thinkingLevel,
          contextTier: draftSession.contextTier,
          guardianReview: draftSession.guardianReview,
          routerId: draftSession.routerId ?? null,
        });
        id = result.session.id;
        setSessions((items) => [result.session, ...items]);
        selectSession(id);
      } catch (error) {
        setNotice(String(error));
        return;
      }
    }
    if (pending[id]) return;
    const createdAt = new Date().toISOString();
    const user = {
      id: crypto.randomUUID(),
      sessionId: id,
      role: 'user',
      content,
      createdAt,
    };
    let assistant = {
      id: crypto.randomUUID(),
      sessionId: id,
      role: 'assistant',
      content: '',
      createdAt,
      toolCallsJson: '',
      thinkingText: '',
    };
    const toolCalls = new Map<string, Record<string, unknown>>();
    let activeThoughtKey: string | null = null;
    let thoughtCount = 0;

    const initialReply = assistant;
    const controller = new AbortController();
    streamControllers.current[id] = controller;
    setPending((turns) => ({
      ...turns,
      [id]: { user, assistant: initialReply },
    }));
    try {
      await streamMessage(id, content, (event, data) => {
        if (event === 'error') throw new Error(data.error);
        if (event === 'paused') {
          setDetail((prev) =>
            prev && prev.session.id === id
              ? {
                  ...prev,
                  session: {
                    ...prev.session,
                    pausedReason: data.reason,
                    pausedAt: data.pausedAt,
                  },
                }
              : prev,
          );
          setNotice('Pi sandbox crashed — turn paused. Click Resume or send a follow-up message.');
          return;
        }
        if (event === 'routing_started') {
          setRoutingStates((prev) => ({
            ...prev,
            [id]: { phase: 'routing', routerName: data.routerName },
          }));
          return;
        }
        if (event === 'routing_completed') {
          setRoutingStates((prev) => ({
            ...prev,
            [id]: {
              phase: 'routed',
              routerName: data.routerName,
              targetAgentName: data.targetAgentName,
              fallback: data.fallback,
            },
          }));
          const routedData = data as typeof data & { harness?: string; model?: string };
          setDetail((prev) => {
            if (!prev || prev.session.id !== id) return prev;
            return {
              ...prev,
              session: {
                ...prev.session,
                agentProfileId: routedData.targetAgentId ?? prev.session.agentProfileId,
                routedToAgentId: routedData.targetAgentId ?? prev.session.routedToAgentId,
                routerId: null,
                harness: routedData.harness ?? prev.session.harness,
                model: routedData.model ?? prev.session.model,
              },
            };
          });
          void refresh();
          return;
        }
        if (event === 'text_delta') {
          assistant = { ...assistant, content: assistant.content + data.delta };
        } else if (event === 'thinking_delta') {
          if (!activeThoughtKey) {
            activeThoughtKey = `thought-${++thoughtCount}`;
            toolCalls.set(activeThoughtKey, {
              kind: 'thought',
              toolCallId: activeThoughtKey,
              text: '',
            });
          }
          const prev = toolCalls.get(activeThoughtKey)!;
          toolCalls.set(activeThoughtKey, {
            ...prev,
            text: String(prev.text ?? '') + data.text,
          });
          assistant = {
            ...assistant,
            thinkingText: (assistant.thinkingText ?? '') + data.text,
            toolCallsJson: JSON.stringify([...toolCalls.values()]),
          };
        } else if (
          event === 'tool_call_start' ||
          event === 'tool_call_result'
        ) {
          if (event === 'tool_call_start') activeThoughtKey = null;
          const key = String(data.id);
          const details = data.data;
          const fields =
            typeof details === 'object' && details !== null
              ? details
              : { details };
          toolCalls.set(key, { ...toolCalls.get(key), ...fields });
          assistant = {
            ...assistant,
            toolCallsJson: JSON.stringify([...toolCalls.values()]),
          };
        } else {
          if (event === 'done') {
            if (assistant.toolCallsJson) {
              const calls = assistant.toolCallsJson;
              setCompletedCalls((current) => ({
                ...current,
                [data.message.id]: calls,
              }));
            }
            if (assistant.thinkingText) {
              const thinking = assistant.thinkingText;
              setCompletedThinking((current) => ({
                ...current,
                [data.message.id]: thinking,
              }));
            }
          }
          return;
        }
        const update = assistant;
        setPending((turns) => ({
          ...turns,
          [id]: { user, assistant: update },
        }));
      }, { ...options, signal: controller.signal });
    } catch (error) {
      if (
        !controller.signal.aborted &&
        !(error instanceof Error && error.name === 'AbortError')
      ) {
        setNotice(String(error));
      }
    } finally {
      if (streamControllers.current[id] === controller) {
        delete streamControllers.current[id];
      }
      if (selectedSession.current === id) await loadSession();
      setPending((turns) => {
        const next = { ...turns };
        delete next[id];
        return next;
      });
      void refresh();
    }
  }

  const savedMessages = (currentDetail?.messages ?? []).map((message) => {
    const calls = completedCalls[message.id];
    const thinking = completedThinking[message.id];
    if ((!calls || message.toolCallsJson) && (!thinking || message.thinkingText)) {
      return message;
    }
    return {
      ...message,
      ...(calls && !message.toolCallsJson ? { toolCallsJson: calls } : {}),
      ...(thinking && !message.thinkingText ? { thinkingText: thinking } : {}),
    };
  });
  const turn = pending[sessionId];
  const savedUser = savedMessages.at(-1);
  const userAlreadySaved =
    savedUser?.role === 'user' &&
    savedUser.content === turn?.user.content &&
    savedUser.createdAt >= turn.user.createdAt;
  const messages = turn
    ? [
        ...savedMessages,
        ...(userAlreadySaved ? [] : [turn.user]),
        turn.assistant,
      ]
    : savedMessages;
  const closeModal = () => {
    setModal(null);
    if (typeof window !== 'undefined' && /^\/settings(\/|$)/i.test(window.location.pathname)) {
      window.history.replaceState(null, '', `/${window.location.search}`);
    }
  };
  const activeProject = activeProjectId
    ? projects.find((p) => p.id === activeProjectId)
    : undefined;

  function handleSelectFilterPreset(preset: SessionFilterPreset | null) {
    const next = selectSessionFilterPreset(activePresetId, preset);
    setActivePresetId(next.activePresetId);
    setActiveFilterCriteria(next.activeCriteria);
    activeFilterCriteriaRef.current = next.activeCriteria;
    void fetchFilteredSessions(next.activeCriteria);
  }

  function handleApplyCustomFilter(criteria: SessionFilterCriteria) {
    setActivePresetId(null);
    setActiveFilterCriteria(criteria);
    activeFilterCriteriaRef.current = criteria;
    void fetchFilteredSessions(criteria);
  }

  async function handleSaveFilterPreset(input: {
    scope?: FilterPresetScope;
    name: string;
    criteria: SessionFilterCriteria;
    isDefault: boolean;
  }) {
    try {
      const { filter } = await createSessionFilter(input);
      await refreshFilterPresets();
      if ((input.scope ?? 'sessions') === 'sessions') {
        setActivePresetId(filter.id);
        setActiveFilterCriteria(filter.criteria);
        activeFilterCriteriaRef.current = filter.criteria;
        await fetchFilteredSessions(filter.criteria);
      }
    } catch (error) {
      setNotice(String(error));
    }
  }

  async function handleOverwriteFilterPreset(
    presetId: string,
    criteria: SessionFilterCriteria,
  ) {
    try {
      const { filter } = await updateSessionFilter(presetId, { criteria });
      await refreshFilterPresets();
      if ((filter.scope ?? 'sessions') === 'sessions') {
        setActivePresetId(filter.id);
        setActiveFilterCriteria(filter.criteria);
        activeFilterCriteriaRef.current = filter.criteria;
        await fetchFilteredSessions(filter.criteria);
      }
    } catch (error) {
      setNotice(String(error));
    }
  }

  async function handleArchiveSession(id: string, archived: boolean) {
    try {
      await archiveSession(id, archived);
      await fetchFilteredSessions(activeFilterCriteriaRef.current);
      if (selectedSession.current === id) void loadSession();
    } catch (error) {
      setNotice(String(error));
    }
  }

  async function handleCreateLabel(name: string, color: string) {
    try {
      await createLabel({ name, color });
      await refreshLabels();
    } catch (error) {
      setNotice(String(error));
    }
  }

  async function handleUpdateLabel(id: string, patch: { name?: string; color?: string }) {
    try {
      await updateLabel(id, patch);
      await refreshLabels();
    } catch (error) {
      setNotice(String(error));
    }
  }

  async function handleDeleteLabel(id: string) {
    try {
      await deleteLabel(id);
      await refreshLabels();
      if (activeFilterCriteriaRef.current.labelIds?.includes(id)) {
        const nextCriteria = {
          ...activeFilterCriteriaRef.current,
          labelIds: activeFilterCriteriaRef.current.labelIds.filter((lid) => lid !== id),
        };
        setActiveFilterCriteria(nextCriteria);
        activeFilterCriteriaRef.current = nextCriteria;
        await fetchFilteredSessions(nextCriteria);
      }
    } catch (error) {
      setNotice(String(error));
    }
  }

  async function handleToggleEntityLabel(
    entityType: LabelEntityType,
    entityId: string,
    labelId: string,
  ) {
    try {
      await toggleLabelAssignment({ labelId, entityType, entityId });
      await refreshLabels();
      if (entityType === 'session' && activeFilterCriteriaRef.current.labelIds?.length) {
        await fetchFilteredSessions(activeFilterCriteriaRef.current);
      }
    } catch (error) {
      setNotice(String(error));
    }
  }

  async function handleDeleteFilterPreset(id: string) {
    try {
      await deleteSessionFilter(id);
      await refreshFilterPresets();
      if (activePresetId === id) {
        setActivePresetId(null);
        setActiveFilterCriteria({});
        activeFilterCriteriaRef.current = {};
        await fetchFilteredSessions({});
      }
    } catch (error) {
      setNotice(String(error));
    }
  }

  async function handleToggleDefaultFilterPreset(preset: SessionFilterPreset) {
    try {
      await updateSessionFilter(preset.id, { isDefault: !preset.isDefault });
      await refreshFilterPresets();
    } catch (error) {
      setNotice(String(error));
    }
  }

  function handleClearFilter() {
    setActivePresetId(null);
    setActiveFilterCriteria({});
    activeFilterCriteriaRef.current = {};
    void fetchFilteredSessions({});
  }

  if (!onboarding.checked) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#141312] text-sm text-[#a8a29e]">
        Checking sign-in…
      </div>
    );
  }

  if (
    onboarding.checked &&
    (reopenOnboarding || !onboarding.hasOwner || !onboarding.signedIn || !onboarding.completed)
  ) {
    return (
      <OnboardingWizard
        hasOwner={onboarding.hasOwner}
        signedIn={onboarding.signedIn}
        initialStep={reopenOnboarding ? 1 : undefined}
        onClose={reopenOnboarding ? () => setReopenOnboarding(false) : undefined}
        onComplete={() => {
          setReopenOnboarding(false);
          setOnboarding({
            checked: true,
            hasOwner: true,
            signedIn: true,
            completed: true,
          });
          void refresh();
        }}
      />
    );
  }

  return (
    <div className="app">
      <Sidebar
        agents={scopedProjectId && scopedProjectAgents ? scopedProjectAgents : agents}
        bots={bots}
        activeBotId={activeBotId}
        projects={projects}
        sessions={filterSessionsForList({
          sessions,
          includeArchived: Boolean(activeFilterCriteria.statuses?.includes('archived')),
        })}
        labels={labels}
        labelMaps={{
          session: buildLabelMap(labelAssignments, 'session'),
          project: buildLabelMap(labelAssignments, 'project'),
          bot: buildLabelMap(labelAssignments, 'bot'),
          agent: buildLabelMap(labelAssignments, 'agent'),
        }}
        unreadNotifications={unreadNotifications}
        notificationsActive={showNotifications}
        scheduledTasksActive={showScheduledTasks}
        onBot={(id) => {
          setActiveBotId(id);
          setShowAgents(false);
          setShowScheduledTasks(false);
          setShowNotifications(false);
        }}
        onBotNew={() => setBotModal({})}
        onNotifications={() => {
          setShowNotifications(true);
          setShowScheduledTasks(false);
          setShowAgents(false);
          setActiveBotId('');
        }}
        onScheduledTasks={() => {
          setShowScheduledTasks(true);
          setShowNotifications(false);
          setShowAgents(false);
          setActiveBotId('');
        }}
        sessionStatuses={
          sessionId && Boolean(turn)
            ? { [sessionId]: 'streaming' }
            : undefined
        }
        agentId={showAgents || activeView !== 'chat' || sessionId ? '' : (agent?.id ?? agentId)}
        sessionId={showAgents || activeView !== 'chat' ? '' : sessionId}
        activeView={showAgents ? 'chat' : activeView}
        activeProjectId={activeProjectId}
        scopedProjectId={scopedProjectId}
        filterPresets={sessionFilterPresets}
        activePresetId={activePresetId}
        activeFilterCriteria={activeFilterCriteria}
        onAgent={(id) => {
          const profile = agents.find((item) => item.id === id);
          setShowAgents(false);
          setShowScheduledTasks(false);
          setShowNotifications(false);
          setActiveBotId('');
          setActiveView('chat');
          selectAgent(id);
          if (profile) void createSession(profile);
        }}
        onProject={(id) => {
          setShowAgents(false);
          setShowScheduledTasks(false);
          setShowNotifications(false);
          setActiveBotId('');
          if (scopedProjectId === id) {
            scopedProjectIdRef.current = null;
            setScopedProjectId(null);
            void fetchFilteredSessions(activeFilterCriteriaRef.current);
          } else {
            scopedProjectIdRef.current = id;
            setScopedProjectId(id);
            setActiveProjectId(id);
            setActiveView('project');
            void fetchFilteredSessions(activeFilterCriteriaRef.current);
          }
        }}
        onProjectNew={() => setProjectsModalOpen(true)}
        onClearProjectScope={() => {
          scopedProjectIdRef.current = null;
          setScopedProjectId(null);
          void fetchFilteredSessions(activeFilterCriteriaRef.current);
        }}
        onAllProjects={() => setProjectsModalOpen(true)}
        onAllSessions={() => {
          setShowAgents(false);
          setShowScheduledTasks(false);
          setShowNotifications(false);
          setActiveBotId('');
          setActiveView((prev) => (prev === 'sessions' ? 'chat' : 'sessions'));
        }}
        onArchivedSessions={() => {
          setShowAgents(false);
          setShowScheduledTasks(false);
          setShowNotifications(false);
          setActiveBotId('');
          setActiveView((prev) => (prev === 'archived' ? 'chat' : 'archived'));
        }}
        onLibrary={() => {
          setShowAgents(false);
          setShowScheduledTasks(false);
          setShowNotifications(false);
          setActiveBotId('');
          setLibraryFilter('all');
          setActiveView('library');
        }}
        onSession={(id) => {
          setShowAgents(false);
          setShowScheduledTasks(false);
          setShowNotifications(false);
          setActiveBotId('');
          setActiveView('chat');
          selectSession(id);
        }}
        onDelete={deleteSession}
        onArchive={handleArchiveSession}
        onRename={(id, title) => {
          void ernesteApi.sessions.update(id, { title }).then(() => {
            void refresh();
            if (selectedSession.current === id) void loadSession();
          }).catch((error) => setNotice(String(error)));
        }}
        onFork={(id) => {
          void ernesteApi.sessions.fork(id).then(({ session: forked }) => {
            setShowAgents(false);
            setShowScheduledTasks(false);
            setShowNotifications(false);
            setActiveBotId('');
            setActiveView('chat');
            selectSession(forked.id);
            void refresh();
          }).catch((error) => setNotice(String(error)));
        }}
        onNew={() => {
          setShowAgents(false);
          setShowScheduledTasks(false);
          setShowNotifications(false);
          setActiveBotId('');
          setActiveView('chat');
          createSession();
        }}
        onMoreAgents={() => {
          setShowScheduledTasks(false);
          setShowNotifications(false);
          setActiveBotId('');
          setActiveView('chat');
          setShowAgents(true);
        }}
        moreAgentsActive={showAgents}
        onAgentNew={() => setModal('agent')}
        onAgentEdit={(id) => { selectAgent(id); setModal('edit-agent'); }}
        onAgentUnpin={(id) => {
          void ernesteApi.agents.update(id, { pinned: false }).then(() => refresh()).catch((error) => setNotice(String(error)));
        }}
        onAgentDelete={(id) => {
          const profile = agents.find((item) => item.id === id);
          if (!profile || !window.confirm(`Delete ${profile.name}?`)) return;
          void ernesteApi.agents.delete(id).then(() => {
            if (agentId === id) { setAgentId(''); selectSession(''); }
            void refresh();
          }).catch((error) => setNotice(String(error)));
        }}
        onSettings={() => setModal('settings')}
        onSearch={() => setModal('search')}
        onSelectFilterPreset={handleSelectFilterPreset}
        onApplyCustomFilter={handleApplyCustomFilter}
        onSaveFilterPreset={handleSaveFilterPreset}
        onOverwriteFilterPreset={handleOverwriteFilterPreset}
        onDeleteFilterPreset={handleDeleteFilterPreset}
        onToggleDefaultFilterPreset={handleToggleDefaultFilterPreset}
        onClearFilter={handleClearFilter}
        onCreateLabel={handleCreateLabel}
        onUpdateLabel={handleUpdateLabel}
        onDeleteLabel={handleDeleteLabel}
        onToggleEntityLabel={handleToggleEntityLabel}
      />
      {showAgents ? (
        <main className="agent-directory">
          <header className="agent-directory-header"><h1>Agents</h1><button type="button" onClick={() => setModal('agent')}>+ New agent</button></header>
          <div className="agent-directory-columns"><span>Name</span><span>Updated</span><span /></div>
          {agents.map((profile) => (
            <div className="agent-directory-row" key={profile.id}>
              <button type="button" className="agent-directory-profile" onClick={() => { setShowAgents(false); selectAgent(profile.id); createSession(profile); }}>
                <span className="agent-directory-icon">
                  <HatIcon color={profile.hatColor} glyph={profile.hatGlyph} size={32} />
                  {profile.pinned && <span className="agent-pin-badge" aria-label="Pinned"><Pin size={8} /></span>}
                </span>
                <span><strong>{profile.name}</strong>{profile.description && <small>{profile.description}</small>}</span>
              </button>
              <span className="agent-directory-date">{profile.updatedAt ? new Date(profile.updatedAt).toLocaleDateString() : '—'}</span>
              <div className="agent-directory-actions">
                <button type="button" onClick={() => { selectAgent(profile.id); setModal('edit-agent'); }}>Edit</button>
                <button type="button" onClick={() => void ernesteApi.agents.update(profile.id, { pinned: !profile.pinned }).then(() => refresh()).catch((error) => setNotice(String(error)))}>{profile.pinned ? 'Unpin' : 'Pin'}</button>
              </div>
            </div>
          ))}
          {agents.length === 0 && <p className="agent-directory-empty">No agents yet.</p>}
          <div className="mt-8">
            <header className="agent-directory-header">
              <h1>Routers</h1>
              <button type="button" onClick={() => setRouterModal({})}>+ New router</button>
            </header>
            {routers.length === 0 ? (
              <p className="agent-directory-empty">No routers configured yet.</p>
            ) : (
              routers.map((rt) => (
                <div className="agent-directory-row" key={rt.id}>
                  <button
                    type="button"
                    className="agent-directory-profile"
                    onClick={() => {
                      setShowAgents(false);
                      createSession(undefined, false);
                      setDraftSession((d) => (d ? { ...d, routerId: rt.id } : d));
                    }}
                  >
                    <span className="agent-directory-icon flex items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--card)]">
                      <Route size={18} className="text-[#ed9871]" />
                    </span>
                    <span>
                      <strong>{rt.name}</strong>
                      {rt.description && <small>{rt.description}</small>}
                    </span>
                  </button>
                  <span className="agent-directory-date">
                    {rt.engineType === 'jev' ? 'Decision Model' : rt.harness}
                  </span>
                  <div className="agent-directory-actions">
                    <button type="button" onClick={() => setRouterModal({ router: rt })}>Edit</button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!window.confirm(`Delete router ${rt.name}?`)) return;
                        void ernesteApi.routers.delete(rt.id).then(() => refresh()).catch((err) => setNotice(String(err)));
                      }}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
          <div className="mt-8">
            <header className="agent-directory-header">
              <h1>Pipelines</h1>
              <button type="button" onClick={() => { setSettingsTab('Dispatch'); setModal('settings'); }}>+ Manage pipelines</button>
            </header>
            {pipelines.length === 0 ? (
              <p className="agent-directory-empty">No pipelines configured yet.</p>
            ) : (
              pipelines.map((pl) => (
                <div className="agent-directory-row" key={pl.id}>
                  <button
                    type="button"
                    className="agent-directory-profile"
                    onClick={() => {
                      setShowAgents(false);
                      const target = pl.target;
                      if (target.kind === 'router') {
                        const routerId = target.routerId;
                        createSession(undefined, false);
                        setDraftSession((d) => (d ? { ...d, routerId } : d));
                      } else if (target.agentProfileId) {
                        const targetAgentId = target.agentProfileId;
                        const targetAgent = agents.find((a) => a.id === targetAgentId);
                        if (targetAgent) {
                          selectAgent(targetAgent.id);
                          createSession(targetAgent);
                        } else {
                          createSession(undefined, false);
                        }
                      } else {
                        createSession(undefined, false);
                      }
                    }}
                  >
                    <span className="agent-directory-icon flex items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--card)]">
                      <Radio size={18} className="text-[#ed9871]" />
                    </span>
                    <span>
                      <strong>{pl.name}</strong>
                      <small>{pl.target.kind === 'router' ? 'Router pipeline' : 'Agent pipeline'}{pl.enabled ? '' : ' · Disabled'}</small>
                    </span>
                  </button>
                  <span className="agent-directory-date">
                    {pl.isDefault ? 'Default' : pl.enabled ? 'Enabled' : 'Disabled'}
                  </span>
                  <div className="agent-directory-actions">
                    <button type="button" onClick={() => { setSettingsTab('Dispatch'); setModal('settings'); }}>Edit</button>
                  </div>
                </div>
              ))
            )}
          </div>
        </main>
      ) : showNotifications ? (
        <main className="main overflow-y-auto">
          <NotificationsView
            notifications={notifications}
            unreadCount={unreadNotifications}
            browserNotificationsEnabled={browserNotificationsEnabled}
            onToggleBrowserNotifications={() => {
              const next = !browserNotificationsEnabled;
              if (next && typeof window !== 'undefined' && 'Notification' in window && window.Notification.permission === 'default') {
                void window.Notification.requestPermission();
              }
              setBrowserNotificationsEnabled(next);
              if (next) localStorage.setItem('erneste:browser-notifications', '1');
              else localStorage.removeItem('erneste:browser-notifications');
            }}
            onMarkRead={(id) => {
              void fetch(`/api/notifications/${encodeURIComponent(id)}/read`, { method: 'POST' })
                .then(() => refresh())
                .catch((err) => setNotice(String(err)));
            }}
            onMarkAllRead={() => {
              void fetch('/api/notifications/read-all', { method: 'POST' })
                .then(() => refresh())
                .catch((err) => setNotice(String(err)));
            }}
            onSelectBot={(id) => {
              setActiveBotId(id);
              setShowNotifications(false);
            }}
          />
        </main>
      ) : showScheduledTasks ? (
        <main className="main overflow-y-auto">
          <ScheduledTasksView />
        </main>
      ) : activeBot ? (
        <main className="main overflow-hidden">
          <BotWorkspace
            bot={activeBot}
            onEditBot={() => setBotModal({ bot: activeBot })}
            onRefreshBots={() => void refresh()}
            sessionView={
              <ChatWorkspace
                key={activeBot.mainSessionId}
                hideHeader
                agent={
                  agents.find((a) => a.id === activeBot.agentProfileId) ?? {
                    id: activeBot.id,
                    name: activeBot.name,
                    description: activeBot.description,
                    hatColor: activeBot.hatColor,
                    hatGlyph: activeBot.hatGlyph,
                    defaultHarness: activeBot.defaultHarness,
                    defaultModel: activeBot.defaultModel,
                    contextTier: activeBot.contextTier,
                    instructions: activeBot.instructions,
                    pinned: activeBot.pinned,
                  }
                }
                agents={agents}
                onSelectAgent={(profile) => createSession(profile, true, session?.projectId ?? null)}
                session={session}
                routers={routers}
                routingState={routingStates[activeBot.mainSessionId]}
                editedFilesByMessage={currentDetail?.editedFilesByMessage}
                workspaceRefreshKey={workspaceRefreshKey}
                messages={messages}
                approvals={currentDetail?.approvals ?? []}
                sandboxes={sandboxes}
                busy={Boolean(turn)}
                onChange={(changes) => void changeSession(changes)}
                onSend={send}
                onStop={activeBot.mainSessionId ? () => void stopSession(activeBot.mainSessionId) : undefined}
                onRefresh={() => void loadSession()}
                onError={setNotice}
                onRenameSession={(id, title) => {
                  void ernesteApi.sessions.update(id, { title }).then(() => {
                    void refresh();
                    if (selectedSession.current === id) void loadSession();
                  }).catch((error) => setNotice(String(error)));
                }}
                onForkSession={(id) => {
                  void ernesteApi.sessions.fork(id).then(({ session: forked }) => {
                    setActiveBotId('');
                    selectSession(forked.id);
                    void refresh();
                  }).catch((error) => setNotice(String(error)));
                }}
                onDeleteSession={deleteSession}
                onForkMessage={(messageId) => {
                  void ernesteApi.sessions.fork(activeBot.mainSessionId, messageId).then(({ session: forked }) => {
                    setActiveBotId('');
                    selectSession(forked.id);
                    void refresh();
                  }).catch((error) => setNotice(String(error)));
                }}
              />
            }
          />
        </main>
      ) : activeView === 'project' && activeProject ? (
        <main className="flex-1 overflow-hidden">
          <ProjectView
            project={activeProject}
            projects={projects}
            globalAgents={agents}
            filterPresets={sessionFilterPresets}
            onOpenSession={(id) => {
              setShowAgents(false);
              setActiveView('chat');
              selectSession(id);
            }}
            onNewSessionInProject={(projectId) => {
              setShowAgents(false);
              setActiveView('chat');
              createSession(undefined, false, projectId);
            }}
            onOpenProjectFiles={(projectId) => {
              setShowAgents(false);
              setLibraryFilter(projectId);
              setActiveView('library');
            }}
            onProjectUpdated={(updated) => {
              setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
            }}
            onProjectDeleted={(deletedId) => {
              setProjects((prev) => prev.filter((p) => p.id !== deletedId));
              setActiveProjectId(null);
              setActiveView('chat');
              void refresh();
            }}
            onPresetsChanged={() => void refreshFilterPresets()}
            onError={setNotice}
          />
        </main>
      ) : activeView === 'sessions' || activeView === 'archived' ? (
        <main className="flex-1 overflow-hidden">
          <SessionsListView
            mode={activeView === 'archived' ? 'archived' : 'all'}
            sessions={sessions}
            projects={projects}
            agents={agents}
            onSelectSession={(id) => {
              setShowAgents(false);
              setActiveView('chat');
              selectSession(id);
            }}
            onArchive={handleArchiveSession}
            onDelete={deleteSession}
            onClose={() => setActiveView('chat')}
          />
        </main>
      ) : activeView === 'library' ? (
        <main className="flex-1 overflow-hidden">
          <LibraryView
            projects={projects}
            sessions={sessions}
            initialProjectFilter={libraryFilter}
            onOpenSession={(id) => {
              setShowAgents(false);
              setActiveView('chat');
              selectSession(id);
            }}
            onError={setNotice}
          />
        </main>
      ) : <ChatWorkspace
        key={sessionId || `draft-${draftSession?.agentProfileId ?? ''}`}
        agent={agent}
        agents={agents}
        onSelectAgent={(profile) => createSession(profile, true, session?.projectId ?? null)}
        session={session}
        sessions={sessions}
        onSelectSession={selectSession}
        routers={routers}
        pipelines={pipelines}
        routingState={routingStates[sessionId]}
        editedFilesByMessage={currentDetail?.editedFilesByMessage}
        workspaceRefreshKey={workspaceRefreshKey}
        messages={messages}
        approvals={currentDetail?.approvals ?? []}
        sandboxes={sandboxes}
        busy={Boolean(turn)}
        onResumeSession={() => {
          if (!sessionId || turn) return;
          const id = sessionId;
          const createdAt = new Date().toISOString();
          let assistant: Message = {
            id: crypto.randomUUID(),
            sessionId: id,
            role: 'assistant',
            content: '',
            createdAt,
            toolCallsJson: '',
            thinkingText: '',
          };
          const userPlaceholder: Message = {
            id: `resume-${crypto.randomUUID()}`,
            sessionId: id,
            role: 'system',
            content: 'Resuming from durable checkpoint…',
            createdAt,
          };
          const controller = new AbortController();
          streamControllers.current[id] = controller;
          setPending((turns) => ({ ...turns, [id]: { user: userPlaceholder, assistant } }));
          void resumeSession(id, (event, data) => {
            if (event === 'error') throw new Error(data.error);
            if (event === 'resumed') {
              setDetail((prev) =>
                prev && prev.session.id === id
                  ? { ...prev, session: { ...prev.session, pausedReason: null, pausedAt: null } }
                  : prev,
              );
              return;
            }
            if (event === 'paused') {
              setDetail((prev) =>
                prev && prev.session.id === id
                  ? { ...prev, session: { ...prev.session, pausedReason: data.reason, pausedAt: data.pausedAt } }
                  : prev,
              );
              setNotice('Pi sandbox crashed again while resuming.');
              return;
            }
            if (event === 'text_delta') {
              assistant = { ...assistant, content: assistant.content + data.delta };
              setPending((turns) => ({ ...turns, [id]: { user: userPlaceholder, assistant } }));
            }
          }, { signal: controller.signal })
            .then(async () => {
              await loadSession();
              void refresh();
            })
            .catch((error) => {
              if (
                !controller.signal.aborted &&
                !(error instanceof Error && error.name === 'AbortError')
              ) {
                setNotice(String(error));
              }
            })
            .finally(() => {
              if (streamControllers.current[id] === controller) {
                delete streamControllers.current[id];
              }
              setPending((turns) => {
                const next = { ...turns };
                delete next[id];
                return next;
              });
            });
        }}
        onChange={(changes) => void changeSession(changes)}
        onSend={send}
        onStop={sessionId ? () => void stopSession(sessionId) : undefined}
        onRefresh={() => void loadSession()}
        onError={setNotice}
        onRenameSession={(id, title) => {
          void ernesteApi.sessions.update(id, { title }).then(() => {
            void refresh();
            if (selectedSession.current === id) void loadSession();
          }).catch((error) => setNotice(String(error)));
        }}
        onForkSession={(id) => {
          void ernesteApi.sessions.fork(id).then(({ session: forked }) => {
            selectSession(forked.id);
            void refresh();
          }).catch((error) => setNotice(String(error)));
        }}
        onDeleteSession={deleteSession}
        onForkMessage={(messageId) => {
          if (!sessionId) return;
          void ernesteApi.sessions.fork(sessionId, messageId).then(({ session: forked }) => {
            selectSession(forked.id);
            void refresh();
          }).catch((error) => setNotice(String(error)));
        }}
        onRegenerateMessage={(messageId) => {
          if (!sessionId) return;
          void ernesteApi.sessions.regenerate(sessionId, messageId).then(async ({ prompt }) => {
            await loadSession();
            await send(prompt);
          }).catch((error) => setNotice(String(error)));
        }}
      />}
      {(notice || offline) && (
        <div className="globalnotice" role="status">
          {notice || 'Workspace disconnected. Reconnecting…'}
          {notice && (
            <button aria-label="Dismiss notice" onClick={() => setNotice('')}>
              ×
            </button>
          )}
          {offline && (
            <button
              onClick={() => {
                void refresh();
                void loadSession();
              }}
            >
              Retry
            </button>
          )}
        </div>
      )}
      {routerModal && (
        <RouterModal
          router={routerModal.router}
          agents={agents}
          sandboxes={sandboxes}
          directProviders={directProviders}
          onClose={() => setRouterModal(null)}
          onSaved={() => {
            setRouterModal(null);
            void refresh();
          }}
          onError={setNotice}
        />
      )}
      {modal === 'settings' && (
        <SettingsModal
          agents={agents}
          sandboxes={sandboxes}
          initialTab={settingsTab}
          onTabChange={(tab) => {
            setSettingsTab(tab);
            if (typeof window !== 'undefined') {
              window.history.replaceState(
                null,
                '',
                `/settings/${settingsTabToSlug(tab)}${window.location.search}`,
              );
            }
          }}
          onClose={closeModal}
          onRefresh={() => void refresh()}
          onError={setNotice}
          onReopenOnboarding={() => setReopenOnboarding(true)}
        />
      )}
      {(modal === 'agent' || modal === 'edit-agent') && (
        <AgentProfileModal
          agent={modal === 'edit-agent' ? agent : undefined}
          sandboxes={sandboxes}
          onClose={closeModal}
          onSaved={(profile) => {
            selectAgent(profile.id);
            closeModal();
            void refresh();
          }}
          onError={setNotice}
        />
      )}
      {modal === 'search' && (
        <CommandPalette
          onClose={closeModal}
          onNewProject={() => setProjectsModalOpen(true)}
          onNewBot={() => setBotModal({})}
          onNewAgent={() => setModal('agent')}
          onAgent={(id) => {
            const profile = agents.find((item) => item.id === id);
            setShowAgents(false);
            setShowScheduledTasks(false);
            setShowNotifications(false);
            setActiveBotId('');
            setActiveView('chat');
            selectAgent(id);
            if (profile) createSession(profile);
          }}
          onSession={(id) => {
            setShowAgents(false);
            setShowScheduledTasks(false);
            setShowNotifications(false);
            setActiveBotId('');
            setActiveView('chat');
            selectSession(id);
          }}
        />
      )}
      {projectsModalOpen && (
        <ProjectsModal
          open={projectsModalOpen}
          projects={projects}
          onClose={() => setProjectsModalOpen(false)}
          onSelectProject={(id) => {
            setShowAgents(false);
            setActiveProjectId(id);
            setActiveView('project');
          }}
          onProjectCreated={(created) => {
            setProjects((prev) => [created, ...prev]);
            setShowAgents(false);
            setActiveProjectId(created.id);
            setActiveView('project');
            setProjectsModalOpen(false);
          }}
          onProjectUpdated={(updated) => {
            setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
          }}
          onError={setNotice}
        />
      )}
      {botModal && (
        <BotModal
          open={true}
          bot={botModal.bot}
          onClose={() => setBotModal(null)}
          onSaved={(saved) => {
            setBotModal(null);
            setActiveBotId(saved.id);
            setShowAgents(false);
            setShowScheduledTasks(false);
            setShowNotifications(false);
            void refresh();
          }}
        />
      )}
    </div>
  );
}
