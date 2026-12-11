import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import {
  ernesteApi,
  type Agent,
  type DirectApiProvider,
  type RouterConfig,
  type RouterPresetConfig,
  type Sandbox,
} from '../lib/api';
import {
  resolveEffectiveExecutionModel,
  type AgentModelOverride,
  type RouterLocalityPolicy,
} from '../../../../packages/shared/src/index';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
} from './ui/dialog';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Textarea } from './ui/textarea';
import { ComposerPicker } from './ComposerPicker';
import { MultiSelect } from './ui/multi-select';

export function RouterModal({
  router,
  agents,
  sandboxes,
  directProviders,
  onClose,
  onSaved,
  onError,
}: {
  router?: RouterConfig;
  agents: Agent[];
  sandboxes: Sandbox[];
  directProviders: DirectApiProvider[];
  onClose: () => void;
  onSaved: () => void;
  onError: (msg: string) => void;
}) {
  const [name, setName] = useState(router?.name ?? '');
  const [description, setDescription] = useState(router?.description ?? '');
  const [instructions, setInstructions] = useState(router?.instructions ?? '');
  const [engineType, setEngineType] = useState<'harness' | 'direct-openai' | 'jev'>(
    router?.engineType ?? 'harness',
  );
  const [harness, setHarness] = useState(router?.harness ?? 'codex');
  const [model, setModel] = useState(router?.model ?? '');
  const [directProviderId, setDirectProviderId] = useState(router?.directProviderId ?? '');
  const [whitelistAgentIds, setWhitelistAgentIds] = useState<string[]>(
    router?.whitelistAgentIds ?? [],
  );
  const [blacklistAgentIds, setBlacklistAgentIds] = useState<string[]>(
    router?.blacklistAgentIds ?? [],
  );
  const [fallbackAgentId, setFallbackAgentId] = useState(router?.fallbackAgentId ?? '');
  const [busy, setBusy] = useState(false);

  const openAiProviders = directProviders.filter((p) => p.kind === 'openai' && p.enabled);
  const jevProviders = directProviders.filter((p) => p.kind === 'jev' && p.enabled);
  const selectedOpenAi = openAiProviders.find((p) => p.id === directProviderId);

  const agentGroups = [
    {
      heading: 'Agents',
      options: agents.map((a) => ({ label: a.name, value: a.id, hint: a.id })),
    },
  ];

  async function save() {
    setBusy(true);
    try {
      const payload = {
        name: name.trim(),
        description: description.trim(),
        instructions: instructions.trim(),
        engineType,
        harness,
        model,
        directProviderId: engineType === 'harness' ? null : directProviderId || null,
        whitelistAgentIds,
        blacklistAgentIds,
        fallbackAgentId: fallbackAgentId || null,
        enabled: router?.enabled ?? true,
      };
      if (router) {
        await ernesteApi.routers.update(router.id, payload);
      } else {
        await ernesteApi.routers.create(payload);
      }
      onSaved();
    } catch (err) {
      onError(String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogPortal>
        <DialogOverlay className="overlay nested-overlay" />
        <DialogContent aria-describedby={undefined} className="modal scrollmodal dialogcontent nested-dialog">
          <div className="modalhead">
            <DialogTitle>{router ? 'Edit Router' : 'Add Router'}</DialogTitle>
            <DialogClose aria-label="Close" disabled={busy}>
              <X size={16} />
            </DialogClose>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim() && !busy) void save();
            }}
          >
            <fieldset disabled={busy} className="space-y-3">
              <label>
                Name
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Default Smart Router"
                  required
                />
              </label>
              <label>
                Description
                <Textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Routes incoming prompts to the best specialized agent"
                />
              </label>
              <label>
                Extra Instructions
                <Textarea
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  placeholder="Optional routing rules (e.g. prefer Kleinanzeigen for shopping/listings, Smart Home for IoT)..."
                />
              </label>

              <div className="my-3 flex items-center justify-between gap-4 text-[var(--muted)]">
                <label htmlFor="router-engine-type" className="m-0! text-sm">
                  Routing Engine
                </label>
                <select
                  id="router-engine-type"
                  className="mt-0! w-auto!"
                  value={engineType}
                  onChange={(e) =>
                    setEngineType(e.target.value as 'harness' | 'direct-openai' | 'jev')
                  }
                >
                  <option value="harness">Upstream Model (Harness)</option>
                  <option value="direct-openai">Direct API (OpenAI-Compatible)</option>
                  <option value="jev">Decision Model (Jev API)</option>
                </select>
              </div>

              {engineType === 'harness' && (
                <div className="my-3 flex items-center justify-between gap-4 text-[var(--muted)]">
                  <span className="text-sm">Upstream model</span>
                  <ComposerPicker
                    profileMode
                    session={{
                      harness,
                      model,
                      thinkingLevel: 'Low',
                      contextTier: 'compact',
                    }}
                    sandboxes={sandboxes}
                    onChange={(changes) => {
                      if (changes.harness !== undefined) setHarness(changes.harness);
                      if (changes.model !== undefined) setModel(changes.model);
                    }}
                  />
                </div>
              )}

              {engineType === 'direct-openai' && (
                <div className="space-y-2 rounded-md border border-[var(--border)] bg-[var(--card)] p-3">
                  <label className="m-0! block text-xs">
                    OpenAI-Compatible Endpoint
                    <select
                      value={directProviderId}
                      onChange={(e) => {
                        setDirectProviderId(e.target.value);
                        const found = openAiProviders.find((p) => p.id === e.target.value);
                        if (found?.models[0]) setModel(found.models[0]);
                      }}
                      required
                    >
                      <option value="">Select Direct API endpoint...</option>
                      {openAiProviders.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.baseUrl})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="m-0! block text-xs">
                    Model
                    {selectedOpenAi && selectedOpenAi.models.length > 0 ? (
                      <select value={model} onChange={(e) => setModel(e.target.value)} required>
                        <option value="">Select model...</option>
                        {selectedOpenAi.models.map((m) => (
                          <option key={m} value={m}>{m}</option>
                        ))}
                      </select>
                    ) : (
                      <Input
                        value={model}
                        onChange={(e) => setModel(e.target.value)}
                        placeholder="e.g. gpt-4o-mini or llama3.2"
                        required
                      />
                    )}
                  </label>
                </div>
              )}

              {engineType === 'jev' && (
                <div className="rounded-md border border-[var(--border)] bg-[var(--card)] p-3">
                  <label className="m-0! block text-xs">
                    Decision Model (Jev API)
                    <select
                      value={directProviderId}
                      onChange={(e) => setDirectProviderId(e.target.value)}
                      required
                    >
                      <option value="">Select Jev Decision Model...</option>
                      {jevProviders.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.modelId || 'jev-latest'})
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}

              <div className="space-y-1.5">
                <span className="text-xs text-[var(--muted)]">
                  Allowed Agents (Whitelist — if set, only these agents are visible to the router)
                </span>
                <MultiSelect
                  groups={agentGroups}
                  value={whitelistAgentIds}
                  onValueChange={setWhitelistAgentIds}
                  placeholder="All agents (no whitelist)"
                />
              </div>

              <div className="space-y-1.5">
                <span className="text-xs text-[var(--muted)]">
                  Excluded Agents (Blacklist — recommended: agents never passed to the router)
                </span>
                <MultiSelect
                  groups={agentGroups}
                  value={blacklistAgentIds}
                  onValueChange={setBlacklistAgentIds}
                  placeholder="None excluded"
                />
              </div>

              <div className="my-3 flex items-center justify-between gap-4 text-[var(--muted)]">
                <label htmlFor="router-fallback-agent" className="m-0! text-sm">
                  Fallback Agent
                </label>
                <select
                  id="router-fallback-agent"
                  className="mt-0! w-auto!"
                  value={fallbackAgentId}
                  onChange={(e) => setFallbackAgentId(e.target.value)}
                >
                  <option value="">First eligible agent</option>
                  {agents.map((a) => (
                    <option key={a.id} value={a.id}>{a.name}</option>
                  ))}
                </select>
              </div>

              <div className="mt-4 flex justify-end gap-2">
                <Button type="button" variant="secondary" onClick={onClose}>
                  Cancel
                </Button>
                <Button type="submit" disabled={!name.trim() || busy}>
                  {busy ? 'Saving...' : router ? 'Save Router' : 'Create Router'}
                </Button>
              </div>
            </fieldset>
          </form>

          {router && (
            <RouterPresetsSection
              routerId={router.id}
              agents={agents}
              directProviders={directProviders}
              onError={onError}
            />
          )}
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

