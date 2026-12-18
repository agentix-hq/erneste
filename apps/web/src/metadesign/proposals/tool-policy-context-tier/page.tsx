import { useState } from 'react';
import { ArrowLeft, Check, ChevronDown, Cpu, GitFork, Layers, Shield, X } from 'lucide-react';
import { ProposalShell, type ProposalVariant } from '../../components/ProposalShell';
import {
  ToolPolicyEditor,
  type ToolCatalogSourceItem,
  type ToolPolicyDraft,
} from '../../../components/ToolPolicyEditor';
import { MultiSelect } from '../../../components/ui/multi-select';
import { Popover, PopoverContent, PopoverTrigger } from '../../../components/ui/popover';
import type { Agent } from '../../../lib/api';

type ContextTier = 'compact' | 'standard' | 'full';
type FallbackAction = 'allow' | 'ask' | 'deny';

const TIER_INFO: Record<ContextTier, { label: string; hint: string }> = {
  compact: { label: 'Compact', hint: 'Names only · bare types · 4 KB cap' },
  standard: { label: 'Standard', hint: 'Built-in schemas · no examples · 16 KB cap' },
  full: { label: 'Full', hint: 'Full schemas + examples · 64 KB cap' },
};

const FIXTURE_CATALOG_SOURCES: ToolCatalogSourceItem[] = [
  {
    id: 'github',
    name: 'GitHub',
    kind: 'mcp',
    wildcard: 'github.*',
    tools: ['github.list_issues', 'github.get_pr', 'github.create_issue', 'github.merge_pr'],
  },
  {
    id: 'workspace',
    name: 'Workspace Files',
    kind: 'builtin',
    wildcard: 'workspace.*',
    tools: ['workspace.read_file', 'workspace.list_files', 'workspace.write_file'],
  },
];

const FIXTURE_POLICIES: ToolPolicyDraft[] = [
  {
    id: 'pol-default',
    name: 'Read-Only Safe',
    icon: 'ShieldCheck',
    parentPolicyId: null,
    fallbackAction: 'allow',
    isDefault: true,
    patterns: ['github.list_issues', 'github.get_pr', 'workspace.read_file', 'workspace.list_files'],
    overrides: {},
  },
  {
    id: 'pol-gh',
    name: 'GitHub Contributor',
    icon: 'GitPullRequest',
    parentPolicyId: 'pol-default',
    fallbackAction: 'ask',
    isDefault: false,
    patterns: ['github.create_issue', 'workspace.write_file'],
    overrides: { 'github.create_issue': 'ask', 'github.merge_pr': 'deny' },
  },
];

const FIXTURE_AGENTS: Agent[] = [
  {
    id: 'agent-dev',
    name: 'Dev Assistant',
    description: 'General coding & GitHub workflows',
    hatColor: '#d9622b',
    hatGlyph: 'Code',
    defaultHarness: 'antigravity',
    defaultModel: 'claude-sonnet-4-6',
    contextTier: 'standard',
    instructions: '',
    pinned: true,
  } as Agent,
  {
    id: 'agent-home',
    name: 'Smart Home',
    description: 'Home Assistant & IoT control',
    hatColor: '#18bcf2',
    hatGlyph: 'Home',
    defaultHarness: 'codex',
    defaultModel: 'gpt-5.4-mini',
    contextTier: 'compact',
    instructions: '',
    pinned: false,
  } as Agent,
  {
    id: 'agent-research',
    name: 'Researcher',
    description: 'Deep web & docs research',
    hatColor: '#7c3aed',
    hatGlyph: 'Search',
    defaultHarness: 'antigravity',
    defaultModel: 'gemini-3-pro',
    contextTier: 'full',
    instructions: '',
    pinned: false,
  } as Agent,
];

