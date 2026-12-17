import { useState } from 'react';
import { GitFork, Layers, Shield, Sparkles } from 'lucide-react';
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

export function ToolPolicyContextTierProposalPage() {
  const editorVariants: ProposalVariant[] = [
    {
      id: 'before',
      label: 'Before',
      description: 'ToolPolicyEditor only configures Default Permission; Context Tier is a session override.',
      render: () => <ToolPolicyEditorBefore />,
    },
    {
      id: 'after-root',
      label: 'After (Root Policy)',
      description: 'Default Context Tier placed directly above Default Permission with inline tier hints.',
      render: () => <ToolPolicyEditorAfter forked={false} />,
    },
    {
      id: 'after-fork',
      label: 'After (Forked Policy)',
      description: 'Forked Tool Policies default to Inherit (null) and can override the parent tier.',
      render: () => <ToolPolicyEditorAfter forked={true} />,
    },
  ];

  const composerVariants: ProposalVariant[] = [
    {
      id: 'before',
      label: 'Before',
      description: 'ComposerPicker exposes a per-session Context Tier override.',
      render: () => <ComposerPickerComparison showContextTier={true} />,
    },
    {
      id: 'after',
      label: 'After',
      description: 'Context Tier removed from ComposerPicker; governed by Tool Policy / Harness / Model.',
      render: () => <ComposerPickerComparison showContextTier={false} />,
    },
  ];

  return (
    <div className="space-y-8">
      <ProposalShell
        title="ToolPolicyEditor — Default Context Tier"
        description="Adds Default Context Tier above Default Permission on Tool Policies (precedence: Model > Harness > Tool Policy > Standard)."
        targetComponent="src/components/ToolPolicyEditor.tsx"
        variants={editorVariants}
      />
      <ProposalShell
        title="ComposerPicker — Remove Session Context Tier Override"
        description="Removes the per-session Context Tier control from ComposerPicker."
        targetComponent="src/components/ComposerPicker.tsx"
        variants={composerVariants}
      />
    </div>
  );
}
