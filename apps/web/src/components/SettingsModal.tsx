import { useEffect, useState } from 'react';
import { api, post, patch, remove, type Agent, type Sandbox } from '../lib/api';
import {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogClose,
} from './ui/dialog';
import { Tabs, TabsList, TabsTrigger, TabsContent } from './ui/tabs';
import { Switch } from './ui/switch';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Badge } from './ui/badge';
import { accountChangedEvent } from './Sidebar';

type Item = {
  id: string;
  name?: string;
  label?: string;
  url?: string;
  enabled?: boolean;
  active?: boolean;
  configJson?: string;
  endpoint?: string;
  status?: string;
  exposedToolsJson?: string;
  tokenPrefix?: string;
  agentProfileId?: string;
  createdAt?: string;
  toolName?: string;
  decision?: string;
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
  const [connectorRevision, setConnectorRevision] = useState(0);
  const [theme, setTheme] = useState(
    () => localStorage.getItem('theme') || 'Dark',
  );
  const [email, setEmail] = useState(''),
    [password, setPassword] = useState(''),
    [name, setName] = useState(''),
    [signed, setSigned] = useState('');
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
  useEffect(() => {
    document.documentElement.dataset.theme = theme.toLowerCase();
    localStorage.setItem('theme', theme);
  }, [theme]);
  async function load() {
    try {
      const [session, t, m, p, w, l] = await Promise.all([
        api<{ user?: { email: string } } | null>('/auth/get-session'),
        api<{ tokens: Item[] }>('/settings/tokens'),
        api<{ remoteMcps: Item[] }>('/tools/remote-mcps'),
        api<{ plugins: Item[] }>('/tools/plugins'),
        api<{ providers: Item[] }>('/tools/web-search'),
        api<{ logs: Item[] }>('/audit-logs'),
      ]);
      setSigned(session?.user?.email || '');
      setTokens(t.tokens);
      setMcps(m.remoteMcps);
      setPlugins(p.plugins);
      setProviders(w.providers);
      setLogs(l.logs);
    } catch (e) {
      onError(String(e));
    }
  }
  useEffect(() => {
    void load();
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
        const result = await api<{ connectors: Item[] }>('/connectors', {
          signal: controller.signal,
        });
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
      typeof EventSource === 'undefined' ? undefined : new EventSource('/api/events');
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
            style={{ display: 'flex', width: '100%', minWidth: 0 }}
          >
            <div className="settingsnav">
              <DialogTitle>Settings</DialogTitle>
              <DialogDescription className="muted">
                Manage your workspace
              </DialogDescription>
              <TabsList aria-label="Settings sections">
                {['Account', 'Appearance', 'Tools', 'Connectors'].map((tab) => (
                  <TabsTrigger key={tab} value={tab}>
                    {tab}
                  </TabsTrigger>
                ))}
              </TabsList>
            </div>
            <div
              className="settingscontent scrollmodal"
              style={{ minWidth: 0, overflowY: 'auto', maxHeight: '90vh' }}
            >
              <div className="modalhead justify-end">
                <DialogClose aria-label="Close settings">×</DialogClose>
              </div>
              <TabsContent value="Account" className="space-y-2">
                <h3>Account</h3>
                <p>
                  {signed
                    ? `Signed in as ${signed}`
                    : 'Sign in or create an account'}
                </p>
                {signed ? (
                  <Button
                    onClick={() => void runAccountAction(() => post('/auth/sign-out'))}
                  >
                    Sign out
                  </Button>
                ) : (
                  <>
                    <Input
                      aria-label="Name"
                      placeholder="Name (for sign up)"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                    />
                    <Input
                      aria-label="Email"
                      type="email"
                      placeholder="Email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                    <Input
                      aria-label="Password"
                      type="password"
                      placeholder="Password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                    <Button
                      onClick={() =>
                        void runAccountAction(() =>
                          post('/auth/sign-in/email', { email, password }),
                        )
                      }
                    >
                      Sign in
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() =>
                        void runAccountAction(() =>
                          post('/auth/sign-up/email', {
                            email,
                            password,
                            name,
                          }),
                        )
                      }
                    >
                      Sign up
                    </Button>
                  </>
                )}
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
                        void run(() => remove(`/settings/tokens/${t.id}`))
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
                      const r = await post<{ secret: string }>(
                        '/settings/tokens',
                        { agentProfileId: agentId, label },
                      );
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
                <h3>Harness Login &amp; Sandboxes</h3>
                {['antigravity', 'opencode', 'codex', 'fx'].map((h) => {
                  const s = sandboxes.find((x) => x.harness === h);
                  return (
                    <div key={h}>
                      <div className="settingrow">
                        <span>
                          {h} · <Badge>{s?.status || 'unknown'}</Badge> ·{' '}
                          {s?.authStatus || 'Login status unavailable'}
                        </span>
                        <span>
                          <Button
                            variant="secondary"
                            disabled={s?.status === 'running'}
                            onClick={() =>
                              void run(() => post(`/sandboxes/${h}/start`))
                            }
                          >
                            Start
                          </Button>
                          <Button
                            variant="secondary"
                            disabled={s?.status !== 'running'}
                            onClick={() =>
                              void run(() => post(`/sandboxes/${h}/stop`))
                            }
                          >
                            Stop
                          </Button>
                          <Button
                            onClick={() =>
                              void run(async () => {
                                const r = await post<Record<string, unknown>>(
                                  `/sandboxes/${h}/login`,
                                );
                                setLoginOutput((current) => ({
                                  ...current,
                                  [h]: JSON.stringify(r, null, 2),
                                }));
                              })
                            }
                          >
                            Login
                          </Button>
                        </span>
                      </div>
                      {loginOutput[h] && <pre>{loginOutput[h]}</pre>}
                    </div>
                  );
                })}
              </TabsContent>
              <TabsContent value="Appearance">
                <h3>Appearance</h3>
                <p>Choose how Erneste looks on this device.</p>
                <div className="themechoices">
                  {['Dark', 'Light', 'System'].map((t) => (
                    <Button
                      key={t}
                      variant={
                        theme.toLowerCase() === t.toLowerCase()
                          ? 'default'
                          : 'secondary'
                      }
                      aria-pressed={theme.toLowerCase() === t.toLowerCase()}
                      onClick={() => setTheme(t)}
                    >
                      {t}
                    </Button>
                  ))}
                </div>
              </TabsContent>
              <TabsContent value="Tools" className="space-y-2">
                <h3>Remote MCP Servers</h3>
                <Input
                  aria-label="Server name"
                  placeholder="Name"
                  value={serverName}
                  onChange={(e) => setServerName(e.target.value)}
                />
                <Input
                  aria-label="Server URL"
                  placeholder="URL"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                />
                <Button
                  disabled={!serverName.trim() || !url.trim()}
                  onClick={() =>
                    void run(async () => {
                      await post('/tools/remote-mcps', {
                        name: serverName,
                        url,
                      });
                      setServerName('');
                      setUrl('');
                    })
                  }
                >
                  Add server
                </Button>
                {mcps.map((m) => (
                  <div className="settingrow" key={m.id}>
                    <span>
                      {m.name}
                      <br />
                      <small>{m.url}</small>
                    </span>
                    <span>
                      {toggle(
                        `Enable ${m.name}`,
                        !!m.enabled,
                        (enabled) =>
                          void run(() =>
                            patch(`/tools/remote-mcps/${m.id}`, { enabled }),
                          ),
                      )}{' '}
                      <Button
                        variant="secondary"
                        onClick={() =>
                          void run(() => remove(`/tools/remote-mcps/${m.id}`))
                        }
                      >
                        Delete
                      </Button>
                    </span>
                  </div>
                ))}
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
                            patch(`/tools/plugins/${p.id}`, { enabled }),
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
                            patch(`/tools/plugins/${p.id}`, { configJson }),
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
                <h3>Web Search Providers</h3>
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
                            patch(`/tools/web-search/${p.id}`, {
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
                    <Button
                      variant="secondary"
                      onClick={() =>
                        void run(() =>
                          patch(`/tools/web-search/${p.id}`, {
                            endpoint: endpoints[p.id] ?? p.endpoint,
                          }),
                        )
                      }
                    >
                      Save endpoint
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
                        void runConnectorAction(() => remove(`/connectors/${c.id}`))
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
                      const r = await post<{ pairingToken: string }>(
                        '/connectors',
                        { name: connectorName },
                      );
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
            </div>
          </Tabs>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}
