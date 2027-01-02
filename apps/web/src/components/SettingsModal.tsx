import { VoiceSettings } from './VoiceSettings';
import { BrowserProfilesSettings } from './BrowserProfilesSettings';
import { InternalGenerationJobEditor } from './InternalGenerationJobEditor';

const DEFAULT_SUMMARY_PROMPT =
  'Summarize the latest exchange in one very brief plain-text sentence (no markdown, no bullet points, no quotes, under 100 characters) suitable for a compact session card.';

const DEFAULT_FOLLOWUPS_PROMPT =
  'Given the latest user and assistant exchange, suggest 0 to 3 concise, concrete follow-up prompts the user might send next (under 80 characters each, written from the user perspective). Return ONLY valid JSON in the form {"suggestions": ["..."]}. If nothing concrete is needed, return {"suggestions": []}.';
import { TestPipelinesSettings } from './TestPipelinesSettings';
import { SkillsSettings } from './SkillsSettings';
import { StatisticsSettings } from './StatisticsSettings';
import { SandboxProxyProfileSection } from './SandboxProxyProfileSection';
import { Mic, Radio, FlaskConical, Sparkles, BarChart3, DollarSign, PanelLeft } from 'lucide-react';
import { useEffect, useState } from 'react';
import { UserRound, Palette, MessageSquare, Route, Cpu, Boxes, Wrench, Cable, Ellipsis, Plus, MoreHorizontal, GripVertical, Star, Eye, EyeOff, Braces, Check, X } from 'lucide-react';
import { isModelFavorite, isModelHidden, sortModelsForHarness, useModelPrefs } from '../lib/model-prefs';
import {
  ernesteApi,
  rpc,
  type Agent,
  type AntigravityQuotaResponse,
  type ApprovedPluginArtifactItem,
  type DirectApiProvider,
  type InternalGenerationConfig,
  type ModelPricingEntry,
  type PluginRegistryItem,
  type ProviderWarmupConfig,
  type RouterConfig,
  type Sandbox,
  type TrustedPublisherKeyItem,
} from '../lib/api';
import {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogContent,
  DialogTitle,
  DialogClose,
} from './ui/dialog';
import { Tabs, TabsList, TabsTrigger, TabsContent } from './ui/tabs';
import { Switch } from './ui/switch';
import { Button } from './ui/button';
import { AllowInsecureCertsCheckbox } from './ui/allow-insecure-certs-checkbox';
import { Input } from './ui/input';
import { Badge } from './ui/badge';
import { Popover, PopoverTrigger, PopoverContent, PopoverPortal } from './ui/popover';
import {
  getShowSidebarCreateButtons,
  setShowSidebarCreateButtons,
} from './sidebar-helpers';
import { accountChangedEvent } from './Sidebar';
import { ConnectHarnessModal } from './ConnectHarnessModal';
import { HarnessProviderLogins } from './HarnessProviderLogins';
import { OpenWebUiImportModal } from './OpenWebUiImportModal';
import { UpdateModal, type UpdateVersionState } from './UpdateModal';
import { RouterModal } from './RouterModal';
import { PluginInstallDialog } from './PluginInstallDialog';
import { applyTheme, builtInThemes, parseTheme, saveThemes, selectTheme, selectedTheme, storedThemes } from '../lib/themes';

type Item = {
  id: string;
  name?: string;
  label?: string;
  url?: string;
  enabled?: boolean;
  active?: boolean;
  configJson?: string;
  endpoint?: string;
  proxyRef?: string | null;
  allowInsecureCerts?: boolean;
  kind?: string;
  hasToken?: boolean;
  status?: string;
  version?: string | null;
  trustState?: string | null;
  supportsConnectionTest?: boolean;
  exposedToolsJson?: string;
  tokenType?: string;
  scope?: string;
  tokenPrefix?: string;
  agentProfileId?: string;
  createdAt?: string;
  toolName?: string;
  decision?: string;
  oauthStatus?: string;
  authMode?: 'none' | 'bearer' | 'headers' | 'oauth';
  hasAuthSecret?: boolean;
  headerNames?: string[];
};
const date = (value?: string) =>
  value ? new Date(value).toLocaleString() : '—';
const tools = (json?: string): string[] => {
  try {
    const parsed = JSON.parse(json || '[]');
    return Array.isArray(parsed)
      ? parsed.map((t) => (typeof t === 'string' ? t : t.name)).filter(Boolean)
      : [];
  } catch {
    return [];
  }
};

export const SETTINGS_TABS = [
  'Account',
  'Appearance',
  'Sessions',
  'Dispatch',
  'Direct API',
  'Harnesses',
  'Tools',
  'Skills',
  'Statistics',
  'Developer',
  'More',
] as const;

export function settingsTabToSlug(tab: string): string {
  return tab.toLowerCase().replace(/\s+/g, '-');
}

export function resolveSettingsTab(raw?: string | null): string {
  if (!raw) return 'Account';
  const normalized = decodeURIComponent(raw).trim().toLowerCase().replace(/[\s_]+/g, '-');
  const found = SETTINGS_TABS.find(
    (t) => settingsTabToSlug(t) === normalized || t.toLowerCase() === normalized,
  );
  return found ?? 'Account';
}