type PresetDraft = {
  id: string | null;
  name: string;
  policy: RouterLocalityPolicy;
  isDefault: boolean;
  routingProviderId: string;
  routingModel: string;
  agentModelOverrides: Record<string, AgentModelOverride>;
};

function emptyPresetDraft(isFirst: boolean): PresetDraft {
  return {
    id: null,
    name: '',
    policy: 'any',
    isDefault: isFirst,
    routingProviderId: '',
    routingModel: '',
    agentModelOverrides: {},
  };
}

function RouterPresetsSection({
  routerId,
  agents,
  directProviders,
  onError,
}: {
  routerId: string;
  agents: Agent[];
  directProviders: DirectApiProvider[];
  onError: (msg: string) => void;
}) {
  const [presets, setPresets] = useState<RouterPresetConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<PresetDraft | null>(null);

  const enabledProviders = directProviders.filter((p) => p.enabled);
  const openAiProviders = enabledProviders.filter((p) => p.kind === 'openai');

  async function refreshPresets() {
    setLoading(true);
    try {
      const res = await ernesteApi.routers.presets.list(routerId);
      setPresets(res.presets ?? []);
    } catch (err) {
      onError(String(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refreshPresets();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routerId]);

  function startCreate() {
    setDraft(emptyPresetDraft(presets.length === 0));
  }

  function startEdit(preset: RouterPresetConfig) {
    setDraft({
      id: preset.id,
      name: preset.name,
      policy: preset.policy ?? 'any',
      isDefault: Boolean(preset.isDefault),
      routingProviderId: preset.routingProviderId ?? '',
      routingModel: preset.routingModel ?? '',
      agentModelOverrides: { ...(preset.agentModelOverrides ?? {}) },
    });
  }

  async function saveDraft() {
    if (!draft || !draft.name.trim()) return;
    setBusy(true);
    try {
      const cleanOverrides: Record<string, AgentModelOverride> = {};
      for (const [agentId, ov] of Object.entries(draft.agentModelOverrides)) {
        if (ov && ov.model.trim()) {
          cleanOverrides[agentId] = {
            providerId: ov.providerId || null,
            harness: ov.harness || (ov.providerId ? `direct:${ov.providerId}` : null),
            model: ov.model.trim(),
          };
        }
      }
      const payload = {
        name: draft.name.trim(),
        policy: draft.policy,
        isDefault: draft.isDefault,
        routingProviderId: draft.routingProviderId || null,
        routingModel: draft.routingModel.trim(),
        agentModelOverrides: cleanOverrides,
      };
      if (draft.id) {
        await ernesteApi.routers.presets.update(routerId, draft.id, payload);
      } else {
        await ernesteApi.routers.presets.create(routerId, payload);
      }
      setDraft(null);
      await refreshPresets();
    } catch (err) {
      onError(String(err));
    } finally {
      setBusy(false);
    }
  }

  async function setDefaultPreset(preset: RouterPresetConfig) {
    setBusy(true);
    try {
      await ernesteApi.routers.presets.update(routerId, preset.id, { isDefault: true });
      await refreshPresets();
    } catch (err) {
      onError(String(err));
    } finally {
      setBusy(false);
    }
  }

  async function deletePreset(preset: RouterPresetConfig) {
    setBusy(true);
    try {
      await ernesteApi.routers.presets.delete(routerId, preset.id);
      if (draft?.id === preset.id) setDraft(null);
      await refreshPresets();
    } catch (err) {
      onError(String(err));
    } finally {
      setBusy(false);
    }
  }

  function setAgentProvider(agentId: string, providerId: string) {
    if (!draft) return;
    const next = { ...draft.agentModelOverrides };
    if (!providerId) {
      delete next[agentId];
    } else {
      const provider = openAiProviders.find((p) => p.id === providerId);
      next[agentId] = {
        providerId,
        harness: `direct:${providerId}`,
        model: provider?.models[0] ?? '',
      };
    }
    setDraft({ ...draft, agentModelOverrides: next });
  }

  function setAgentModel(agentId: string, model: string) {
    if (!draft) return;
    const existing = draft.agentModelOverrides[agentId];
    if (!existing) return;
    setDraft({
      ...draft,
      agentModelOverrides: {
        ...draft.agentModelOverrides,
        [agentId]: { ...existing, model },
      },
    });
  }

  const selectedRoutingProvider = enabledProviders.find((p) => p.id === draft?.routingProviderId);

  return (
    <div className="mt-5 border-t border-[var(--border)] pt-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-medium">Router Presets</h3>
          <p className="text-xs text-[var(--muted)]">
            Configure named routing &amp; per-agent execution model profiles (e.g. Local Fast vs Cloud Frontier).
          </p>
        </div>
        {!draft && (
          <Button type="button" variant="secondary" size="sm" onClick={startCreate} disabled={busy}>
            + New Preset
          </Button>
        )}
      </div>

      {loading ? (
        <div className="text-xs text-[var(--muted)]">Loading presets...</div>
      ) : presets.length === 0 && !draft ? (
        <div className="rounded-md border border-[var(--border)] bg-[var(--card)] p-3 text-xs text-[var(--muted)]">
          No presets configured yet. Add a preset to switch between local and cloud execution models.
        </div>
      ) : (
        <div className="space-y-2">
          {presets.map((preset) => {
            const overrideCount = Object.keys(preset.agentModelOverrides ?? {}).length;
            const isEditing = draft?.id === preset.id;
            return (
              <div
                key={preset.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-sm">{preset.name}</span>
                  {preset.isDefault && (
                    <span className="rounded bg-[var(--accent)]/15 px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent)]">
                      Default
                    </span>
                  )}
                  <span className="rounded border border-[var(--border)] px-1.5 py-0.5 text-[10px] text-[var(--muted)]">
                    {preset.policy === 'local_only' ? 'Local only' : 'Any'}
                  </span>
                  <span className="text-[var(--muted)]">
                    {overrideCount === 0
                      ? 'Agent defaults'
                      : `${overrideCount} agent override${overrideCount === 1 ? '' : 's'}`}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {!preset.isDefault && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={busy}
                      onClick={() => void setDefaultPreset(preset)}
                    >
                      Set default
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={busy || isEditing}
                    onClick={() => startEdit(preset)}
                  >
                    Edit
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={busy}
                    onClick={() => void deletePreset(preset)}
                  >
                    Delete
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {draft && (
        <div className="space-y-3 rounded-md border border-[var(--border)] bg-[var(--card)] p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium">
              {draft.id ? `Edit Preset: ${draft.name || 'Untitled'}` : 'New Preset'}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="m-0! block text-xs">
              Preset Name
              <Input
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                placeholder="e.g. Local Fast"
                disabled={busy}
              />
            </label>
            <label className="m-0! block text-xs">
              Locality Policy
              <select
                value={draft.policy}
                onChange={(e) =>
                  setDraft({ ...draft, policy: e.target.value as RouterLocalityPolicy })
                }
                disabled={busy}
              >
                <option value="any">Any (Cloud + Local)</option>
                <option value="local_only">Local only (Block cloud execution)</option>
              </select>
            </label>
          </div>

          <label className="m-0! flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              className="m-0! w-auto!"
              checked={draft.isDefault}
              onChange={(e) => setDraft({ ...draft, isDefault: e.target.checked })}
              disabled={busy}
            />
            <span>Set as default preset for this router</span>
          </label>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="m-0! block text-xs">
              Routing Provider Override
              <select
                value={draft.routingProviderId}
                onChange={(e) => {
                  const nextProviderId = e.target.value;
                  const found = enabledProviders.find((p) => p.id === nextProviderId);
                  setDraft({
                    ...draft,
                    routingProviderId: nextProviderId,
                    routingModel: found?.models[0] ?? (nextProviderId ? draft.routingModel : ''),
                  });
                }}
                disabled={busy}
              >
                <option value="">Router default</option>
                {enabledProviders.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.kind})
                  </option>
                ))}
              </select>
            </label>

            <label className="m-0! block text-xs">
              Routing Model Override
              {selectedRoutingProvider && selectedRoutingProvider.models.length > 0 ? (
                <select
                  value={draft.routingModel}
                  onChange={(e) => setDraft({ ...draft, routingModel: e.target.value })}
                  disabled={busy}
                >
                  <option value="">Router default</option>
                  {selectedRoutingProvider.models.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              ) : (
                <Input
                  value={draft.routingModel}
                  onChange={(e) => setDraft({ ...draft, routingModel: e.target.value })}
                  placeholder="Optional routing model..."
                  disabled={busy}
                />
              )}
            </label>
          </div>

          <div className="space-y-1.5">
            <div className="text-xs font-medium">Per-Agent Execution Model Overrides</div>
            <div className="overflow-x-auto rounded border border-[var(--border)]">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[var(--muted)]">
                    <th className="px-2 py-1.5 font-medium">Agent</th>
                    <th className="px-2 py-1.5 font-medium">Provider</th>
                    <th className="px-2 py-1.5 font-medium">Model</th>
                  </tr>
                </thead>
                <tbody>
                  {agents.map((agent) => {
                    const override = draft.agentModelOverrides[agent.id];
                    const selectedProvider = override?.providerId
                      ? openAiProviders.find((p) => p.id === override.providerId)
                      : undefined;
                    const resolution =
                      draft.policy === 'local_only'
                        ? resolveEffectiveExecutionModel({
                            preset: {
                              policy: draft.policy,
                              agentModelOverrides: draft.agentModelOverrides,
                            },
                            targetAgent: {
                              id: agent.id,
                              name: agent.name,
                              defaultHarness: agent.defaultHarness,
                              defaultModel: agent.defaultModel,
                            },
                            providers: directProviders,
                          })
                        : null;
                    const violation =
                      resolution && !resolution.ok ? resolution.error.message : null;

                    return (
                      <tr
                        key={agent.id}
                        className="border-b border-[var(--border)] last:border-b-0 align-top"
                      >
                        <td className="px-2 py-1.5">
                          <div className="font-medium">{agent.name}</div>
                          <div className="text-[10px] text-[var(--muted)]">
                            Agent default ({agent.defaultHarness || 'default'} /{' '}
                            {agent.defaultModel || 'default'})
                          </div>
                          {violation && (
                            <div className="mt-1 rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-400">
                              Local-only violation: {violation}
                            </div>
                          )}
                        </td>
                        <td className="px-2 py-1.5">
                          <select
                            className="m-0! text-xs"
                            value={override?.providerId ?? ''}
                            onChange={(e) => setAgentProvider(agent.id, e.target.value)}
                            disabled={busy}
                          >
                            <option value="">Agent default</option>
                            {openAiProviders.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-2 py-1.5">
                          {!override?.providerId ? (
                            <span className="text-[var(--muted)]">
                              {agent.defaultModel || 'default'}
                            </span>
                          ) : selectedProvider && selectedProvider.models.length > 0 ? (
                            <select
                              className="m-0! text-xs"
                              value={override.model}
                              onChange={(e) => setAgentModel(agent.id, e.target.value)}
                              disabled={busy}
                            >
                              <option value="">Select model...</option>
                              {selectedProvider.models.map((m) => (
                                <option key={m} value={m}>
                                  {m}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <Input
                              value={override.model}
                              onChange={(e) => setAgentModel(agent.id, e.target.value)}
                              placeholder="Model ID..."
                              disabled={busy}
                            />
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={() => setDraft(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={!draft.name.trim() || busy}
              onClick={() => void saveDraft()}
            >
              {busy ? 'Saving...' : draft.id ? 'Save Preset' : 'Create Preset'}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
