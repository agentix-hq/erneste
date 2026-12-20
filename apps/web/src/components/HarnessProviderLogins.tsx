import { useCallback, useEffect, useState } from 'react';
import { Plus, Pencil, Trash2, RefreshCw, ExternalLink, AlertTriangle } from 'lucide-react';
import {
  ernesteApi,
  type ProviderLoginAuthKind,
  type ProviderLoginDependent,
  type ProviderLoginHarness,
  type ProviderLoginItem,
  type ProviderLoginStatus,
} from '../lib/api';
import {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from './ui/dialog';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Badge } from './ui/badge';

const PROVIDER_PRESETS = [
  { value: 'openai', label: 'OpenAI' },
  { value: 'anthropic', label: 'Anthropic' },
  { value: 'google', label: 'Google' },
  { value: 'openrouter', label: 'OpenRouter' },
  { value: 'custom', label: 'Custom' },
] as const;

type AuthFlowInfo = {
  started: boolean;
  message: string;
  url?: string;
};

function statusPillProps(status: ProviderLoginStatus): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'connected':
      return {
        label: 'Connected',
        className: 'border border-emerald-500/30 bg-emerald-500/15 text-emerald-400',
      };
    case 'error':
      return {
        label: 'Error',
        className: 'border border-red-500/30 bg-red-500/15 text-red-400',
      };
    case 'disconnected':
    case 'expired':
    default:
      return {
        label: 'Reconnect needed',
        className: 'border border-amber-500/30 bg-amber-500/15 text-amber-400',
      };
  }
}

function authKindLabel(authKind: ProviderLoginAuthKind): string {
  return authKind === 'oauth_native' ? 'Native Sign-In' : 'API Key';
}

function supportsNativeAuth(harness: ProviderLoginHarness): boolean {
  return harness === 'pi' || harness === 'opencode';
}

