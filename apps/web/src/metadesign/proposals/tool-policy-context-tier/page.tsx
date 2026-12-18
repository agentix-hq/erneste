import { useState } from 'react';
import { Cpu, GitFork, Layers, Shield, Sparkles } from 'lucide-react';
import { ProposalShell, type ProposalVariant } from '../../components/ProposalShell';
import {
  ToolPolicyEditor,
  type ToolCatalogSourceItem,
  type ToolPolicyDraft,
} from '../../../components/ToolPolicyEditor';
import { MultiSelect } from '../../../components/ui/multi-select';
import type { Agent, Sandbox } from '../../../lib/api';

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
  const parentTier: ContextTier = 'standard';
  const [tier, setTier] = useState<ContextTier | null>(forked ? null : 'standard');
  const [fallback, setFallback] = useState<FallbackAction>('ask');
  const effectiveTier: ContextTier = tier ?? parentTier;

  return (
    <div className="mx-auto max-w-md rounded-xl border border-border bg-card p-4 text-xs shadow-sm">
      <div className="mb-3 flex items-center justify-between">
        <span className="font-semibold text-foreground">
          {forked ? 'GitHub Contributor' : 'Default Policy'}
        </span>
        {forked && (
          <span className="inline-flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
            <GitFork className="h-3 w-3" /> Forked from Default
          </span>
        )}
      </div>

      <div className="space-y-3.5">
        {/* Default Context Tier — placed directly above Default Permission */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
              <Layers className="h-3.5 w-3.5" />
              Default Context Tier
            </label>
            <span className="text-[10px] text-muted-foreground">
              {TIER_INFO[effectiveTier].hint}
            </span>
          </div>
          <div
            className={`grid gap-1 rounded-lg bg-muted/60 p-1 ${
              forked ? 'grid-cols-4' : 'grid-cols-3'
            }`}
          >
            {forked && (
              <button
                type="button"
                onClick={() => setTier(null)}
                className={`rounded-md py-1 text-[11px] font-medium transition-colors ${
                  tier === null
                    ? 'bg-background text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Inherit
              </button>
            )}
            {(['compact', 'standard', 'full'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTier(t)}
                className={`rounded-md py-1 text-[11px] font-medium transition-colors ${
                  tier === t
                    ? 'bg-background text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {TIER_INFO[t].label}
              </button>
            ))}
          </div>
          <p className="text-[10px] text-muted-foreground">
            Baseline tier for this policy. Harness default &amp; Model preferences still override it.
          </p>
        </div>

        {/* Default Permission */}
        <div className="space-y-1.5">
          <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
            <Shield className="h-3.5 w-3.5" />
            Default Permission
          </label>
          <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted/60 p-1">
            {(['allow', 'ask', 'deny'] as const).map((action) => (
              <button
                key={action}
                type="button"
                onClick={() => setFallback(action)}
                className={`rounded-md py-1 text-[11px] font-medium capitalize transition-colors ${
                  fallback === action
                    ? 'bg-background text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {action}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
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
        <span className="text-xs text-[var(--muted)]">
          Excluded Agents (Blacklist — recommended: agents never passed to the router)
        </span>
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

  const agentGroups = [
    {
      heading: 'Agents',
      options: FIXTURE_AGENTS.map((a) => ({ label: a.name, value: a.id, hint: a.id })),
    },
  ];

  const eligibleAgents = MOCK_ROUTER_AGENTS.filter((a) => {
    if (blacklist.includes(a.id)) return false;
    if (whitelist.length > 0 && !whitelist.includes(a.id)) return false;
    return true;
  });

  function updateOverride(agentId: string, patch: Partial<{ model: string; toolPolicyId: string }>) {
    setOverrides((prev) => ({
      ...prev,
      [agentId]: { ...(prev[agentId] ?? { model: '', toolPolicyId: '' }), ...patch },
    }));
  }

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
        <span className="text-xs text-[var(--muted)]">
          Excluded Agents (Blacklist — recommended: agents never passed to the router)
        </span>
        <MultiSelect
          groups={agentGroups}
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

      <div className="space-y-2 border-t border-[var(--border)] pt-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-[var(--text)]">
            Per-Agent Model &amp; Tool Policy Overrides
          </span>
          <span className="text-[10px] text-[var(--muted)]">
            {eligibleAgents.length} eligible
          </span>
        </div>

        {eligibleAgents.map((agent) => {
          const ov = overrides[agent.id] ?? { model: '', toolPolicyId: '' };
          const selectedPolicy =
            agent.policies.find((p) => p.id === ov.toolPolicyId) ?? agent.policies[0];
          const isModelCompact =
            ov.model === 'gpt-5.4-mini' || ov.model === 'qwen3-14b-local';
          const effectiveTier: ContextTier = isModelCompact
            ? 'compact'
            : selectedPolicy.defaultContextTier;

          return (
            <div
              key={agent.id}
              className="rounded-md border border-[var(--border)] bg-[var(--card)] p-2.5 text-xs"
            >
              <div className="mb-2 flex items-center justify-between">
                <span className="font-medium text-[var(--text)]">{agent.name}</span>
                <span className="inline-flex items-center gap-1 rounded bg-[var(--bg)] px-1.5 py-0.5 text-[10px] text-[var(--muted)]">
                  <Layers className="h-3 w-3" />
                  Effective: <strong className="capitalize text-[var(--text)]">{effectiveTier}</strong>
                  {isModelCompact ? ' (model)' : ' (policy)'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="m-0! space-y-1">
                  <span className="inline-flex items-center gap-1 text-[10px] text-[var(--muted)]">
                    <Cpu className="h-3 w-3" /> Model
                  </span>
                  <select
                    value={ov.model}
                    onChange={(e) => updateOverride(agent.id, { model: e.target.value })}
                    className="mt-0! w-full text-[11px]"
                  >
                    {MOCK_MODEL_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.value === '' ? `Agent default (${agent.defaultModel})` : opt.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="m-0! space-y-1">
                  <span className="inline-flex items-center gap-1 text-[10px] text-[var(--muted)]">
                    <Shield className="h-3 w-3" /> Tool Policy
                  </span>
                  <select
                    value={ov.toolPolicyId}
                    onChange={(e) => updateOverride(agent.id, { toolPolicyId: e.target.value })}
                    className="mt-0! w-full text-[11px]"
                  >
                    <option value="">Agent default ({agent.policies[0].name})</option>
                    {agent.policies.map((pol) => (
                      <option key={pol.id} value={pol.id}>
                        {pol.name} · {pol.defaultContextTier}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>
          );
        })}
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