function ToolPolicyEditorBefore() {
  const [policies, setPolicies] = useState<ToolPolicyDraft[]>(FIXTURE_POLICIES);

  return (
    <ToolPolicyEditor
      policies={policies}
      catalogSources={FIXTURE_CATALOG_SOURCES}
      initialExpandedPolicyId="pol-default"
      onSavePolicy={(saved) => {
        setPolicies((prev) => {
          if (saved.id) {
            return prev.map((p) => (p.id === saved.id ? { ...p, ...saved, id: p.id } : p));
          }
          return [...prev, { ...saved, id: `pol-${Date.now()}` }];
        });
      }}
      onSetDefault={(policyId) => {
        setPolicies((prev) => prev.map((p) => ({ ...p, isDefault: p.id === policyId })));
      }}
      onDeletePolicy={(policyId) => {
        setPolicies((prev) => prev.filter((p) => p.id !== policyId));
      }}
    />
  );
}

function ToolPolicyEditorAfter({ forked }: { forked: boolean }) {
  const [policies, setPolicies] = useState<ToolPolicyDraft[]>(FIXTURE_POLICIES);

  return (
    <ToolPolicyEditor
      policies={policies}
      catalogSources={FIXTURE_CATALOG_SOURCES}
      initialExpandedPolicyId={forked ? 'pol-gh' : 'pol-default'}
      showContextTier
      onSavePolicy={(saved) => {
        setPolicies((prev) => {
          if (saved.id) {
            return prev.map((p) => (p.id === saved.id ? { ...p, ...saved, id: p.id } : p));
          }
          return [...prev, { ...saved, id: `pol-${Date.now()}` }];
        });
      }}
      onSetDefault={(policyId) => {
        setPolicies((prev) => prev.map((p) => ({ ...p, isDefault: p.id === policyId })));
      }}
      onDeletePolicy={(policyId) => {
        setPolicies((prev) => prev.filter((p) => p.id !== policyId));
      }}
    />
  );
}

