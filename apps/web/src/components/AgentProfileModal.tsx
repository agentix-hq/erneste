import { useEffect, useMemo, useState } from 'react';
import { ernesteApi, type Agent, type Sandbox, type Skill } from '../lib/api';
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
import { MultiSelect, type MultiSelectGroup } from './ui/multi-select';
import { IconPickerPopover } from './IconPickerPopover';
import { ComposerPicker } from './ComposerPicker';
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
type ToolCatalogSource = {
  id: string;
  kind: 'mcp' | 'plugin' | 'connector' | 'web-search';
  name: string;
  wildcard: string;
  tools: string[];
};

export function AgentProfileModal({
  agent,
  sandboxes,
  onClose,
  onSaved,
  onError,
}: {
  agent?: Agent;
  sandboxes: Sandbox[];
  onClose: () => void;
  onSaved: (a: Agent) => void;
  onError: (s: string) => void;
}) {
  const [name, setName] = useState(agent?.name ?? '');
  const [hatColor, setColor] = useState(agent?.hatColor ?? '#d9622b');
  const [hatGlyph, setGlyph] = useState(agent?.hatGlyph ?? 'search');
  const [defaultHarness, setHarness] = useState(
    agent?.defaultHarness ?? 'default',
  );
  const [defaultModel, setModel] = useState(
    agent?.defaultModel ?? 'default',
  );
  const [contextTier, setTier] = useState(agent?.contextTier ?? 'standard');
  const [guardianReview, setGuardianReview] = useState(agent?.guardianReview ?? 'default');
  const [description, setDescription] = useState(agent?.description ?? '');
  const [instructions, setInstructions] = useState(agent?.instructions ?? '');
  const [metaCapabilities, setMetaCapabilities] = useState<MetaCapability[]>(
    agent?.metaCapabilities ?? [],
  );
  const [rules, setRules] = useState<Rule[]>([]);
  const [catalogSources, setCatalogSources] = useState<ToolCatalogSource[]>([]);
  const [pickerAction, setPickerAction] = useState<PermissionAction>('allow');
  const [selectedPatterns, setSelectedPatterns] = useState<string[]>([]);
  const [savedAgentId, setSavedAgentId] = useState(agent?.id);
  const [availableSkills, setAvailableSkills] = useState<Skill[]>([]);
  const [selectedSkillIds, setSelectedSkillIds] = useState<string[]>([]);
  const [loadingSkills, setLoadingSkills] = useState(true);

  const permissionSelectGroups = useMemo<MultiSelectGroup[]>(
    () =>
      catalogSources.map((src) => ({
        heading: src.name,
        badge: src.kind,
        options: [
          {
            label: src.wildcard === src.name ? src.name : `All ${src.name} tools`,
            value: src.wildcard,
            hint: src.wildcard,
          },
          ...src.tools
            .filter((t) => t !== src.wildcard)
            .map((toolName) => ({ label: toolName, value: toolName })),
        ],
      })),
    [catalogSources],
  );
  const [busy, setBusy] = useState(false);
  const [loadingRules, setLoadingRules] = useState(Boolean(agent));
  const agentId = agent?.id;

  useEffect(() => {
    let active = true;
    ernesteApi
      .toolCatalog()
      .then(({ sources }) => {
        if (active) setCatalogSources(sources as ToolCatalogSource[]);
      })
      .catch(() => {
        // ignore catalog load failure
      });
    return () => {
      active = false;
    };
  }, []);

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

  useEffect(() => {
    let active = true;
    setLoadingSkills(true);
    Promise.all([
      ernesteApi.listSkills(),
      agentId ? ernesteApi.getAgentSkills(agentId) : Promise.resolve([]),
    ])
      .then(([allSkills, assigned]) => {
        if (!active) return;
        setAvailableSkills(allSkills);
        setSelectedSkillIds(assigned.map((s) => s.id));
      })
      .catch(() => {
        // ignore skills load failure
      })
      .finally(() => {
        if (active) setLoadingSkills(false);
      });
    return () => {
      active = false;
    };
  }, [agentId]);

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
        guardianReview,
        description,
        instructions,
        metaCapabilities,
        pinned: agent?.pinned ?? true,
      };
      const result = savedAgentId
        ? await ernesteApi.agents.update(savedAgentId, data)
        : await ernesteApi.agents.create(data);
      setSavedAgentId(result.agent.id);
      await ernesteApi.setAgentSkills(result.agent.id, selectedSkillIds);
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
              <div className="profile-identity-row">
              <div className="hat-editor">
                <IconPickerPopover
                  hatMode="required"
                  color={hatColor}
                  onColorChange={setColor}
                  glyph={hatGlyph}
                  onGlyphChange={setGlyph}
                />
              </div>
              <label>
                {!agent && 'Name'}
                <Input aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} />
              </label>
              </div>
              <label>
                Description
                <Textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Describe this agent" />
              </label>
              <div className="my-4 flex items-center justify-between gap-4 text-[var(--muted)]">
                <span className="text-sm">Default harness and model</span>
                <ComposerPicker
                  profileMode
                  session={{ harness: defaultHarness, model: defaultModel, thinkingLevel: 'Low', contextTier: 'standard' }}
                  sandboxes={sandboxes}
                  onChange={(changes) => {
                    if (changes.harness !== undefined) setHarness(changes.harness);
                    if (changes.model !== undefined) setModel(changes.model);
                  }}
                />
              </div>
              <div className="my-4 flex items-center justify-between gap-4 text-[var(--muted)]">
                <label htmlFor="agent-guardian-review" className="m-0! text-sm">
                  Guardian Review
                </label>
                <select
                  id="agent-guardian-review"
                  className="mt-0! w-auto!"
                  value={guardianReview}
                  onChange={(e) => setGuardianReview(e.target.value)}
                >
                  <option value="default">Default (Global)</option>
                  <option value="on">On</option>
                  <option value="off">Off</option>
                </select>
              </div>
              <label>
                Additive Agent Instructions
                <Textarea
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                />
              </label>
              <div className="mt-4">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h3>Skills</h3>
                  {availableSkills.length > 0 && (
                    <span className="text-xs text-[var(--muted-foreground)]">
                      {selectedSkillIds.length} selected
                    </span>
                  )}
                </div>
                {loadingSkills ? (
                  <p role="status" className="text-xs text-[var(--muted-foreground)]">
                    Loading skills…
                  </p>
                ) : availableSkills.length === 0 ? (
                  <p className="text-xs text-[var(--muted-foreground)]">
                    No skills installed yet. Add skills in Settings → Skills.
                  </p>
                ) : (
                  <div className="max-h-48 divide-y divide-[var(--border)] overflow-y-auto rounded-md border border-[var(--border)] bg-[var(--side)]">
                    {availableSkills.map((skill) => {
                      const checked = selectedSkillIds.includes(skill.id);
                      return (
                        <label
                          key={skill.id}
                          className="!m-0 flex cursor-pointer items-center gap-2.5 px-3 py-2 text-xs transition-colors hover:bg-[var(--card)]"
                        >
                          <input
                            type="checkbox"
                            className="!m-0 !w-auto shrink-0"
                            checked={checked}
                            onChange={() =>
                              setSelectedSkillIds((current) =>
                                checked
                                  ? current.filter((id) => id !== skill.id)
                                  : [...current, skill.id],
                              )
                            }
                          />
                          <span className="shrink-0 font-mono font-medium text-[var(--text)]">
                            ${skill.slug}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-[var(--muted-foreground)]">
                            {skill.name}
                          </span>
                          <Badge className="shrink-0 px-1.5 py-0 text-[10px]">
                            {skill.minContextTier}
                          </Badge>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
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
              <div className="mt-3 space-y-2">
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <MultiSelect
                      groups={permissionSelectGroups}
                      value={selectedPatterns}
                      onValueChange={(next) => {
                        const added = next.find((v) => !selectedPatterns.includes(v));
                        if (!added) {
                          setSelectedPatterns(next);
                          return;
                        }
                        const srcForWildcard = catalogSources.find((s) => s.wildcard === added);
                        if (srcForWildcard) {
                          const toolSet = new Set(srcForWildcard.tools);
                          setSelectedPatterns(next.filter((v) => v === added || !toolSet.has(v)));
                          return;
                        }
                        const srcForTool = catalogSources.find((s) => s.tools.includes(added));
                        if (srcForTool) {
                          setSelectedPatterns(next.filter((v) => v !== srcForTool.wildcard));
                          return;
                        }
                        setSelectedPatterns(next);
                      }}
                      placeholder="Select MCP servers, plugins, or specific tools..."
                    />
                  </div>
                  <select
                    aria-label="New rule action"
                    className="mt-0! h-10 w-auto! text-xs"
                    value={pickerAction}
                    onChange={(e) => setPickerAction(e.target.value as PermissionAction)}
                  >
                    {permissionActions.map((action) => (
                      <option key={action} value={action}>
                        {action}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-center justify-between pt-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={loadingRules}
                    onClick={() => {
                      const key = crypto.randomUUID();
                      setRules((current) => [
                        ...current,
                        { key, toolPattern: '', action: pickerAction },
                      ]);
                    }}
                  >
                    + Custom pattern
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={loadingRules || selectedPatterns.length === 0}
                    onClick={() => {
                      setRules((current) => {
                        const existing = new Set(current.map((r) => `${r.toolPattern}::${r.action}`));
                        const added: Rule[] = [];
                        for (const pattern of selectedPatterns) {
                          if (!existing.has(`${pattern}::${pickerAction}`)) {
                            added.push({
                              key: crypto.randomUUID(),
                              toolPattern: pattern,
                              action: pickerAction,
                            });
                          }
                        }
                        return [...current, ...added];
                      });
                      setSelectedPatterns([]);
                    }}
                  >
                    Add selected ({selectedPatterns.length})
                  </Button>
                </div>
              </div>
              <div className="mt-4 flex justify-end gap-3">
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
