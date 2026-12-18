import { useState } from 'react';
import { Cpu, GitFork, Layers, Shield, Sparkles } from 'lucide-react';
import { ProposalShell, type ProposalVariant } from '../../components/ProposalShell';

type ContextTier = 'compact' | 'standard' | 'full';
type FallbackAction = 'allow' | 'ask' | 'deny';

const TIER_INFO: Record<ContextTier, { label: string; hint: string }> = {
  compact: { label: 'Compact', hint: 'Names only · bare types · 4 KB cap' },
  standard: { label: 'Standard', hint: 'Built-in schemas · no examples · 16 KB cap' },
  full: { label: 'Full', hint: 'Full schemas + examples · 64 KB cap' },
};

function ToolPolicyEditorBefore() {
  const [fallback, setFallback] = useState<FallbackAction>('ask');
  return (
    <div className="mx-auto max-w-md rounded-xl border border-border bg-card p-4 text-xs shadow-sm">
      <div className="mb-3 flex items-center justify-between">
        <span className="font-semibold text-foreground">GitHub Contributor</span>
        <span className="inline-flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
          <GitFork className="h-3 w-3" /> Forked from Default
        </span>
      </div>
      <div className="space-y-3">
        <div className="space-y-1.5">
          <label className="text-[11px] font-medium text-muted-foreground">Default Permission</label>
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
        <p className="text-[11px] text-muted-foreground">
          Context Tier is not configurable here — it lives in ComposerPicker as a per-session override.
        </p>
      </div>
    </div>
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
  return (
    <div className="mx-auto max-w-lg rounded-xl border border-border bg-card p-4 text-xs shadow-sm">
      <div className="mb-3 flex items-center justify-between border-b border-border/60 pb-2">
        <span className="font-semibold text-foreground">Edit Router — Default Smart Router</span>
      </div>
      <div className="space-y-3">
        <div className="rounded-md border border-border/60 bg-muted/30 px-2.5 py-2">
          <div className="text-[10px] text-muted-foreground">Allowed Agents (Whitelist)</div>
          <div className="mt-1 flex flex-wrap gap-1">
            {MOCK_ROUTER_AGENTS.map((a) => (
              <span key={a.id} className="rounded bg-muted px-2 py-0.5 text-[11px] text-foreground">
                {a.name}
              </span>
            ))}
          </div>
        </div>
        <p className="text-[11px] text-muted-foreground">
          Each routed agent always uses its own default model and default Tool Policy — no per-agent overrides in the Edit Router modal.
        </p>
      </div>
    </div>
  );
}

function RouterModalAfter() {
  const [overrides, setOverrides] = useState<
    Record<string, { model: string; toolPolicyId: string }>
  >({
    'agent-dev': { model: '', toolPolicyId: 'pol-gh' },
    'agent-home': { model: 'qwen3-14b-local', toolPolicyId: 'pol-ha-ctrl' },
    'agent-research': { model: '', toolPolicyId: '' },
  });

  function updateOverride(agentId: string, patch: Partial<{ model: string; toolPolicyId: string }>) {
    setOverrides((prev) => ({
      ...prev,
      [agentId]: { ...(prev[agentId] ?? { model: '', toolPolicyId: '' }), ...patch },
    }));
  }

  return (
    <div className="mx-auto max-w-xl rounded-xl border border-border bg-card p-4 text-xs shadow-sm">
      <div className="mb-3 flex items-center justify-between border-b border-border/60 pb-2">
        <span className="font-semibold text-foreground">Edit Router — Default Smart Router</span>
        <span className="text-[10px] text-muted-foreground">Per-Agent Overrides</span>
      </div>

      <div className="space-y-2">
        {MOCK_ROUTER_AGENTS.map((agent) => {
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
              className="rounded-lg border border-border/70 bg-muted/20 p-2.5"
            >
              <div className="mb-2 flex items-center justify-between">
                <span className="font-medium text-foreground">{agent.name}</span>
                <span className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                  <Layers className="h-3 w-3" />
                  Effective: <strong className="capitalize text-foreground">{effectiveTier}</strong>
                  {isModelCompact ? ' (model)' : ' (policy)'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
                    <Cpu className="h-3 w-3" /> Model
                  </span>
                  <select
                    value={ov.model}
                    onChange={(e) => updateOverride(agent.id, { model: e.target.value })}
                    className="w-full rounded-md border border-border bg-background px-2 py-1 text-[11px] text-foreground"
                  >
                    {MOCK_MODEL_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.value === '' ? `Agent default (${agent.defaultModel})` : opt.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
                    <Shield className="h-3 w-3" /> Tool Policy
                  </span>
                  <select
                    value={ov.toolPolicyId}
                    onChange={(e) => updateOverride(agent.id, { toolPolicyId: e.target.value })}
                    className="w-full rounded-md border border-border bg-background px-2 py-1 text-[11px] text-foreground"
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
        title="ComposerPicker — Remove Session Context Tier Override"
        sourcePath="src/components/ComposerPicker.tsx"
        whereUsed="ChatWorkspace → Composer toolbar"
        summary="Remove the per-session Context Tier override from ComposerPicker so tier is governed cleanly by Tool Policy, Harness, and Model."
        issues={[
          'Per-session Context Tier override adds clutter and conflicts with Tool Policy / Harness / Model defaults.',
        ]}
        before={<ComposerPickerComparison showContextTier={true} />}
        variants={composerVariants}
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