function ComposerPickerComparison({ showContextTier }: { showContextTier: boolean }) {
  return (
    <div className="mx-auto max-w-xs rounded-xl border border-border bg-card p-3 text-xs shadow-sm">
      <div className="mb-2 flex items-center gap-1.5 text-[11px] font-medium text-foreground">
        <Sparkles className="h-3.5 w-3.5 text-amber-500" />
        ComposerPicker Popover
      </div>
      <div className="space-y-2.5 text-[11px]">
        <div className="rounded-md border border-border/60 bg-muted/30 px-2.5 py-1.5">
          <div className="text-[10px] text-muted-foreground">Harness &amp; Model</div>
          <div className="font-medium text-foreground">Claude Code · claude-sonnet-4-6</div>
        </div>
        <div className="rounded-md border border-border/60 bg-muted/30 px-2.5 py-1.5">
          <div className="text-[10px] text-muted-foreground">Thinking Level</div>
          <div className="font-medium text-foreground">Medium</div>
        </div>
        {showContextTier && (
          <div className="rounded-md border border-amber-500/40 bg-amber-500/5 px-2.5 py-1.5">
            <div className="text-[10px] text-amber-600 dark:text-amber-400">
              Context Tier (Session Override — Removed in After)
            </div>
            <div className="mt-1 grid grid-cols-3 gap-1">
              <span className="rounded bg-muted py-0.5 text-center text-[10px]">Compact</span>
              <span className="rounded bg-[#d9622b] py-0.5 text-center text-[10px] text-white">
                Standard
              </span>
              <span className="rounded bg-muted py-0.5 text-center text-[10px]">Full</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

interface MockRouterAgent {
  id: string;
  name: string;
  defaultModel: string;
  policies: Array<{ id: string; name: string; defaultContextTier: ContextTier }>;
}

const MOCK_ROUTER_AGENTS: MockRouterAgent[] = [
  {
    id: 'agent-dev',
    name: 'Dev Assistant',
    defaultModel: 'claude-sonnet-4-6',
    policies: [
      { id: 'pol-default', name: 'Read-Only Safe ★', defaultContextTier: 'standard' },
      { id: 'pol-gh', name: 'GitHub Contributor', defaultContextTier: 'full' },
      { id: 'pol-audit', name: 'Strict Audit', defaultContextTier: 'compact' },
    ],
  },
  {
    id: 'agent-home',
    name: 'Smart Home',
    defaultModel: 'gpt-5.4-mini',
    policies: [
      { id: 'pol-ha-ro', name: 'Home Read-Only ★', defaultContextTier: 'compact' },
      { id: 'pol-ha-ctrl', name: 'Home Control', defaultContextTier: 'standard' },
    ],
  },
  {
    id: 'agent-research',
    name: 'Researcher',
    defaultModel: 'gemini-2.5-pro',
    policies: [
      { id: 'pol-res-default', name: 'Web & Docs ★', defaultContextTier: 'full' },
      { id: 'pol-res-fast', name: 'Quick Lookup', defaultContextTier: 'compact' },
    ],
  },
];

const MOCK_MODEL_OPTIONS = [
  { value: '', label: 'Agent default' },
  { value: 'claude-sonnet-4-6', label: 'claude-sonnet-4-6' },
  { value: 'gpt-5.4-mini', label: 'gpt-5.4-mini (compact pref)' },
  { value: 'gemini-2.5-pro', label: 'gemini-2.5-pro' },
  { value: 'qwen3-14b-local', label: 'qwen3-14b-local (compact pref)' },
];

function RouterModalBefore() {
  const [whitelist, setWhitelist] = useState<string[]>(['agent-dev', 'agent-home', 'agent-research']);
  const [blacklist, setBlacklist] = useState<string[]>([]);
  const [fallbackAgentId, setFallbackAgentId] = useState('agent-dev');

  const agentGroups = [
    {
      heading: 'Agents',
      options: FIXTURE_AGENTS.map((a) => ({ label: a.name, value: a.id, hint: a.id })),
    },
  ];

  return (
    <div className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--side)] p-4">
      <div className="space-y-1.5">
        <span className="text-xs text-[var(--muted)]">
          Allowed Agents (Whitelist — if set, only these agents are visible to the router)
        </span>
        <MultiSelect
          groups={agentGroups}
          value={whitelist}
          onValueChange={setWhitelist}
          placeholder="All agents (no whitelist)"
        />
      </div>

      <div className="space-y-1.5">
        <span className="text-xs text-[var(--muted)]">Excluded Agents</span>
        <MultiSelect
          groups={agentGroups}
          value={blacklist}
          onValueChange={setBlacklist}
          placeholder="None excluded"
        />
      </div>

      <div className="my-3 flex items-center justify-between gap-4 text-[var(--muted)]">
        <label htmlFor="proposal-router-fallback-before" className="m-0! text-sm">
          Fallback Agent
        </label>
        <select
          id="proposal-router-fallback-before"
          className="mt-0! w-auto!"
          value={fallbackAgentId}
          onChange={(e) => setFallbackAgentId(e.target.value)}
        >
          <option value="">First eligible agent</option>
          {FIXTURE_AGENTS.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

function RouterModalAfter() {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [subSearch, setSubSearch] = useState('');
  const [scopedPicker, setScopedPicker] = useState<null | {
    agentId: string;
    kind: 'model' | 'policy';
  }>(null);
  const [whitelist, setWhitelist] = useState<string[]>(['agent-dev', 'agent-home', 'agent-research']);
  const [blacklist, setBlacklist] = useState<string[]>([]);
  const [fallbackAgentId, setFallbackAgentId] = useState('agent-dev');
  const [overrides, setOverrides] = useState<
    Record<string, { model: string; toolPolicyId: string }>
  >({
    'agent-dev': { model: '', toolPolicyId: 'pol-gh' },
    'agent-home': { model: 'qwen3-14b-local', toolPolicyId: 'pol-ha-ctrl' },
    'agent-research': { model: '', toolPolicyId: '' },
  });

  const blacklistGroups = [
    {
      heading: 'Agents',
      options: FIXTURE_AGENTS.map((a) => ({ label: a.name, value: a.id })),
    },
  ];

  const q = search.trim().toLowerCase();
  const sq = subSearch.trim().toLowerCase();
  const filteredAgents = MOCK_ROUTER_AGENTS.filter((a) => a.name.toLowerCase().includes(q));

  function toggleAgent(id: string) {
    setWhitelist((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  function updateOverride(agentId: string, patch: Partial<{ model: string; toolPolicyId: string }>) {
    setOverrides((prev) => ({
      ...prev,
      [agentId]: { ...(prev[agentId] ?? { model: '', toolPolicyId: '' }), ...patch },
    }));
  }

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) {
      setScopedPicker(null);
      setSearch('');
      setSubSearch('');
    }
  }

  return (
    <div className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--side)] p-4">
      <div className="space-y-1.5">
        <span className="text-xs text-[var(--muted)]">Allowed Agents</span>
        <Popover open={open} onOpenChange={handleOpenChange}>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="flex min-h-9 w-full items-center justify-between gap-2 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-left text-xs text-[var(--text)]"
            >
              <div className="flex flex-wrap items-center gap-1">
                {whitelist.length === 0 ? (
                  <span className="text-[var(--muted)]">All agents (no whitelist)</span>
                ) : (
                  whitelist.map((id) => {
                    const ag = MOCK_ROUTER_AGENTS.find((a) => a.id === id);
                    if (!ag) return null;
                    const ov = overrides[id];
                    const hasOv = Boolean(ov?.model || ov?.toolPolicyId);
                    return (
                      <span
                        key={id}
                        className="inline-flex items-center gap-1 rounded bg-[var(--card)] px-1.5 py-0.5 text-[11px] text-[var(--text)]"
                      >
                        {ag.name}
                        {hasOv && (
                          <span
                            className="h-1.5 w-1.5 rounded-full bg-[#d9622b]"
                            title="Has model or policy override"
                          />
                        )}
                        <span
                          role="button"
                          tabIndex={0}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleAgent(id);
                          }}
                          className="text-[var(--muted)] hover:text-[var(--text)]"
                        >
                          <X className="h-3 w-3" />
                        </span>
                      </span>
                    );
                  })
                )}
              </div>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--muted)]" />
            </button>
          </PopoverTrigger>
          <PopoverContent
            align="start"
            side="bottom"
            sideOffset={-36}
            avoidCollisions={false}
            className="w-[var(--radix-popover-trigger-width)] min-w-[300px] border border-[var(--border)] bg-[var(--side)] p-0 shadow-lg"
          >
            <div className="m-2 space-y-1.5 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-1.5 focus-within:border-[var(--accent)]/60">
              {whitelist.length > 0 && (
                <div className="flex flex-wrap items-center gap-1">
                  {whitelist.map((id) => {
                    const ag = MOCK_ROUTER_AGENTS.find((a) => a.id === id);
                    if (!ag) return null;
                    const ov = overrides[id];
                    const hasOv = Boolean(ov?.model || ov?.toolPolicyId);
                    return (
                      <span
                        key={id}
                        className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--card)] px-1.5 py-0.5 text-[11px] text-[var(--text)]"
                      >
                        {ag.name}
                        {hasOv && (
                          <span
                            className="h-1.5 w-1.5 rounded-full bg-[#d9622b]"
                            title="Has model or policy override"
                          />
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleAgent(id);
                          }}
                          className="text-[var(--muted)] hover:text-[var(--text)]"
                          aria-label={`Remove ${ag.name}`}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    );
                  })}
                </div>
              )}
              <input
                autoFocus
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Backspace' && search === '' && whitelist.length > 0) {
                    setWhitelist((prev) => prev.slice(0, -1));
                  }
                }}
                placeholder="Search agents..."
                className="w-full bg-transparent text-xs text-[var(--text)] outline-none placeholder:text-[var(--muted)]"
              />
            </div>
            <div className="p-2">
              <div className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                Agents
              </div>
              <div className="space-y-0.5">
                {filteredAgents.map((agent) => {
                  const checked = whitelist.includes(agent.id);
                  const ov = overrides[agent.id] ?? { model: '', toolPolicyId: '' };
                  const activePolicy = agent.policies.find((p) => p.id === ov.toolPolicyId);
                  const isModelOpen =
                    scopedPicker?.agentId === agent.id && scopedPicker.kind === 'model';
                  const isPolicyOpen =
                    scopedPicker?.agentId === agent.id && scopedPicker.kind === 'policy';

                  return (
                    <div
                      key={agent.id}
                      onClick={() => toggleAgent(agent.id)}
                      className={`flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-xs transition-colors ${
                        isModelOpen || isPolicyOpen
                          ? 'bg-[var(--card)]'
                          : 'hover:bg-[var(--card)]'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                            checked
                              ? 'border-[#d9622b] bg-[#d9622b] text-white'
                              : 'border-[var(--border)] bg-transparent'
                          }`}
                        >
                          {checked && <Check className="h-3 w-3" />}
                        </span>
                        <span className="truncate font-medium text-[var(--text)]">{agent.name}</span>
                      </div>

                      <div
                        className="flex shrink-0 items-center gap-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Popover
                          open={isModelOpen}
                          onOpenChange={(next) => {
                            setSubSearch('');
                            if (next) {
                              setScopedPicker({ agentId: agent.id, kind: 'model' });
                            } else {
                              setScopedPicker((cur) =>
                                cur?.agentId === agent.id && cur.kind === 'model' ? null : cur,
                              );
                            }
                          }}
                        >
                          <PopoverTrigger asChild>
                            <button
                              type="button"
                              title={
                                ov.model
                                  ? `Model override: ${ov.model}`
                                  : `Model: Agent default (${agent.defaultModel})`
                              }
                              aria-label={`Override model for ${agent.name}`}
                              className={`inline-flex h-6 w-6 items-center justify-center rounded transition-colors ${
                                ov.model || isModelOpen
                                  ? 'bg-[#d9622b]/15 text-[#d9622b]'
                                  : 'text-[var(--muted)] hover:bg-[var(--bg)] hover:text-[var(--text)]'
                              }`}
                            >
                              <Cpu className="h-3.5 w-3.5" />
                            </button>
                          </PopoverTrigger>
                          <PopoverContent
                            side="right"
                            align="start"
                            sideOffset={46}
                            alignOffset={-6}
                            collisionPadding={8}
                            avoidCollisions={false}
                            className="w-[260px] max-w-[min(260px,calc(var(--radix-popover-content-available-width)-8px))] border border-[var(--border)] bg-[var(--side)] p-0 shadow-xl"
                          >
                            <div className="border-b border-[var(--border)] px-3 py-2">
                              <input
                                autoFocus
                                value={subSearch}
                                onChange={(e) => setSubSearch(e.target.value)}
                                placeholder={`Model for ${agent.name}...`}
                                className="w-full bg-transparent text-xs text-[var(--text)] outline-none placeholder:text-[var(--muted)]"
                              />
                            </div>
                            <div className="p-1.5 space-y-0.5">
                              {MOCK_MODEL_OPTIONS.filter((opt) =>
                                (opt.value === '' ? `Agent default (${agent.defaultModel})` : opt.label)
                                  .toLowerCase()
                                  .includes(sq),
                              ).map((opt) => {
                                const selected = (overrides[agent.id]?.model ?? '') === opt.value;
                                return (
                                  <button
                                    key={opt.value}
                                    type="button"
                                    onClick={() => {
                                      updateOverride(agent.id, { model: opt.value });
                                      setScopedPicker(null);
                                      setSubSearch('');
                                    }}
                                    className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs transition-colors ${
                                      selected
                                        ? 'bg-[var(--card)] font-medium text-[var(--text)]'
                                        : 'text-[var(--muted)] hover:bg-[var(--card)]/60 hover:text-[var(--text)]'
                                    }`}
                                  >
                                    <span className="truncate">
                                      {opt.value === ''
                                        ? `Agent default (${agent.defaultModel})`
                                        : opt.label}
                                    </span>
                                    {selected && <Check className="h-3.5 w-3.5 shrink-0 text-[#d9622b]" />}
                                  </button>
                                );
                              })}
                            </div>
                          </PopoverContent>
                        </Popover>

                        <Popover
                          open={isPolicyOpen}
                          onOpenChange={(next) => {
                            setSubSearch('');
                            if (next) {
                              setScopedPicker({ agentId: agent.id, kind: 'policy' });
                            } else {
                              setScopedPicker((cur) =>
                                cur?.agentId === agent.id && cur.kind === 'policy' ? null : cur,
                              );
                            }
                          }}
                        >
                          <PopoverTrigger asChild>
                            <button
                              type="button"
                              title={
                                activePolicy
                                  ? `Tool Policy: ${activePolicy.name} (${activePolicy.defaultContextTier})`
                                  : `Tool Policy: Agent default (${agent.policies[0].name})`
                              }
                              aria-label={`Override tool policy for ${agent.name}`}
                              className={`inline-flex h-6 w-6 items-center justify-center rounded transition-colors ${
                                ov.toolPolicyId || isPolicyOpen
                                  ? 'bg-[#d9622b]/15 text-[#d9622b]'
                                  : 'text-[var(--muted)] hover:bg-[var(--bg)] hover:text-[var(--text)]'
                              }`}
                            >
                              <Shield className="h-3.5 w-3.5" />
                            </button>
                          </PopoverTrigger>
                          <PopoverContent
                            side="right"
                            align="start"
                            sideOffset={20}
                            alignOffset={-6}
                            collisionPadding={8}
                            avoidCollisions={false}
                            className="w-[260px] max-w-[min(260px,calc(var(--radix-popover-content-available-width)-8px))] border border-[var(--border)] bg-[var(--side)] p-0 shadow-xl"
                          >
                            <div className="border-b border-[var(--border)] px-3 py-2">
                              <input
                                autoFocus
                                value={subSearch}
                                onChange={(e) => setSubSearch(e.target.value)}
                                placeholder={`Tool policy for ${agent.name}...`}
                                className="w-full bg-transparent text-xs text-[var(--text)] outline-none placeholder:text-[var(--muted)]"
                              />
                            </div>
                            <div className="p-1.5 space-y-0.5">
                              {[
                                {
                                  id: '',
                                  name: `Agent default (${agent.policies[0].name})`,
                                  tier: agent.policies[0].defaultContextTier,
                                },
                                ...agent.policies.map((p) => ({
                                  id: p.id,
                                  name: p.name,
                                  tier: p.defaultContextTier,
                                })),
                              ]
                                .filter((item) => item.name.toLowerCase().includes(sq))
                                .map((item) => {
                                  const selected =
                                    (overrides[agent.id]?.toolPolicyId ?? '') === item.id;
                                  return (
                                    <button
                                      key={item.id}
                                      type="button"
                                      onClick={() => {
                                        updateOverride(agent.id, { toolPolicyId: item.id });
                                        setScopedPicker(null);
                                        setSubSearch('');
                                      }}
                                      className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs transition-colors ${
                                        selected
                                          ? 'bg-[var(--card)] font-medium text-[var(--text)]'
                                          : 'text-[var(--muted)] hover:bg-[var(--card)]/60 hover:text-[var(--text)]'
                                      }`}
                                    >
                                      <span className="truncate">{item.name}</span>
                                      <span className="flex shrink-0 items-center gap-1.5">
                                        <span className="rounded bg-[var(--bg)] px-1.5 py-0.5 text-[10px] capitalize text-[var(--muted)]">
                                          {item.tier}
                                        </span>
                                        {selected && <Check className="h-3.5 w-3.5 text-[#d9622b]" />}
                                      </span>
                                    </button>
                                  );
                                })}
                            </div>
                          </PopoverContent>
                        </Popover>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="flex items-center justify-between border-t border-[var(--border)] px-3 py-1.5 text-xs">
              <button
                type="button"
                onClick={() => setWhitelist([])}
                className="text-[var(--muted)] hover:text-[var(--text)]"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={() => handleOpenChange(false)}
                className="font-medium text-[var(--text)]"
              >
                Close
              </button>
            </div>
          </PopoverContent>
        </Popover>
      </div>

      <div className="space-y-1.5">
        <span className="text-xs text-[var(--muted)]">Excluded Agents</span>
        <MultiSelect
          groups={blacklistGroups}
          value={blacklist}
          onValueChange={setBlacklist}
          placeholder="None excluded"
        />
      </div>

      <div className="my-3 flex items-center justify-between gap-4 text-[var(--muted)]">
        <label htmlFor="proposal-router-fallback-after" className="m-0! text-sm">
          Fallback Agent
        </label>
        <select
          id="proposal-router-fallback-after"
          className="mt-0! w-auto!"
          value={fallbackAgentId}
          onChange={(e) => setFallbackAgentId(e.target.value)}
        >
          <option value="">First eligible agent</option>
          {FIXTURE_AGENTS.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

export function ToolPolicyContextTierProposalPage() {
  const editorVariants: ProposalVariant[] = [
    {
      id: 'after-root',
      label: 'Root Policy',
      note: 'Default Context Tier placed directly above Default Permission with inline tier hints.',
      preferred: true,
      render: () => <ToolPolicyEditorAfter forked={false} />,
    },
    {
      id: 'after-fork',
      label: 'Forked Policy',
      note: 'Forked Tool Policies default to Inherit (null) and can override the parent tier.',
      render: () => <ToolPolicyEditorAfter forked={true} />,
    },
  ];

  const composerVariants: ProposalVariant[] = [
    {
      id: 'after',
      label: 'After (No Session Override)',
      note: 'Context Tier removed from ComposerPicker; governed by Model > Harness > Tool Policy > Standard.',
      preferred: true,
      render: () => <ComposerPickerComparison showContextTier={false} />,
    },
  ];

  const routerVariants: ProposalVariant[] = [
    {
      id: 'after',
      label: 'After (Per-Agent Overrides)',
      note: 'Each eligible agent can override Model and Tool Policy, with live effective Context Tier preview.',
      preferred: true,
      render: () => <RouterModalAfter />,
    },
  ];

  return (
    <div className="space-y-10">
      <ProposalShell
        title="ToolPolicyEditor — Default Context Tier"
        sourcePath="src/components/ToolPolicyEditor.tsx"
        whereUsed="AgentProfileModal → Tool Policies"
        summary="Move default Context Tier into Tool Policy directly above Default Permission (precedence: Model > Harness > Tool Policy > Standard)."
        issues={[
          'ToolPolicyEditor only configures Default Permission; Context Tier is disconnected from the policy.',
          'Forked policies cannot inherit or override a baseline Context Tier.',
        ]}
        before={<ToolPolicyEditorBefore />}
        variants={editorVariants}
      />
      <ProposalShell
        title="RouterModal — Per-Agent Model & Tool Policy Overrides"
        sourcePath="src/components/RouterModal.tsx"
        whereUsed="SettingsModal → Routers → Edit Router"
        summary="Allow each router to set per-agent Model and Tool Policy overrides, showing the resulting effective Context Tier."
        issues={[
          'Edit Router modal only configures Whitelist/Blacklist; routed agents always use their default model and Tool Policy.',
        ]}
        before={<RouterModalBefore />}
        variants={routerVariants}
      />
    </div>
  );
}
