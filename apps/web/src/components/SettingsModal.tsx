import { useEffect, useState } from 'react';
import { UserRound, Palette, Boxes, Wrench, Cable, Ellipsis, Plus } from 'lucide-react';
import { ernesteApi, rpc, type Agent, type Sandbox } from '../lib/api';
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
import { Input } from './ui/input';
import { Badge } from './ui/badge';
import { accountChangedEvent } from './Sidebar';
import { applyTheme, parseTheme, saveThemes, selectTheme, selectedTheme, storedThemes } from '../lib/themes';

type Item = {
  id: string;
  name?: string;
  label?: string;
  url?: string;
  enabled?: boolean;
  active?: boolean;
  configJson?: string;
  endpoint?: string;
  kind?: string;
  hasToken?: boolean;
  status?: string;
  exposedToolsJson?: string;
  tokenPrefix?: string;
  agentProfileId?: string;
  createdAt?: string;
  toolName?: string;
  decision?: string;
  oauthStatus?: string;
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

export function SettingsModal({
  agents,
  sandboxes,
  onClose,
  onRefresh,
  onError,
}: {
  agents: Agent[];
  sandboxes: Sandbox[];
  onClose: () => void;
  onRefresh: () => void;
  onError: (s: string) => void;
}) {
  const [activeTab, setActiveTab] = useState('Account');
  const [selectedHarness, setSelectedHarness] = useState<'antigravity' | 'opencode' | 'codex' | 'fx' | null>(null);
  const [addingHarness, setAddingHarness] = useState(false);
  const [addingMcp, setAddingMcp] = useState(false);
  const [addingSearch, setAddingSearch] = useState(false);
  const [searchName, setSearchName] = useState('');
  const [searchKind, setSearchKind] = useState('searxng');
  const [searchEndpoint, setSearchEndpoint] = useState('');
  const [searchToken, setSearchToken] = useState('');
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
  const [registries, setRegistries] = useState<
    Array<{ id: string; name: string; source: string; pluginCount: number }>
  >([]);
  const [regName, setRegName] = useState('');
  const [regSource, setRegSource] = useState('');
  const [openWebUiJson, setOpenWebUiJson] = useState('');
  const [importSummary, setImportSummary] = useState('');
  useEffect(() => {
    localStorage.setItem('theme', theme);
    applyTheme(theme, themeId, themes);
  }, [theme, themeId, themes]);
  async function load() {
    try {
      const session = await ernesteApi.auth.session();
      if (!session?.user) {
        onClose();
        window.location.reload();
        return;
      }
      const [t, m, p, w, l, r] = await Promise.all([
        ernesteApi.bearerTokens.list(),
        ernesteApi.remoteMcps.list(),
        ernesteApi.plugins.list(),
        ernesteApi.webSearch.list(),
        ernesteApi.auditLogs(),
        ernesteApi.registries.list(),
      ]);
      setSigned(session?.user?.email || '');
      setAccountName(session.user.name);
      setSavedAccountName(session.user.name);
      setTokens(t.tokens);
      setMcps(m.remoteMcps);
      setPlugins(p.plugins);
      setProviders(w.providers);
      setLogs(l.logs);
      setRegistries(r.registries);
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
      typeof EventSource === 'undefined' ? undefined : new EventSource(rpc.api.events.$path(), { withCredentials: true });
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
      style={{
        width: 40,
        height: 22,
        borderRadius: 12,
        background: checked ? 'var(--accent)' : 'var(--border)',
        position: 'relative',
        padding: 2,
      }}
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
          <style>{`.settingsmodal [role=switch] > span { display:block; width:18px; height:18px; border-radius:50%; background:white; transition:transform .15s; } .settingsmodal [role=switch][data-state=checked] > span { transform:translateX(18px); } .settingsnav [role=tab][data-state=active] { background:var(--card); }`}</style>
          <Tabs
            value={activeTab}
            onValueChange={setActiveTab}
            style={{ display: 'flex', width: '100%', minWidth: 0, height: '100%' }}
          >
            <div className="settingsnav">
              <DialogTitle>Settings</DialogTitle>
              <TabsList aria-label="Settings sections">
                {([
                  ['Account', UserRound], ['Appearance', Palette], ['Harnesses', Boxes],
                  ['Tools', Wrench], ['Connectors', Cable], ['More', Ellipsis],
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
                  <span className="account-avatar" aria-hidden="true">{(accountName.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('') || '?').toUpperCase()}</span>
                  <div><strong>{savedAccountName}</strong><small>{signed}</small></div>
                </div>
                <div className="account-action-rows">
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
                <h3>External MCP Gateway Bearer Tokens</h3>
                {tokens.map((t) => (
                  <div className="settingrow" key={t.id}>
                    <span>
                      {t.label} · <code>{t.tokenPrefix}</code>
                      <br />
                      <small>
                        {agents.find((a) => a.id === t.agentProfileId)?.name ||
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
                ))}
                <Input
                  aria-label="Token label"
                  placeholder="Token label"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                />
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
                <Button
                  disabled={!agentId || !label.trim()}
                  onClick={() =>
                    void run(async () => {
                      const r = await ernesteApi.bearerTokens.create({
                        agentProfileId: agentId,
                        label,
                      });
                      setSecret(r.secret);
                    })
                  }
                >
                  Create token
                </Button>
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
              <TabsContent value="Harnesses" className="harness-settings">
                <div className="harness-settings-heading">
                  <div><h3>Harnesses</h3><p>Manage your sandboxed harnesses</p></div>
                  <button type="button" className="harness-refresh" onClick={onRefresh}>Refresh</button>
                </div>
                <div className="harness-settings-panel">
                  <div className="harness-list" aria-label="Harnesses">
                    {(['codex', 'opencode', 'antigravity', 'fx'] as const).filter((h) => sandboxes.some((item) => item.harness === h && item.added)).map((h) => {
                      const sandbox = sandboxes.find((item) => item.harness === h);
                      const label = { codex: 'Codex', opencode: 'OpenCode', antigravity: 'Antigravity', fx: 'fx' }[h];
                      return (
                        <button type="button" key={h} className="harness-list-item" aria-pressed={selectedHarness === h} onClick={() => setSelectedHarness(h)}>
                          <span className="harness-list-icon" aria-hidden="true">{label.slice(0, 1)}</span>
                          <span className="harness-list-copy"><strong>{label}</strong><small>{sandbox?.status === 'running' ? 'Running' : 'Stopped'}</small></span>
                          <span className={sandbox?.status === 'running' ? 'harness-status running' : 'harness-status'} aria-hidden="true" />
                        </button>
                      );
                    })}
                    {addingHarness ? (
                      <div className="harness-add-options">
                        {(['codex', 'opencode', 'antigravity', 'fx'] as const).filter((h) => !sandboxes.some((item) => item.harness === h && item.added)).map((h) => (
                          <button key={h} type="button" onClick={() => void run(async () => { await ernesteApi.sandboxes.add(h); setSelectedHarness(h); setAddingHarness(false); })}>+ {h}</button>
                        ))}
                        <button type="button" onClick={() => setAddingHarness(false)}>Cancel</button>
                      </div>
                    ) : <button type="button" className="harness-add" onClick={() => setAddingHarness(true)}>+ Add harness connection</button>}
                  </div>
                  {selectedHarness && sandboxes.some((item) => item.harness === selectedHarness && item.added) ? <div className="harness-detail">
                    <h3>{{ codex: 'Codex', opencode: 'OpenCode', antigravity: 'Antigravity', fx: 'fx' }[selectedHarness]}</h3>
                    <div className="harness-detail-section">
                      <h4>Status</h4>
                      <p>{sandboxes.find((item) => item.harness === selectedHarness)?.status === 'running' ? 'Sandbox running' : 'Sandbox stopped'}</p>
                      <p>{sandboxes.find((item) => item.harness === selectedHarness)?.authStatus || 'Login status unavailable'}</p>
                    </div>
                    <div className="harness-detail-section">
                      <h4>Sandbox</h4>
                      <p>Start or stop the sandbox for this harness.</p>
                      <div className="harness-actions">
                        <Button variant="secondary" disabled={sandboxes.find((item) => item.harness === selectedHarness)?.status === 'running'} onClick={() => void run(() => ernesteApi.sandboxes.start(selectedHarness))}>Start</Button>
                        <Button variant="secondary" disabled={sandboxes.find((item) => item.harness === selectedHarness)?.status !== 'running'} onClick={() => void run(() => ernesteApi.sandboxes.stop(selectedHarness))}>Stop</Button>
                      </div>
                    </div>
                    <div className="harness-detail-section">
                      <h4>Authentication</h4>
                      <p>Sign in to this harness inside its sandbox.</p>
                      <Button onClick={() => void run(async () => {
                        const result = await ernesteApi.sandboxes.login(selectedHarness);
                        setLoginOutput((current) => ({ ...current, [selectedHarness]: JSON.stringify(result, null, 2) }));
                      })}>Login</Button>
                      {loginOutput[selectedHarness] && <pre>{loginOutput[selectedHarness]}</pre>}
                    </div>
                  </div> : <div className="harness-detail"><p>Select or add a harness connection.</p></div>}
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
                  {[{ id: 'erneste', name: 'Erneste', appearance: 'dark' as const, colors: {} }, ...themes].map((item) => (
                    <div className="theme-card" key={item.id}>
                      <button type="button" className="theme-card-select" aria-pressed={themeId === item.id} onClick={() => { setThemeId(item.id); selectTheme(item.id); }}>
                        <span className="theme-swatch" style={{ background: item.colors.accent || item.colors['button.background'] || '#d9622b' }} />
                        <span>{item.name}</span>
                      </button>
                      {item.id !== 'erneste' && <button type="button" aria-label={`Remove ${item.name}`} onClick={() => { const next = themes.filter((entry) => entry.id !== item.id); saveThemes(next); setThemes(next); if (themeId === item.id) { setThemeId('erneste'); selectTheme('erneste'); } }}>×</button>}
                    </div>
                  ))}
                </div>
              </TabsContent>
              <TabsContent value="Tools" className="space-y-2">
                <div className="tools-section-heading"><h3>MCP servers</h3><button type="button" aria-label="Add MCP server" onClick={() => setAddingMcp(true)}><Plus size={18} /></button></div>
                {mcps.length === 0 && <p>No MCP servers added.</p>}
                {mcps.map((m) => (
                  <div className="settingrow" key={m.id}>
                    <span>
                      {m.name}{' '}
                      {m.oauthStatus && m.oauthStatus !== 'none' && (
                        <small>({`OAuth: ${m.oauthStatus}`})</small>
                      )}
                      <br />
                      <small>{m.url}</small>
                    </span>
                    <span className="flex items-center gap-2">
                      {m.oauthStatus === 'connected' ? (
                        <Button
                          variant="secondary"
                          onClick={() =>
                            void run(() =>
                              ernesteApi.remoteMcps.disconnectOAuth(m.id),
                            )
                          }
                        >
                          Disconnect OAuth
                        </Button>
                      ) : (
                        <Button
                          variant="secondary"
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
                        </Button>
                      )}
                      {toggle(
                        `Enable ${m.name}`,
                        !!m.enabled,
                        (enabled) =>
                          void run(() =>
                            ernesteApi.remoteMcps.update(m.id, { enabled }),
                          ),
                      )}
                      <Button
                        variant="secondary"
                        onClick={() =>
                          void run(() => ernesteApi.remoteMcps.delete(m.id))
                        }
                      >
                        Delete
                      </Button>
                    </span>
                  </div>
                ))}
                <div className="tools-section-heading"><h3>Web search</h3><button type="button" aria-label="Add web search provider" onClick={() => setAddingSearch(true)}><Plus size={18} /></button></div>
                {providers.length === 0 && <p>No web search providers configured.</p>}
                {providers.map((p) => (
                  <div key={p.id}>
                    <div className="settingrow">
                      <span>{p.name}</span>
                      <Button
                        variant={p.active ? 'default' : 'secondary'}
                        aria-pressed={!!p.active}
                        disabled={p.active}
                        onClick={() =>
                          void run(() =>
                            ernesteApi.webSearch.update(p.id, {
                              active: true,
                            }),
                          )
                        }
                      >
                        {p.active ? 'Active' : 'Activate'}
                      </Button>
                    </div>
                    <Input
                      aria-label={`${p.name} endpoint`}
                      value={endpoints[p.id] ?? p.endpoint ?? ''}
                      onChange={(e) =>
                        setEndpoints((current) => ({
                          ...current,
                          [p.id]: e.target.value,
                        }))
                      }
                    />
                    {(p.kind === 'firecrawl' || p.kind === 'exa') && (
                      <div className="search-token-field">
                        <label>API token {p.hasToken && <small>(saved)</small>}
                          <Input type="password" autoComplete="off" placeholder={p.hasToken ? 'Leave blank to keep current token' : 'Optional API token'} value={searchTokens[p.id] ?? ''} onChange={(event) => setSearchTokens((current) => ({ ...current, [p.id]: event.target.value }))} />
                        </label>
                        {p.hasToken && <Button variant="secondary" onClick={() => void run(() => ernesteApi.webSearch.update(p.id, { token: null }))}>Remove token</Button>}
                      </div>
                    )}
                    <Button
                      variant="secondary"
                      onClick={() =>
                        void run(async () => {
                          await ernesteApi.webSearch.update(p.id, {
                            endpoint: endpoints[p.id] ?? p.endpoint,
                            ...(searchTokens[p.id]?.trim() ? { token: searchTokens[p.id].trim() } : {}),
                          });
                          setSearchTokens((current) => ({ ...current, [p.id]: '' }));
                        })
                      }
                    >
                      Save
                    </Button>
                  </div>
                ))}
              </TabsContent>
              <TabsContent value="Connectors" className="space-y-2">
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
              </TabsContent>
              <TabsContent value="More">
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
              <form className="nested-form" onSubmit={(event) => { event.preventDefault(); void run(async () => { await ernesteApi.remoteMcps.create({ name: serverName.trim(), url: url.trim() }); setServerName(''); setUrl(''); setAddingMcp(false); }); }}>
                <label>Name<Input value={serverName} onChange={(event) => setServerName(event.target.value)} required /></label>
                <label>Server URL<Input type="url" value={url} onChange={(event) => setUrl(event.target.value)} required /></label>
                <Button type="submit">Add server</Button>
              </form>
            </DialogContent>
          </DialogPortal>
        </Dialog>
        <Dialog open={addingSearch} onOpenChange={setAddingSearch}>
          <DialogPortal>
            <DialogOverlay className="overlay nested-overlay" />
            <DialogContent className="modal nested-dialog" aria-describedby={undefined}>
              <div className="modalhead"><DialogTitle>Add web search provider</DialogTitle><DialogClose aria-label="Close">×</DialogClose></div>
              <form className="nested-form" onSubmit={(event) => { event.preventDefault(); void run(async () => { await ernesteApi.webSearch.create({ name: searchName.trim(), kind: searchKind, endpoint: searchEndpoint.trim(), ...(searchKind !== 'searxng' && searchToken.trim() ? { token: searchToken.trim() } : {}) }); setSearchName(''); setSearchEndpoint(''); setSearchToken(''); setAddingSearch(false); }); }}>
                <label>Name<Input value={searchName} onChange={(event) => setSearchName(event.target.value)} required /></label>
                <label>Provider type<select value={searchKind} onChange={(event) => setSearchKind(event.target.value)}><option value="searxng">SearXNG</option><option value="firecrawl">Firecrawl</option><option value="exa">Exa</option></select></label>
                <label>Endpoint URL<Input type="url" value={searchEndpoint} onChange={(event) => setSearchEndpoint(event.target.value)} required /></label>
                {searchKind !== 'searxng' && <label>API token (optional)<Input type="password" autoComplete="off" value={searchToken} onChange={(event) => setSearchToken(event.target.value)} /></label>}
                <Button type="submit">Add provider</Button>
              </form>
            </DialogContent>
          </DialogPortal>
        </Dialog>
      </DialogPortal>
    </Dialog>
  );
}
