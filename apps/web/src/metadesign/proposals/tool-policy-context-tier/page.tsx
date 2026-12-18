import { useState } from 'react';
import { Cpu, GitFork, Layers, Shield, Sparkles } from 'lucide-react';
import { ProposalShell, type ProposalVariant } from '../../components/ProposalShell';
import {
  ToolPolicyEditor,
  type ToolCatalogSourceItem,
  type ToolPolicyDraft,
} from '../../../components/ToolPolicyEditor';
import { ComposerPicker } from '../../../components/ComposerPicker';
import { RouterModal } from '../../../components/RouterModal';
import { Button } from '../../../components/ui/button';
import type { Agent, DirectApiProvider, RouterConfig, Sandbox, Session } from '../../../lib/api';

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

const FIXTURE_SANDBOXES: Sandbox[] = [
  {
    harness: 'antigravity',
    kind: 'antigravity',
    name: 'Antigravity',
    status: 'running',
    added: true,
    models: [
      { id: 'gemini-3-pro', name: 'Gemini 3 Pro' },
      { id: 'claude-sonnet-4-6', name: 'Claude Sonnet 4.6' },
    ],
  },
  {
    harness: 'codex',
    kind: 'codex',
    name: 'Codex',
    status: 'stopped',
    added: true,
    models: [
      { id: 'gpt-5.4-mini', name: 'GPT-5.4 Mini' },
      { id: 'o4-mini', name: 'o4-mini' },
    ],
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

const FIXTURE_ROUTER: RouterConfig = {
  id: 'router-default',
  name: 'Default Smart Router',
  description: 'Routes incoming prompts to the best specialized agent',
  instructions: '',
  engineType: 'harness',
  harness: 'codex',
  model: 'gpt-5.4-mini',
  directProviderId: null,
  whitelistAgentIds: ['agent-dev', 'agent-home', 'agent-research'],
  blacklistAgentIds: [],
  fallbackAgentId: 'agent-dev',
  enabled: true,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
} as RouterConfig;

const FIXTURE_DIRECT_PROVIDERS: DirectApiProvider[] = [];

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

function ComposerPickerBefore() {
  const [session, setSession] = useState<
    Pick<
      Session,
      'harness' | 'model' | 'thinkingLevel' | 'contextTier' | 'guardianReview' | 'routerId' | 'routedToAgentId'
    >
  >({
    harness: 'antigravity',
    model: 'claude-sonnet-4-6',
    thinkingLevel: 'medium',
    contextTier: 'standard',
    guardianReview: false,
    routerId: null,
    routedToAgentId: null,
  });

  return (
    <div className="flex flex-col items-center justify-center gap-3 py-6">
      <ComposerPicker
        session={session}
        sandboxes={FIXTURE_SANDBOXES}
        routers={[FIXTURE_ROUTER]}
        onChange={(patch) => setSession((prev) => ({ ...prev, ...patch }))}
      />
      <p className="text-[11px] text-muted-foreground">
        Click the production ComposerPicker above to see the per-session Context Tier selector.
      </p>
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
  const [open, setOpen] = useState(false);

  return (
    <div className="flex flex-col items-center justify-center gap-3 py-6 text-center">
      <Button type="button" variant="secondary" onClick={() => setOpen(true)}>
        Open Production Edit Router Modal
      </Button>
      <p className="max-w-xs text-[11px] text-muted-foreground">
        Opens the actual production <code>RouterModal</code> — only Whitelist/Blacklist &amp; Fallback Agent are configurable, with no per-agent Model or Tool Policy overrides.
      </p>
      {open && (
        <RouterModal
          router={FIXTURE_ROUTER}
          agents={FIXTURE_AGENTS}
          sandboxes={FIXTURE_SANDBOXES}
          directProviders={FIXTURE_DIRECT_PROVIDERS}
          onClose={() => setOpen(false)}
          onSaved={() => setOpen(false)}
          onError={() => {}}
        />
      )}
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
        before={<ComposerPickerBefore />}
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