export function HarnessProviderLogins({
  harness,
  onError,
}: {
  harness: ProviderLoginHarness;
  onError: (message: string) => void;
}) {
  const [logins, setLogins] = useState<ProviderLoginItem[]>([]);
  const [loading, setLoading] = useState(false);

  // Create dialog state
  const [createOpen, setCreateOpen] = useState(false);
  const [createLabel, setCreateLabel] = useState('');
  const [createPreset, setCreatePreset] = useState<string>('openai');
  const [createCustomProvider, setCreateCustomProvider] = useState('');
  const [createAuthKind, setCreateAuthKind] = useState<ProviderLoginAuthKind>(
    supportsNativeAuth(harness) ? 'oauth_native' : 'api_key',
  );
  const [createSecret, setCreateSecret] = useState('');
  const [createBaseUrl, setCreateBaseUrl] = useState('');
  const [createSubmitting, setCreateSubmitting] = useState(false);
  const [createAuthFlow, setCreateAuthFlow] = useState<AuthFlowInfo | null>(null);

  // Edit dialog state
  const [editing, setEditing] = useState<ProviderLoginItem | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editProvider, setEditProvider] = useState('');
  const [editSecret, setEditSecret] = useState('');
  const [editBaseUrl, setEditBaseUrl] = useState('');
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [editAuthFlow, setEditAuthFlow] = useState<AuthFlowInfo | null>(null);

  // Remove confirmation dialog state
  const [removing, setRemoving] = useState<ProviderLoginItem | null>(null);
  const [dependents, setDependents] = useState<ProviderLoginDependent[]>([]);
  const [loadingDependents, setLoadingDependents] = useState(false);
  const [removeSubmitting, setRemoveSubmitting] = useState(false);

  const loadLogins = useCallback(async () => {
    setLoading(true);
    try {
      const res = await ernesteApi.providerLogins.list(harness);
      setLogins(res.logins ?? []);
    } catch (err) {
      onError(String(err));
    } finally {
      setLoading(false);
    }
  }, [harness, onError]);

  useEffect(() => {
    void loadLogins();
  }, [loadLogins]);

  function openCreateDialog() {
    setCreateLabel('');
    setCreatePreset('openai');
    setCreateCustomProvider('');
    setCreateAuthKind(supportsNativeAuth(harness) ? 'oauth_native' : 'api_key');
    setCreateSecret('');
    setCreateBaseUrl('');
    setCreateAuthFlow(null);
    setCreateOpen(true);
  }

  function openEditDialog(item: ProviderLoginItem) {
    setEditing(item);
    setEditLabel(item.label);
    setEditProvider(item.provider);
    setEditSecret('');
    setEditBaseUrl(item.baseUrl ?? '');
    setEditAuthFlow(null);
  }

  async function openRemoveDialog(item: ProviderLoginItem) {
    setRemoving(item);
    setDependents([]);
    setLoadingDependents(true);
    try {
      const res = await ernesteApi.providerLogins.dependents(harness, item.id);
      setDependents(res.dependents ?? []);
    } catch (err) {
      onError(String(err));
    } finally {
      setLoadingDependents(false);
    }
  }

  async function handleCreate() {
    const provider =
      createPreset === 'custom' ? createCustomProvider.trim() : createPreset;
    const label = createLabel.trim();
    if (!label || !provider) return;

    setCreateSubmitting(true);
    try {
      const payload: {
        provider: string;
        label: string;
        authKind: ProviderLoginAuthKind;
        secret?: string;
        baseUrl?: string;
      } = {
        provider,
        label,
        authKind: createAuthKind,
      };
      if (createAuthKind === 'api_key' && createSecret.trim()) {
        payload.secret = createSecret.trim();
      }
      if (createAuthKind === 'api_key' && createBaseUrl.trim()) {
        payload.baseUrl = createBaseUrl.trim();
      }
      const res = await ernesteApi.providerLogins.create(harness, payload);
      await loadLogins();
      if (res.authFlow?.started || res.authFlow?.message || res.authFlow?.url) {
        setCreateAuthFlow(res.authFlow);
      } else {
        setCreateOpen(false);
      }
    } catch (err) {
      onError(String(err));
    } finally {
      setCreateSubmitting(false);
    }
  }

  async function handleUpdate() {
    if (!editing) return;
    const label = editLabel.trim();
    const provider = editProvider.trim();
    if (!label || !provider) return;

    setEditSubmitting(true);
    try {
      const payload: {
        provider?: string;
        label?: string;
        secret?: string;
        baseUrl?: string | null;
      } = { label, provider };
      if (editing.authKind === 'api_key') {
        if (editSecret.trim()) {
          payload.secret = editSecret.trim();
        }
        payload.baseUrl = editBaseUrl.trim() ? editBaseUrl.trim() : null;
      }
      await ernesteApi.providerLogins.update(harness, editing.id, payload);
      await loadLogins();
      setEditing(null);
    } catch (err) {
      onError(String(err));
    } finally {
      setEditSubmitting(false);
    }
  }

  async function handleReconnect() {
    if (!editing) return;
    setReconnecting(true);
    try {
      const res = await ernesteApi.providerLogins.update(harness, editing.id, {
        reconnect: true,
      });
      await loadLogins();
      if (res.authFlow) {
        setEditAuthFlow(res.authFlow);
      }
    } catch (err) {
      onError(String(err));
    } finally {
      setReconnecting(false);
    }
  }

  async function handleRemove() {
    if (!removing) return;
    setRemoveSubmitting(true);
    try {
      await ernesteApi.providerLogins.remove(
        harness,
        removing.id,
        dependents.length > 0,
      );
      await loadLogins();
      setRemoving(null);
    } catch (err) {
      onError(String(err));
    } finally {
      setRemoveSubmitting(false);
    }
  }

  const effectiveCreateProvider =
    createPreset === 'custom' ? createCustomProvider.trim() : createPreset;
  const canSubmitCreate =
    Boolean(createLabel.trim()) &&
    Boolean(effectiveCreateProvider) &&
    (createAuthKind === 'oauth_native' || Boolean(createSecret.trim()));

  return (
    <div className="harness-detail-section">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h4 className="!m-0">Provider Logins</h4>
        <Button size="sm" onClick={openCreateDialog}>
          <Plus size={14} className="mr-1" />
          New login
        </Button>
      </div>

      {loading && logins.length === 0 ? (
        <p className="text-xs text-[var(--muted-foreground)]">Loading provider logins…</p>
      ) : logins.length === 0 ? (
        <p className="text-xs text-[var(--muted-foreground)]">
          No provider logins configured yet.
        </p>
      ) : (
        <div className="mt-2 divide-y divide-[var(--border)] overflow-hidden rounded-md border border-[var(--border)] bg-[var(--card)]">
          {logins.map((item) => {
            const pill = statusPillProps(item.status);
            return (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-medium text-[var(--text)]">
                      {item.label}
                    </span>
                    <Badge className={pill.className}>{pill.label}</Badge>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[var(--muted-foreground)]">
                    <span className="font-mono">{item.provider}</span>
                    <span>•</span>
                    <span>{authKindLabel(item.authKind)}</span>
                    {item.baseUrl && (
                      <>
                        <span>•</span>
                        <span className="truncate font-mono">{item.baseUrl}</span>
                      </>
                    )}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => openEditDialog(item)}
                  >
                    <Pencil size={12} className="mr-1" />
                    Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void openRemoveDialog(item)}
                  >
                    <Trash2 size={12} className="mr-1" />
                    Remove
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* New Provider Login Dialog */}
      <Dialog open={createOpen} onOpenChange={(open) => !open && setCreateOpen(false)}>
        <DialogPortal>
          <DialogOverlay className="overlay nested-overlay" />
          <DialogContent
            className="modal nested-dialog space-y-4"
            aria-describedby={undefined}
          >
            <DialogTitle>New provider login</DialogTitle>

            {createAuthFlow ? (
              <div className="space-y-3 rounded-md border border-[var(--border)] bg-[var(--card)] p-3 text-xs">
                <p className="text-[var(--text)]">{createAuthFlow.message}</p>
                {createAuthFlow.url && (
                  <a
                    href={createAuthFlow.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded bg-[var(--accent)] px-2.5 py-1.5 font-medium text-white hover:opacity-90"
                  >
                    Open sign-in link
                    <ExternalLink size={12} />
                  </a>
                )}
                <div className="flex justify-end pt-1">
                  <Button size="sm" onClick={() => setCreateOpen(false)}>
                    Done
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-3.5 text-xs">
                <div className="flex flex-col gap-2">
                  <label className="!m-0 block font-medium text-[var(--text)]">Label</label>
                  <Input
                    value={createLabel}
                    onChange={(e) => setCreateLabel(e.target.value)}
                    placeholder="e.g. Work OpenAI, Personal Anthropic"
                  />
                </div>

                <div className="flex flex-col gap-2">
                  <label className="!m-0 block font-medium text-[var(--text)]">Provider</label>
                  <select
                    value={createPreset}
                    onChange={(e) => setCreatePreset(e.target.value)}
                    className="w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--text)]"
                  >
                    {PROVIDER_PRESETS.map((p) => (
                      <option key={p.value} value={p.value}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                  {createPreset === 'custom' && (
                    <Input
                      className="mt-1.5"
                      value={createCustomProvider}
                      onChange={(e) => setCreateCustomProvider(e.target.value)}
                      placeholder="Provider identifier (e.g. mistral, xai)"
                    />
                  )}
                </div>

                <div className="flex flex-col gap-2">
                  <label className="!m-0 block font-medium text-[var(--text)]">Auth Method</label>
                  <select
                    value={createAuthKind}
                    onChange={(e) =>
                      setCreateAuthKind(e.target.value as ProviderLoginAuthKind)
                    }
                    className="w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--text)]"
                  >
                    {supportsNativeAuth(harness) && (
                      <option value="oauth_native">Native Sign-In (OAuth)</option>
                    )}
                    <option value="api_key">API Key</option>
                  </select>
                </div>

                {createAuthKind === 'api_key' && (
                  <>
                    <div className="flex flex-col gap-2">
                      <label className="!m-0 block font-medium text-[var(--text)]">
                        Base URL{' '}
                        <span className="font-normal text-[var(--muted-foreground)]">
                          (optional)
                        </span>
                      </label>
                      <Input
                        type="url"
                        autoComplete="off"
                        value={createBaseUrl}
                        onChange={(e) => setCreateBaseUrl(e.target.value)}
                        placeholder={
                          createPreset === 'custom'
                            ? 'e.g. https://api.example.com/v1'
                            : 'Leave blank for default endpoint'
                        }
                      />
                    </div>

                    <div className="flex flex-col gap-2">
                      <label className="!m-0 block font-medium text-[var(--text)]">API Key</label>
                      <Input
                        type="password"
                        autoComplete="off"
                        value={createSecret}
                        onChange={(e) => setCreateSecret(e.target.value)}
                        placeholder="Enter API key"
                      />
                    </div>
                  </>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <Button
                    variant="secondary"
                    onClick={() => setCreateOpen(false)}
                    disabled={createSubmitting}
                  >
                    Cancel
                  </Button>
                  <Button
                    onClick={() => void handleCreate()}
                    disabled={!canSubmitCreate || createSubmitting}
                  >
                    {createSubmitting ? 'Saving…' : 'Save login'}
                  </Button>
                </div>
              </div>
            )}
          </DialogContent>
        </DialogPortal>
      </Dialog>

      {/* Edit Provider Login Dialog */}
      <Dialog open={Boolean(editing)} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogPortal>
          <DialogOverlay className="overlay nested-overlay" />
          <DialogContent
            className="modal nested-dialog space-y-4"
            aria-describedby={undefined}
          >
            <DialogTitle>Edit provider login</DialogTitle>

            {editing && (
              <div className="flex flex-col gap-3.5 text-xs">
                <div className="flex flex-col gap-2">
                  <label className="!m-0 block font-medium text-[var(--text)]">Label</label>
                  <Input
                    value={editLabel}
                    onChange={(e) => setEditLabel(e.target.value)}
                    placeholder="Login label"
                  />
                </div>

                <div className="flex flex-col gap-2">
                  <label className="!m-0 block font-medium text-[var(--text)]">Provider</label>
                  <Input
                    value={editProvider}
                    onChange={(e) => setEditProvider(e.target.value)}
                    placeholder="Provider identifier"
                  />
                </div>

                {editing.authKind === 'api_key' && (
                  <>
                    <div className="flex flex-col gap-2">
                      <label className="!m-0 block font-medium text-[var(--text)]">
                        Base URL{' '}
                        <span className="font-normal text-[var(--muted-foreground)]">
                          (optional)
                        </span>
                      </label>
                      <Input
                        type="url"
                        autoComplete="off"
                        value={editBaseUrl}
                        onChange={(e) => setEditBaseUrl(e.target.value)}
                        placeholder="e.g. https://api.example.com/v1"
                      />
                    </div>

                    <div className="flex flex-col gap-2">
                      <label className="!m-0 block font-medium text-[var(--text)]">API Key</label>
                      <Input
                        type="password"
                        autoComplete="off"
                        value={editSecret}
                        onChange={(e) => setEditSecret(e.target.value)}
                        placeholder={
                          editing.hasSecret
                            ? 'Configured — leave blank to keep existing'
                            : 'Enter API key'
                        }
                      />
                    </div>
                  </>
                )}

                <div className="rounded-md border border-[var(--border)] bg-[var(--card)] p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--muted-foreground)]">
                      Refresh or re-authenticate this login
                    </span>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={reconnecting}
                      onClick={() => void handleReconnect()}
                    >
                      <RefreshCw size={12} className="mr-1" />
                      {reconnecting ? 'Reconnecting…' : 'Reconnect'}
                    </Button>
                  </div>
                  {editAuthFlow && (
                    <div className="mt-2 space-y-2 border-t border-[var(--border)] pt-2">
                      <p className="text-[var(--text)]">{editAuthFlow.message}</p>
                      {editAuthFlow.url && (
                        <a
                          href={editAuthFlow.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 rounded bg-[var(--accent)] px-2.5 py-1 font-medium text-white hover:opacity-90"
                        >
                          Open sign-in link
                          <ExternalLink size={12} />
                        </a>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <Button
                    variant="secondary"
                    onClick={() => setEditing(null)}
                    disabled={editSubmitting}
                  >
                    Cancel
                  </Button>
                  <Button
                    onClick={() => void handleUpdate()}
                    disabled={!editLabel.trim() || !editProvider.trim() || editSubmitting}
                  >
                    {editSubmitting ? 'Saving…' : 'Save changes'}
                  </Button>
                </div>
              </div>
            )}
          </DialogContent>
        </DialogPortal>
      </Dialog>

      {/* Remove Provider Login Confirmation Dialog */}
      <Dialog open={Boolean(removing)} onOpenChange={(open) => !open && setRemoving(null)}>
        <DialogPortal>
          <DialogOverlay className="overlay nested-overlay" />
          <DialogContent className="modal nested-dialog space-y-4">
            <div>
              <DialogTitle>Remove provider login</DialogTitle>
              <DialogDescription className="mt-1 text-xs">
                {removing
                  ? `Are you sure you want to remove "${removing.label}" (${removing.provider})?`
                  : ''}
              </DialogDescription>
            </div>

            {loadingDependents ? (
              <p className="text-xs text-[var(--muted-foreground)]">
                Checking dependent Agent Profiles and Bots…
              </p>
            ) : dependents.length > 0 ? (
              <div className="space-y-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-xs">
                <div className="flex items-center gap-1.5 font-medium text-amber-400">
                  <AlertTriangle size={14} />
                  <span>
                    {dependents.length} dependent{' '}
                    {dependents.length === 1 ? 'profile or bot uses' : 'profiles or bots use'}{' '}
                    this harness
                  </span>
                </div>
                <p className="text-[var(--muted-foreground)]">
                  Removing this provider login may disrupt the following Agent Profiles or Bots:
                </p>
                <ul className="space-y-1.5 pt-1">
                  {dependents.map((dep) => (
                    <li
                      key={`${dep.kind}-${dep.id}`}
                      className="flex items-center justify-between gap-2 rounded bg-[var(--card)] px-2 py-1"
                    >
                      <span className="truncate font-medium text-[var(--text)]">
                        {dep.name}
                      </span>
                      <Badge>{dep.kind === 'bot' ? 'Bot' : 'Agent'}</Badge>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div className="flex justify-end gap-2 pt-1">
              <Button
                variant="secondary"
                onClick={() => setRemoving(null)}
                disabled={removeSubmitting}
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                onClick={() => void handleRemove()}
                disabled={loadingDependents || removeSubmitting}
              >
                {removeSubmitting
                  ? 'Removing…'
                  : dependents.length > 0
                    ? 'Remove anyway'
                    : 'Remove login'}
              </Button>
            </div>
          </DialogContent>
        </DialogPortal>
      </Dialog>
    </div>
  );
}
