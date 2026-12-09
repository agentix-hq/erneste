import { useState } from 'react';
import {
  ernesteApi,
  type Agent,
  type DirectApiProvider,
  type RouterConfig,
  type Sandbox,
} from '../lib/api';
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
            <DialogClose aria-label="Close" disabled={busy}>×</DialogClose>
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
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}
