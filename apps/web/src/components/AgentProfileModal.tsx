import { useEffect, useState } from 'react';
import { ernesteApi, type Agent } from '../lib/api';
import {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogContent,
  DialogTitle,
  DialogClose,
} from './ui/dialog';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Badge } from './ui/badge';
import { HatIcon } from './HatIcon';
import { Textarea } from './ui/textarea';
import type { MetaCapability } from '../../../../packages/shared/src/index';
const permissionActions = ['allow', 'ask', 'deny'] as const;
const allMetaCapabilities: readonly MetaCapability[] = [
  'profiles.read',
  'profiles.write',
  'tools.read',
  'tools.write',
  'connectors.read',
  'permissions.read',
  'permissions.write',
];
const readOnlyMetaCapabilities: readonly MetaCapability[] = [
  'profiles.read',
  'tools.read',
  'connectors.read',
  'permissions.read',
];
type PermissionAction = (typeof permissionActions)[number];
type Rule = { key: string; id?: string; toolPattern: string; action: string };

export function AgentProfileModal({
  agent,
  onClose,
  onSaved,
  onError,
}: {
  agent?: Agent;
  onClose: () => void;
  onSaved: (a: Agent) => void;
  onError: (s: string) => void;
}) {
  const [name, setName] = useState(agent?.name ?? '');
  const [hatColor, setColor] = useState(agent?.hatColor ?? '#d9622b');
  const [hatGlyph, setGlyph] = useState(agent?.hatGlyph ?? 'search');
  const [defaultHarness, setHarness] = useState(
    agent?.defaultHarness ?? 'antigravity',
  );
  const [defaultModel, setModel] = useState(
    agent?.defaultModel ?? 'gemini-4-neon',
  );
  const [contextTier, setTier] = useState(agent?.contextTier ?? 'standard');
  const [instructions, setInstructions] = useState(agent?.instructions ?? '');
  const [metaCapabilities, setMetaCapabilities] = useState<MetaCapability[]>(
    agent?.metaCapabilities ?? [],
  );
  const [rules, setRules] = useState<Rule[]>([]);
  const [savedAgentId, setSavedAgentId] = useState(agent?.id);
  const [busy, setBusy] = useState(false);
  const [loadingRules, setLoadingRules] = useState(Boolean(agent));
  const agentId = agent?.id;

  useEffect(() => {
    if (!agentId) return;
    const controller = new AbortController();
    ernesteApi.permissions
      .list(agentId, controller.signal)
      .then(({ rules }) => {
        if (!controller.signal.aborted) {
          setRules(rules.map((rule) => ({ ...rule, key: rule.id })));
        }
      })
      .catch((error) => {
        if (!controller.signal.aborted) onError(String(error));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingRules(false);
      });
    return () => controller.abort();
  }, [agentId, onError]);

  function updateRule(
    key: string,
    changes: Partial<Pick<Rule, 'toolPattern' | 'action'>>,
  ) {
    setRules((current) =>
      current.map((rule) =>
        rule.key === key ? { ...rule, ...changes } : rule,
      ),
    );
  }

  async function deleteRule(rule: Rule) {
    setBusy(true);
    try {
      if (rule.id && savedAgentId)
        await ernesteApi.permissions.delete(savedAgentId, rule.id);
      setRules((current) => current.filter((item) => item.key !== rule.key));
    } catch (error) {
      onError(String(error));
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    setBusy(true);
    try {
      const data = {
        name,
        hatColor,
        hatGlyph,
        defaultHarness,
        defaultModel,
        contextTier,
        instructions,
        metaCapabilities,
        pinned: agent?.pinned ?? true,
      };
      const result = savedAgentId
        ? await ernesteApi.agents.update(savedAgentId, data)
        : await ernesteApi.agents.create(data);
      setSavedAgentId(result.agent.id);
      for (const rule of rules) {
        if (rule.id || !rule.toolPattern.trim()) continue;
        const action = permissionActions.find(
          (action) => action === rule.action,
        );
        if (!action) throw new Error('Choose a valid permission action.');
        const { rule: saved } = await ernesteApi.permissions.create(
          result.agent.id,
          {
            toolPattern: rule.toolPattern.trim(),
            action,
          },
        );
        setRules((current) =>
          current.map((item) =>
            item.key === rule.key ? { ...saved, key: item.key } : item,
          ),
        );
      }
      onSaved(result.agent);
    } catch (e) {
      onError(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogPortal>
        <DialogOverlay className="overlay" />
        <DialogContent
          aria-describedby={undefined}
          className="modal scrollmodal dialogcontent"
        >
          <div className="modalhead">
            <DialogTitle>
              {agent ? 'Edit Agent Profile' : 'New Agent Profile'}
            </DialogTitle>
            <DialogClose aria-label="Close" disabled={busy}>
              ×
            </DialogClose>
          </div>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (name.trim() && !busy && !loadingRules) void save();
            }}
          >
            <fieldset disabled={busy}>
              <label>
                Name
                <Input value={name} onChange={(e) => setName(e.target.value)} />
              </label>
              <div id="hat-color-label" className="mb-2 text-[var(--muted)]">
                Hat color
              </div>
              <div
                role="group"
                aria-labelledby="hat-color-label"
                className="flex gap-2.5"
              >
                {['#d9622b', '#2f855a', '#3182ce', '#805ad5', '#d69e2e'].map(
                  (color) => (
                    <button
                      key={color}
                      type="button"
                      aria-label={`Hat color ${color}`}
                      aria-pressed={hatColor === color}
                      className="focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2"
                      onClick={() => setColor(color)}
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: '50%',
                        background: color,
                        outline:
                          hatColor === color ? '2px solid white' : 'none',
                        outlineOffset: 2,
                      }}
                    />
                  ),
                )}
              </div>
              <div style={{ marginTop: 12 }}>
                <HatIcon color={hatColor} glyph={hatGlyph} size={36} />
              </div>
              <label>
                Glyph
                <select
                  value={hatGlyph}
                  onChange={(e) => setGlyph(e.target.value)}
                >
                  {[
                    'search',
                    'home',
                    'book',
                    'code',
                    'terminal',
                    'sparkles',
                  ].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
              <label>
                Default harness
                <select
                  value={defaultHarness}
                  onChange={(e) => setHarness(e.target.value)}
                >
                  {['antigravity', 'opencode', 'codex', 'fx'].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
              <label>
                Default model
                <Input
                  value={defaultModel}
                  onChange={(e) => setModel(e.target.value)}
                />
              </label>
              <label>
                Context Tier
                <select
                  value={contextTier}
                  onChange={(e) => setTier(e.target.value)}
                >
                  {['compact', 'standard', 'full'].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
              <label>
                Additive Agent Instructions
                <Textarea
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                />
              </label>
              <div className="mt-4">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h3>Erneste-Meta capabilities</h3>
                  <div className="flex gap-1.5">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setMetaCapabilities([])}
                    >
                      None
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        setMetaCapabilities([...readOnlyMetaCapabilities])
                      }
                    >
                      Read-only
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        setMetaCapabilities([...allMetaCapabilities])
                      }
                    >
                      All (Omni)
                    </Button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {allMetaCapabilities.map((cap) => {
                    const active = metaCapabilities.includes(cap);
                    return (
                      <button
                        key={cap}
                        type="button"
                        aria-pressed={active}
                        onClick={() =>
                          setMetaCapabilities((current) =>
                            active
                              ? current.filter((c) => c !== cap)
                              : [...current, cap],
                          )
                        }
                        className="rounded-full border px-2.5 py-1 text-xs transition-colors"
                        style={{
                          borderColor: active
                            ? 'var(--accent)'
                            : 'var(--border)',
                          background: active
                            ? 'var(--accent)'
                            : 'transparent',
                          color: active ? '#fff' : 'var(--muted)',
                        }}
                      >
                        {cap}
                      </button>
                    );
                  })}
                </div>
              </div>
              <h3>Permission rules</h3>
              {loadingRules && <p role="status">Loading permission rules…</p>}
              {rules.map((rule) => (
                <div className="settingrow gap-2" key={rule.key}>
                  <Input
                    aria-label="Tool pattern"
                    disabled={Boolean(rule.id)}
                    value={rule.toolPattern}
                    onChange={(event) =>
                      updateRule(rule.key, { toolPattern: event.target.value })
                    }
                  />
                  <select
                    aria-label="Permission action"
                    disabled={Boolean(rule.id)}
                    value={rule.action}
                    onChange={(event) =>
                      updateRule(rule.key, {
                        action: event.target.value as PermissionAction,
                      })
                    }
                  >
                    {permissionActions.map((action) => (
                      <option key={action}>{action}</option>
                    ))}
                  </select>
                  <Badge>{rule.action}</Badge>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => void deleteRule(rule)}
                  >
                    Delete
                  </Button>
                </div>
              ))}
              <div className="mt-4 flex justify-between gap-3">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={loadingRules}
                  onClick={() => {
                    const key = crypto.randomUUID();
                    setRules((current) => [
                      ...current,
                      { key, toolPattern: '', action: 'ask' },
                    ]);
                  }}
                >
                  Add rule
                </Button>
                <Button
                  type="submit"
                  disabled={!name.trim() || busy || loadingRules}
                >
                  {busy
                    ? 'Working…'
                    : savedAgentId
                      ? 'Save changes'
                      : 'Create Agent'}
                </Button>
              </div>
            </fieldset>
          </form>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}