export function SettingsModal({
  agents,
  sandboxes,
  initialTab,
  onTabChange,
  onClose,
  onRefresh,
  onError,
  onReopenOnboarding,
}: {
  agents: Agent[];
  sandboxes: Sandbox[];
  initialTab?: string;
  onTabChange?: (tab: string) => void;
  onClose: () => void;
  onRefresh: () => void;
  onError: (s: string) => void;
  onReopenOnboarding?: () => void;
}) {
  const [defaultAgentId, setDefaultAgentId] = useState(
    () => localStorage.getItem('erneste:default-agent') || '',
  );
  const [defaultGuardianReview, setDefaultGuardianReview] = useState(
    () => localStorage.getItem('erneste:default-guardian-review') !== '0',
  );
  const [showSidebarCreateButtons, setShowSidebarCreateButtonsState] = useState(
    () => getShowSidebarCreateButtons(),
  );
  const [titleGenPrimary, setTitleGenPrimary] = useState('harness-default');
  const [titleGenFallback, setTitleGenFallback] = useState('');
  const [summaryGenConfig, setSummaryGenConfig] = useState<InternalGenerationConfig>({
    enabled: false,
    engineType: 'direct-openai',
    systemPrompt: DEFAULT_SUMMARY_PROMPT,
    timeoutMs: 8000,
  });
  const [followUpGenConfig, setFollowUpGenConfig] = useState<InternalGenerationConfig>({
    enabled: false,
    engineType: 'direct-openai',
    systemPrompt: DEFAULT_FOLLOWUPS_PROMPT,
    timeoutMs: 8000,
  });
  const [directProviders, setDirectProviders] = useState<DirectApiProvider[]>([]);
  const [sessionsTab, setSessionsTab] = useState<'defaults' | 'voice' | 'browser'>('defaults');
  const [dispatchTab, setDispatchTab] = useState<'routers' | 'pipelines'>('routers');
  const [toolsTab, setToolsTab] = useState<'server' | 'remote'>('server');
  const [pluginTestResults, setPluginTestResults] = useState<
    Record<string, { loading?: boolean; ok?: boolean; message?: string; latencyMs?: number }>
  >({});
  const [routersList, setRoutersList] = useState<RouterConfig[]>([]);
  const [routerModal, setRouterModal] = useState<null | { router?: RouterConfig }>(null);
  const [directModal, setDirectModal] = useState<null | { kind: 'openai' | 'jev'; provider?: DirectApiProvider }>(null);
  const [directName, setDirectName] = useState('');
  const [directBaseUrl, setDirectBaseUrl] = useState('');
  const [directModelId, setDirectModelId] = useState('');
  const [directApiKey, setDirectApiKey] = useState('');
  const [directInsecureTls, setDirectInsecureTls] = useState(false);
  const [directWarmupDriver, setDirectWarmupDriver] = useState<ProviderWarmupConfig['driver']>('none');
  const [directWarmupLoadPath, setDirectWarmupLoadPath] = useState('');
  const [directAutoWarmDirectModel, setDirectAutoWarmDirectModel] = useState(false);
  const [defaultHarness, setDefaultHarness] = useState(
    () => localStorage.getItem('erneste:default-harness') || '',
  );
  const [defaultModel, setDefaultModel] = useState(
    () => localStorage.getItem('erneste:default-model') || '',
  );
  const [activeTab, setActiveTab] = useState(() => resolveSettingsTab(initialTab));
  const [selectedHarness, setSelectedHarness] = useState<string | null>(null);
  const [addingHarness, setAddingHarness] = useState(false);
  const [importingOwui, setImportingOwui] = useState(false);
  const [versionInfo, setVersionInfo] = useState<UpdateVersionState | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);

  useEffect(() => {
    let active = true;
    ernesteApi.system
      .version()
      .then((info) => {
        if (active) setVersionInfo(info);
      })
      .catch(() => {
        // ignore
      });
    return () => {
      active = false;
    };
  }, []);
  const [editingSearch, setEditingSearch] = useState<Item | null>(null);
  const [editSearchEndpoint, setEditSearchEndpoint] = useState('');
  const [editSearchToken, setEditSearchToken] = useState('');
  const [editSearchProxyRef, setEditSearchProxyRef] = useState('');
  const [editSearchAllowInsecureCerts, setEditSearchAllowInsecureCerts] = useState(false);
  const [editingPlugin, setEditingPlugin] = useState<Item | null>(null);
  const [editPluginConfig, setEditPluginConfig] = useState('{}');
  const [editPluginProxyRef, setEditPluginProxyRef] = useState('');
  const [addingMcp, setAddingMcp] = useState(false);
  const [serverProxyRef, setServerProxyRef] = useState('');
  const [serverAllowInsecureCerts, setServerAllowInsecureCerts] = useState(false);
  const [serverAuthMode, setServerAuthMode] = useState<'none' | 'bearer' | 'headers' | 'oauth'>('none');
  const [serverBearerToken, setServerBearerToken] = useState('');
  const [serverHeaders, setServerHeaders] = useState<Array<{ key: string; value: string }>>([]);
  const [editingMcp, setEditingMcp] = useState<Item | null>(null);
  const [editMcpName, setEditMcpName] = useState('');
  const [editMcpUrl, setEditMcpUrl] = useState('');
  const [editMcpProxyRef, setEditMcpProxyRef] = useState('');
  const [editMcpAllowInsecureCerts, setEditMcpAllowInsecureCerts] = useState(false);
  const [editMcpAuthMode, setEditMcpAuthMode] = useState<'none' | 'bearer' | 'headers' | 'oauth'>('none');
  const [editMcpBearerToken, setEditMcpBearerToken] = useState('');
  const [editMcpHeaders, setEditMcpHeaders] = useState<Array<{ key: string; value: string }>>([]);
  const [addingSearch, setAddingSearch] = useState(false);
  const [searchProxyRef, setSearchProxyRef] = useState('');
  const [searchProxyRefs, setSearchProxyRefs] = useState<Record<string, string>>({});
  const [pluginProxyRefs, setPluginProxyRefs] = useState<Record<string, string>>({});
  const [newPluginProxyRef, setNewPluginProxyRef] = useState('');
  const [proxies, setProxies] = useState<
    Array<{ id: string; name: string; url: string; enabled: boolean; hasAuth: boolean }>
  >([]);
  const [proxyGroups, setProxyGroups] = useState<
    Array<{ id: string; name: string; strategy: 'failover' | 'round-robin'; proxyIds: string[]; enabled: boolean }>
  >([]);
  const [proxyTestStatus, setProxyTestStatus] = useState<Record<string, { ok: boolean; label: string }>>({});
  const [proxyModal, setProxyModal] = useState<null | { mode: 'add' | 'edit'; id?: string }>(null);
  const [proxyName, setProxyName] = useState('');
  const [proxyUrl, setProxyUrl] = useState('');
  const [proxyUser, setProxyUser] = useState('');
  const [proxyPass, setProxyPass] = useState('');
  const [groupModal, setGroupModal] = useState<null | { mode: 'add' | 'edit'; id?: string }>(null);
  const [groupName, setGroupName] = useState('');
  const [groupStrategy, setGroupStrategy] = useState<'failover' | 'round-robin'>('failover');
  const [groupProxyIds, setGroupProxyIds] = useState<string[]>([]);
  const [searchName, setSearchName] = useState('');
  const [searchKind, setSearchKind] = useState('searxng');
  const [searchEndpoint, setSearchEndpoint] = useState('');
  const [searchToken, setSearchToken] = useState('');
  const [searchAllowInsecureCerts, setSearchAllowInsecureCerts] = useState(false);
  const [searchTokens, setSearchTokens] = useState<Record<string, string>>({});
  const [connectorRevision, setConnectorRevision] = useState(0);
  const [theme, setTheme] = useState(
    () => localStorage.getItem('theme') || 'Dark',
  );
  const [themes, setThemes] = useState(storedThemes);
  const [themeId, setThemeId] = useState(selectedTheme);
  const [themeError, setThemeError] = useState('');
  const [addingTheme, setAddingTheme] = useState(false);
  const [themeJson, setThemeJson] = useState('');
  const [signed, setSigned] = useState('');
  const [accountName, setAccountName] = useState('');
  const [savedAccountName, setSavedAccountName] = useState('');
  const [accountImage, setAccountImage] = useState<string | null>(null);
  const [tokens, setTokens] = useState<Item[]>([]),
    [mcps, setMcps] = useState<Item[]>([]),
    [plugins, setPlugins] = useState<Item[]>([]),
    [providers, setProviders] = useState<Item[]>([]),
    [connectors, setConnectors] = useState<Item[]>([]),
    [logs, setLogs] = useState<Item[]>([]);
  const [label, setLabel] = useState('External Agent'),
    [agentId, setAgentId] = useState(agents[0]?.id || ''),
    [secret, setSecret] = useState('');
  const [serverName, setServerName] = useState(''),
    [url, setUrl] = useState(''),
    [connectorName, setConnectorName] = useState('Personal Machine'),
    [pairingToken, setPairingToken] = useState('');
  const [configs, setConfigs] = useState<Record<string, string>>({}),
    [endpoints, setEndpoints] = useState<Record<string, string>>({}),
    [loginOutput, setLoginOutput] = useState<Record<string, string>>({});
  const [interactiveLogin, setInteractiveLogin] = useState<Record<string, { active: boolean; output: string; url?: string }>>({});
  const [loginCodeInput, setLoginCodeInput] = useState('');
  const [agyPollMinutes, setAgyPollMinutes] = useState<number>(5);
  const { prefs: modelPrefs, toggleFavorite: toggleModelFav, toggleHidden: toggleModelHidden, setOrder: setHarnessModelOrder } = useModelPrefs();
  const [draggedModelId, setDraggedModelId] = useState<string | null>(null);
  const [modelTierModal, setModelTierModal] = useState<{
    harness: string;
    harnessName: string;
    defaultTier: 'compact' | 'standard' | 'full';
    modelId: string;
    modelName: string;
  } | null>(null);
  const [modelTierDraft, setModelTierDraft] = useState<'compact' | 'standard' | 'full' | null>(null);
  const [modelPricingList, setModelPricingList] = useState<ModelPricingEntry[]>([]);
  const [modelPricingModal, setModelPricingModal] = useState<{
    harness: string;
    harnessName: string;
    modelId: string;
    modelName: string;
  } | null>(null);
  const [modelPricingDraft, setModelPricingDraft] = useState<{
    in: string;
    out: string;
    cacheRead: string;
    cacheWrite: string;
  }>({ in: '', out: '', cacheRead: '', cacheWrite: '' });
  const [statsFocusModel, setStatsFocusModel] = useState<{ harness: string; modelId: string } | null>(null);
  const [sandboxActionState, setSandboxActionState] = useState<Record<string, 'starting' | 'failed'>>({});
  const [creatingToken, setCreatingToken] = useState(false);
  const [tokenType, setTokenType] = useState<'api' | 'mcp'>('api');
  const [tokenScope, setTokenScope] = useState<'full' | 'test'>('full');
  const [refreshingUsage, setRefreshingUsage] = useState(false);
  const [refreshingModels, setRefreshingModels] = useState(false);
  const [agyQuota, setAgyQuota] = useState<AntigravityQuotaResponse | null>(null);
  const [agyQuotaLoading, setAgyQuotaLoading] = useState(false);
  const [agyQuotaError, setAgyQuotaError] = useState<string | null>(null);
  const [logsOpen, setLogsOpen] = useState<Record<string, boolean>>({});
  const [logsTail, setLogsTail] = useState<number>(100);
  const [sandboxLogs, setSandboxLogs] = useState<Record<string, string>>({});
  const [loadingLogs, setLoadingLogs] = useState(false);

  async function fetchSandboxLogs(harnessId: string, tail: number) {
    setLoadingLogs(true);
    try {
      const res = await ernesteApi.sandboxes.logs(harnessId, tail);
      setSandboxLogs((cur) => ({ ...cur, [harnessId]: res.logs }));
    } catch (err) {
      setSandboxLogs((cur) => ({ ...cur, [harnessId]: String(err) }));
    } finally {
      setLoadingLogs(false);
    }
  }

  useEffect(() => {
    if (!open) return;
    ernesteApi.sandboxes
      .getAntigravityUsageSettings()
      .then((res) => setAgyPollMinutes(res.pollIntervalMinutes))
      .catch(() => {});
  }, [open]);

  useEffect(() => {
    if (!open || selectedHarness !== 'antigravity' || agyPollMinutes <= 0) return;
    const timer = setInterval(() => {
      void onRefresh();
    }, agyPollMinutes * 60 * 1000);
    return () => clearInterval(timer);
  }, [open, selectedHarness, agyPollMinutes, onRefresh]);
  async function fetchAntigravityQuota(connectionId: string, refresh = false) {
    setAgyQuotaLoading(true);
    setAgyQuotaError(null);
    try {
      const res = await ernesteApi.harnesses.antigravityQuota({ connectionId, refresh });
      setAgyQuota(res);
    } catch (err) {
      setAgyQuotaError(err instanceof Error ? err.message : String(err));
    } finally {
      setAgyQuotaLoading(false);
    }
  }

  useEffect(() => {
    if (activeTab !== 'Harnesses' || !selectedHarness) return;
    const sb = sandboxes.find((item) => item.harness === selectedHarness);
    const kind = sb?.kind ?? sb?.harness;
    if (kind !== 'antigravity') return;
    const controller = new AbortController();
    setAgyQuotaLoading(true);
    setAgyQuotaError(null);
    void ernesteApi.harnesses
      .antigravityQuota({ connectionId: selectedHarness, signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) setAgyQuota(res);
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setAgyQuotaError(err instanceof Error ? err.message : String(err));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setAgyQuotaLoading(false);
      });
    return () => controller.abort();
  }, [activeTab, selectedHarness, sandboxes]);
  const [registries, setRegistries] = useState<PluginRegistryItem[]>([]);
  const [trustedKeys, setTrustedKeys] = useState<TrustedPublisherKeyItem[]>([]);
  const [approvedArtifacts, setApprovedArtifacts] = useState<ApprovedPluginArtifactItem[]>([]);
  const [registriesTrustOpen, setRegistriesTrustOpen] = useState(false);
  const [addingTrustedKey, setAddingTrustedKey] = useState(false);
  const [keyPublisherName, setKeyPublisherName] = useState('');
  const [keyIdInput, setKeyIdInput] = useState('');
  const [keyPublicPem, setKeyPublicPem] = useState('');
  const [availablePlugins, setAvailablePlugins] = useState<
    Array<{
      id: string;
      name?: string;
      description?: string;
      config?: string[];
      secrets?: string[];
      configFields?: Array<{ name: string; required?: boolean; default?: string; description?: string }>;
      secretFields?: Array<{ name: string; required?: boolean; default?: string; description?: string }>;
    }>
  >([]);
  const [installPluginOpen, setInstallPluginOpen] = useState(false);
  const [pluginConfigTab, setPluginConfigTab] = useState<'fields' | 'json'>('fields');
  const [addingRegistry, setAddingRegistry] = useState(false);
  const [regName, setRegName] = useState('');
  const [regSource, setRegSource] = useState('');
  const [regAllowInsecureCerts, setRegAllowInsecureCerts] = useState(false);
  const [openWebUiJson, setOpenWebUiJson] = useState('');
  const [importSummary, setImportSummary] = useState('');
  useEffect(() => {
    localStorage.setItem('theme', theme);
    applyTheme(theme, themeId, themes);
    const customThemes = themes.filter((t) => !t.builtIn);
    void ernesteApi.theme
      .save({ scheme: theme, themeId, customThemes })
      .catch(() => {});
  }, [theme, themeId, themes]);
  async function load() {
    try {
      const session = await ernesteApi.auth.session();
      if (!session?.user) {
        onClose();
        window.location.reload();
        return;
      }
      const [t, m, p, w, l, r, tk, aa, px, dapi, rts, tg, ig, mp] = await Promise.all([
        ernesteApi.bearerTokens.list(),
        ernesteApi.remoteMcps.list(),
        ernesteApi.plugins.list(),
        ernesteApi.webSearch.list(),
        ernesteApi.auditLogs(),
        ernesteApi.pluginRegistries
          .list()
          .catch(() => ernesteApi.registries.list()),
        ernesteApi.pluginTrust.listKeys().catch(() => ({ keys: [] as TrustedPublisherKeyItem[] })),
        ernesteApi.pluginTrust
          .listApprovals()
          .catch(() => ({ approvals: [] as ApprovedPluginArtifactItem[] })),
        ernesteApi.proxies.list(),
        ernesteApi.directApi.list(),
        ernesteApi.routers.list(),
        ernesteApi.titleGeneration.get(),
        ernesteApi.internalGeneration.get().catch(() => null),
        ernesteApi.modelPricing.list().catch(() => ({ pricing: [] as ModelPricingEntry[] })),
      ]);
      setSigned(session?.user?.email || '');
      setAccountName(session.user.name);
      setSavedAccountName(session.user.name);
      setAccountImage(session.user.image ?? null);
      setTokens(t.tokens);
      setMcps(m.remoteMcps);
      setPlugins(p.plugins);
      setAvailablePlugins(p.available ?? []);
      setProviders(w.providers);
      setLogs(l.logs);
      setRegistries(r.registries);
      setTrustedKeys(tk.keys);
      setApprovedArtifacts(aa.approvals);
      setProxies(px.proxies);
      setProxyGroups(
        px.groups.map((g) => ({
          ...g,
          strategy: g.strategy === 'round-robin' ? 'round-robin' : 'failover',
        })),
      );
      setDirectProviders(dapi.providers as DirectApiProvider[]);
      setRoutersList(rts.routers as RouterConfig[]);
      setTitleGenPrimary(tg.primary || 'harness-default');
      setTitleGenFallback(tg.fallback || '');
      setModelPricingList(mp.pricing);
      if (ig?.summary) setSummaryGenConfig(ig.summary);
      if (ig?.followUps) setFollowUpGenConfig(ig.followUps);
    } catch (e) {
      onError(String(e));
    }
  }
  useEffect(() => {
    void load();
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === 'erneste-oauth-connected') void load();
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);
  useEffect(() => {
    if (activeTab !== 'Connectors') return;

    const controller = new AbortController();
    let pending = false;
    let refreshRequested = false;

    async function refreshConnectors() {
      if (pending) {
        refreshRequested = true;
        return;
      }

      pending = true;
      try {
        const result = await ernesteApi.connectors.list(controller.signal);
        if (!controller.signal.aborted) setConnectors(result.connectors);
      } catch (error) {
        if (!controller.signal.aborted) onError(String(error));
      } finally {
        pending = false;
        if (refreshRequested && !controller.signal.aborted) {
          refreshRequested = false;
          void refreshConnectors();
        }
      }
    }

    const source =
      typeof EventSource === 'undefined' ||
      (typeof window !== 'undefined' &&
        (new URLSearchParams(window.location.search).get('demo') === '1' ||
          window.localStorage.getItem('erneste:demo') === '1'))
        ? undefined
        : new EventSource(rpc.api.events.$path(), { withCredentials: true });
    source?.addEventListener('connector:updated', refreshConnectors);
    // Current servers do not emit connector updates.
    const interval = window.setInterval(refreshConnectors, 5_000);
    void refreshConnectors();

    return () => {
      source?.close();
      window.clearInterval(interval);
      controller.abort();
    };
  }, [activeTab, connectorRevision, onError]);

  async function run(fn: () => Promise<unknown>) {
    try {
      await fn();
      await load();
      onRefresh();
    } catch (e) {
      onError(String(e));
    }
  }
  function runAccountAction(fn: () => Promise<unknown>) {
    return run(async () => {
      await fn();
      window.dispatchEvent(new Event(accountChangedEvent));
    });
  }

  function runConnectorAction(fn: () => Promise<unknown>) {
    return run(async () => {
      await fn();
      setConnectorRevision((revision) => revision + 1);
    });
  }

  const copy = (value: string) => {
    void navigator.clipboard.writeText(value).catch((e) => onError(String(e)));
  };
  const toggle = (
    labelText: string,
    checked: boolean,
    change: (value: boolean) => void,
  ) => (
    <Switch
      aria-label={labelText}
      checked={checked}
      onCheckedChange={change}
    />
  );
  const localVitePreview =
    window.location.hostname === 'localhost' && window.location.port === '5173';
  const connectorUrl = new URL(
    '/api/connector/ws',
    localVitePreview ? 'http://localhost:3001' : window.location.origin,
  );
  connectorUrl.protocol = connectorUrl.protocol === 'https:' ? 'wss:' : 'ws:';
  const command = `erneste-connector --url ${connectorUrl.href} --token ${pairingToken}`;
  const renderPluginConfigEditor = (
    pluginIdOrName: string,
    configJson: string,
    onChange: (nextJson: string) => void,
  ) => {
    const manifest = availablePlugins.find(
      (ap) => ap.id === pluginIdOrName || ap.name === pluginIdOrName,
    );
    let parsed: Record<string, unknown> = {};
    let parseError = false;
    try {
      const obj = JSON.parse(configJson || '{}');
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        parsed = obj as Record<string, unknown>;
      } else {
        parseError = true;
      }
    } catch {
      parseError = true;
    }

    type FieldDef = { name: string; required: boolean; secret: boolean; description?: string; defaultVal?: string };
    const fieldsByName = new Map<string, FieldDef>();
    for (const k of manifest?.config ?? []) {
      fieldsByName.set(k, { name: k, required: true, secret: false });
    }
    for (const f of manifest?.configFields ?? []) {
      fieldsByName.set(f.name, {
        name: f.name,
        required: f.required !== false,
        secret: false,
        description: f.description,
        defaultVal: f.default,
      });
    }
    for (const k of manifest?.secrets ?? []) {
      fieldsByName.set(k, { name: k, required: true, secret: true });
    }
    for (const f of manifest?.secretFields ?? []) {
      fieldsByName.set(f.name, {
        name: f.name,
        required: f.required !== false,
        secret: true,
        description: f.description,
        defaultVal: f.default,
      });
    }
    for (const k of Object.keys(parsed)) {
      if (!fieldsByName.has(k)) {
        fieldsByName.set(k, { name: k, required: false, secret: /key|token|secret|pass/i.test(k) });
      }
    }
    const fields = [...fieldsByName.values()];

    const updateField = (key: string, val: string) => {
      const next = { ...parsed };
      if (val === '' && !fieldsByName.get(key)?.required) {
        delete next[key];
      } else {
        next[key] = val;
      }
      onChange(JSON.stringify(next, null, 2));
    };

    return (
      <Tabs
        value={pluginConfigTab}
        onValueChange={(v) => setPluginConfigTab(v === 'json' ? 'json' : 'fields')}
        className="space-y-2"
      >
        <TabsList className="inline-flex rounded-md border border-[var(--border)] bg-[var(--bg)] p-0.5">
          <TabsTrigger
            value="fields"
            className="m-0! rounded border-0! px-2.5! py-1! text-xs data-[state=active]:bg-[var(--card)] data-[state=active]:text-[var(--text)]"
          >
            Properties
          </TabsTrigger>
          <TabsTrigger
            value="json"
            className="m-0! rounded border-0! px-2.5! py-1! text-xs data-[state=active]:bg-[var(--card)] data-[state=active]:text-[var(--text)]"
          >
            JSON
          </TabsTrigger>
        </TabsList>
        <TabsContent value="fields" className="space-y-2">
          {parseError ? (
            <p className="text-xs text-amber-300">
              Current config is not valid JSON — fix it in the JSON tab to edit individual properties.
            </p>
          ) : fields.length === 0 ? (
            <p className="text-xs text-[var(--muted-foreground)]">
              No manifest properties declared for this plugin. Switch to the JSON tab to add custom keys.
            </p>
          ) : (
            fields.map((field) => (
              <label key={field.name} className="m-0! block text-xs">
                <span className="flex items-center gap-1">
                  <span>{field.name}</span>
                  {field.required && <span className="text-[#ed9871]">*</span>}
                  {field.secret && (
                    <span className="text-[10px] text-[var(--muted-foreground)]">(secret)</span>
                  )}
                </span>
                <Input
                  type={field.secret ? 'password' : 'text'}
                  autoComplete="off"
                  placeholder={field.description || field.defaultVal || `Enter ${field.name}`}
                  value={parsed[field.name] !== undefined ? String(parsed[field.name]) : ''}
                  onChange={(e) => updateField(field.name, e.target.value)}
                />
              </label>
            ))
          )}
        </TabsContent>
        <TabsContent value="json">
          <label className="m-0! block text-xs">
            Config JSON
            <textarea
              rows={4}
              className="mt-1.5 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] p-2 font-mono text-xs text-[var(--text)]"
              placeholder="{}"
              value={configJson}
              onChange={(e) => onChange(e.target.value)}
            />
          </label>
        </TabsContent>
      </Tabs>
    );
  };

  const toHeaderRecord = (rows: Array<{ key: string; value: string }>): Record<string, string> => {
    const result: Record<string, string> = {};
    for (const row of rows) {
      const k = row.key.trim();
      const v = row.value.trim();
      if (k && v) result[k] = v;
    }
    return result;
  };

  const renderMcpAuthFields = (
    authMode: 'none' | 'bearer' | 'headers' | 'oauth',
    setAuthMode: (next: 'none' | 'bearer' | 'headers' | 'oauth') => void,
    bearerToken: string,
    setBearerToken: (next: string) => void,
    headers: Array<{ key: string; value: string }>,
    setHeaders: (next: Array<{ key: string; value: string }>) => void,
    isEdit: boolean,
    hasSecret?: boolean,
  ) => (
    <>
      <label>
        Authentication
        <select
          aria-label="MCP authentication mode"
          value={authMode}
          onChange={(e) => setAuthMode(e.target.value as 'none' | 'bearer' | 'headers' | 'oauth')}
        >
          <option value="none">None</option>
          <option value="bearer">Bearer Token</option>
          <option value="headers">Custom Headers</option>
          <option value="oauth">OAuth 2.0</option>
        </select>
      </label>
      {authMode === 'bearer' && (
        <label>
          Bearer Token
          <Input
            type="password"
            value={bearerToken}
            onChange={(e) => setBearerToken(e.target.value)}
            placeholder={isEdit && hasSecret ? 'Leave blank to keep existing token' : 'sk-...'}
          />
        </label>
      )}
      {authMode === 'headers' && (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span>Custom Headers</span>
            <button
              type="button"
              className="underline"
              onClick={() => setHeaders([...headers, { key: '', value: '' }])}
            >
              Add header
            </button>
          </div>
          {headers.length === 0 && (
            <p className="text-xs text-[var(--muted-foreground)]">
              {isEdit && hasSecret ? 'Existing headers preserved unless replaced.' : 'No headers configured.'}
            </p>
          )}
          {headers.map((row, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <Input
                placeholder="Header name (e.g. X-API-Key)"
                value={row.key}
                onChange={(e) => {
                  const next = [...headers];
                  next[idx] = { ...row, key: e.target.value };
                  setHeaders(next);
                }}
              />
              <Input
                type="password"
                placeholder="Value"
                value={row.value}
                onChange={(e) => {
                  const next = [...headers];
                  next[idx] = { ...row, value: e.target.value };
                  setHeaders(next);
                }}
              />
              <Button
                type="button"
                variant="secondary"
                onClick={() => setHeaders(headers.filter((_, i) => i !== idx))}
              >
                ×
              </Button>
            </div>
          ))}
        </div>
      )}
      {authMode === 'oauth' && (
        <p className="text-xs text-[var(--muted-foreground)]">
          Save the server, then choose <strong>Connect OAuth</strong> from its actions menu.
        </p>
      )}
    </>
  );

  const renderProxySelect = (value: string, onChange: (next: string) => void, ariaLabel = 'Use proxy') => (
    <select aria-label={ariaLabel} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">None (Direct)</option>
      {proxies.length > 0 && (
        <optgroup label="Proxies">
          {proxies.map((px) => (
            <option key={px.id} value={`proxy:${px.id}`}>
              {px.name} ({px.url})
            </option>
          ))}
        </optgroup>
      )}
      {proxyGroups.length > 0 && (
        <optgroup label="Proxy Groups">
          {proxyGroups.map((grp) => (
            <option key={grp.id} value={`group:${grp.id}`}>
              {grp.name} ({grp.strategy})
            </option>
          ))}
        </optgroup>
      )}
    </select>
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPortal>
        <DialogOverlay className="overlay" />
        <DialogContent
          className="modal settingsmodal"
          aria-describedby={undefined}
          style={{
            position: 'fixed',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            zIndex: 51,
            maxHeight: '90vh',
            overflow: 'hidden',
          }}
        >
          <style>{`.settingsnav [role=tab][data-state=active] { background:var(--card); }`}</style>
          <Tabs
            value={activeTab}
            onValueChange={(next) => {
              setActiveTab(next);
              onTabChange?.(next);
            }}
            style={{ display: 'flex', width: '100%', minWidth: 0, height: '100%' }}
          >
            <div className="settingsnav">
              <DialogTitle>Settings</DialogTitle>
              <TabsList aria-label="Settings sections">
                {([
                  ['Account', UserRound], ['Appearance', Palette], ['Sessions', MessageSquare],
                  ['Dispatch', Route], ['Direct API', Cpu],
                  ['Harnesses', Boxes], ['Tools', Wrench], ['Skills', Sparkles], ['Statistics', BarChart3], ['Developer', FlaskConical], ['More', Ellipsis],
                ] as const).map(([label, Icon]) => (
                  <TabsTrigger key={label} value={label} className="settings-tab">
                    <Icon size={16} aria-hidden="true" />{label}
                  </TabsTrigger>
                ))}
              </TabsList>
              <DialogClose className="settingsclose" aria-label="Close settings">
                Close
              </DialogClose>
            </div>
            <div
              className="settingscontent scrollmodal"
              style={{ minWidth: 0, height: '100%', overflowY: 'auto' }}
            >
              <TabsContent value="Account" className="space-y-2">
                <h3>Profile</h3>
                <div className="account-profile">
                  <span className="account-avatar overflow-hidden" aria-hidden="true">
                    {accountImage ? (
                      <img src={accountImage} alt="" className="size-full object-cover" />
                    ) : (
                      (accountName.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('') || '?').toUpperCase()
                    )}
                  </span>
                  <div><strong>{savedAccountName}</strong><small>{signed}</small></div>
                </div>
                <input
                  id="account-avatar-upload"
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = '';
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = () => {
                      const img = new Image();
                      img.onload = () => {
                        const max = 192;
                        const scale = Math.min(1, max / Math.max(img.width, img.height));
                        const canvas = document.createElement('canvas');
                        canvas.width = Math.max(1, Math.round(img.width * scale));
                        canvas.height = Math.max(1, Math.round(img.height * scale));
                        const ctx = canvas.getContext('2d');
                        ctx?.drawImage(img, 0, 0, canvas.width, canvas.height);
                        const dataUrl = canvas.toDataURL('image/webp', 0.85);
                        void runAccountAction(() => ernesteApi.auth.updateUser({ image: dataUrl }));
                      };
                      if (typeof reader.result === 'string') img.src = reader.result;
                    };
                    reader.readAsDataURL(file);
                  }}
                />
                <div className="account-action-rows">
                  <button type="button" onClick={() => document.getElementById('account-avatar-upload')?.click()}>
                    <span>Upload avatar</span><span aria-hidden="true">›</span>
                  </button>
                  {accountImage && (
                    <button type="button" onClick={() => void runAccountAction(() => ernesteApi.auth.updateUser({ image: null }))}>
                      <span>Remove avatar</span><span aria-hidden="true">›</span>
                    </button>
                  )}
                  <button type="button" onClick={() => {
                    const name = window.prompt('Enter a new display name', savedAccountName)?.trim();
                    if (name && name !== savedAccountName) void runAccountAction(() => ernesteApi.auth.updateUser(name));
                  }}><span>Edit name</span><span aria-hidden="true">›</span></button>
                  <button type="button" onClick={() => void runAccountAction(async () => {
                    await ernesteApi.auth.signOut();
                    onClose();
                    window.location.reload();
                  })}><span>Sign out</span><span aria-hidden="true">›</span></button>
                  <button type="button" className="account-delete" onClick={() => {
                    if (!window.confirm('Delete your account? You will need to create a new account to sign in.')) return;
                    void runAccountAction(async () => {
                      await ernesteApi.auth.deleteUser();
                      onClose();
                      window.location.reload();
                    });
                  }}><span>Delete account</span><span aria-hidden="true">›</span></button>
                </div>
                <div className="mt-6 mb-2 flex items-center justify-between gap-2">
                  <h3 className="!m-0">External Tokens</h3>
                  <button
                    type="button"
                    aria-label="Create external token"
                    title="Create external token"
                    onClick={() => setCreatingToken(true)}
                    className="!m-0 inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--card)] !p-0 text-[var(--muted-foreground)] transition-colors hover:text-[var(--text)]"
                  >
                    <Plus size={15} />
                  </button>
                </div>
                {tokens.length === 0 && (
                  <p className="py-4 text-center text-xs text-[var(--muted-foreground)]">
                    No tokens created. Create one to get started.
                  </p>
                )}
                {tokens.map((t) => {
                  const isApi = t.tokenType === 'api';
                  return (
                    <div className="settingrow" key={t.id}>
                      <span>
                        <span className="inline-flex items-center gap-2">
                          <span>{t.label}</span>
                          <Badge className="shrink-0 px-1.5 py-0 text-[10px]">
                            {isApi ? 'API Token' : 'MCP Gateway'}
                          </Badge>
                          {isApi && (
                            <Badge className="shrink-0 px-1.5 py-0 text-[10px]">
                              {t.scope === 'test' ? 'scope: test' : 'scope: full'}
                            </Badge>
                          )}
                          <code>{t.tokenPrefix}</code>
                        </span>
                        <br />
                        <small>
                          {isApi
                            ? 'User API access'
                            : agents.find((a) => a.id === t.agentProfileId)?.name ||
                              t.agentProfileId}{' '}
                          · {date(t.createdAt)}
                        </small>
                      </span>
                      <Button
                        variant="secondary"
                        onClick={() =>
                          void run(() => ernesteApi.bearerTokens.delete(t.id))
                        }
                      >
                        Revoke
                      </Button>
                    </div>
                  );
                })}
                <Dialog open={creatingToken} onOpenChange={setCreatingToken}>
                  <DialogPortal>
                    <DialogOverlay className="overlay nested-overlay" />
                    <DialogContent className="modal nested-dialog space-y-3" aria-describedby={undefined}>
                      <DialogTitle>Create external token</DialogTitle>
                      <label className="block space-y-1">
                        <span>Token type</span>
                        <select
                          aria-label="Token type"
                          value={tokenType}
                          onChange={(e) => setTokenType(e.target.value as 'api' | 'mcp')}
                        >
                          <option value="api">API Token (User)</option>
                          <option value="mcp">MCP Gateway Bearer Token</option>
                        </select>
                      </label>
                      <label className="block space-y-1">
                        <span>Label</span>
                        <Input
                          aria-label="Token label"
                          placeholder={tokenType === 'api' ? 'e.g. CLI integration' : 'e.g. External MCP client'}
                          value={label}
                          onChange={(e) => setLabel(e.target.value)}
                        />
                      </label>
                      {tokenType === 'api' && (
                        <label className="block space-y-1">
                          <span>Scope</span>
                          <select
                            aria-label="Token scope"
                            value={tokenScope}
                            onChange={(e) => setTokenScope(e.target.value as 'full' | 'test')}
                          >
                            <option value="full">Full API access</option>
                            <option value="test">Test Pipelines only (test)</option>
                          </select>
                        </label>
                      )}
                      {tokenType === 'mcp' && (
                        <label className="block space-y-1">
                          <span>Agent Profile</span>
                          <select
                            aria-label="Agent profile"
                            value={agentId}
                            onChange={(e) => setAgentId(e.target.value)}
                          >
                            <option value="">Select an Agent Profile</option>
                            {agents.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.name}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      <div className="flex items-center justify-end gap-2 pt-2">
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => setCreatingToken(false)}
                        >
                          Cancel
                        </Button>
                        <Button
                          type="button"
                          disabled={!label.trim() || (tokenType === 'mcp' && !agentId)}
                          onClick={() =>
                            void run(async () => {
                              const r = await ernesteApi.bearerTokens.create({
                                tokenType,
                                ...(tokenType === 'api' ? { scope: tokenScope } : {}),
                                ...(tokenType === 'mcp' ? { agentProfileId: agentId } : {}),
                                label: label.trim(),
                              });
                              setSecret(r.secret);
                              setLabel('');
                              setCreatingToken(false);
                            })
                          }
                        >
                          Create token
                        </Button>
                      </div>
                    </DialogContent>
                  </DialogPortal>
                </Dialog>
                {secret && (
                  <div>
                    <p>Copy this token now; it will not be shown again.</p>
                    <pre>{secret}</pre>
                    <Button onClick={() => copy(secret)}>Copy</Button>
                    <Button variant="secondary" onClick={() => setSecret('')}>
                      Dismiss
                    </Button>
                  </div>
                )}
              </TabsContent>
              <TabsContent value="Skills">
                <SkillsSettings onError={onError} />
              </TabsContent>
              <TabsContent value="Sessions" className="space-y-4">
                <div className="border-b border-[var(--border)]">
                  <div className="flex w-full items-center justify-center gap-1" role="tablist" aria-label="Sessions sections">
                    {(['defaults', 'voice', 'browser'] as const).map((tabKey) => {
                      const active = sessionsTab === tabKey;
                      return (
                        <button
                          key={tabKey}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setSessionsTab(tabKey)}
                          className="cursor-pointer rounded-b-none rounded-t-md px-4 py-2 text-xs font-medium transition-colors"
                          style={{
                            background: active ? 'var(--card)' : 'transparent',
                            color: active ? 'var(--text)' : 'var(--muted)',
                            borderTop: `1px solid ${active ? 'var(--border)' : 'transparent'}`,
                            borderLeft: `1px solid ${active ? 'var(--border)' : 'transparent'}`,
                            borderRight: `1px solid ${active ? 'var(--border)' : 'transparent'}`,
                            borderBottom: `2px solid ${active ? 'var(--accent)' : 'transparent'}`,
                            marginBottom: -1,
                          }}
                        >
                          {tabKey === 'defaults' ? 'Defaults' : tabKey === 'voice' ? 'Voice' : 'Browser Profiles'}
                        </button>
                      );
                    })}
                  </div>
                </div>
                {sessionsTab === 'voice' ? (
                  <VoiceSettings mode="providers" />
                ) : sessionsTab === 'browser' ? (
                  <BrowserProfilesSettings />
                ) : (
                  <div className="space-y-4">
                <div>
                  <h3>Sessions</h3>
                  <p className="text-sm text-[var(--muted-foreground)]">
                    Choose the default agent, harness, and model used when starting a new session.
                  </p>
                </div>
                <div className="settingrow">
                  <span>
                    Guardian Review (Codex Auto-Review)
                    <br />
                    <small className="text-[var(--muted-foreground)]">
                      Global default for Codex automatic safety checks before MCP tool calls.
                    </small>
                  </span>
                  {toggle('Default Guardian Review', defaultGuardianReview, (enabled) => {
                    setDefaultGuardianReview(enabled);
                    localStorage.setItem('erneste:default-guardian-review', enabled ? '1' : '0');
                  })}
                </div>
                <div className="space-y-2 pt-2">
                  <label htmlFor="title-gen-primary" className="block text-sm font-medium">
                    Title Generation model
                  </label>
                  <select
                    id="title-gen-primary"
                    value={titleGenPrimary}
                    onChange={(e) => {
                      const next = e.target.value;
                      setTitleGenPrimary(next);
                      void run(() =>
                        ernesteApi.titleGeneration.update({
                          primary: next,
                          fallback: titleGenFallback,
                        }),
                      );
                    }}
                  >
                    <option value="harness-default">Harness Default</option>
                    {directProviders
                      .filter((dp) => dp.kind === 'openai' && dp.enabled)
                      .flatMap((dp) =>
                        dp.models.map((m) => (
                          <option key={`${dp.id}:${m}`} value={`direct:${dp.id}:${m}`}>
                            {dp.name} · {m}
                          </option>
                        )),
                      )}
                  </select>
                </div>
                <div className="space-y-2">
                  <label htmlFor="title-gen-fallback" className="block text-sm font-medium">
                    Title Generation Fallback model
                  </label>
                  <select
                    id="title-gen-fallback"
                    value={titleGenFallback}
                    onChange={(e) => {
                      const next = e.target.value;
                      setTitleGenFallback(next);
                      void run(() =>
                        ernesteApi.titleGeneration.update({
                          primary: titleGenPrimary,
                          fallback: next,
                        }),
                      );
                    }}
                  >
                    <option value="">None (truncate first prompt)</option>
                    {directProviders
                      .filter((dp) => dp.kind === 'openai' && dp.enabled)
                      .flatMap((dp) =>
                        dp.models.map((m) => (
                          <option key={`${dp.id}:${m}`} value={`direct:${dp.id}:${m}`}>
                            {dp.name} · {m}
                          </option>
                        )),
                      )}
                  </select>
                </div>
                <div className="space-y-4 border-t border-[var(--border)] pt-4">
                  <div>
                    <h4 className="text-sm font-medium">Internal Generation Runs</h4>
                    <p className="text-xs text-[var(--muted)]">
                      Auxiliary LLM passes using Direct API or a tool-free ACP harness. Failures fall back gracefully.
                    </p>
                  </div>
                  <div className="rounded-lg border border-[var(--border)] bg-[var(--card)]/40 p-3">
                    <InternalGenerationJobEditor
                      title="Session Grid Summary"
                      description="Summarize each completed message into one brief plain-text sentence for the Recent Sessions grid."
                      value={summaryGenConfig}
                      defaultPrompt={DEFAULT_SUMMARY_PROMPT}
                      directProviders={directProviders.filter((dp) => dp.kind === 'openai')}
                      harnesses={sandboxes.map((s) => ({ id: s.harness, label: s.name || s.harness }))}
                      onChange={(next) => {
                        setSummaryGenConfig(next);
                        void run(() => ernesteApi.internalGeneration.update({ summary: next }));
                      }}
                    />
                  </div>
                  <div className="rounded-lg border border-[var(--border)] bg-[var(--card)]/40 p-3">
                    <InternalGenerationJobEditor
                      title="Follow-Up Suggestions"
                      description="Generate 0–3 clickable follow-up prompts below the latest assistant reply to pre-fill the composer."
                      value={followUpGenConfig}
                      defaultPrompt={DEFAULT_FOLLOWUPS_PROMPT}
                      directProviders={directProviders.filter((dp) => dp.kind === 'openai')}
                      harnesses={sandboxes.map((s) => ({ id: s.harness, label: s.name || s.harness }))}
                      onChange={(next) => {
                        setFollowUpGenConfig(next);
                        void run(() => ernesteApi.internalGeneration.update({ followUps: next }));
                      }}
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <label htmlFor="default-session-agent" className="block text-sm font-medium">
                    Default agent
                  </label>
                  <select
                    id="default-session-agent"
                    value={defaultAgentId}
                    onChange={(e) => {
                      const next = e.target.value;
                      setDefaultAgentId(next);
                      if (next) localStorage.setItem('erneste:default-agent', next);
                      else localStorage.removeItem('erneste:default-agent');
                    }}
                  >
                    <option value="">Use active agent</option>
                    {agents.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-2">
                  <label htmlFor="default-session-harness" className="block text-sm font-medium">
                    Default harness
                  </label>
                  <select
                    id="default-session-harness"
                    value={defaultHarness}
                    onChange={(e) => {
                      const next = e.target.value;
                      setDefaultHarness(next);
                      setDefaultModel('');
                      if (next) localStorage.setItem('erneste:default-harness', next);
                      else localStorage.removeItem('erneste:default-harness');
                      localStorage.removeItem('erneste:default-model');
                    }}
                  >
                    <option value="">Use agent default</option>
                    {sandboxes
                      .filter((s) => s.added)
                      .map((s) => (
                        <option key={s.harness} value={s.harness}>
                          {{ codex: 'Codex', claude: 'Claude Code', pi: 'Pi', opencode: 'OpenCode', antigravity: 'Antigravity', fx: 'fx' }[s.harness] ?? s.harness}
                        </option>
                      ))}
                  </select>
                </div>
                <div className="space-y-2">
                  <label htmlFor="default-session-model" className="block text-sm font-medium">
                    Default model
                  </label>
                  <select
                    id="default-session-model"
                    value={defaultModel}
                    onChange={(e) => {
                      const next = e.target.value;
                      setDefaultModel(next);
                      if (next) localStorage.setItem('erneste:default-model', next);
                      else localStorage.removeItem('erneste:default-model');
                    }}
                  >
                    <option value="">Use agent default</option>
                    {(() => {
                      const targetHarness =
                        defaultHarness ||
                        agents.find((a) => a.id === defaultAgentId)?.defaultHarness ||
                        sandboxes.find((s) => s.added)?.harness;
                      const models = sandboxes.find((s) => s.harness === targetHarness)?.models ?? [];
                      return models.map((model) => {
                        const id = typeof model === 'string' ? model : model.id;
                        const name = typeof model === 'string' ? model : (model.name || model.id);
                        return (
                          <option key={id} value={id}>
                            {name}
                          </option>
                        );
                      });
                    })()}
                  </select>
                </div>
                  </div>
                )}
              </TabsContent>
              <TabsContent value="Dispatch" className="space-y-4">
                <div className="border-b border-[var(--border)]">
                  <div className="flex w-full items-center justify-center gap-1" role="tablist" aria-label="Dispatch sections">
                    {(['routers', 'pipelines'] as const).map((tabKey) => {
                      const active = dispatchTab === tabKey;
                      return (
                        <button
                          key={tabKey}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setDispatchTab(tabKey)}
                          className="cursor-pointer rounded-b-none rounded-t-md px-4 py-2 text-xs font-medium transition-colors"
                          style={{
                            background: active ? 'var(--card)' : 'transparent',
                            color: active ? 'var(--text)' : 'var(--muted)',
                            borderTop: `1px solid ${active ? 'var(--border)' : 'transparent'}`,
                            borderLeft: `1px solid ${active ? 'var(--border)' : 'transparent'}`,
                            borderRight: `1px solid ${active ? 'var(--border)' : 'transparent'}`,
                            borderBottom: `2px solid ${active ? 'var(--accent)' : 'transparent'}`,
                            marginBottom: -1,
                          }}
                        >
                          {tabKey === 'routers' ? 'Routers' : 'Pipelines'}
                        </button>
                      );
                    })}
                  </div>
                </div>
                {dispatchTab === 'pipelines' ? (
                  <VoiceSettings mode="pipelines" />
                ) : (
                  <div className="space-y-2">
                <div className="tools-section-heading">
                  <h3>Routers</h3>
                  <button
                    type="button"
                    aria-label="Add router"
                    onClick={() => setRouterModal({})}
                  >
                    <Plus size={18} />
                  </button>
                </div>
                {routersList.length === 0 ? (
                  <p className="text-xs text-[var(--muted-foreground)]">
                    No routers configured. Add a router to automatically direct prompts to the best agent.
                  </p>
                ) : (
                  <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3">
                    {routersList.map((rt) => (
                      <div
                        className="group col-span-full grid grid-cols-subgrid items-center border-b border-[var(--border)] py-2.5"
                        key={rt.id}
                      >
                        {toggle(
                          `Enable ${rt.name}`,
                          !!rt.enabled,
                          (enabled) =>
                            void run(() => ernesteApi.routers.update(rt.id, { enabled })),
                        )}
                        <span className="min-w-0">
                          <span className="flex items-center gap-2">
                            <span className="truncate font-medium">{rt.name}</span>
                            <Badge className="shrink-0 px-1.5 py-0 text-[10px]">
                              {rt.engineType === 'jev'
                                ? 'Decision Model'
                                : rt.engineType === 'direct-openai'
                                  ? `Direct · ${rt.model}`
                                  : `${rt.harness}${rt.model ? ` · ${rt.model}` : ''}`}
                            </Badge>
                          </span>
                          <small className="block truncate text-[var(--muted-foreground)]">
                            {rt.description || 'Routes requests to eligible agents'}
                          </small>
                        </span>
                        <Popover>
                          <PopoverTrigger asChild>
                            <button
                              type="button"
                              aria-label={`Actions for ${rt.name}`}
                              className="m-0! flex size-8 items-center justify-center rounded-md border-0! bg-transparent! p-0! text-[var(--muted-foreground)] opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100 data-[state=open]:opacity-100 hover:bg-white/5! hover:text-[var(--text)]!"
                            >
                              <MoreHorizontal size={16} />
                            </button>
                          </PopoverTrigger>
                          <PopoverPortal>
                            <PopoverContent
                              className="session-action-menu z-[200]"
                              side="bottom"
                              align="end"
                              sideOffset={4}
                            >
                              <button
                                type="button"
                                onClick={() => setRouterModal({ router: rt })}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void run(() =>
                                    ernesteApi.routers.update(rt.id, { enabled: !rt.enabled }),
                                  )
                                }
                              >
                                {rt.enabled ? 'Disable' : 'Enable'}
                              </button>
                              <button
                                type="button"
                                className="session-action-delete"
                                onClick={() =>
                                  void run(() => ernesteApi.routers.delete(rt.id))
                                }
                              >
                                Delete
                              </button>
                            </PopoverContent>
                          </PopoverPortal>
                        </Popover>
                      </div>
                    ))}
                  </div>
                )}
                  </div>
                )}
              </TabsContent>
              <TabsContent value="Direct API" className="space-y-4">
                <div>
                  <div className="tools-section-heading">
                    <h3>OpenAI-Compatible Endpoints</h3>
                    <button
                      type="button"
                      aria-label="Add OpenAI-compatible endpoint"
                      onClick={() => {
                        setDirectName('');
                        setDirectBaseUrl('');
                        setDirectModelId('');
                        setDirectApiKey('');
                        setDirectInsecureTls(false);
                        setDirectWarmupDriver('none');
                        setDirectWarmupLoadPath('');
                        setDirectAutoWarmDirectModel(false);
                        setDirectModal({ kind: 'openai' });
                      }}
                    >
                      <Plus size={18} />
                    </button>
                  </div>
                  {directProviders.filter((dp) => dp.kind === 'openai').length === 0 ? (
                    <p className="text-xs text-[var(--muted-foreground)]">
                      No OpenAI-compatible endpoints configured.
                    </p>
                  ) : (
                    <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3">
                      {directProviders
                        .filter((dp) => dp.kind === 'openai')
                        .map((dp) => (
                          <div
                            className="group col-span-full grid grid-cols-subgrid items-center border-b border-[var(--border)] py-2.5"
                            key={dp.id}
                          >
                            {toggle(
                              `Enable ${dp.name}`,
                              !!dp.enabled,
                              (enabled) =>
                                void run(() => ernesteApi.directApi.update(dp.id, { enabled })),
                            )}
                            <span className="min-w-0">
                              <span className="flex items-center gap-2">
                                <span className="truncate font-medium">{dp.name}</span>
                                <Badge className="shrink-0 px-1.5 py-0 text-[10px]">
                                  {dp.models.length} models
                                </Badge>
                              </span>
                              <small className="block truncate font-mono text-[var(--muted-foreground)]">
                                {dp.baseUrl}
                              </small>
                            </span>
                            <Popover>
                              <PopoverTrigger asChild>
                                <button
                                  type="button"
                                  aria-label={`Actions for ${dp.name}`}
                                  className="m-0! flex size-8 items-center justify-center rounded-md border-0! bg-transparent! p-0! text-[var(--muted-foreground)] opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100 data-[state=open]:opacity-100 hover:bg-white/5! hover:text-[var(--text)]!"
                                >
                                  <MoreHorizontal size={16} />
                                </button>
                              </PopoverTrigger>
                              <PopoverPortal>
                                <PopoverContent
                                  className="session-action-menu z-[200]"
                                  side="bottom"
                                  align="end"
                                  sideOffset={4}
                                >
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void run(() => ernesteApi.directApi.discover(dp.id))
                                    }
                                  >
                                    Discover models
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setDirectName(dp.name);
                                      setDirectBaseUrl(dp.baseUrl);
                                      setDirectModelId(dp.modelId ?? '');
                                      setDirectApiKey('');
                                      setDirectInsecureTls(dp.allowInsecureTls);
                                      const wc = (dp as DirectApiProvider & { warmupConfig?: ProviderWarmupConfig | null }).warmupConfig;
                                      setDirectWarmupDriver(wc?.enabled ? (wc.driver ?? 'none') : 'none');
                                      setDirectWarmupLoadPath(wc?.loadEndpointPath ?? '');
                                      setDirectAutoWarmDirectModel(Boolean(wc?.autoWarmDirectModel));
                                      setDirectModal({ kind: 'openai', provider: dp });
                                    }}
                                  >
                                    Edit
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void run(() =>
                                        ernesteApi.directApi.update(dp.id, { enabled: !dp.enabled }),
                                      )
                                    }
                                  >
                                    {dp.enabled ? 'Disable' : 'Enable'}
                                  </button>
                                  <button
                                    type="button"
                                    className="session-action-delete"
                                    onClick={() =>
                                      void run(() => ernesteApi.directApi.delete(dp.id))
                                    }
                                  >
                                    Delete
                                  </button>
                                </PopoverContent>
                              </PopoverPortal>
                            </Popover>
                          </div>
                        ))}
                    </div>
                  )}
                </div>

                <div>
                  <div className="tools-section-heading">
                    <h3>Decision Models (Jev-Compatible)</h3>
                    <button
                      type="button"
                      aria-label="Add Jev decision model"
                      onClick={() => {
                        setDirectName('');
                        setDirectBaseUrl('');
                        setDirectModelId('jev-latest');
                        setDirectApiKey('');
                        setDirectInsecureTls(false);
                        setDirectModal({ kind: 'jev' });
                      }}
                    >
                      <Plus size={18} />
                    </button>
                  </div>
                  {directProviders.filter((dp) => dp.kind === 'jev').length === 0 ? (
                    <p className="text-xs text-[var(--muted-foreground)]">
                      No Jev-compatible Decision Models configured.
                    </p>
                  ) : (
                    <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3">
                      {directProviders
                        .filter((dp) => dp.kind === 'jev')
                        .map((dp) => (
                          <div
                            className="group col-span-full grid grid-cols-subgrid items-center border-b border-[var(--border)] py-2.5"
                            key={dp.id}
                          >
                            {toggle(
                              `Enable ${dp.name}`,
                              !!dp.enabled,
                              (enabled) =>
                                void run(() => ernesteApi.directApi.update(dp.id, { enabled })),
                            )}
                            <span className="min-w-0">
                              <span className="flex items-center gap-2">
                                <span className="truncate font-medium">{dp.name}</span>
                                <Badge className="shrink-0 px-1.5 py-0 text-[10px]">
                                  {dp.modelId || 'jev-latest'}
                                </Badge>
                              </span>
                              <small className="block truncate font-mono text-[var(--muted-foreground)]">
                                {dp.baseUrl}
                              </small>
                            </span>
                            <Popover>
                              <PopoverTrigger asChild>
                                <button
                                  type="button"
                                  aria-label={`Actions for ${dp.name}`}
                                  className="m-0! flex size-8 items-center justify-center rounded-md border-0! bg-transparent! p-0! text-[var(--muted-foreground)] opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100 data-[state=open]:opacity-100 hover:bg-white/5! hover:text-[var(--text)]!"
                                >
                                  <MoreHorizontal size={16} />
                                </button>
                              </PopoverTrigger>
                              <PopoverPortal>
                                <PopoverContent
                                  className="session-action-menu z-[200]"
                                  side="bottom"
                                  align="end"
                                  sideOffset={4}
                                >
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setDirectName(dp.name);
                                      setDirectBaseUrl(dp.baseUrl);
                                      setDirectModelId(dp.modelId ?? 'jev-latest');
                                      setDirectApiKey('');
                                      setDirectInsecureTls(dp.allowInsecureTls);
                                      setDirectModal({ kind: 'jev', provider: dp });
                                    }}
                                  >
                                    Edit
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void run(() =>
                                        ernesteApi.directApi.update(dp.id, { enabled: !dp.enabled }),
                                      )
                                    }
                                  >
                                    {dp.enabled ? 'Disable' : 'Enable'}
                                  </button>
                                  <button
                                    type="button"
                                    className="session-action-delete"
                                    onClick={() =>
                                      void run(() => ernesteApi.directApi.delete(dp.id))
                                    }
                                  >
                                    Delete
                                  </button>
                                </PopoverContent>
                              </PopoverPortal>
                            </Popover>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              </TabsContent>
              <TabsContent value="Harnesses" className="harness-settings">
                <div className="harness-settings-heading">
                  <div><h3>Harnesses</h3><p>Manage your sandboxed harnesses</p></div>
                  <button type="button" className="harness-refresh" onClick={onRefresh}>Refresh</button>
                </div>
                <div className="harness-settings-panel">
                  {(() => {
                    const selectedSb = selectedHarness ? sandboxes.find((item) => item.harness === selectedHarness && item.added) : undefined;
                    const selectedKind = selectedSb?.kind ?? selectedHarness;
                    const hasSelected = Boolean(selectedSb);
                    const harnessDetailContent = hasSelected && selectedHarness && selectedSb ? (
                      <>
                        <div className="mb-4 flex items-center justify-between gap-2">
                          <h3 className="!m-0">{selectedSb.name || selectedHarness}</h3>
                          {selectedSb.isDefault === false && (
                            <Button
                              variant="secondary"
                              onClick={() =>
                                void run(async () => {
                                  await ernesteApi.sandboxes.deleteConnection(selectedHarness);
                                  setSelectedHarness(null);
                                })
                              }
                            >
                              Remove connection
                            </Button>
                          )}
                        </div>
                        <div className="harness-detail-section">
                          {(() => {
                            const sb = sandboxes.find((item) => item.harness === selectedHarness);
                            const actionState = sandboxActionState[selectedHarness];
                            const statusLabel =
                              actionState === 'starting'
                                ? 'Starting'
                                : actionState === 'failed'
                                  ? 'Failed'
                                  : sb?.status === 'running'
                                    ? 'Running'
                                    : 'Stopped';
                            const isLogsOpen = Boolean(logsOpen[selectedHarness]);
                            return (
                              <>
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <h4 className="!m-0">Sandbox {statusLabel}</h4>
                                  <div className="harness-actions">
                                    <Button
                                      variant="secondary"
                                      disabled={sb?.status === 'running' || actionState === 'starting'}
                                      onClick={() =>
                                        void run(async () => {
                                          setSandboxActionState((cur) => ({ ...cur, [selectedHarness]: 'starting' }));
                                          try {
                                            await ernesteApi.sandboxes.start(selectedHarness);
                                            setSandboxActionState((cur) => {
                                              const next = { ...cur };
                                              delete next[selectedHarness];
                                              return next;
                                            });
                                          } catch (err) {
                                            setSandboxActionState((cur) => ({ ...cur, [selectedHarness]: 'failed' }));
                                            throw err;
                                          }
                                        })
                                      }
                                    >
                                      Start
                                    </Button>
                                    <Button
                                      variant="secondary"
                                      disabled={sb?.status !== 'running'}
                                      onClick={() =>
                                        void run(async () => {
                                          await ernesteApi.sandboxes.stop(selectedHarness);
                                          setSandboxActionState((cur) => {
                                            const next = { ...cur };
                                            delete next[selectedHarness];
                                            return next;
                                          });
                                        })
                                      }
                                    >
                                      Stop
                                    </Button>
                                    <Button
                                      variant="secondary"
                                      onClick={() => {
                                        const nextOpen = !isLogsOpen;
                                        setLogsOpen((cur) => ({ ...cur, [selectedHarness]: nextOpen }));
                                        if (nextOpen) void fetchSandboxLogs(selectedHarness, logsTail);
                                      }}
                                    >
                                      Logs
                                    </Button>
                                  </div>
                                </div>
                                {isLogsOpen && (
                                  <div className="mt-3 space-y-2">
                                    <div className="flex items-center justify-between gap-2 text-xs">
                                      <select
                                        aria-label="Log lines"
                                        value={String(logsTail)}
                                        onChange={(e) => {
                                          const nextTail = Number(e.target.value);
                                          setLogsTail(nextTail);
                                          void fetchSandboxLogs(selectedHarness, nextTail);
                                        }}
                                        className="!m-0 h-auto w-auto rounded-md border border-[var(--border)] bg-[var(--card)] !px-2.5 !py-1 !pr-7 text-xs leading-normal text-[var(--text)]"
                                      >
                                        <option value="50">Last 50 lines</option>
                                        <option value="100">Last 100 lines</option>
                                        <option value="250">Last 250 lines</option>
                                        <option value="500">Last 500 lines</option>
                                      </select>
                                      <button
                                        type="button"
                                        disabled={loadingLogs}
                                        onClick={() => void fetchSandboxLogs(selectedHarness, logsTail)}
                                        className="!m-0 !border-0 !bg-transparent !p-0 text-[11px] text-[var(--muted-foreground)] hover:text-[var(--text)] disabled:opacity-50"
                                      >
                                        {loadingLogs ? 'Loading...' : 'Refresh'}
                                      </button>
                                    </div>
                                    <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-md border border-[var(--border)] bg-[var(--card)] p-2.5 text-[11px] text-[var(--muted-foreground)]">
                                      {sandboxLogs[selectedHarness] ?? (loadingLogs ? 'Loading logs...' : '(no logs yet)')}
                                    </pre>
                                  </div>
                                )}
                              </>
                            );
                          })()}
                        </div>
                    {selectedKind !== 'pi' && selectedKind !== 'opencode' && (
                    <div className="harness-detail-section">
                      {(() => {
                        const sb = sandboxes.find((item) => item.harness === selectedHarness);
                        const authed = Boolean(sb?.authenticated);
                        const limits = sb?.usageLimits;
                        const authLabel = authed
                          ? /api/i.test(sb?.authStatus ?? '')
                            ? 'Logged in (API)'
                            : /free models/i.test(sb?.authStatus ?? '') && !/^authenticated/i.test(sb?.authStatus ?? '')
                              ? 'Ready (Free models)'
                              : 'Logged in (OAuth)'
                          : sb?.status === 'running'
                            ? 'Not signed in'
                            : 'Sandbox stopped';
                        return (
                          <div className="space-y-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <h4 className="!m-0">Authentication</h4>
                              <span className="text-xs font-medium text-[var(--text)]">
                                {authLabel}
                              </span>
                            </div>
                            {selectedKind === 'antigravity' ? (
                              <div className="space-y-2 rounded-md border border-[var(--border)] bg-[var(--card)] p-2.5 text-xs">
                                <div className="flex items-start justify-between gap-2">
                                  <div>
                                    <div className="font-medium text-[var(--text)]">Account / Model Quota</div>
                                    <p className="mt-0.5 text-[11px] text-[var(--muted-foreground)]">
                                      Tracks plan allowance separately from per-run token usage.
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    disabled={agyQuotaLoading}
                                    onClick={() => void fetchAntigravityQuota(selectedHarness, true)}
                                    className="!m-0 shrink-0 !border-0 !bg-transparent !p-0 text-[11px] font-normal text-[var(--muted-foreground)] transition-colors hover:text-[var(--text)] disabled:opacity-50"
                                  >
                                    {agyQuotaLoading ? 'Refreshing...' : 'Refresh'}
                                  </button>
                                </div>
                                {agyQuotaError ? (
                                  <div className="text-[11px] text-[var(--muted-foreground)]">
                                    Unable to load quota: {agyQuotaError}
                                  </div>
                                ) : agyQuota ? (
                                  <div className={`space-y-1.5 transition-opacity ${agyQuotaLoading ? 'opacity-40' : ''}`}>
                                    {agyQuota.summary && (
                                      <div className="text-[11px] text-[var(--muted-foreground)]">
                                        {agyQuota.summary}
                                      </div>
                                    )}
                                    {agyQuota.windows.length > 0 ? (
                                      agyQuota.windows.map((w) => {
                                        let resetLabel = '';
                                        if (w.resetsAt) {
                                          const diffMs = new Date(w.resetsAt).getTime() - Date.now();
                                          if (Number.isFinite(diffMs) && diffMs > 0) {
                                            const totalMins = Math.round(diffMs / 60000);
                                            const days = Math.floor(totalMins / (60 * 24));
                                            const hours = Math.floor((totalMins % (60 * 24)) / 60);
                                            const mins = totalMins % 60;
                                            resetLabel =
                                              days > 0
                                                ? `resets in ${days}d${hours > 0 ? ` ${hours}h` : ''}`
                                                : hours > 0
                                                  ? `resets in ${hours}h${mins > 0 ? ` ${mins}m` : ''}`
                                                  : `resets in ${Math.max(1, mins)}m`;
                                          }
                                        }
                                        return (
                                          <div key={w.label} className="space-y-1">
                                            <div className="flex items-center justify-between gap-2 text-[var(--muted-foreground)]">
                                              <span className="min-w-0 truncate">
                                                {w.label}
                                                {resetLabel && (
                                                  <span className="ml-1.5 text-[11px] opacity-60">· {resetLabel}</span>
                                                )}
                                              </span>
                                              <span className="shrink-0">
                                                {w.remainingPercent}% left · {w.usedPercent}% used
                                              </span>
                                            </div>
                                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--border)]">
                                              <div
                                                className={`h-full rounded-full transition-colors ${agyQuotaLoading ? 'bg-[var(--muted-foreground)]' : 'bg-[var(--accent)]'}`}
                                                style={{ width: `${Math.min(100, Math.max(0, w.usedPercent))}%` }}
                                              />
                                            </div>
                                          </div>
                                        );
                                      })
                                    ) : (
                                      <div className="text-[11px] text-[var(--muted-foreground)]">
                                        {agyQuota.authenticated ? 'No quota windows reported.' : 'Sign in to view account quota.'}
                                      </div>
                                    )}
                                  </div>
                                ) : (
                                  <div className="text-[11px] text-[var(--muted-foreground)]">
                                    {agyQuotaLoading ? 'Loading account quota...' : 'No quota data yet.'}
                                  </div>
                                )}
                              </div>
                            ) : limits && (limits.summary || (limits.windows && limits.windows.length > 0)) && (
                              <div className="space-y-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] p-2.5 text-xs">
                                <div className="flex items-center justify-between gap-2">
                                  <div className="font-medium text-[var(--text)]">{limits.summary || 'Usage'}</div>
                                  <button
                                    type="button"
                                    disabled={refreshingUsage}
                                    onClick={() =>
                                      void run(async () => {
                                        setRefreshingUsage(true);
                                        try {
                                          await ernesteApi.sandboxes.refreshUsage(selectedHarness);
                                          await onRefresh();
                                        } finally {
                                          setRefreshingUsage(false);
                                        }
                                      })
                                    }
                                    className="!m-0 !border-0 !bg-transparent !p-0 text-[11px] font-normal text-[var(--muted-foreground)] transition-colors hover:text-[var(--text)] disabled:opacity-50"
                                  >
                                    {refreshingUsage ? 'Refreshing...' : 'Refresh'}
                                  </button>
                                </div>
                                <div className={`space-y-1.5 transition-opacity ${refreshingUsage ? 'opacity-40' : ''}`}>
                                  {limits.windows?.map((w) => {
                                    let resetLabel = '';
                                    if (w.resetsAt) {
                                      const diffMs = new Date(w.resetsAt).getTime() - Date.now();
                                      if (Number.isFinite(diffMs) && diffMs > 0) {
                                        const totalMins = Math.round(diffMs / 60000);
                                        const days = Math.floor(totalMins / (60 * 24));
                                        const hours = Math.floor((totalMins % (60 * 24)) / 60);
                                        const mins = totalMins % 60;
                                        resetLabel =
                                          days > 0
                                            ? `resets in ${days}d${hours > 0 ? ` ${hours}h` : ''}`
                                            : hours > 0
                                              ? `resets in ${hours}h${mins > 0 ? ` ${mins}m` : ''}`
                                              : `resets in ${Math.max(1, mins)}m`;
                                      }
                                    }
                                    return (
                                      <div key={w.label} className="space-y-1">
                                        <div className="flex items-center justify-between gap-2 text-[var(--muted-foreground)]">
                                          <span className="min-w-0 truncate">
                                            {w.label}
                                            {resetLabel && (
                                              <span className="ml-1.5 text-[11px] opacity-60">· {resetLabel}</span>
                                            )}
                                          </span>
                                          <span className="shrink-0">{w.usedPercent ?? 0}% used</span>
                                        </div>
                                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--border)]">
                                          <div
                                            className={`h-full rounded-full transition-colors ${refreshingUsage ? 'bg-[var(--muted-foreground)]' : 'bg-[var(--accent)]'}`}
                                            style={{ width: `${Math.min(100, Math.max(0, w.usedPercent ?? 0))}%` }}
                                          />
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                            {selectedKind === 'antigravity' && (
                              <div className="flex items-center justify-between gap-2 pt-1 text-xs">
                                <span className="text-[var(--muted-foreground)]">Usage polling rate</span>
                                <select
                                  value={String(selectedSb.usagePollMinutes ?? agyPollMinutes)}
                                  onChange={(e) => {
                                    const mins = Number(e.target.value);
                                    setAgyPollMinutes(mins);
                                    void run(async () => {
                                      await ernesteApi.sandboxes.updateConnection(selectedHarness, { usagePollMinutes: mins });
                                    });
                                  }}
                                  className="!m-0 h-auto w-auto rounded-md border border-[var(--border)] bg-[var(--card)] !px-2.5 !py-1.5 !pr-7 text-xs leading-normal text-[var(--text)]"
                                >
                                  <option value="1">Every 1 min</option>
                                  <option value="5">Every 5 min (Default)</option>
                                  <option value="15">Every 15 min</option>
                                  <option value="30">Every 30 min</option>
                                  <option value="60">Every 60 min</option>
                                  <option value="0">Manual only</option>
                                </select>
                              </div>
                            )}
                            {authed ? (
                              <div className="harness-actions">
                                <Button
                                  variant="secondary"
                                  onClick={() => void run(async () => {
                                    if (selectedKind === 'antigravity') {
                                      const result = await ernesteApi.sandboxes.startInteractiveLogin(selectedHarness);
                                      setInteractiveLogin((cur) => ({ ...cur, [selectedHarness]: { active: result.active, output: result.output, url: result.url } }));
                                      setLoginCodeInput('');
                                      setLoginOutput((cur) => ({ ...cur, [selectedHarness]: '' }));
                                    } else {
                                      const result = await ernesteApi.sandboxes.login(selectedHarness);
                                      setLoginOutput((current) => ({ ...current, [selectedHarness]: JSON.stringify(result, null, 2) }));
                                    }
                                  })}
                                >
                                  Re-authenticate
                                </Button>
                                <Button
                                  variant="secondary"
                                  onClick={() => void run(async () => {
                                    await ernesteApi.sandboxes.logout(selectedHarness);
                                    setLoginOutput((current) => ({ ...current, [selectedHarness]: '' }));
                                    setInteractiveLogin((cur) => { const next = { ...cur }; delete next[selectedHarness]; return next; });
                                  })}
                                >
                                  Remove login
                                </Button>
                              </div>
                            ) : (
                              <Button onClick={() => void run(async () => {
                                if (selectedKind === 'antigravity') {
                                  const result = await ernesteApi.sandboxes.startInteractiveLogin(selectedHarness);
                                  setInteractiveLogin((cur) => ({ ...cur, [selectedHarness]: { active: result.active, output: result.output, url: result.url } }));
                                  setLoginCodeInput('');
                                  setLoginOutput((cur) => ({ ...cur, [selectedHarness]: '' }));
                                } else {
                                  const result = await ernesteApi.sandboxes.login(selectedHarness);
                                  setLoginOutput((current) => ({ ...current, [selectedHarness]: JSON.stringify(result, null, 2) }));
                                }
                              })}>Login</Button>
                            )}
                          </div>
                        );
                      })()}
                      {interactiveLogin[selectedHarness]?.active && (
                        <div className="mt-3 space-y-2.5 rounded-md border border-[var(--border)] bg-[var(--card)] p-3 text-xs">
                          <div className="font-medium text-[var(--text)]">Complete sign-in</div>
                          {interactiveLogin[selectedHarness]?.url && (
                            <div>
                              <a
                                href={interactiveLogin[selectedHarness].url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1.5 rounded bg-[var(--accent)] px-2.5 py-1.5 font-medium text-white hover:opacity-90"
                              >
                                Open login link in browser
                              </a>
                            </div>
                          )}
                          <p className="text-[var(--muted-foreground)]">
                            Paste the authorization code or the full redirect URL below and submit:
                          </p>
                          <div className="flex gap-2">
                            <Input
                              value={loginCodeInput}
                              onChange={(e) => setLoginCodeInput(e.target.value)}
                              placeholder="Paste authorization code or redirect URL..."
                              className="flex-1"
                            />
                            <Button
                              disabled={!loginCodeInput.trim()}
                              onClick={() => void run(async () => {
                                const res = await ernesteApi.sandboxes.submitLoginInput(selectedHarness, loginCodeInput.trim());
                                setInteractiveLogin((cur) => ({ ...cur, [selectedHarness]: { active: res.active, output: res.output, url: res.url } }));
                                if (!res.active) {
                                  setLoginCodeInput('');
                                  setLoginOutput((cur) => ({ ...cur, [selectedHarness]: res.output }));
                                }
                              })}
                            >
                              Submit
                            </Button>
                            <Button
                              variant="secondary"
                              onClick={() => void run(async () => {
                                await ernesteApi.sandboxes.cancelInteractiveLogin(selectedHarness);
                                setInteractiveLogin((cur) => { const next = { ...cur }; delete next[selectedHarness]; return next; });
                                setLoginCodeInput('');
                              })}
                            >
                              Cancel
                            </Button>
                          </div>
                        </div>
                      )}
                      {loginOutput[selectedHarness] && <pre>{loginOutput[selectedHarness]}</pre>}
                    </div>
                    )}
                    {(selectedKind === 'fx' || selectedKind === 'pi' || selectedKind === 'opencode') && (
                      <HarnessProviderLogins harness={selectedKind} onError={onError} />
                    )}
                    <div className="harness-detail-section">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <h4 className="!m-0">Default Context Tier</h4>
                          <p className="!m-0 mt-0.5 text-xs text-[var(--muted-foreground)]">
                            Used when a model has no specific preference.
                          </p>
                        </div>
                        <div className="flex rounded-md border border-[var(--border)] bg-[var(--side)] p-0.5">
                          {(['compact', 'standard', 'full'] as const).map((tier) => {
                            const active = (selectedSb.defaultContextTier ?? 'standard') === tier;
                            return (
                              <button
                                key={tier}
                                type="button"
                                aria-pressed={active}
                                onClick={() =>
                                  void run(() =>
                                    ernesteApi.sandboxes.updateConnection(selectedHarness, {
                                      defaultContextTier: tier,
                                    }),
                                  )
                                }
                                className={`!m-0 !border-0 rounded px-2.5 py-1 text-[11px] capitalize transition-colors ${
                                  active
                                    ? '!bg-[#d9622b] font-medium !text-white'
                                    : '!bg-transparent !text-[var(--muted-foreground)] hover:!text-[var(--text)]'
                                }`}
                              >
                                {tier}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                    {(selectedKind === 'pi' || selectedKind === 'opencode' || selectedKind === 'fx') && selectedHarness && (
                      <SandboxProxyProfileSection
                        harness={selectedHarness}
                        onError={onError}
                        onChanged={() => void onRefresh()}
                      />
                    )}
                    <div className="harness-detail-section">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <h4 className="!m-0">Models</h4>
                        <button
                          type="button"
                          className="harness-refresh !m-0 text-xs disabled:opacity-50"
                          disabled={refreshingModels || sandboxes.find((item) => item.harness === selectedHarness)?.status !== 'running'}
                          onClick={() =>
                            void run(async () => {
                              if (!selectedHarness) return;
                              setRefreshingModels(true);
                              try {
                                await ernesteApi.sandboxes.refreshModels(selectedHarness);
                              } finally {
                                setRefreshingModels(false);
                              }
                            })
                          }
                        >
                          {refreshingModels ? 'Discovering...' : 'Rerun discovery'}
                        </button>
                      </div>
                      {(() => {
                        const rawModels = sandboxes.find((item) => item.harness === selectedHarness)?.models ?? [];
                        if (!rawModels.length) {
                          return <p className="text-xs text-[var(--muted-foreground)]">No models discovered yet. Start the sandbox and click Refresh.</p>;
                        }
                        const sortedModels = sortModelsForHarness(selectedHarness, rawModels, modelPrefs);
                        return (
                          <div className="mt-2 divide-y divide-[var(--border)] overflow-hidden rounded-md border border-[var(--border)] bg-[var(--card)]">
                            {sortedModels.map((model) => {
                              const fav = isModelFavorite(modelPrefs, selectedHarness, model.id);
                              const hidden = isModelHidden(modelPrefs, selectedHarness, model.id);
                              return (
                                <div
                                  key={model.id}
                                  draggable
                                  onDragStart={(e) => {
                                    setDraggedModelId(model.id);
                                    e.dataTransfer.effectAllowed = 'move';
                                  }}
                                  onDragOver={(e) => {
                                    e.preventDefault();
                                    e.dataTransfer.dropEffect = 'move';
                                  }}
                                  onDrop={(e) => {
                                    e.preventDefault();
                                    if (!draggedModelId || draggedModelId === model.id) return;
                                    const ids = sortedModels.map((m) => m.id);
                                    const fromIdx = ids.indexOf(draggedModelId);
                                    const toIdx = ids.indexOf(model.id);
                                    if (fromIdx === -1 || toIdx === -1) return;
                                    ids.splice(fromIdx, 1);
                                    ids.splice(toIdx, 0, draggedModelId);
                                    setHarnessModelOrder(selectedHarness, ids);
                                    setDraggedModelId(null);
                                  }}
                                  onDragEnd={() => setDraggedModelId(null)}
                                  className={
                                    'flex items-center gap-2.5 px-2.5 py-2 text-xs transition-colors hover:bg-[var(--side)] ' +
                                    (draggedModelId === model.id ? 'opacity-50' : '')
                                  }
                                >
                                  <GripVertical
                                    size={14}
                                    className="shrink-0 cursor-grab text-[var(--muted-foreground)] active:cursor-grabbing"
                                  />
                                  <div className={`min-w-0 flex-1 ${hidden ? 'opacity-45' : ''}`}>
                                    <div className={`truncate font-medium text-[var(--text)] ${hidden ? 'line-through' : ''}`}>{model.name}</div>
                                    {model.name !== model.id && (
                                      <div className="truncate text-[11px] text-[var(--muted-foreground)]">{model.id}</div>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    aria-label={`Set preferred context tier for ${model.name}`}
                                    title={`Context tier: ${selectedSb.modelContextTiers?.[model.id] ?? `${selectedSb.defaultContextTier ?? 'standard'} (harness default)`}`}
                                    onClick={() => {
                                      const existingPref = selectedSb.modelContextTiers?.[model.id] ?? null;
                                      setModelTierModal({
                                        harness: selectedHarness,
                                        harnessName: selectedSb.name || selectedHarness,
                                        defaultTier: selectedSb.defaultContextTier ?? 'standard',
                                        modelId: model.id,
                                        modelName: model.name || model.id,
                                      });
                                      setModelTierDraft(existingPref);
                                    }}
                                    className={
                                      '!m-0 !border-0 !bg-transparent !p-1 inline-flex shrink-0 cursor-pointer items-center justify-center transition-colors ' +
                                      (selectedSb.modelContextTiers?.[model.id]
                                        ? 'text-[var(--accent)]'
                                        : 'text-[var(--muted-foreground)] hover:text-[var(--text)]')
                                    }
                                  >
                                    <Braces size={14} />
                                  </button>
                                  {(() => {
                                    const existingPrice = modelPricingList.find(
                                      (p) => p.harness === selectedHarness && p.modelId === model.id,
                                    );
                                    return (
                                      <button
                                        type="button"
                                        aria-label={`Set pricing for ${model.name}`}
                                        title={
                                          existingPrice
                                            ? `Pricing: $${existingPrice.inputPerMillionUsd} in / $${existingPrice.outputPerMillionUsd} out per 1M`
                                            : 'Set model pricing ($/1M tokens)'
                                        }
                                        onClick={() => {
                                          setModelPricingModal({
                                            harness: selectedHarness,
                                            harnessName: selectedSb.name || selectedHarness,
                                            modelId: model.id,
                                            modelName: model.name || model.id,
                                          });
                                          setModelPricingDraft({
                                            in: existingPrice ? String(existingPrice.inputPerMillionUsd) : '',
                                            out: existingPrice ? String(existingPrice.outputPerMillionUsd) : '',
                                            cacheRead:
                                              existingPrice?.cacheReadPerMillionUsd != null
                                                ? String(existingPrice.cacheReadPerMillionUsd)
                                                : '',
                                            cacheWrite:
                                              existingPrice?.cacheWritePerMillionUsd != null
                                                ? String(existingPrice.cacheWritePerMillionUsd)
                                                : '',
                                          });
                                        }}
                                        className={
                                          '!m-0 !border-0 !bg-transparent !p-1 inline-flex shrink-0 cursor-pointer items-center justify-center transition-colors ' +
                                          (existingPrice
                                            ? 'text-[var(--accent)]'
                                            : 'text-[var(--muted-foreground)] hover:text-[var(--text)]')
                                        }
                                      >
                                        <DollarSign size={14} />
                                      </button>
                                    );
                                  })()}
                                  <button
                                    type="button"
                                    aria-label={hidden ? 'Show model in picker' : 'Hide model from picker'}
                                    title={hidden ? 'Show in model picker' : 'Hide from model picker'}
                                    onClick={() => toggleModelHidden(selectedHarness, model.id)}
                                    className={
                                      '!m-0 !border-0 !bg-transparent !p-1 inline-flex shrink-0 cursor-pointer items-center justify-center transition-colors ' +
                                      (hidden ? 'text-[var(--text)]' : 'text-[var(--muted-foreground)] hover:text-[var(--text)]')
                                    }
                                  >
                                    {hidden ? <Eye size={14} /> : <EyeOff size={14} />}
                                  </button>
                                  <button
                                    type="button"
                                    aria-label={fav ? 'Unfavorite model' : 'Favorite model'}
                                    title={fav ? 'Remove from favorites' : 'Add to favorites'}
                                    onClick={() => toggleModelFav(selectedHarness, model.id)}
                                    className={
                                      '!m-0 !border-0 !bg-transparent !p-1 inline-flex shrink-0 cursor-pointer items-center justify-center transition-colors ' +
                                      (fav ? 'text-[var(--accent)]' : 'text-[var(--muted-foreground)] hover:text-[var(--text)]')
                                    }
                                  >
                                    <Star size={14} fill={fav ? 'currentColor' : 'none'} />
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        );
                      })()}
                      {modelTierModal && (
                        <div className="fixed inset-0 z-[1300] flex items-center justify-center bg-black/60 p-4">
                          <div className="w-full max-w-md rounded-lg border border-[var(--border)] bg-[var(--card)] p-5 shadow-2xl space-y-4">
                            <div className="flex items-start justify-between gap-3">
                              <div>
                                <h3 className="!m-0 text-sm font-semibold text-[var(--text)]">
                                  Set preferred context tier
                                </h3>
                                <p className="!m-0 mt-0.5 text-xs text-[var(--muted-foreground)]">
                                  {modelTierModal.harnessName} ·{' '}
                                  <span className="font-mono">{modelTierModal.modelId}</span>
                                </p>
                              </div>
                              <button
                                type="button"
                                aria-label="Close"
                                onClick={() => setModelTierModal(null)}
                                className="!m-0 !border-0 !bg-transparent rounded p-1 text-[var(--muted-foreground)] hover:bg-white/5 hover:text-[var(--text)]"
                              >
                                <X size={15} />
                              </button>
                            </div>
                            <div className="space-y-1.5">
                              {(
                                [
                                  {
                                    value: null,
                                    label: `Use harness default (${modelTierModal.defaultTier})`,
                                    desc: `Inherits ${modelTierModal.harnessName}'s default context tier.`,
                                  },
                                  {
                                    value: 'compact' as const,
                                    label: 'Compact',
                                    desc: 'Core instructions, invoked skills, minimal tool names (on-demand search_tools).',
                                  },
                                  {
                                    value: 'standard' as const,
                                    label: 'Standard',
                                    desc: 'Core instructions, standard skills, and allowed tool definitions.',
                                  },
                                  {
                                    value: 'full' as const,
                                    label: 'Full',
                                    desc: 'All assigned skills, full tool definitions, and maximum handoff history.',
                                  },
                                ] as const
                              ).map((opt) => (
                                <button
                                  key={opt.value ?? 'inherit'}
                                  type="button"
                                  onClick={() => setModelTierDraft(opt.value)}
                                  className={`!m-0 flex w-full items-start gap-2.5 rounded-md border px-3 py-2.5 text-left transition-colors ${
                                    modelTierDraft === opt.value
                                      ? '!border-[#d9622b] !bg-[#d9622b]/10'
                                      : '!border-[var(--border)] !bg-[var(--bg)] hover:!border-[var(--muted-foreground)]'
                                  }`}
                                >
                                  <span
                                    className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border ${
                                      modelTierDraft === opt.value
                                        ? 'border-[#d9622b] bg-[#d9622b] text-white'
                                        : 'border-[var(--muted-foreground)]'
                                    }`}
                                  >
                                    {modelTierDraft === opt.value && <Check size={10} />}
                                  </span>
                                  <span>
                                    <span className="block text-xs font-medium text-[var(--text)]">
                                      {opt.label}
                                    </span>
                                    <span className="block text-[11px] text-[var(--muted-foreground)]">
                                      {opt.desc}
                                    </span>
                                  </span>
                                </button>
                              ))}
                            </div>
                            <div className="flex justify-end gap-2 pt-1">
                              <Button
                                type="button"
                                variant="secondary"
                                onClick={() => setModelTierModal(null)}
                              >
                                Cancel
                              </Button>
                              <Button
                                type="button"
                                onClick={() => {
                                  const target = modelTierModal;
                                  const tier = modelTierDraft;
                                  setModelTierModal(null);
                                  void run(() =>
                                    ernesteApi.sandboxes.setModelContextTier(target.harness, {
                                      modelId: target.modelId,
                                      contextTier: tier,
                                    }),
                                  );
                                }}
                              >
                                Save preference
                              </Button>
                            </div>
                          </div>
                        </div>
                      )}
                      {modelPricingModal && (
                        <div className="fixed inset-0 z-[1300] flex items-center justify-center bg-black/60 p-4">
                          <form
                            className="w-full max-w-md rounded-lg border border-[var(--border)] bg-[var(--card)] p-5 shadow-2xl space-y-4"
                            onSubmit={(e) => {
                              e.preventDefault();
                              const target = modelPricingModal;
                              const inputPerMillionUsd =
                                modelPricingDraft.in.trim() === '' ? 0 : Number(modelPricingDraft.in);
                              const outputPerMillionUsd =
                                modelPricingDraft.out.trim() === '' ? 0 : Number(modelPricingDraft.out);
                              const cacheReadPerMillionUsd =
                                modelPricingDraft.cacheRead.trim() === ''
                                  ? null
                                  : Number(modelPricingDraft.cacheRead);
                              const cacheWritePerMillionUsd =
                                modelPricingDraft.cacheWrite.trim() === ''
                                  ? null
                                  : Number(modelPricingDraft.cacheWrite);
                              if (
                                !Number.isFinite(inputPerMillionUsd) ||
                                inputPerMillionUsd < 0 ||
                                !Number.isFinite(outputPerMillionUsd) ||
                                outputPerMillionUsd < 0 ||
                                (cacheReadPerMillionUsd !== null &&
                                  (!Number.isFinite(cacheReadPerMillionUsd) || cacheReadPerMillionUsd < 0)) ||
                                (cacheWritePerMillionUsd !== null &&
                                  (!Number.isFinite(cacheWritePerMillionUsd) || cacheWritePerMillionUsd < 0))
                              ) {
                                onError('Prices must be non-negative numbers.');
                                return;
                              }
                              setModelPricingModal(null);
                              void run(() =>
                                ernesteApi.modelPricing.upsert({
                                  harness: target.harness,
                                  modelId: target.modelId,
                                  inputPerMillionUsd,
                                  outputPerMillionUsd,
                                  cacheReadPerMillionUsd,
                                  cacheWritePerMillionUsd,
                                }),
                              );
                            }}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div>
                                <h3 className="!m-0 text-sm font-semibold text-[var(--text)]">
                                  Set model pricing
                                </h3>
                                <p className="!m-0 mt-0.5 text-xs text-[var(--muted-foreground)]">
                                  {modelPricingModal.harnessName} ·{' '}
                                  <span className="font-mono">{modelPricingModal.modelId}</span>
                                </p>
                              </div>
                              <button
                                type="button"
                                aria-label="Close"
                                onClick={() => setModelPricingModal(null)}
                                className="!m-0 !border-0 !bg-transparent rounded p-1 text-[var(--muted-foreground)] hover:bg-white/5 hover:text-[var(--text)]"
                              >
                                <X size={15} />
                              </button>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                              <label className="!m-0 space-y-1 text-xs">
                                <span className="text-[var(--muted-foreground)]">Input ($ / 1M tokens)</span>
                                <Input
                                  type="number"
                                  min="0"
                                  step="any"
                                  placeholder="0.00"
                                  className="font-mono"
                                  value={modelPricingDraft.in}
                                  onChange={(e) =>
                                    setModelPricingDraft((d) => ({ ...d, in: e.target.value }))
                                  }
                                />
                              </label>
                              <label className="!m-0 space-y-1 text-xs">
                                <span className="text-[var(--muted-foreground)]">Output ($ / 1M tokens)</span>
                                <Input
                                  type="number"
                                  min="0"
                                  step="any"
                                  placeholder="0.00"
                                  className="font-mono"
                                  value={modelPricingDraft.out}
                                  onChange={(e) =>
                                    setModelPricingDraft((d) => ({ ...d, out: e.target.value }))
                                  }
                                />
                              </label>
                              <label className="!m-0 space-y-1 text-xs">
                                <span className="text-[var(--muted-foreground)]">Cache read ($ / 1M, opt.)</span>
                                <Input
                                  type="number"
                                  min="0"
                                  step="any"
                                  placeholder="—"
                                  className="font-mono"
                                  value={modelPricingDraft.cacheRead}
                                  onChange={(e) =>
                                    setModelPricingDraft((d) => ({ ...d, cacheRead: e.target.value }))
                                  }
                                />
                              </label>
                              <label className="!m-0 space-y-1 text-xs">
                                <span className="text-[var(--muted-foreground)]">Cache write ($ / 1M, opt.)</span>
                                <Input
                                  type="number"
                                  min="0"
                                  step="any"
                                  placeholder="—"
                                  className="font-mono"
                                  value={modelPricingDraft.cacheWrite}
                                  onChange={(e) =>
                                    setModelPricingDraft((d) => ({ ...d, cacheWrite: e.target.value }))
                                  }
                                />
                              </label>
                            </div>
                            <div className="flex items-center justify-between gap-2 pt-1">
                              <button
                                type="button"
                                className="!m-0 !border-0 !bg-transparent !p-0 text-xs text-[var(--accent)] hover:underline cursor-pointer"
                                onClick={() => {
                                  const target = modelPricingModal;
                                  setModelPricingModal(null);
                                  setStatsFocusModel({ harness: target.harness, modelId: target.modelId });
                                  setActiveTab('Statistics');
                                  onTabChange?.('Statistics');
                                }}
                              >
                                Open in Statistics →
                              </button>
                              <div className="flex items-center gap-2">
                                {modelPricingList.some(
                                  (p) =>
                                    p.harness === modelPricingModal.harness &&
                                    p.modelId === modelPricingModal.modelId,
                                ) && (
                                  <Button
                                    type="button"
                                    variant="secondary"
                                    onClick={() => {
                                      const target = modelPricingModal;
                                      setModelPricingModal(null);
                                      void run(() =>
                                        ernesteApi.modelPricing.delete(target.harness, target.modelId),
                                      );
                                    }}
                                  >
                                    Clear
                                  </Button>
                                )}
                                <Button
                                  type="button"
                                  variant="secondary"
                                  onClick={() => setModelPricingModal(null)}
                                >
                                  Cancel
                                </Button>
                                <Button type="submit">Save pricing</Button>
                              </div>
                            </div>
                          </form>
                        </div>
                      )}
                    </div>
                      </>
                    ) : null;
                    return (
                      <>
                        <div className="harness-list" aria-label="Harnesses">
                          {sandboxes.filter((item) => item.added).map((sandbox) => {
                            const h = sandbox.harness;
                            const label = sandbox.name || h;
                            const isSelected = selectedHarness === h;
                            return (
                              <div key={h} className="harness-list-group">
                                <button
                                  type="button"
                                  className="harness-list-item"
                                  aria-pressed={isSelected}
                                  onClick={() =>
                                    setSelectedHarness((cur) =>
                                      cur === h && window.innerWidth <= 900 ? null : h,
                                    )
                                  }
                                >
                                  <span className="harness-list-icon" aria-hidden="true">{label.slice(0, 1)}</span>
                                  <span className="harness-list-copy"><strong>{label}</strong><small>{sandbox.status === 'running' ? 'Running' : 'Stopped'}</small></span>
                                  <span className={sandbox.status === 'running' ? 'harness-status running' : 'harness-status'} aria-hidden="true" />
                                </button>
                                <div
                                  className="harness-inline-collapse"
                                  data-open={isSelected && Boolean(harnessDetailContent) ? 'true' : 'false'}
                                >
                                  <div>
                                    {isSelected && harnessDetailContent && (
                                      <div className="harness-detail harness-detail-inline">
                                        {harnessDetailContent}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                          <button type="button" className="harness-add" onClick={() => setAddingHarness(true)}>+ Add harness connection</button>
                          <ConnectHarnessModal
                            open={addingHarness}
                            sandboxes={sandboxes}
                            onClose={() => setAddingHarness(false)}
                            onConnected={async (h) => {
                              setSelectedHarness(h);
                              await onRefresh();
                            }}
                          />
                        </div>
                        <div className="harness-detail harness-detail-desktop">
                          {harnessDetailContent ?? <p>Select or add a harness connection.</p>}
                        </div>
                      </>
                    );
                  })()}
                </div>
              </TabsContent>
              <TabsContent value="Appearance">
                <h3>Color scheme</h3>
                <div className="scheme-grid">
                  {['System', 'Light', 'Dark'].map((value) => (
                    <button type="button" key={value} className="scheme-choice" aria-pressed={theme.toLowerCase() === value.toLowerCase()} onClick={() => setTheme(value)}>
                      <span className={`scheme-preview scheme-${value.toLowerCase()}`} aria-hidden="true"><i /><b /><em /></span>
                      <span>{value}</span>
                    </button>
                  ))}
                </div>
                <div className="themes-heading">
                  <h3>Themes</h3>
                  <button type="button" className="theme-import" aria-expanded={addingTheme} onClick={() => { setAddingTheme((open) => !open); setThemeError(''); }}>+ Add theme</button>
                </div>
                {addingTheme && (
                  <div className="theme-paste">
                    <label htmlFor="theme-json">Theme JSON</label>
                    <textarea id="theme-json" value={themeJson} onChange={(event) => setThemeJson(event.target.value)} placeholder="Paste theme JSON here" rows={6} />
                    <div className="theme-paste-actions">
                      <Button type="button" disabled={!themeJson.trim()} onClick={() => {
                        try {
                          const imported = parseTheme(themeJson);
                          const next = [...themes, imported];
                          saveThemes(next); setThemes(next); setThemeId(imported.id); selectTheme(imported.id);
                          setThemeError(''); setThemeJson(''); setAddingTheme(false);
                        } catch (error) { setThemeError(`Could not import theme: ${error instanceof Error ? error.message : String(error)}`); }
                      }}>Add theme</Button>
                      <Button type="button" variant="secondary" onClick={() => { setAddingTheme(false); setThemeError(''); }}>Cancel</Button>
                    </div>
                  </div>
                )}
                {themeError && <p role="alert">{themeError}</p>}
                <div className="theme-grid">
                  {[{ id: 'erneste', name: 'Erneste', appearance: 'dark' as const, colors: {}, builtIn: true }, ...builtInThemes, ...themes].map((item) => (
                    <div className="theme-card" key={item.id}>
                      <button type="button" className="theme-card-select" aria-pressed={themeId === item.id} onClick={() => { setThemeId(item.id); selectTheme(item.id); }}>
                        <span className="theme-swatch" style={{ background: item.colors.accent || item.colors['button.background'] || '#d9622b' }} />
                        <span>{item.name}</span>
                      </button>
                      {!item.builtIn && <button type="button" aria-label={`Remove ${item.name}`} onClick={() => { const next = themes.filter((entry) => entry.id !== item.id); saveThemes(next); setThemes(next); if (themeId === item.id) { setThemeId('erneste'); selectTheme('erneste'); } }}>×</button>}
                    </div>
                  ))}
                </div>
                <div className="mt-6 space-y-3 border-t border-[var(--border)] pt-5">
                  <div>
                    <h3 className="text-base font-semibold">Sidebar</h3>
                    <p className="text-xs text-[var(--muted)]">
                      Configure section controls and quick-create buttons in the workspace sidebar.
                    </p>
                  </div>
                  <div className="flex items-center justify-between gap-4 rounded-lg border border-[var(--border)] bg-[var(--card)]/50 p-4">
                    <div>
                      <div className="text-sm font-medium text-[var(--text)]">
                        Show + create buttons in sidebar headers
                      </div>
                      <div className="text-xs text-[var(--muted)]">
                        When off, use Ctrl+K (Command Palette) for New Project, New Bot, and New Agent.
                      </div>
                    </div>
                    <Switch
                      checked={showSidebarCreateButtons}
                      onCheckedChange={(checked) => {
                        setShowSidebarCreateButtonsState(checked);
                        setShowSidebarCreateButtons(checked);
                      }}
                    />
                  </div>
                </div>
              </TabsContent>
              <TabsContent value="Tools" className="space-y-4">
                <div className="border-b border-[var(--border)]">
                  <div className="flex w-full items-center justify-center gap-1" role="tablist" aria-label="Tools sections">
                    {(['server', 'remote'] as const).map((tabKey) => {
                      const active = toolsTab === tabKey;
                      return (
                        <button
                          key={tabKey}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setToolsTab(tabKey)}
                          className="cursor-pointer rounded-b-none rounded-t-md px-4 py-2 text-xs font-medium transition-colors"
                          style={{
                            background: active ? 'var(--card)' : 'transparent',
                            color: active ? 'var(--text)' : 'var(--muted)',
                            borderTop: `1px solid ${active ? 'var(--border)' : 'transparent'}`,
                            borderLeft: `1px solid ${active ? 'var(--border)' : 'transparent'}`,
                            borderRight: `1px solid ${active ? 'var(--border)' : 'transparent'}`,
                            borderBottom: `2px solid ${active ? 'var(--accent)' : 'transparent'}`,
                            marginBottom: -1,
                          }}
                        >
                          {tabKey === 'server' ? 'From this server' : 'Remote tools (Connectors)'}
                        </button>
                      );
                    })}
                  </div>
                </div>
                {toolsTab === 'server' ? (
                  <div className="space-y-2">
                <div className="tools-section-heading"><h3>MCP servers</h3><button type="button" aria-label="Add MCP server" onClick={() => setAddingMcp(true)}><Plus size={18} /></button></div>
                {mcps.length === 0 && <p>No MCP servers added.</p>}
                {mcps.length > 0 && (
                  <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3">
                    {mcps.map((m) => (
                      <div
                        className="group col-span-full grid grid-cols-subgrid items-center border-b border-[var(--border)] py-2.5"
                        key={m.id}
                      >
                        {toggle(
                          `Enable ${m.name}`,
                          !!m.enabled,
                          (enabled) =>
                            void run(() =>
                              ernesteApi.remoteMcps.update(m.id, { enabled }),
                            ),
                        )}
                        <span className="min-w-0">
                          <span className="flex items-center gap-2">
                            <span className="truncate">{m.name}</span>
                            {m.authMode === 'bearer' && (
                              <Badge className="shrink-0 border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0 text-[10px] font-medium text-emerald-400">
                                {m.hasAuthSecret ? 'Bearer' : 'Bearer (no token)'}
                              </Badge>
                            )}
                            {m.authMode === 'headers' && (
                              <Badge className="shrink-0 border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0 text-[10px] font-medium text-emerald-400">
                                {m.hasAuthSecret ? `Headers (${(m.headerNames ?? []).length})` : 'Headers'}
                              </Badge>
                            )}
                            {m.authMode === 'oauth' && (m.oauthStatus === 'pending' || m.oauthStatus === 'error' || m.oauthStatus === 'none') && (
                              <Badge
                                className="shrink-0 border-amber-500/40 bg-amber-500/10 px-1.5 py-0 text-[10px] font-medium text-amber-300"
                              >
                                • Pending authentication
                              </Badge>
                            )}
                            {m.authMode === 'oauth' && m.oauthStatus === 'connected' && (
                              <Badge
                                className="shrink-0 border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0 text-[10px] font-medium text-emerald-400"
                              >
                                Connected
                              </Badge>
                            )}
                          </span>
                          <small className="block truncate text-[var(--muted-foreground)]">
                            {m.url}
                          </small>
                        </span>
                        <Popover>
                          <PopoverTrigger asChild>
                            <button
                              type="button"
                              aria-label={`Actions for ${m.name}`}
                              className="m-0! flex size-8 items-center justify-center rounded-md border-0! bg-transparent! p-0! text-[var(--muted-foreground)] opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100 data-[state=open]:opacity-100 hover:bg-white/5! hover:text-[var(--text)]!"
                            >
                              <MoreHorizontal size={16} />
                            </button>
                          </PopoverTrigger>
                          <PopoverPortal>
                            <PopoverContent
                              className="session-action-menu z-[200]"
                              side="bottom"
                              align="end"
                              sideOffset={4}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setEditMcpName(m.name ?? '');
                                  setEditMcpUrl(m.url ?? '');
                                  setEditMcpProxyRef(m.proxyRef ?? '');
                                  setEditMcpAllowInsecureCerts(Boolean(m.allowInsecureCerts));
                                  setEditMcpAuthMode((m.authMode as 'none' | 'bearer' | 'headers' | 'oauth') ?? 'none');
                                  setEditMcpBearerToken('');
                                  setEditMcpHeaders(
                                    Array.isArray(m.headerNames)
                                      ? m.headerNames.map((key: string) => ({ key, value: '' }))
                                      : [],
                                  );
                                  setEditingMcp(m);
                                }}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void run(() =>
                                    ernesteApi.remoteMcps.update(m.id, {
                                      enabled: !m.enabled,
                                    }),
                                  )
                                }
                              >
                                {m.enabled ? 'Disable' : 'Enable'}
                              </button>
                              {m.authMode === 'oauth' && (m.oauthStatus === 'connected' ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void run(() =>
                                      ernesteApi.remoteMcps.disconnectOAuth(m.id),
                                    )
                                  }
                                >
                                  Disconnect OAuth
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void run(async () => {
                                      const { authorizeUrl } =
                                        await ernesteApi.remoteMcps.startOAuth(m.id);
                                      window.open(
                                        authorizeUrl,
                                        '_blank',
                                        'noopener,noreferrer',
                                      );
                                    })
                                  }
                                >
                                  Connect OAuth
                                </button>
                              ))}
                              <button
                                type="button"
                                className="session-action-delete"
                                onClick={() =>
                                  void run(() => ernesteApi.remoteMcps.delete(m.id))
                                }
                              >
                                Delete
                              </button>
                            </PopoverContent>
                          </PopoverPortal>
                        </Popover>
                      </div>
                    ))}
                  </div>
                )}
                <div className="tools-section-heading"><h3>Web search</h3><button type="button" aria-label="Add web search provider" onClick={() => setAddingSearch(true)}><Plus size={18} /></button></div>
                {providers.length === 0 && <p>No web search providers configured.</p>}
                {providers.length > 0 && (
                  <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3">
                    {providers.map((p) => (
                      <div
                        className="group col-span-full grid grid-cols-subgrid items-center border-b border-[var(--border)] py-2.5"
                        key={p.id}
                      >
                        {toggle(
                          `Activate ${p.name}`,
                          !!p.active,
                          (active) => {
                            if (active) {
                              void run(() =>
                                ernesteApi.webSearch.update(p.id, { active: true }),
                              );
                            }
                          },
                        )}
                        <span className="min-w-0">
                          <span className="flex items-center gap-2">
                            <span className="truncate">{p.name}</span>
                            {p.active && (
                              <Badge className="shrink-0 border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0 text-[10px] font-medium text-emerald-400">
                                Active
                              </Badge>
                            )}
                            {p.hasToken && (
                              <Badge className="shrink-0 px-1.5 py-0 text-[10px]">
                                Token saved
                              </Badge>
                            )}
                          </span>
                          <small className="block truncate text-[var(--muted-foreground)]">
                            {p.kind === 'searxng' ? p.endpoint : p.kind}
                          </small>
                        </span>
                        <Popover>
                          <PopoverTrigger asChild>
                            <button
                              type="button"
                              aria-label={`Actions for ${p.name}`}
                              className="m-0! flex size-8 items-center justify-center rounded-md border-0! bg-transparent! p-0! text-[var(--muted-foreground)] opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100 data-[state=open]:opacity-100 hover:bg-white/5! hover:text-[var(--text)]!"
                            >
                              <MoreHorizontal size={16} />
                            </button>
                          </PopoverTrigger>
                          <PopoverPortal>
                            <PopoverContent
                              className="session-action-menu z-[200]"
                              side="bottom"
                              align="end"
                              sideOffset={4}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setEditSearchEndpoint(p.endpoint ?? '');
                                  setEditSearchToken('');
                                  setEditSearchProxyRef(p.proxyRef ?? '');
                                  setEditSearchAllowInsecureCerts(Boolean(p.allowInsecureCerts));
                                  setEditingSearch(p);
                                }}
                              >
                                Edit
                              </button>
                              {!p.active && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void run(() =>
                                      ernesteApi.webSearch.update(p.id, { active: true }),
                                    )
                                  }
                                >
                                  Activate
                                </button>
                              )}
                            </PopoverContent>
                          </PopoverPortal>
                        </Popover>
                      </div>
                    ))}
                  </div>
                )}

                <div className="tools-section-heading">
                  <h3>Plugins</h3>
                  <button
                    type="button"
                    aria-label="Add plugin"
                    onClick={() => setInstallPluginOpen(true)}
                  >
                    <Plus size={18} />
                  </button>
                </div>
                <PluginInstallDialog
                  open={installPluginOpen}
                  onOpenChange={setInstallPluginOpen}
                  proxies={proxies.map((px) => ({ id: px.id, name: px.name }))}
                  onInstalled={async () => {
                    await load();
                    onRefresh();
                  }}
                />
                {plugins.length === 0 && <p>No plugins added.</p>}
                {plugins.length > 0 && (
                  <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3">
                    {plugins.map((pl) => (
                      <div
                        className="group col-span-full grid grid-cols-subgrid items-center border-b border-[var(--border)] py-2.5"
                        key={pl.id}
                      >
                        {toggle(
                          `Enable ${pl.name}`,
                          !!pl.enabled,
                          (enabled) =>
                            void run(() =>
                              ernesteApi.plugins.update(pl.id, { enabled }),
                            ),
                        )}
                        <span className="min-w-0">
                          <span className="flex items-center gap-2">
                            <span className="truncate font-medium">{pl.name}</span>
                            {pl.version && (
                              <Badge className="shrink-0 px-1.5 py-0 font-mono text-[10px]">
                                v{pl.version}
                              </Badge>
                            )}
                            {pl.trustState && (
                              <Badge className="shrink-0 px-1.5 py-0 text-[10px]">
                                {pl.trustState}
                              </Badge>
                            )}
                          </span>
                          <small className="block truncate font-mono text-[var(--muted-foreground)]">
                            {pl.configJson && pl.configJson !== '{}' ? pl.configJson : 'Default config'}
                          </small>
                          {pluginTestResults[pl.id] && (
                            <small
                              className={`block truncate text-[11px] ${
                                pluginTestResults[pl.id].loading
                                  ? 'text-[var(--muted-foreground)]'
                                  : pluginTestResults[pl.id].ok
                                    ? 'text-emerald-400'
                                    : 'text-red-400'
                              }`}
                            >
                              {pluginTestResults[pl.id].loading
                                ? 'Testing connection…'
                                : pluginTestResults[pl.id].ok
                                  ? `✓ ${pluginTestResults[pl.id].message || 'Connected'}${
                                      pluginTestResults[pl.id].latencyMs != null
                                        ? ` (${pluginTestResults[pl.id].latencyMs} ms)`
                                        : ''
                                    }`
                                  : `✕ ${pluginTestResults[pl.id].message || 'Connection failed'}`}
                            </small>
                          )}
                        </span>
                        <Popover>
                          <PopoverTrigger asChild>
                            <button
                              type="button"
                              aria-label={`Actions for ${pl.name}`}
                              className="m-0! flex size-8 items-center justify-center rounded-md border-0! bg-transparent! p-0! text-[var(--muted-foreground)] opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100 data-[state=open]:opacity-100 hover:bg-white/5! hover:text-[var(--text)]!"
                            >
                              <MoreHorizontal size={16} />
                            </button>
                          </PopoverTrigger>
                          <PopoverPortal>
                            <PopoverContent
                              className="session-action-menu z-[200]"
                              side="bottom"
                              align="end"
                              sideOffset={4}
                            >
                              {pl.supportsConnectionTest && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPluginTestResults((prev) => ({
                                      ...prev,
                                      [pl.id]: { loading: true },
                                    }));
                                    void fetch(`/api/tools/plugins/${encodeURIComponent(pl.id)}/test-connection`, {
                                      method: 'POST',
                                      credentials: 'same-origin',
                                    })
                                      .then((r) => r.json())
                                      .then((res) => {
                                        setPluginTestResults((prev) => ({
                                          ...prev,
                                          [pl.id]: {
                                            loading: false,
                                            ok: Boolean(res?.ok),
                                            message: typeof res?.message === 'string' ? res.message : undefined,
                                            latencyMs: typeof res?.latencyMs === 'number' ? res.latencyMs : undefined,
                                          },
                                        }));
                                      })
                                      .catch((err) => {
                                        setPluginTestResults((prev) => ({
                                          ...prev,
                                          [pl.id]: {
                                            loading: false,
                                            ok: false,
                                            message: err instanceof Error ? err.message : String(err),
                                          },
                                        }));
                                      });
                                  }}
                                >
                                  Test connection
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setEditPluginConfig(pl.configJson ?? '{}');
                                  setEditPluginProxyRef(pl.proxyRef ?? '');
                                  setEditingPlugin(pl);
                                }}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void run(() =>
                                    ernesteApi.plugins.update(pl.id, { enabled: !pl.enabled }),
                                  )
                                }
                              >
                                {pl.enabled ? 'Disable' : 'Enable'}
                              </button>
                              <button
                                type="button"
                                className="session-action-delete"
                                onClick={() =>
                                  void run(() => ernesteApi.plugins.delete(pl.id))
                                }
                              >
                                Delete
                              </button>
                            </PopoverContent>
                          </PopoverPortal>
                        </Popover>
                      </div>
                    ))}
                  </div>
                )}

                <div className="mt-3 rounded-md border border-[var(--border)] bg-[var(--panel)]">
                  <button
                    type="button"
                    aria-expanded={registriesTrustOpen}
                    onClick={() => setRegistriesTrustOpen((v) => !v)}
                    className="flex w-full items-center justify-between px-3 py-2 text-left text-sm font-medium"
                  >
                    <span>Registries &amp; Trust</span>
                    <span className="text-xs text-[var(--muted-foreground)]">
                      {registries.length} registries · {trustedKeys.length} keys · {approvedArtifacts.length} approvals{' '}
                      {registriesTrustOpen ? '▾' : '▸'}
                    </span>
                  </button>

                  {registriesTrustOpen && (
                    <div className="space-y-4 border-t border-[var(--border)] p-3">
                      {/* 1. Registries */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">
                            Registries
                          </h4>
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={() => setAddingRegistry((v) => !v)}
                          >
                            <Plus size={14} /> Add registry
                          </Button>
                        </div>
                        {addingRegistry && (
                          <div className="nested-form space-y-2 rounded-md border border-[var(--border)] bg-[var(--card)] p-3">
                            <label>
                              Registry name
                              <Input
                                placeholder="Subpolar Tools"
                                value={regName}
                                onChange={(e) => setRegName(e.target.value)}
                              />
                            </label>
                            <label>
                              catalog.json URL or path
                              <Input
                                placeholder="https://.../catalog.json"
                                value={regSource}
                                onChange={(e) => setRegSource(e.target.value)}
                              />
                            </label>
                            <AllowInsecureCertsCheckbox
                              checked={regAllowInsecureCerts}
                              onChange={setRegAllowInsecureCerts}
                            />
                            <div className="flex gap-2">
                              <Button
                                type="button"
                                disabled={!regSource.trim()}
                                onClick={() =>
                                  void run(async () => {
                                    await ernesteApi.pluginRegistries.create({
                                      name: regName.trim() || 'Plugin Registry',
                                      source: regSource.trim(),
                                      allowInsecureCerts: regAllowInsecureCerts,
                                    });
                                    setRegName('');
                                    setRegSource('');
                                    setRegAllowInsecureCerts(false);
                                    setAddingRegistry(false);
                                  })
                                }
                              >
                                Save registry
                              </Button>
                              <Button
                                type="button"
                                variant="secondary"
                                onClick={() => setAddingRegistry(false)}
                              >
                                Cancel
                              </Button>
                            </div>
                          </div>
                        )}
                        {registries.length === 0 ? (
                          <p className="text-xs text-[var(--muted-foreground)]">
                            No plugin registries configured.
                          </p>
                        ) : (
                          <div className="space-y-1.5">
                            {registries.map((reg) => (
                              <div
                                key={reg.id}
                                className="flex items-center justify-between gap-2 rounded border border-[var(--border)] bg-[var(--card)] px-2.5 py-2"
                              >
                                <span className="min-w-0">
                                  <span className="flex items-center gap-2">
                                    <span className="truncate text-sm font-medium">{reg.name}</span>
                                    {typeof reg.pluginCount === 'number' && (
                                      <Badge className="shrink-0 px-1.5 py-0 text-[10px]">
                                        {reg.pluginCount} plugins
                                      </Badge>
                                    )}
                                  </span>
                                  <small className="block truncate font-mono text-[var(--muted-foreground)]">
                                    {reg.source}
                                  </small>
                                </span>
                                <div className="flex shrink-0 items-center gap-1.5">
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="secondary"
                                    onClick={() =>
                                      void run(() => ernesteApi.pluginRegistries.sync(reg.id))
                                    }
                                  >
                                    Sync
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="secondary"
                                    onClick={() =>
                                      void run(() => ernesteApi.pluginRegistries.remove(reg.id))
                                    }
                                  >
                                    Remove
                                  </Button>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* 2. Trusted Publisher Keys */}
                      <div className="space-y-2 border-t border-[var(--border)] pt-3">
                        <div className="flex items-center justify-between">
                          <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">
                            Trusted Publisher Keys
                          </h4>
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={() => setAddingTrustedKey((v) => !v)}
                          >
                            <Plus size={14} /> Add key
                          </Button>
                        </div>
                        {addingTrustedKey && (
                          <div className="nested-form space-y-2 rounded-md border border-[var(--border)] bg-[var(--card)] p-3">
                            <label>
                              Publisher Name
                              <Input
                                placeholder="e.g. Official Erneste Plugins"
                                value={keyPublisherName}
                                onChange={(e) => setKeyPublisherName(e.target.value)}
                              />
                            </label>
                            <label>
                              Key ID
                              <Input
                                placeholder="e.g. erneste-2026-ed25519"
                                value={keyIdInput}
                                onChange={(e) => setKeyIdInput(e.target.value)}
                              />
                            </label>
                            <label>
                              Public Key PEM (Ed25519)
                              <textarea
                                rows={4}
                                placeholder="-----BEGIN PUBLIC KEY-----&#10;...&#10;-----END PUBLIC KEY-----"
                                value={keyPublicPem}
                                onChange={(e) => setKeyPublicPem(e.target.value)}
                                className="w-full rounded-md border border-[var(--border)] bg-[var(--bg)] p-2 font-mono text-xs"
                              />
                            </label>
                            <div className="flex gap-2">
                              <Button
                                type="button"
                                disabled={
                                  !keyPublisherName.trim() ||
                                  !keyIdInput.trim() ||
                                  !keyPublicPem.trim()
                                }
                                onClick={() =>
                                  void run(async () => {
                                    await ernesteApi.pluginTrust.addKey({
                                      publisherName: keyPublisherName.trim(),
                                      keyId: keyIdInput.trim(),
                                      algorithm: 'ed25519',
                                      publicKeyPem: keyPublicPem.trim(),
                                    });
                                    setKeyPublisherName('');
                                    setKeyIdInput('');
                                    setKeyPublicPem('');
                                    setAddingTrustedKey(false);
                                  })
                                }
                              >
                                Add trusted key
                              </Button>
                              <Button
                                type="button"
                                variant="secondary"
                                onClick={() => setAddingTrustedKey(false)}
                              >
                                Cancel
                              </Button>
                            </div>
                          </div>
                        )}
                        {trustedKeys.length === 0 ? (
                          <p className="text-xs text-[var(--muted-foreground)]">
                            No trusted publisher keys configured.
                          </p>
                        ) : (
                          <div className="space-y-1.5">
                            {trustedKeys.map((key) => (
                              <div
                                key={key.id}
                                className="flex items-center justify-between gap-2 rounded border border-[var(--border)] bg-[var(--card)] px-2.5 py-2"
                              >
                                <span className="min-w-0">
                                  <span className="flex items-center gap-2">
                                    <span className="truncate text-sm font-medium">
                                      {key.publisherName}
                                    </span>
                                    <Badge className="shrink-0 px-1.5 py-0 font-mono text-[10px]">
                                      {key.algorithm}
                                    </Badge>
                                  </span>
                                  <small className="block truncate font-mono text-[var(--muted-foreground)]">
                                    {key.keyId}
                                  </small>
                                </span>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="secondary"
                                  onClick={() =>
                                    void run(() => ernesteApi.pluginTrust.removeKey(key.id))
                                  }
                                >
                                  Remove
                                </Button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* 3. Approved Unsigned Artifacts */}
                      <div className="space-y-2 border-t border-[var(--border)] pt-3">
                        <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">
                          Approved Unsigned Artifacts
                        </h4>
                        {approvedArtifacts.length === 0 ? (
                          <p className="text-xs text-[var(--muted-foreground)]">
                            No unsigned plugin artifacts approved.
                          </p>
                        ) : (
                          <div className="space-y-1.5">
                            {approvedArtifacts.map((approval) => (
                              <div
                                key={approval.id}
                                className="flex items-center justify-between gap-2 rounded border border-[var(--border)] bg-[var(--card)] px-2.5 py-2"
                              >
                                <span className="min-w-0">
                                  <span className="block truncate font-mono text-xs font-medium">
                                    {approval.pluginId}@{approval.version}
                                  </span>
                                  <small className="block truncate font-mono text-[11px] text-[var(--muted-foreground)]">
                                    {approval.registrySource}
                                  </small>
                                  <small className="block truncate font-mono text-[10px] text-[var(--muted-foreground)]">
                                    sha256: {approval.sha256}
                                  </small>
                                </span>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="secondary"
                                  onClick={() =>
                                    void run(() =>
                                      ernesteApi.pluginTrust.revokeApproval(approval.id),
                                    )
                                  }
                                >
                                  Revoke
                                </Button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <div className="tools-section-heading">
                  <h3>Tool Proxies</h3>
                  <Popover>
                    <PopoverTrigger asChild>
                      <button type="button" aria-label="Add proxy or proxy group">
                        <Plus size={18} />
                      </button>
                    </PopoverTrigger>
                    <PopoverPortal>
                      <PopoverContent
                        className="session-action-menu z-[200]"
                        side="bottom"
                        align="end"
                        sideOffset={4}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setProxyName('');
                            setProxyUrl('');
                            setProxyUser('');
                            setProxyPass('');
                            setProxyModal({ mode: 'add' });
                          }}
                        >
                          Add proxy
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setGroupName('');
                            setGroupStrategy('failover');
                            setGroupProxyIds([]);
                            setGroupModal({ mode: 'add' });
                          }}
                        >
                          Add proxy group
                        </button>
                      </PopoverContent>
                    </PopoverPortal>
                  </Popover>
                </div>
                {proxies.length === 0 && proxyGroups.length === 0 ? (
                  <p className="text-xs text-[var(--muted-foreground)]">
                    No tool proxies or proxy groups configured.
                  </p>
                ) : (
                  <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3">
                    {proxies.map((px) => {
                      const testInfo = proxyTestStatus[`proxy:${px.id}`];
                      return (
                        <div
                          className="group col-span-full grid grid-cols-subgrid items-center border-b border-[var(--border)] py-2.5"
                          key={px.id}
                        >
                          {toggle(
                            `Enable ${px.name}`,
                            !!px.enabled,
                            (enabled) =>
                              void run(() =>
                                ernesteApi.proxies.update(px.id, { enabled }),
                              ),
                          )}
                          <span className="min-w-0">
                            <span className="flex items-center gap-2">
                              <span className="truncate">{px.name}</span>
                              {px.hasAuth && (
                                <Badge className="shrink-0 px-1.5 py-0 text-[10px]">Auth</Badge>
                              )}
                              {testInfo && (
                                <Badge
                                  className={
                                    'shrink-0 px-1.5 py-0 text-[10px] ' +
                                    (testInfo.ok
                                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                                      : 'border-red-500/40 bg-red-500/10 text-red-400')
                                  }
                                >
                                  {testInfo.label}
                                </Badge>
                              )}
                            </span>
                            <small className="block truncate font-mono text-[var(--muted-foreground)]">
                              {px.url}
                            </small>
                          </span>
                          <Popover>
                            <PopoverTrigger asChild>
                              <button
                                type="button"
                                aria-label={`Actions for ${px.name}`}
                                className="m-0! flex size-8 items-center justify-center rounded-md border-0! bg-transparent! p-0! text-[var(--muted-foreground)] opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100 data-[state=open]:opacity-100 hover:bg-white/5! hover:text-[var(--text)]!"
                              >
                                <MoreHorizontal size={16} />
                              </button>
                            </PopoverTrigger>
                            <PopoverPortal>
                              <PopoverContent
                                className="session-action-menu z-[200]"
                                side="bottom"
                                align="end"
                                sideOffset={4}
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setProxyTestStatus((s) => ({
                                      ...s,
                                      [`proxy:${px.id}`]: { ok: true, label: 'Testing...' },
                                    }));
                                    void ernesteApi.proxies
                                      .test(px.id)
                                      .then((res) => {
                                        setProxyTestStatus((s) => ({
                                          ...s,
                                          [`proxy:${px.id}`]: res.ok
                                            ? { ok: true, label: `OK · ${res.latencyMs}ms` }
                                            : {
                                                ok: false,
                                                label:
                                                  'error' in res && res.error
                                                    ? `Failed: ${res.error}`
                                                    : 'Failed',
                                              },
                                        }));
                                      })
                                      .catch((err) => {
                                        setProxyTestStatus((s) => ({
                                          ...s,
                                          [`proxy:${px.id}`]: { ok: false, label: String(err) },
                                        }));
                                      });
                                  }}
                                >
                                  Test
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setProxyName(px.name);
                                    setProxyUrl(px.url);
                                    setProxyUser('');
                                    setProxyPass('');
                                    setProxyModal({ mode: 'edit', id: px.id });
                                  }}
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void run(() =>
                                      ernesteApi.proxies.update(px.id, { enabled: !px.enabled }),
                                    )
                                  }
                                >
                                  {px.enabled ? 'Disable' : 'Enable'}
                                </button>
                                <button
                                  type="button"
                                  className="session-action-delete"
                                  onClick={() =>
                                    void run(() => ernesteApi.proxies.delete(px.id))
                                  }
                                >
                                  Delete
                                </button>
                              </PopoverContent>
                            </PopoverPortal>
                          </Popover>
                        </div>
                      );
                    })}
                    {proxyGroups.map((grp) => {
                      const testInfo = proxyTestStatus[`group:${grp.id}`];
                      return (
                        <div
                          className="group col-span-full grid grid-cols-subgrid items-center border-b border-[var(--border)] py-2.5"
                          key={grp.id}
                        >
                          {toggle(
                            `Enable ${grp.name}`,
                            !!grp.enabled,
                            (enabled) =>
                              void run(() =>
                                ernesteApi.proxyGroups.update(grp.id, { enabled }),
                              ),
                          )}
                          <span className="min-w-0">
                            <span className="flex items-center gap-2">
                              <span className="truncate">{grp.name}</span>
                              <Badge className="shrink-0 px-1.5 py-0 text-[10px]">
                                Group · {grp.strategy}
                              </Badge>
                              {testInfo && (
                                <Badge
                                  className={
                                    'shrink-0 px-1.5 py-0 text-[10px] ' +
                                    (testInfo.ok
                                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                                      : 'border-red-500/40 bg-red-500/10 text-red-400')
                                  }
                                >
                                  {testInfo.label}
                                </Badge>
                              )}
                            </span>
                            <small className="block truncate text-[var(--muted-foreground)]">
                              {grp.proxyIds.length} {grp.proxyIds.length === 1 ? 'proxy' : 'proxies'}
                            </small>
                          </span>
                          <Popover>
                            <PopoverTrigger asChild>
                              <button
                                type="button"
                                aria-label={`Actions for ${grp.name}`}
                                className="m-0! flex size-8 items-center justify-center rounded-md border-0! bg-transparent! p-0! text-[var(--muted-foreground)] opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100 data-[state=open]:opacity-100 hover:bg-white/5! hover:text-[var(--text)]!"
                              >
                                <MoreHorizontal size={16} />
                              </button>
                            </PopoverTrigger>
                            <PopoverPortal>
                              <PopoverContent
                                className="session-action-menu z-[200]"
                                side="bottom"
                                align="end"
                                sideOffset={4}
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setProxyTestStatus((s) => ({
                                      ...s,
                                      [`group:${grp.id}`]: { ok: true, label: 'Testing...' },
                                    }));
                                    void ernesteApi.proxyGroups
                                      .test(grp.id)
                                      .then((res) => {
                                        const okCount = (res.results ?? []).filter((r: { ok: boolean }) => r.ok).length;
                                        const total = (res.results ?? []).length;
                                        setProxyTestStatus((s) => ({
                                          ...s,
                                          [`group:${grp.id}`]: res.ok
                                            ? { ok: true, label: `${okCount}/${total} healthy` }
                                            : {
                                                ok: false,
                                                label:
                                                  'error' in res && res.error
                                                    ? String(res.error)
                                                    : `0/${total} healthy`,
                                              },
                                        }));
                                      })
                                      .catch((err) => {
                                        setProxyTestStatus((s) => ({
                                          ...s,
                                          [`group:${grp.id}`]: { ok: false, label: String(err) },
                                        }));
                                      });
                                  }}
                                >
                                  Test
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setGroupName(grp.name);
                                    setGroupStrategy(grp.strategy);
                                    setGroupProxyIds(grp.proxyIds);
                                    setGroupModal({ mode: 'edit', id: grp.id });
                                  }}
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void run(() =>
                                      ernesteApi.proxyGroups.update(grp.id, { enabled: !grp.enabled }),
                                    )
                                  }
                                >
                                  {grp.enabled ? 'Disable' : 'Enable'}
                                </button>
                                <button
                                  type="button"
                                  className="session-action-delete"
                                  onClick={() =>
                                    void run(() => ernesteApi.proxyGroups.delete(grp.id))
                                  }
                                >
                                  Delete
                                </button>
                              </PopoverContent>
                            </PopoverPortal>
                          </Popover>
                        </div>
                      );
                    })}
                  </div>
                )}
                  </div>
                ) : (
                  <div className="space-y-2">
                <h3>Connectors</h3>
                {connectors.map((c) => (
                  <div className="settingrow" key={c.id}>
                    <span>
                      <span
                        style={{
                          color:
                            c.status === 'online' ? '#34d399' : 'var(--muted)',
                        }}
                      >
                        ●
                      </span>{' '}
                      {c.name} · {c.status}
                      <br />
                      {tools(c.exposedToolsJson).map((t) => (
                        <Badge key={t} style={{ marginRight: 6 }}>
                          {t}
                        </Badge>
                      ))}
                    </span>
                    <Button
                      variant="secondary"
                      onClick={() =>
                        void runConnectorAction(() => ernesteApi.connectors.delete(c.id))
                      }
                    >
                      Revoke
                    </Button>
                  </div>
                ))}
                <h3>Create pairing token</h3>
                <Input
                  aria-label="Connector name"
                  value={connectorName}
                  onChange={(e) => setConnectorName(e.target.value)}
                />
                <Button
                  disabled={!connectorName.trim()}
                  onClick={() =>
                    void runConnectorAction(async () => {
                      const r = await ernesteApi.connectors.create({
                        name: connectorName,
                      });
                      setPairingToken(r.pairingToken);
                    })
                  }
                >
                  Create pairing token
                </Button>
                {pairingToken && (
                  <div>
                    <p>Copy this token now; it will not be shown again.</p>
                    <pre>{pairingToken}</pre>
                    <Button onClick={() => copy(pairingToken)}>
                      Copy token
                    </Button>
                    <pre>{command}</pre>
                    <Button onClick={() => copy(command)}>Copy command</Button>
                    <Button
                      variant="secondary"
                      onClick={() => setPairingToken('')}
                    >
                      Dismiss
                    </Button>
                  </div>
                )}
                  </div>
                )}
              </TabsContent>
              <TabsContent value="Statistics">
                <StatisticsSettings
                  sandboxes={sandboxes}
                  pricing={modelPricingList}
                  onPricingChanged={() => void load()}
                  onError={onError}
                  focusModel={statsFocusModel}
                />
              </TabsContent>
              <TabsContent value="Developer" className="space-y-4">
                <VoiceSettings mode="playground" />
                {import.meta.env.DEV && (
                  <section className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 className="m-0 text-sm font-semibold text-[var(--text)]">
                          Metadesign &amp; UI Proposals
                        </h3>
                        <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                          Browse component showcases and active Before/After UI proposals (dev only).
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => {
                          window.location.href = '/metadesign';
                        }}
                      >
                        Open /metadesign
                      </Button>
                    </div>
                  </section>
                )}
                <section className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="m-0 text-sm font-semibold text-[var(--text)]">
                        First-Visit Onboarding
                      </h3>
                      <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                        Walk through the first-visit setup again.
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => {
                        onClose();
                        onReopenOnboarding?.();
                      }}
                    >
                      Reopen First Onboarding Modal
                    </Button>
                  </div>
                </section>
                <TestPipelinesSettings />
              </TabsContent>
              <TabsContent value="More">
                <h3>Version &amp; Updates</h3>
                <div className="mb-4 rounded-lg border border-[var(--border)] bg-[var(--card)] p-3.5 text-xs space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-medium text-[var(--text)]">
                        Erneste{' '}
                        <span className="font-mono">
                          v{versionInfo?.currentVersion ?? '0.1.0'}
                        </span>
                        {versionInfo?.gitSha && (
                          <span className="ml-1.5 font-mono text-[11px] text-[var(--muted-foreground)]">
                            ({versionInfo.gitSha})
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--muted-foreground)]">
                        {versionInfo?.updateAvailable && versionInfo.latestVersion
                          ? `Update available: v${versionInfo.latestVersion}`
                          : 'Up to date'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        aria-label="Update channel"
                        value={versionInfo?.channel ?? 'stable'}
                        onChange={(e) => {
                          const next = e.target.value === 'dev' ? 'dev' : 'stable';
                          setCheckingUpdate(true);
                          void ernesteApi.system
                            .setUpdateChannel(next)
                            .then((info) => setVersionInfo(info))
                            .finally(() => setCheckingUpdate(false));
                        }}
                        className="!m-0 h-8 !w-auto rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 text-xs text-[var(--text)]"
                      >
                        <option value="stable">Stable</option>
                        <option value="dev">Dev (prerelease)</option>
                      </select>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={checkingUpdate}
                        onClick={() => {
                          setCheckingUpdate(true);
                          void ernesteApi.system
                            .checkUpdate()
                            .then((info) => setVersionInfo(info))
                            .finally(() => setCheckingUpdate(false));
                        }}
                      >
                        {checkingUpdate ? 'Checking…' : 'Check for updates'}
                      </Button>
                      {versionInfo?.updateAvailable && (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => setUpdateModalOpen(true)}
                        >
                          View update
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
                <UpdateModal
                  open={updateModalOpen}
                  onOpenChange={setUpdateModalOpen}
                  info={versionInfo}
                />
                <h3>Import from Open WebUI</h3>
                <p className="text-sm text-[var(--muted-foreground)]">
                  Connect to your Open WebUI API with a token and pick specific agents and MCP servers to import.
                </p>
                <Button type="button" onClick={() => setImportingOwui(true)}>
                  Open WebUI Import Tool
                </Button>
                <OpenWebUiImportModal
                  open={importingOwui}
                  onClose={() => setImportingOwui(false)}
                  onImported={onRefresh}
                />
                <h3>Subpolar Plugin Registries (catalog.json)</h3>
                <Input
                  aria-label="Registry name"
                  placeholder="Registry name (e.g. Homelab)"
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                />
                <Input
                  aria-label="Registry source"
                  placeholder="Local path or https://.../catalog.json"
                  value={regSource}
                  onChange={(e) => setRegSource(e.target.value)}
                />
                <Button
                  disabled={!regSource.trim()}
                  onClick={() =>
                    void run(async () => {
                      await ernesteApi.registries.create({
                        name: regName.trim() || 'Subpolar Registry',
                        source: regSource.trim(),
                      });
                      setRegName('');
                      setRegSource('');
                    })
                  }
                >
                  Add registry
                </Button>
                {registries.map((reg) => (
                  <div className="settingrow" key={reg.id}>
                    <span>
                      {reg.name} <small>({reg.pluginCount} plugins)</small>
                      <br />
                      <small>{reg.source}</small>
                    </span>
                    <span className="flex items-center gap-2">
                      <Button
                        variant="secondary"
                        onClick={() =>
                          void run(() => ernesteApi.registries.sync(reg.id))
                        }
                      >
                        Sync
                      </Button>
                      <Button
                        variant="secondary"
                        onClick={() =>
                          void run(() => ernesteApi.registries.delete(reg.id))
                        }
                      >
                        Delete
                      </Button>
                    </span>
                  </div>
                ))}
                <h3>Import Open WebUI Agents</h3>
                <Input
                  aria-label="Open WebUI models JSON"
                  placeholder="Paste Open WebUI models export JSON..."
                  value={openWebUiJson}
                  onChange={(e) => setOpenWebUiJson(e.target.value)}
                />
                <Button
                  disabled={!openWebUiJson.trim()}
                  onClick={() =>
                    void run(async () => {
                      const parsed = JSON.parse(openWebUiJson);
                      const models = Array.isArray(parsed)
                        ? parsed
                        : parsed.models ?? [];
                      const res = await ernesteApi.agents.importOpenWebUI(models);
                      setImportSummary(
                        `Imported ${res.imported.length}, skipped ${res.skipped.length}`,
                      );
                      setOpenWebUiJson('');
                    })
                  }
                >
                  Import agents
                </Button>
                {importSummary && <small>{importSummary}</small>}
                <h3>Host-Process Plugins</h3>
                {plugins.map((p) => (
                  <div key={p.id}>
                    <div className="settingrow">
                      {p.name}
                      {toggle(
                        `Enable ${p.name}`,
                        !!p.enabled,
                        (enabled) =>
                          void run(() =>
                            ernesteApi.plugins.update(p.id, { enabled }),
                          ),
                      )}
                    </div>
                    <textarea
                      aria-label={`${p.name} JSON configuration`}
                      value={configs[p.id] ?? p.configJson ?? '{}'}
                      onChange={(e) =>
                        setConfigs((current) => ({
                          ...current,
                          [p.id]: e.target.value,
                        }))
                      }
                    />
                    <Button
                      variant="secondary"
                      onClick={() => {
                        const configJson =
                          configs[p.id] ?? p.configJson ?? '{}';
                        try {
                          JSON.parse(configJson);
                          void run(() =>
                            ernesteApi.plugins.update(p.id, { configJson }),
                          );
                        } catch {
                          onError('Plugin configuration must be valid JSON');
                        }
                      }}
                    >
                      Save
                    </Button>
                  </div>
                ))}
                <h3>Audit Log</h3>
                <table style={{ width: '100%', textAlign: 'left' }}>
                  <thead>
                    <tr>
                      <th>Tool</th>
                      <th>Decision</th>
                      <th>Time</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...logs]
                      .sort((a, b) =>
                        (b.createdAt || '').localeCompare(a.createdAt || ''),
                      )
                      .slice(0, 20)
                      .map((l) => (
                        <tr key={l.id}>
                          <td>{l.toolName}</td>
                          <td>{l.decision}</td>
                          <td>{date(l.createdAt)}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>

              </TabsContent>
            </div>
          </Tabs>
        </DialogContent>
        <Dialog open={addingMcp} onOpenChange={setAddingMcp}>
          <DialogPortal>
            <DialogOverlay className="overlay nested-overlay" />
            <DialogContent className="modal nested-dialog" aria-describedby={undefined}>
              <div className="modalhead"><DialogTitle>Add MCP server</DialogTitle><DialogClose aria-label="Close">×</DialogClose></div>
              <form className="nested-form" onSubmit={(event) => { event.preventDefault(); void run(async () => { await ernesteApi.remoteMcps.create({ name: serverName.trim(), url: url.trim(), proxyRef: serverProxyRef || null, allowInsecureCerts: serverAllowInsecureCerts, authMode: serverAuthMode, ...(serverAuthMode === 'bearer' && serverBearerToken.trim() ? { bearerToken: serverBearerToken.trim() } : {}), ...(serverAuthMode === 'headers' ? { headers: toHeaderRecord(serverHeaders) } : {}) }); setServerName(''); setUrl(''); setServerProxyRef(''); setServerAllowInsecureCerts(false); setServerAuthMode('none'); setServerBearerToken(''); setServerHeaders([]); setAddingMcp(false); }); }}>
                <label>Name<Input value={serverName} onChange={(event) => setServerName(event.target.value)} required /></label>
                <label>Server URL<Input type="url" value={url} onChange={(event) => setUrl(event.target.value)} required /></label>
                {renderMcpAuthFields(serverAuthMode, setServerAuthMode, serverBearerToken, setServerBearerToken, serverHeaders, setServerHeaders, false)}
                <label>Use proxy{renderProxySelect(serverProxyRef, setServerProxyRef, 'MCP server proxy')}</label>
                <AllowInsecureCertsCheckbox
                  checked={serverAllowInsecureCerts}
                  onChange={setServerAllowInsecureCerts}
                />
                <Button type="submit">Add server</Button>
              </form>
            </DialogContent>
          </DialogPortal>
        </Dialog>
        <Dialog open={Boolean(editingMcp)} onOpenChange={(next) => { if (!next) setEditingMcp(null); }}>
          <DialogPortal>
            <DialogOverlay className="overlay nested-overlay" />
            <DialogContent className="modal nested-dialog" aria-describedby={undefined}>
              <div className="modalhead"><DialogTitle>Edit MCP server</DialogTitle><DialogClose aria-label="Close">×</DialogClose></div>
              <form
                className="nested-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!editingMcp) return;
                  const targetId = editingMcp.id;
                  void run(async () => {
                    const headersRecord = toHeaderRecord(editMcpHeaders);
                    await ernesteApi.remoteMcps.update(targetId, {
                      name: editMcpName.trim(),
                      url: editMcpUrl.trim(),
                      proxyRef: editMcpProxyRef || null,
                      allowInsecureCerts: editMcpAllowInsecureCerts,
                      authMode: editMcpAuthMode,
                      ...(editMcpAuthMode === 'bearer' && editMcpBearerToken.trim()
                        ? { bearerToken: editMcpBearerToken.trim() }
                        : {}),
                      ...(editMcpAuthMode === 'headers' && Object.keys(headersRecord).length > 0
                        ? { headers: headersRecord }
                        : {}),
                    });
                    setEditingMcp(null);
                  });
                }}
              >
                <label>Name<Input value={editMcpName} onChange={(event) => setEditMcpName(event.target.value)} required /></label>
                <label>Server URL<Input type="url" value={editMcpUrl} onChange={(event) => setEditMcpUrl(event.target.value)} required /></label>
                {renderMcpAuthFields(editMcpAuthMode, setEditMcpAuthMode, editMcpBearerToken, setEditMcpBearerToken, editMcpHeaders, setEditMcpHeaders, true, Boolean(editingMcp?.hasAuthSecret))}
                <label>Use proxy{renderProxySelect(editMcpProxyRef, setEditMcpProxyRef, 'Edit MCP server proxy')}</label>
                <AllowInsecureCertsCheckbox
                  checked={editMcpAllowInsecureCerts}
                  onChange={setEditMcpAllowInsecureCerts}
                />
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="secondary" onClick={() => setEditingMcp(null)}>Cancel</Button>
                  <Button type="submit">Save changes</Button>
                </div>
              </form>
            </DialogContent>
          </DialogPortal>
        </Dialog>
        <Dialog open={Boolean(proxyModal)} onOpenChange={(next) => { if (!next) setProxyModal(null); }}>
          <DialogPortal>
            <DialogOverlay className="overlay nested-overlay" />
            <DialogContent className="modal nested-dialog" aria-describedby={undefined}>
              <div className="modalhead">
                <DialogTitle>{proxyModal?.mode === 'edit' ? 'Edit Tool Proxy' : 'Add Tool Proxy'}</DialogTitle>
                <DialogClose aria-label="Close">×</DialogClose>
              </div>
              <form
                className="nested-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!proxyModal) return;
                  void run(async () => {
                    if (proxyModal.mode === 'edit' && proxyModal.id) {
                      await ernesteApi.proxies.update(proxyModal.id, {
                        name: proxyName.trim(),
                        url: proxyUrl.trim(),
                        ...(proxyUser.trim() ? { username: proxyUser.trim() } : {}),
                        ...(proxyPass ? { password: proxyPass } : {}),
                      });
                    } else {
                      await ernesteApi.proxies.create({
                        name: proxyName.trim(),
                        url: proxyUrl.trim(),
                        ...(proxyUser.trim() ? { username: proxyUser.trim() } : {}),
                        ...(proxyPass ? { password: proxyPass } : {}),
                      });
                    }
                    setProxyModal(null);
                  });
                }}
              >
                <label>Name<Input value={proxyName} onChange={(e) => setProxyName(e.target.value)} placeholder="Home SOCKS5" required /></label>
                <label>
                  Proxy URL
                  <Input
                    value={proxyUrl}
                    onChange={(e) => setProxyUrl(e.target.value)}
                    placeholder="http://, https://, socks5://, or socks5h://"
                    required
                  />
                </label>
                <label>Username (optional)<Input value={proxyUser} onChange={(e) => setProxyUser(e.target.value)} autoComplete="off" /></label>
                <label>Password (optional)<Input type="password" value={proxyPass} onChange={(e) => setProxyPass(e.target.value)} autoComplete="off" /></label>
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="secondary" onClick={() => setProxyModal(null)}>Cancel</Button>
                  <Button type="submit">{proxyModal?.mode === 'edit' ? 'Save changes' : 'Add proxy'}</Button>
                </div>
              </form>
            </DialogContent>
          </DialogPortal>
        </Dialog>
        <Dialog open={Boolean(groupModal)} onOpenChange={(next) => { if (!next) setGroupModal(null); }}>
          <DialogPortal>
            <DialogOverlay className="overlay nested-overlay" />
            <DialogContent className="modal nested-dialog" aria-describedby={undefined}>
              <div className="modalhead">
                <DialogTitle>{groupModal?.mode === 'edit' ? 'Edit Proxy Group' : 'Add Proxy Group'}</DialogTitle>
                <DialogClose aria-label="Close">×</DialogClose>
              </div>
              <form
                className="nested-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!groupModal) return;
                  void run(async () => {
                    if (groupModal.mode === 'edit' && groupModal.id) {
                      await ernesteApi.proxyGroups.update(groupModal.id, {
                        name: groupName.trim(),
                        strategy: groupStrategy,
                        proxyIds: groupProxyIds,
                      });
                    } else {
                      await ernesteApi.proxyGroups.create({
                        name: groupName.trim(),
                        strategy: groupStrategy,
                        proxyIds: groupProxyIds,
                      });
                    }
                    setGroupModal(null);
                  });
                }}
              >
                <label>Name<Input value={groupName} onChange={(e) => setGroupName(e.target.value)} placeholder="EU Failover" required /></label>
                <label>
                  Strategy
                  <select
                    value={groupStrategy}
                    onChange={(e) => setGroupStrategy(e.target.value === 'round-robin' ? 'round-robin' : 'failover')}
                  >
                    <option value="failover">Failover (ordered fallback)</option>
                    <option value="round-robin">Round-robin (load balance)</option>
                  </select>
                </label>
                <div className="space-y-1.5">
                  <div className="text-xs text-[var(--muted)]">Member proxies ({groupProxyIds.length} selected)</div>
                  <div className="max-h-40 space-y-1 overflow-y-auto rounded-md border border-[var(--border)] bg-[var(--card)] p-2">
                    {proxies.length === 0 ? (
                      <p className="text-xs text-[var(--muted-foreground)]">Add at least one proxy first.</p>
                    ) : (
                      proxies.map((px) => (
                        <label key={px.id} className="m-0! flex! cursor-pointer items-center! gap-2.5! rounded px-2 py-1 text-xs hover:bg-white/5">
                          <input
                            type="checkbox"
                            className="m-0! size-4! shrink-0!"
                            checked={groupProxyIds.includes(px.id)}
                            onChange={(e) =>
                              setGroupProxyIds((prev) =>
                                e.target.checked ? [...prev, px.id] : prev.filter((id) => id !== px.id),
                              )
                            }
                          />
                          <span className="truncate text-[var(--text)]">{px.name}</span>
                          <span className="truncate font-mono text-[11px] text-[var(--muted-foreground)]">{px.url}</span>
                        </label>
                      ))
                    )}
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="secondary" onClick={() => setGroupModal(null)}>Cancel</Button>
                  <Button type="submit">{groupModal?.mode === 'edit' ? 'Save changes' : 'Add group'}</Button>
                </div>
              </form>
            </DialogContent>
          </DialogPortal>
        </Dialog>
        <Dialog open={Boolean(editingSearch)} onOpenChange={(next) => { if (!next) setEditingSearch(null); }}>
          <DialogPortal>
            <DialogOverlay className="overlay nested-overlay" />
            <DialogContent className="modal nested-dialog" aria-describedby={undefined}>
              <div className="modalhead">
                <DialogTitle>Edit {editingSearch?.name || 'web search provider'}</DialogTitle>
                <DialogClose aria-label="Close">×</DialogClose>
              </div>
              <form
                className="nested-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!editingSearch) return;
                  const target = editingSearch;
                  void run(async () => {
                    await ernesteApi.webSearch.update(target.id, {
                      ...(target.kind === 'searxng' ? { endpoint: editSearchEndpoint.trim(), allowInsecureCerts: editSearchAllowInsecureCerts } : {}),
                      proxyRef: editSearchProxyRef || null,
                      ...(editSearchToken.trim() ? { token: editSearchToken.trim() } : {}),
                    });
                    setEditingSearch(null);
                  });
                }}
              >
                {editingSearch?.kind === 'searxng' && (
                  <>
                    <label>
                      Endpoint URL
                      <Input type="url" value={editSearchEndpoint} onChange={(e) => setEditSearchEndpoint(e.target.value)} required />
                    </label>
                    <AllowInsecureCertsCheckbox
                      checked={editSearchAllowInsecureCerts}
                      onChange={setEditSearchAllowInsecureCerts}
                    />
                  </>
                )}
                {(editingSearch?.kind === 'firecrawl' || editingSearch?.kind === 'exa') && (
                  <div className="space-y-2">
                    <label>
                      API token {editingSearch.hasToken && <small>(saved)</small>}
                      <Input
                        type="password"
                        autoComplete="off"
                        placeholder={editingSearch.hasToken ? 'Leave blank to keep current token' : 'Optional API token'}
                        value={editSearchToken}
                        onChange={(e) => setEditSearchToken(e.target.value)}
                      />
                    </label>
                    {editingSearch.hasToken && (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() =>
                          void run(async () => {
                            await ernesteApi.webSearch.update(editingSearch.id, { token: null });
                            setEditingSearch((prev) => (prev ? { ...prev, hasToken: false } : null));
                          })
                        }
                      >
                        Remove token
                      </Button>
                    )}
                  </div>
                )}
                <label>
                  Use proxy
                  {renderProxySelect(editSearchProxyRef, setEditSearchProxyRef, 'Edit web search provider proxy')}
                </label>
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="secondary" onClick={() => setEditingSearch(null)}>Cancel</Button>
                  <Button type="submit">Save changes</Button>
                </div>
              </form>
            </DialogContent>
          </DialogPortal>
        </Dialog>
        <Dialog open={Boolean(editingPlugin)} onOpenChange={(next) => { if (!next) setEditingPlugin(null); }}>
          <DialogPortal>
            <DialogOverlay className="overlay nested-overlay" />
            <DialogContent className="modal nested-dialog" aria-describedby={undefined}>
              <div className="modalhead">
                <DialogTitle>Edit {editingPlugin?.name || 'plugin'}</DialogTitle>
                <DialogClose aria-label="Close">×</DialogClose>
              </div>
              <form
                className="nested-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!editingPlugin) return;
                  const target = editingPlugin;
                  void run(async () => {
                    await ernesteApi.plugins.update(target.id, {
                      configJson: editPluginConfig.trim() || '{}',
                      proxyRef: editPluginProxyRef || null,
                    });
                    setEditingPlugin(null);
                  });
                }}
              >
                {renderPluginConfigEditor(
                  editingPlugin?.name ?? '',
                  editPluginConfig,
                  setEditPluginConfig,
                )}
                <label>
                  Use proxy
                  {renderProxySelect(editPluginProxyRef, setEditPluginProxyRef, 'Edit plugin proxy')}
                </label>
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="secondary" onClick={() => setEditingPlugin(null)}>Cancel</Button>
                  <Button type="submit">Save changes</Button>
                </div>
              </form>
            </DialogContent>
          </DialogPortal>
        </Dialog>
        {routerModal && (
          <RouterModal
            router={routerModal.router}
            agents={agents}
            sandboxes={sandboxes}
            directProviders={directProviders}
            onClose={() => setRouterModal(null)}
            onSaved={() => {
              setRouterModal(null);
              void load();
              onRefresh();
            }}
            onError={onError}
          />
        )}
        <Dialog open={Boolean(directModal)} onOpenChange={(next) => { if (!next) setDirectModal(null); }}>
          <DialogPortal>
            <DialogOverlay className="overlay nested-overlay" />
            <DialogContent className="modal nested-dialog" aria-describedby={undefined}>
              <div className="modalhead">
                <DialogTitle>
                  {directModal?.provider ? 'Edit' : 'Add'}{' '}
                  {directModal?.kind === 'jev' ? 'Decision Model (Jev)' : 'OpenAI-Compatible Endpoint'}
                </DialogTitle>
                <DialogClose aria-label="Close">×</DialogClose>
              </div>
              <form
                className="nested-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!directModal) return;
                  void run(async () => {
                    const warmupPayload =
                      directModal.kind === 'openai'
                        ? {
                            warmupConfig: {
                              enabled: directWarmupDriver !== 'none',
                              driver: directWarmupDriver,
                              ...(directWarmupDriver === 'custom_load_endpoint' && directWarmupLoadPath.trim()
                                ? { loadEndpointPath: directWarmupLoadPath.trim() }
                                : {}),
                              autoWarmDirectModel: directWarmupDriver !== 'none' ? directAutoWarmDirectModel : false,
                            },
                          }
                        : {};
                    if (directModal.provider) {
                      await ernesteApi.directApi.update(directModal.provider.id, {
                        name: directName.trim(),
                        baseUrl: directBaseUrl.trim(),
                        ...(directModal.kind === 'jev' ? { modelId: directModelId.trim() || 'jev-latest' } : {}),
                        ...(directApiKey.trim() ? { apiKey: directApiKey.trim() } : {}),
                        allowInsecureTls: directInsecureTls,
                        ...warmupPayload,
                      });
                    } else {
                      await ernesteApi.directApi.create({
                        kind: directModal.kind,
                        name: directName.trim(),
                        baseUrl: directBaseUrl.trim(),
                        ...(directModal.kind === 'jev' ? { modelId: directModelId.trim() || 'jev-latest' } : {}),
                        ...(directApiKey.trim() ? { apiKey: directApiKey.trim() } : {}),
                        allowInsecureTls: directInsecureTls,
                        ...warmupPayload,
                      });
                    }
                    setDirectModal(null);
                  });
                }}
              >
                <label>Name<Input value={directName} onChange={(e) => setDirectName(e.target.value)} placeholder={directModal?.kind === 'jev' ? 'Jev Router' : 'Local Ollama / vLLM'} required /></label>
                <label>
                  {directModal?.kind === 'jev' ? 'Endpoint URL' : 'Base URL'}
                  <Input type="url" value={directBaseUrl} onChange={(e) => setDirectBaseUrl(e.target.value)} placeholder={directModal?.kind === 'jev' ? 'https://api.jev.ai/v1/decide' : 'http://localhost:11434/v1'} required />
                </label>
                {directModal?.kind === 'jev' && (
                  <label>Model ID<Input value={directModelId} onChange={(e) => setDirectModelId(e.target.value)} placeholder="jev-latest" /></label>
                )}
                <label>API Key (optional)<Input type="password" autoComplete="off" value={directApiKey} onChange={(e) => setDirectApiKey(e.target.value)} placeholder={directModal?.provider?.hasApiKey ? 'Leave blank to keep current key' : 'sk-...'} /></label>
                <AllowInsecureCertsCheckbox
                  checked={directInsecureTls}
                  onChange={setDirectInsecureTls}
                />
                {directModal?.kind === 'openai' && (
                  <div className="space-y-2 rounded-md border border-[var(--border)] bg-[var(--card)] p-3">
                    <div className="text-xs font-medium">Model Warm-Up (optional)</div>
                    <label className="block space-y-1">
                      <span className="text-xs text-[var(--muted-foreground)]">Driver</span>
                      <select
                        aria-label="Model warm-up driver"
                        value={directWarmupDriver}
                        onChange={(e) => setDirectWarmupDriver(e.target.value as ProviderWarmupConfig['driver'])}
                      >
                        <option value="none">None (disabled)</option>
                        <option value="lmstudio">LM Studio (/api/v1/models/load)</option>
                        <option value="ollama">Ollama (native model-only load)</option>
                        <option value="custom_load_endpoint">Custom Load Path (same host)</option>
                      </select>
                    </label>
                    {directWarmupDriver === 'custom_load_endpoint' && (
                      <label className="block space-y-1">
                        <span className="text-xs text-[var(--muted-foreground)]">Load endpoint path</span>
                        <Input
                          value={directWarmupLoadPath}
                          onChange={(e) => setDirectWarmupLoadPath(e.target.value)}
                          placeholder="/api/load"
                        />
                      </label>
                    )}
                    {directWarmupDriver !== 'none' && (
                      <label className="flex items-center gap-2 text-xs">
                        <input
                          type="checkbox"
                          checked={directAutoWarmDirectModel}
                          onChange={(e) => setDirectAutoWarmDirectModel(e.target.checked)}
                        />
                        <span>Background warm-up on direct model selection</span>
                      </label>
                    )}
                  </div>
                )}
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="secondary" onClick={() => setDirectModal(null)}>Cancel</Button>
                  <Button type="submit">{directModal?.provider ? 'Save changes' : 'Add'}</Button>
                </div>
              </form>
            </DialogContent>
          </DialogPortal>
        </Dialog>
        <Dialog open={addingSearch} onOpenChange={setAddingSearch}>
          <DialogPortal>
            <DialogOverlay className="overlay nested-overlay" />
            <DialogContent className="modal nested-dialog" aria-describedby={undefined}>
              <div className="modalhead"><DialogTitle>Add web search provider</DialogTitle><DialogClose aria-label="Close">×</DialogClose></div>
              {(() => {
                const defaultNameForKind = (kind: string) => {
                  const base = kind === 'firecrawl' ? 'Firecrawl' : kind === 'exa' ? 'Exa' : '';
                  if (!base) return '';
                  const existing = new Set(providers.map((p) => (p.name ?? '').trim().toLowerCase()));
                  if (!existing.has(base.toLowerCase())) return base;
                  let n = 1;
                  while (existing.has(`${base} (${n})`.toLowerCase())) n++;
                  return `${base} (${n})`;
                };
                return (
                  <form
                    className="nested-form"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const resolvedName = searchName.trim() || defaultNameForKind(searchKind);
                      if (!resolvedName) return;
                      void run(async () => {
                        await ernesteApi.webSearch.create({
                          name: resolvedName,
                          kind: searchKind,
                          ...(searchKind === 'searxng' ? { endpoint: searchEndpoint.trim(), allowInsecureCerts: searchAllowInsecureCerts } : {}),
                          ...(searchKind !== 'searxng' && searchToken.trim() ? { token: searchToken.trim() } : {}),
                          proxyRef: searchProxyRef || null,
                        });
                        setSearchName('');
                        setSearchEndpoint('');
                        setSearchToken('');
                        setSearchProxyRef('');
                        setSearchAllowInsecureCerts(false);
                        setAddingSearch(false);
                      });
                    }}
                  >
                    <label>
                      Name
                      <Input
                        value={searchName}
                        placeholder={searchKind === 'searxng' ? '' : defaultNameForKind(searchKind)}
                        onChange={(event) => setSearchName(event.target.value)}
                        required={searchKind === 'searxng'}
                      />
                    </label>
                    <label>
                      Provider type
                      <select
                        value={searchKind}
                        onChange={(event) => {
                          const nextKind = event.target.value;
                          const prevAuto = defaultNameForKind(searchKind);
                          setSearchKind(nextKind);
                          if (!searchName.trim() || searchName === prevAuto) {
                            setSearchName(defaultNameForKind(nextKind));
                          }
                        }}
                      >
                        <option value="searxng">SearXNG</option>
                        <option value="firecrawl">Firecrawl</option>
                        <option value="exa">Exa</option>
                      </select>
                    </label>
                    {searchKind === 'searxng' && (
                      <>
                        <label>Endpoint URL<Input type="url" value={searchEndpoint} onChange={(event) => setSearchEndpoint(event.target.value)} required /></label>
                        <AllowInsecureCertsCheckbox
                          checked={searchAllowInsecureCerts}
                          onChange={setSearchAllowInsecureCerts}
                        />
                      </>
                    )}
                    {searchKind !== 'searxng' && <label>API token (optional)<Input type="password" autoComplete="off" value={searchToken} onChange={(event) => setSearchToken(event.target.value)} /></label>}
                    <label>Use proxy{renderProxySelect(searchProxyRef, setSearchProxyRef, 'New web search provider proxy')}</label>
                    <Button type="submit">Add provider</Button>
                  </form>
                );
              })()}
            </DialogContent>
          </DialogPortal>
        </Dialog>
      </DialogPortal>
    </Dialog>
  );
}
