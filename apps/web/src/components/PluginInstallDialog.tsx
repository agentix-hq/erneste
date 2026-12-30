import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, ShieldAlert, ShieldCheck, ShieldX, X } from 'lucide-react';
import {
  ernesteApi,
  type PluginCatalogField,
  type PluginCatalogGroup,
  type PluginCatalogItem,
  type PluginInstallPreview,
} from '../lib/api';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
} from './ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Badge } from './ui/badge';

import {
  canInstallPreview,
  resolveSelectedCatalogItem,
  selectCatalogPlugin,
  UNSIGNED_HOST_PROCESS_WARNING,
} from '../lib/plugin-install';

export {
  canInstallPreview,
  resolveSelectedCatalogItem,
  selectCatalogPlugin,
  UNSIGNED_HOST_PROCESS_WARNING,
  type PluginInstallSelection,
} from '../lib/plugin-install';

export interface PluginInstallDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onInstalled: () => void | Promise<void>;
  proxies?: Array<{ id: string; name: string }>;
}

export function PluginInstallDialog({
  open,
  onOpenChange,
  onInstalled,
  proxies = [],
}: PluginInstallDialogProps) {
  const [tab, setTab] = useState<'browse' | 'configure'>('browse');
  const [groups, setGroups] = useState<PluginCatalogGroup[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [catalogError, setCatalogError] = useState('');

  const [selectedRegistryId, setSelectedRegistryId] = useState('');
  const [selectedPluginId, setSelectedPluginId] = useState('');
  const [configValues, setConfigValues] = useState<Record<string, string>>({});
  const [secretValues, setSecretValues] = useState<Record<string, string>>({});
  const [proxyRef, setProxyRef] = useState('');

  const [preview, setPreview] = useState<PluginInstallPreview | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [approveUnsigned, setApproveUnsigned] = useState(false);

  const [installing, setInstalling] = useState(false);
  const [installError, setInstallError] = useState('');

  const loadCatalog = useCallback(async () => {
    setLoadingCatalog(true);
    setCatalogError('');
    try {
      const res = await ernesteApi.pluginCatalog.list();
      const nextGroups = res.groups ?? [];
      setGroups(nextGroups);
      setSelectedRegistryId((curReg) => {
        if (curReg && nextGroups.some((g) => g.registryId === curReg)) return curReg;
        const firstNonEmpty = nextGroups.find((g) => g.plugins.length > 0) ?? nextGroups[0];
        return firstNonEmpty?.registryId ?? '';
      });
    } catch (err) {
      setCatalogError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingCatalog(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setTab('browse');
    setInstallError('');
    setPreviewError('');
    setApproveUnsigned(false);
    void loadCatalog();
  }, [open, loadCatalog]);

  const selectedGroup = useMemo(
    () => groups.find((g) => g.registryId === selectedRegistryId) ?? null,
    [groups, selectedRegistryId],
  );

  useEffect(() => {
    if (!selectedGroup) {
      if (selectedPluginId) setSelectedPluginId('');
      return;
    }
    if (!selectedGroup.plugins.some((p) => p.pluginId === selectedPluginId)) {
      setSelectedPluginId(selectedGroup.plugins[0]?.pluginId ?? '');
    }
  }, [selectedGroup, selectedPluginId]);

  const selectedItem = useMemo(
    () => resolveSelectedCatalogItem(groups, selectedRegistryId, selectedPluginId),
    [groups, selectedRegistryId, selectedPluginId],
  );

  // Reset field values when the selected (registryId, pluginId) changes.
  useEffect(() => {
    const defaults: Record<string, string> = {};
    for (const field of selectedItem?.configFields ?? []) {
      if (field.default !== undefined) defaults[field.name] = field.default;
    }
    setConfigValues(defaults);
    setSecretValues({});
    setApproveUnsigned(false);
    setInstallError('');
  }, [selectedRegistryId, selectedPluginId, selectedItem]);

  // Run install preview automatically whenever a plugin is selected on the Configure tab.
  useEffect(() => {
    if (!open || tab !== 'configure' || !selectedRegistryId || !selectedPluginId) {
      setPreview(null);
      setPreviewError('');
      return;
    }
    let cancelled = false;
    setLoadingPreview(true);
    setPreviewError('');
    setPreview(null);
    setApproveUnsigned(false);

    ernesteApi.pluginInstall
      .preview({
        registryId: selectedRegistryId,
        pluginId: selectedPluginId,
        version: selectedItem?.version,
      })
      .then((res) => {
        if (!cancelled) setPreview(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setPreviewError(err instanceof Error ? err.message : String(err));
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingPreview(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, tab, selectedRegistryId, selectedPluginId, selectedItem?.version]);

  const configFields: PluginCatalogField[] =
    preview?.configFields ?? selectedItem?.configFields ?? [];
  const secretFields: PluginCatalogField[] =
    preview?.secretFields ?? selectedItem?.secretFields ?? [];

  const installAllowed =
    !loadingPreview && !installing && canInstallPreview(preview, approveUnsigned);

  function handleSelectCard(item: PluginCatalogItem) {
    const next = selectCatalogPlugin(item);
    setSelectedRegistryId(next.registryId);
    setSelectedPluginId(next.pluginId);
    setTab(next.tab);
  }

  async function handleInstall() {
    if (!preview || !installAllowed) return;
    setInstalling(true);
    setInstallError('');
    try {
      await ernesteApi.pluginInstall.install({
        registryId: selectedRegistryId,
        pluginId: selectedPluginId,
        version: preview.version,
        config: configValues,
        secrets: secretValues,
        proxyRef: proxyRef || null,
        approveUnsigned:
          preview.trustState === 'unsigned_requires_approval'
            ? Boolean(preview.alreadyApproved || approveUnsigned)
            : undefined,
        expectedSha256: preview.sha256,
      });
      await onInstalled();
      onOpenChange(false);
    } catch (err) {
      setInstallError(err instanceof Error ? err.message : String(err));
    } finally {
      setInstalling(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPortal>
        <DialogOverlay />
        <DialogContent className="max-h-[85vh] w-[min(760px,92vw)] overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--bg)] p-6 shadow-xl">
          <div className="mb-4 flex items-start justify-between gap-4">
            <div>
              <DialogTitle className="text-lg">Install Plugin</DialogTitle>
              <DialogDescription className="text-sm text-[var(--muted-foreground)]">
                Browse configured plugin registries, configure fields, and review trust verification before installing.
              </DialogDescription>
            </div>
            <DialogClose
              aria-label="Close install plugin dialog"
              className="rounded p-1 text-[var(--muted-foreground)] hover:bg-white/5 hover:text-[var(--text)]"
            >
              <X size={18} />
            </DialogClose>
          </div>

          <Tabs
            value={tab}
            onValueChange={(v) => setTab(v === 'configure' ? 'configure' : 'browse')}
          >
            <div className="mb-4 flex items-center justify-between gap-2">
              <TabsList className="inline-flex rounded-md border border-[var(--border)] bg-[var(--panel)] p-1">
                <TabsTrigger value="browse">Browse</TabsTrigger>
                <TabsTrigger value="configure">Configure</TabsTrigger>
              </TabsList>
              {tab === 'browse' && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={loadingCatalog}
                  onClick={() => void loadCatalog()}
                >
                  <RefreshCw size={14} className={loadingCatalog ? 'animate-spin' : ''} />
                  Refresh
                </Button>
              )}
            </div>

            <TabsContent value="browse" className="space-y-4">
              {catalogError && (
                <div className="rounded-md border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-300">
                  {catalogError}
                </div>
              )}
              {loadingCatalog && groups.length === 0 ? (
                <p className="text-sm text-[var(--muted-foreground)]">Loading plugin catalog…</p>
              ) : groups.length === 0 ? (
                <p className="text-sm text-[var(--muted-foreground)]">
                  No plugin registries configured yet. Add a registry in Settings → Plugins → Registries &amp; Trust.
                </p>
              ) : (
                groups.map((group) => (
                  <div key={group.registryId} className="space-y-2">
                    <div className="flex items-baseline justify-between gap-2 border-b border-[var(--border)] pb-1">
                      <h4 className="font-medium">{group.registryName}</h4>
                      <span className="truncate font-mono text-xs text-[var(--muted-foreground)]">
                        {group.registrySource}
                      </span>
                    </div>
                    {group.plugins.length === 0 ? (
                      <p className="text-xs text-[var(--muted-foreground)]">
                        No plugins listed in this registry.
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        {group.plugins.map((item) => (
                          <button
                            key={`${group.registryId}:${item.pluginId}`}
                            type="button"
                            onClick={() => handleSelectCard(item)}
                            className="flex flex-col items-start gap-2 rounded-md border border-[var(--border)] bg-[var(--card)] p-3 text-left transition-colors hover:border-[var(--accent)]"
                          >
                            <div className="flex w-full items-start justify-between gap-2">
                              <span className="font-medium">{item.name || item.pluginId}</span>
                              <span className="shrink-0 font-mono text-xs text-[var(--muted-foreground)]">
                                v{item.version}
                              </span>
                            </div>
                            {item.description && (
                              <p className="line-clamp-2 text-xs text-[var(--muted-foreground)]">
                                {item.description}
                              </p>
                            )}
                            <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-1">
                              <Badge
                                className={
                                  item.signed
                                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                                    : 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                                }
                              >
                                {item.signed ? 'Signed' : 'Unsigned'}
                              </Badge>
                              <Badge className="text-[10px]">{group.registryName}</Badge>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}
            </TabsContent>

            <TabsContent value="configure" className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-sm">
                  <span>Registry</span>
                  <select
                    aria-label="Plugin registry"
                    value={selectedRegistryId}
                    onChange={(e) => setSelectedRegistryId(e.target.value)}
                    className="rounded-md border border-[var(--border)] bg-[var(--card)] px-2.5 py-1.5 text-sm"
                  >
                    {groups.length === 0 && <option value="">No registries available</option>}
                    {groups.map((g) => (
                      <option key={g.registryId} value={g.registryId}>
                        {g.registryName}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1 text-sm">
                  <span>Plugin</span>
                  <select
                    aria-label="Plugin"
                    value={selectedPluginId}
                    onChange={(e) => setSelectedPluginId(e.target.value)}
                    className="rounded-md border border-[var(--border)] bg-[var(--card)] px-2.5 py-1.5 text-sm"
                  >
                    {(!selectedGroup || selectedGroup.plugins.length === 0) && (
                      <option value="">No plugins in registry</option>
                    )}
                    {selectedGroup?.plugins.map((p) => (
                      <option key={p.pluginId} value={p.pluginId}>
                        {p.name || p.pluginId} ({p.pluginId}@{p.version})
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {configFields.length > 0 && (
                <div className="space-y-2 rounded-md border border-[var(--border)] bg-[var(--card)] p-3">
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">
                    Configuration
                  </h4>
                  {configFields.map((field) => {
                    const isBool = (field as { type?: string }).type === 'boolean' || field.name === 'allowInsecureSsl';
                    if (isBool) {
                      const checked = (configValues[field.name] ?? field.default ?? 'false').toLowerCase() === 'true';
                      return (
                        <label
                          key={field.name}
                          className="flex cursor-pointer items-center justify-between gap-3 rounded-md border border-[var(--border)] bg-[var(--bg)]/50 px-3 py-2 text-sm"
                        >
                          <span className="min-w-0">
                            <span className="block font-medium text-[var(--text)]">{field.name}</span>
                            {field.description && (
                              <span className="block text-xs text-[var(--muted-foreground)]">{field.description}</span>
                            )}
                          </span>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setConfigValues((cur) => ({ ...cur, [field.name]: e.target.checked ? 'true' : 'false' }))
                            }
                            className="h-4 w-4 shrink-0 accent-[var(--accent)]"
                          />
                        </label>
                      );
                    }
                    return (
                      <label key={field.name} className="flex flex-col gap-1 text-sm">
                        <span>
                          {field.name}
                          {field.required && <span className="ml-1 text-red-400">*</span>}
                        </span>
                        <Input
                          value={configValues[field.name] ?? ''}
                          placeholder={field.description || field.default || field.name}
                          onChange={(e) =>
                            setConfigValues((cur) => ({ ...cur, [field.name]: e.target.value }))
                          }
                        />
                      </label>
                    );
                  })}
                </div>
              )}

              {secretFields.length > 0 && (
                <div className="space-y-2 rounded-md border border-[var(--border)] bg-[var(--card)] p-3">
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">
                    Secrets
                  </h4>
                  {secretFields.map((field) => (
                    <label key={field.name} className="flex flex-col gap-1 text-sm">
                      <span>
                        {field.name}
                        {field.required && <span className="ml-1 text-red-400">*</span>}
                      </span>
                      <Input
                        type="password"
                        value={secretValues[field.name] ?? ''}
                        placeholder={field.description || field.name}
                        onChange={(e) =>
                          setSecretValues((cur) => ({ ...cur, [field.name]: e.target.value }))
                        }
                      />
                    </label>
                  ))}
                </div>
              )}

              {proxies.length > 0 && (
                <label className="flex flex-col gap-1 text-sm">
                  <span>Proxy (optional)</span>
                  <select
                    aria-label="Plugin proxy"
                    value={proxyRef}
                    onChange={(e) => setProxyRef(e.target.value)}
                    className="rounded-md border border-[var(--border)] bg-[var(--card)] px-2.5 py-1.5 text-sm"
                  >
                    <option value="">Direct (no proxy)</option>
                    {proxies.map((px) => (
                      <option key={px.id} value={px.id}>
                        {px.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {/* Review & Install Trust Panel */}
              <div className="space-y-3 rounded-md border border-[var(--border)] bg-[var(--panel)] p-3">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">
                  Review &amp; Install
                </h4>

                {loadingPreview && (
                  <p className="text-sm text-[var(--muted-foreground)]">
                    Verifying artifact hash and signature…
                  </p>
                )}

                {previewError && (
                  <div className="rounded-md border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-300">
                    {previewError}
                  </div>
                )}

                {preview && preview.trustState === 'verified' && (
                  <div className="space-y-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm">
                    <div className="flex items-center gap-2">
                      <ShieldCheck size={16} className="text-emerald-400" />
                      <Badge className="border-emerald-500/40 bg-emerald-500/20 text-emerald-300">
                        Verified Publisher
                      </Badge>
                      {preview.publisherName && (
                        <span className="font-medium text-emerald-200">
                          {preview.publisherName}
                        </span>
                      )}
                      {preview.keyId && (
                        <span className="font-mono text-xs text-emerald-300/80">
                          ({preview.keyId})
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[var(--muted-foreground)]">
                      SHA-256:{' '}
                      <code className="break-all font-mono text-[var(--text)]">
                        {preview.sha256}
                      </code>
                    </div>
                  </div>
                )}

                {preview && preview.trustState === 'unsigned_requires_approval' && (
                  <div className="space-y-2.5 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
                    <div className="flex items-center gap-2 text-amber-300">
                      <ShieldAlert size={16} />
                      <span className="font-semibold">
                        Unsigned Plugin — Explicit Approval Required
                      </span>
                    </div>
                    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
                      <dt className="text-[var(--muted-foreground)]">Registry</dt>
                      <dd className="truncate font-mono">{preview.registrySource}</dd>
                      <dt className="text-[var(--muted-foreground)]">Plugin</dt>
                      <dd className="font-mono">
                        {preview.pluginId}@{preview.version}
                      </dd>
                      <dt className="text-[var(--muted-foreground)]">SHA-256</dt>
                      <dd className="break-all font-mono">{preview.sha256}</dd>
                      {preview.requestedAccess && preview.requestedAccess.length > 0 && (
                        <>
                          <dt className="text-[var(--muted-foreground)]">Requested access</dt>
                          <dd>
                            <ul className="list-disc pl-4">
                              {preview.requestedAccess.map((item) => (
                                <li key={item}>{item}</li>
                              ))}
                            </ul>
                          </dd>
                        </>
                      )}
                    </dl>
                    <p className="rounded bg-black/20 p-2 text-xs text-amber-200">
                      {UNSIGNED_HOST_PROCESS_WARNING}
                    </p>
                    {preview.alreadyApproved ? (
                      <p className="text-xs text-emerald-300">
                        This exact unsigned artifact hash is already approved.
                      </p>
                    ) : (
                      <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-amber-100">
                        <input
                          type="checkbox"
                          checked={approveUnsigned}
                          onChange={(e) => setApproveUnsigned(e.target.checked)}
                        />
                        <span>I approve installing this exact unsigned artifact hash</span>
                      </label>
                    )}
                  </div>
                )}

                {preview &&
                  (preview.trustState === 'blocked_hash_mismatch' ||
                    preview.trustState === 'blocked_invalid_signature') && (
                    <div className="space-y-2 rounded-md border border-red-500/50 bg-red-500/15 p-3 text-sm text-red-200">
                      <div className="flex items-center gap-2 font-semibold text-red-300">
                        <ShieldX size={16} />
                        <span>
                          Installation Blocked (
                          {preview.trustState === 'blocked_hash_mismatch'
                            ? 'Hash Mismatch'
                            : 'Invalid Signature'}
                          )
                        </span>
                      </div>
                      {preview.reason && <p className="text-xs">{preview.reason}</p>}
                      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
                        <dt className="text-red-300/80">Computed SHA-256</dt>
                        <dd className="break-all font-mono">{preview.sha256}</dd>
                        {preview.expectedSha256 && (
                          <>
                            <dt className="text-red-300/80">Expected SHA-256</dt>
                            <dd className="break-all font-mono">{preview.expectedSha256}</dd>
                          </>
                        )}
                      </dl>
                    </div>
                  )}
              </div>

              {installError && (
                <div className="rounded-md border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-300">
                  {installError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => onOpenChange(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  disabled={!installAllowed}
                  onClick={() => void handleInstall()}
                >
                  {installing ? 'Installing…' : 'Install plugin'}
                </Button>
              </div>
            </TabsContent>
          </Tabs>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}
