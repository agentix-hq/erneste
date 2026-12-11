import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createSessionFilter,
  deleteSessionFilter,
  ernesteApi,
  listProjects,
  listSessionFilters,
  listSessions,
  rpc,
  streamMessage,
  updateSessionFilter,
  type Agent,
  type Approval,
  type DirectApiProvider,
  type Message,
  type Project,
  type RouterConfig,
  type Sandbox,
  type Session,
  type SessionFilterCriteria,
  type SessionFilterPreset,
} from './lib/api';
import {
  Sidebar,
  resolveInitialSessionFilter,
  selectSessionFilterPreset,
  type ActiveView,
} from './components/Sidebar';
import { HatIcon } from './components/HatIcon';
import { applyTheme, saveThemes, selectTheme, selectedTheme, type AppTheme } from './lib/themes';
import { AlertCircle, Menu, RefreshCw, X } from 'lucide-react';
import { ChatWorkspace, type RoutingStatus } from './components/ChatWorkspace';
import { SettingsModal } from './components/SettingsModal';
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
import { AgentsDirectoryView } from './components/AgentsDirectoryView';
import { ConfirmDialog } from './components/ui/confirm-dialog';
import { Button } from './components/ui/button';

type Modal = 'settings' | 'agent' | 'edit-agent' | 'search' | null;
type SessionDetail = {
  session: Session;
  messages: Message[];
  approvals: Approval[];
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
  const [libraryFilter, setLibraryFilter] = useState<string>('all');
  const [projectsModalOpen, setProjectsModalOpen] = useState(false);
  const [sandboxes, setSandboxes] = useState<Sandbox[]>([]);
  const [routers, setRouters] = useState<RouterConfig[]>([]);
  const [directProviders, setDirectProviders] = useState<DirectApiProvider[]>([]);
  const [routerModal, setRouterModal] = useState<null | { router?: RouterConfig }>(null);
  const [routingStates, setRoutingStates] = useState<Record<string, RoutingStatus>>({});
  const [agentId, setAgentId] = useState(
    () => localStorage.getItem('erneste:default-agent') || cachedDefaultAgent?.id || '',
  );
  const [showAgents, setShowAgents] = useState(false);
  const [bots, setBots] = useState<Bot[]>([]);
  const [activeBotId, setActiveBotId] = useState('');
  const [showScheduledTasks, setShowScheduledTasks] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [notifications, setNotifications] = useState<ErnesteNotification[]>([]);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [browserNotificationsEnabled, setBrowserNotificationsEnabled] = useState(
    () => localStorage.getItem('erneste:browser-notifications') === '1',
  );
  const [botModal, setBotModal] = useState<null | { bot?: Bot }>(null);
  const [sessionId, setSessionId] = useState('');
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
  const [modal, setModal] = useState<Modal>(null);
  const [notice, setNotice] = useState('');
  const [offline, setOffline] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<
    | null
    | { kind: 'agent'; id: string; name: string }
    | { kind: 'router'; id: string; name: string }
  >(null);
  const [deletingTarget, setDeletingTarget] = useState(false);
  const [onboarding, setOnboarding] = useState<{
    checked: boolean;
    hasOwner: boolean;
    signedIn: boolean;
    completed: boolean;
  }>({ checked: false, hasOwner: false, signedIn: false, completed: false });
  const request = useRef<AbortController | null>(null);
  const selectedSession = useRef('');
  const activeFilterCriteriaRef = useRef<SessionFilterCriteria>({});
  const initializedFiltersRef = useRef(false);

  const fetchFilteredSessions = useCallback(async (criteria: SessionFilterCriteria) => {
    try {
      const history = await listSessions(criteria);
      setSessions(history.sessions);
    } catch (error) {
      setNotice(String(error));
    }
  }, []);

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

      const history = await listSessions(criteriaToUse);

      setAgents(profiles.agents);
      setSessions(history.sessions);
      setProjects(projectsRes.projects ?? []);
      setSandboxes(instances.sandboxes);
      setRouters(rts.routers as RouterConfig[]);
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
    if (typeof EventSource === 'undefined') return;
    const source = new EventSource(rpc.api.events.$path(), { withCredentials: true });
    function sync() {
      void refresh();
      void loadSession();
    }
    source.addEventListener('connected', sync);
    source.addEventListener('handoff', sync);
    source.addEventListener('sandbox:status', () => void refresh());
    source.addEventListener('approval:created', loadSession);
    source.addEventListener('approval:resolved', loadSession);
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
    function openSearch(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setModal('search');
      }
    }
    window.addEventListener('keydown', openSearch);
    return () => { window.removeEventListener('keydown', openSearch); media.removeEventListener('change', applyAppearance); };
  }, []);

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
    setPending((turns) => ({
      ...turns,
      [id]: { user, assistant: initialReply },
    }));
    try {
      await streamMessage(id, content, (event, data) => {
        if (event === 'error') throw new Error(data.error);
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
      }, options);
    } catch (error) {
      setNotice(String(error));
    } finally {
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
  const closeModal = () => setModal(null);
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
    name: string;
    criteria: SessionFilterCriteria;
    isDefault: boolean;
  }) {
    try {
      const { filter } = await createSessionFilter(input);
      await refreshFilterPresets();
      setActivePresetId(filter.id);
      setActiveFilterCriteria(filter.criteria);
      activeFilterCriteriaRef.current = filter.criteria;
      await fetchFilteredSessions(filter.criteria);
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

  function clearSecondaryViews() {
    setShowAgents(false);
    setShowScheduledTasks(false);
    setShowNotifications(false);
    setActiveBotId('');
  }

  async function executeConfirmedDelete() {
    if (!confirmDelete) return;
    setDeletingTarget(true);
    try {
      if (confirmDelete.kind === 'agent') {
        await ernesteApi.agents.delete(confirmDelete.id);
        if (agentId === confirmDelete.id) {
          setAgentId('');
          selectSession('');
        }
      } else {
        await ernesteApi.routers.delete(confirmDelete.id);
      }
      setConfirmDelete(null);
      await refresh();
    } catch (error) {
      setNotice(String(error));
    } finally {
      setDeletingTarget(false);
    }
  }

  if (!onboarding.checked) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-[var(--bg)] text-sm text-[var(--muted)]">
        <HatIcon size={32} />
        <span>Loading workspace…</span>
      </div>
    );
  }

  if (
    onboarding.checked &&
    (!onboarding.hasOwner || !onboarding.signedIn || !onboarding.completed)
  ) {
    return (
      <OnboardingWizard
        hasOwner={onboarding.hasOwner}
        signedIn={onboarding.signedIn}
        onComplete={() => {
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

  const isSecondaryView = showAgents || showNotifications || showScheduledTasks || Boolean(activeBotId);

  return (
    <div className="app">
      <Sidebar
        agents={agents}
        bots={bots}
        activeBotId={activeBotId}
        projects={projects}
        sessions={sessions}
        unreadNotifications={unreadNotifications}
        notificationsActive={showNotifications}
        scheduledTasksActive={showScheduledTasks}
        mobileOpen={mobileSidebarOpen}
        onMobileClose={() => setMobileSidebarOpen(false)}
        onBot={(id) => {
          clearSecondaryViews();
          setActiveView('chat');
          setActiveBotId(id);
        }}
        onBotNew={() => setBotModal({})}
        onNotifications={() => {
          clearSecondaryViews();
          setActiveView('chat');
          setShowNotifications(true);
        }}
        onScheduledTasks={() => {
          clearSecondaryViews();
          setActiveView('chat');
          setShowScheduledTasks(true);
        }}
        sessionStatuses={
          sessionId && Boolean(turn)
            ? { [sessionId]: 'streaming' }
            : undefined
        }
        agentId={isSecondaryView || activeView !== 'chat' || sessionId ? '' : (agent?.id ?? agentId)}
        sessionId={isSecondaryView || activeView !== 'chat' ? '' : sessionId}
        activeView={isSecondaryView ? 'chat' : activeView}
        activeProjectId={isSecondaryView ? null : activeProjectId}
        filterPresets={sessionFilterPresets}
        activePresetId={activePresetId}
        activeFilterCriteria={activeFilterCriteria}
        onAgent={(id) => {
          const profile = agents.find((item) => item.id === id);
          clearSecondaryViews();
          setActiveView('chat');
          selectAgent(id);
          if (profile) void createSession(profile);
        }}
        onProject={(id) => {
          clearSecondaryViews();
          setActiveProjectId(id);
          setActiveView('project');
        }}
        onAllProjects={() => setProjectsModalOpen(true)}
        onLibrary={() => {
          clearSecondaryViews();
          setLibraryFilter('all');
          setActiveView('library');
        }}
        onSession={(id) => {
          clearSecondaryViews();
          setActiveView('chat');
          selectSession(id);
        }}
        onDelete={deleteSession}
        onRename={(id, title) => {
          void ernesteApi.sessions.update(id, { title }).then(() => {
            void refresh();
            if (selectedSession.current === id) void loadSession();
          }).catch((error) => setNotice(String(error)));
        }}
        onFork={(id) => {
          void ernesteApi.sessions.fork(id).then(({ session: forked }) => {
            clearSecondaryViews();
            setActiveView('chat');
            selectSession(forked.id);
            void refresh();
          }).catch((error) => setNotice(String(error)));
        }}
        onNew={() => {
          clearSecondaryViews();
          setActiveView('chat');
          createSession();
        }}
        onMoreAgents={() => {
          clearSecondaryViews();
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
          if (!profile) return;
          setConfirmDelete({ kind: 'agent', id: profile.id, name: profile.name });
        }}
        onSettings={() => setModal('settings')}
        onSearch={() => setModal('search')}
        onSelectFilterPreset={handleSelectFilterPreset}
        onApplyCustomFilter={handleApplyCustomFilter}
        onSaveFilterPreset={handleSaveFilterPreset}
        onDeleteFilterPreset={handleDeleteFilterPreset}
        onToggleDefaultFilterPreset={handleToggleDefaultFilterPreset}
        onClearFilter={handleClearFilter}
      />

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {/* Compact mobile navigation header */}
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-[var(--border)] bg-[var(--side)] px-3 md:hidden">
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(true)}
            aria-label="Open sidebar"
            className="inline-flex size-8 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--card)] hover:text-[var(--text)]"
          >
            <Menu size={18} />
          </button>
          <div className="flex items-center gap-2">
            <HatIcon size={22} />
            <span className="font-['Instrument_Serif',Georgia,serif] text-xl leading-none">
              Erneste
            </span>
          </div>
          <div className="w-8" />
        </div>

        {showAgents ? (
          <AgentsDirectoryView
            agents={agents}
            routers={routers}
            onStartAgentSession={(profile) => {
              clearSecondaryViews();
              setActiveView('chat');
              selectAgent(profile.id);
              createSession(profile);
            }}
            onNewAgent={() => setModal('agent')}
            onEditAgent={(profile) => {
              selectAgent(profile.id);
              setModal('edit-agent');
            }}
            onTogglePinAgent={(profile) => {
              void ernesteApi.agents
                .update(profile.id, { pinned: !profile.pinned })
                .then(() => refresh())
                .catch((error) => setNotice(String(error)));
            }}
            onDeleteAgent={(profile) =>
              setConfirmDelete({ kind: 'agent', id: profile.id, name: profile.name })
            }
            onStartRouterSession={(rt) => {
              clearSecondaryViews();
              setActiveView('chat');
              createSession(undefined, false);
              setDraftSession((d) => (d ? { ...d, routerId: rt.id } : d));
            }}
            onNewRouter={() => setRouterModal({})}
            onEditRouter={(rt) => setRouterModal({ router: rt })}
            onDeleteRouter={(rt) =>
              setConfirmDelete({ kind: 'router', id: rt.id, name: rt.name })
            }
          />
        ) : showNotifications ? (
          <main className="main overflow-y-auto">
            <NotificationsView
              notifications={notifications}
              unreadCount={unreadNotifications}
              browserNotificationsEnabled={browserNotificationsEnabled}
              onToggleBrowserNotifications={() => {
                const next = !browserNotificationsEnabled;
                if (
                  next &&
                  typeof window !== 'undefined' &&
                  'Notification' in window &&
                  window.Notification.permission === 'default'
                ) {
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
                clearSecondaryViews();
                setActiveView('chat');
                setActiveBotId(id);
              }}
            />
          </main>
        ) : showScheduledTasks ? (
          <main className="main overflow-y-auto">
            <ScheduledTasksView bots={bots} agents={agents} />
          </main>
        ) : activeBotId && bots.some((b) => b.id === activeBotId) ? (
          <main className="main overflow-hidden">
            <BotWorkspace
              bot={bots.find((b) => b.id === activeBotId)!}
              projects={projects}
              onEditBot={() => setBotModal({ bot: bots.find((b) => b.id === activeBotId) })}
              onRefreshBots={() => void refresh()}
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
                clearSecondaryViews();
                setActiveView('chat');
                selectSession(id);
              }}
              onNewSessionInProject={(projectId) => {
                clearSecondaryViews();
                setActiveView('chat');
                createSession(undefined, false, projectId);
              }}
              onOpenProjectFiles={(projectId) => {
                clearSecondaryViews();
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
        ) : activeView === 'library' ? (
          <main className="flex-1 overflow-hidden">
            <LibraryView
              projects={projects}
              sessions={sessions}
              initialProjectFilter={libraryFilter}
              onError={setNotice}
            />
          </main>
        ) : (
          <ChatWorkspace
            key={sessionId || `draft-${draftSession?.agentProfileId ?? ''}`}
            agent={agent}
            agents={agents}
            projects={projects}
            onSelectAgent={(profile) => createSession(profile)}
            session={session}
            routers={routers}
            routingState={routingStates[sessionId]}
            messages={messages}
            approvals={currentDetail?.approvals ?? []}
            sandboxes={sandboxes}
            busy={Boolean(turn)}
            onChange={(changes) => void changeSession(changes)}
            onSend={send}
            onRefresh={() => void loadSession()}
            onError={setNotice}
            onRenameSession={(id, title) => {
              void ernesteApi.sessions
                .update(id, { title })
                .then(() => {
                  void refresh();
                  if (selectedSession.current === id) void loadSession();
                })
                .catch((error) => setNotice(String(error)));
            }}
            onForkSession={(id) => {
              void ernesteApi.sessions
                .fork(id)
                .then(({ session: forked }) => {
                  selectSession(forked.id);
                  void refresh();
                })
                .catch((error) => setNotice(String(error)));
            }}
            onDeleteSession={deleteSession}
            onForkMessage={(messageId) => {
              if (!sessionId) return;
              void ernesteApi.sessions
                .fork(sessionId, messageId)
                .then(({ session: forked }) => {
                  selectSession(forked.id);
                  void refresh();
                })
                .catch((error) => setNotice(String(error)));
            }}
          />
        )}
      </div>

      {(notice || offline) && (
        <div
          className="globalnotice"
          role={offline ? 'alert' : 'status'}
          aria-live={offline ? 'assertive' : 'polite'}
        >
          <AlertCircle
            size={15}
            className={`shrink-0 ${offline ? 'text-amber-400' : 'text-[var(--accent)]'}`}
          />
          <span className="min-w-0 flex-1 break-words text-[12.5px] leading-snug">
            {notice || 'Workspace disconnected. Reconnecting…'}
          </span>
          {offline && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => {
                void refresh();
                void loadSession();
              }}
            >
              <RefreshCw size={12} />
              Retry
            </Button>
          )}
          {notice && (
            <button
              type="button"
              aria-label="Dismiss notice"
              onClick={() => setNotice('')}
              className="rounded-md p-1 text-[var(--muted)] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
            >
              <X size={14} />
            </button>
          )}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        title={
          confirmDelete?.kind === 'router'
            ? `Delete router "${confirmDelete.name}"?`
            : `Delete agent "${confirmDelete?.name}"?`
        }
        description={
          confirmDelete?.kind === 'router'
            ? 'This permanently removes this router and its presets.'
            : 'This permanently deletes the agent profile. Existing sessions remain viewable.'
        }
        confirmLabel={confirmDelete?.kind === 'router' ? 'Delete router' : 'Delete agent'}
        destructive
        busy={deletingTarget}
        onCancel={() => setConfirmDelete(null)}
        onConfirm={() => void executeConfirmedDelete()}
      />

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
          onClose={closeModal}
          onRefresh={() => void refresh()}
          onError={setNotice}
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
          onAgent={(id) => {
            const profile = agents.find((item) => item.id === id);
            clearSecondaryViews();
            setActiveView('chat');
            selectAgent(id);
            if (profile) createSession(profile);
          }}
          onSession={(id) => {
            clearSecondaryViews();
            setActiveView('chat');
            selectSession(id);
          }}
          onNewSession={() => {
            clearSecondaryViews();
            setActiveView('chat');
            createSession();
          }}
          onSettings={() => setModal('settings')}
          onLibrary={() => {
            clearSecondaryViews();
            setLibraryFilter('all');
            setActiveView('library');
          }}
          onScheduledTasks={() => {
            clearSecondaryViews();
            setActiveView('chat');
            setShowScheduledTasks(true);
          }}
          onNotifications={() => {
            clearSecondaryViews();
            setActiveView('chat');
            setShowNotifications(true);
          }}
        />
      )}
      {projectsModalOpen && (
        <ProjectsModal
          open={projectsModalOpen}
          projects={projects}
          onClose={() => setProjectsModalOpen(false)}
          onSelectProject={(id) => {
            clearSecondaryViews();
            setActiveProjectId(id);
            setActiveView('project');
          }}
          onProjectCreated={(created) => {
            setProjects((prev) => [created, ...prev]);
            clearSecondaryViews();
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
          projects={projects}
          onClose={() => setBotModal(null)}
          onSaved={(saved) => {
            setBotModal(null);
            clearSecondaryViews();
            setActiveView('chat');
            setActiveBotId(saved.id);
            void refresh();
          }}
        />
      )}
    </div>
  );
}
