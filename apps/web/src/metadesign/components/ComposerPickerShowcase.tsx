import { useState } from 'react';
import { ComposerPicker } from '../../components/ComposerPicker';
import type { RouterConfig, Sandbox, Session } from '../../lib/api';

const FIXTURE_SANDBOXES: Sandbox[] = [
  {
    harness: 'antigravity',
    kind: 'antigravity',
    name: 'Antigravity',
    status: 'running',
    added: true,
    models: [
      { id: 'gemini-3-pro', name: 'Gemini 3 Pro' },
      { id: 'claude-sonnet-4-5', name: 'Claude Sonnet 4.5' },
    ],
  },
  {
    harness: 'codex',
    kind: 'codex',
    name: 'Codex',
    status: 'stopped',
    added: true,
    models: [
      { id: 'gpt-5.3-codex', name: 'GPT-5.3 Codex' },
      { id: 'o4-mini', name: 'o4-mini' },
    ],
  },
];

const FIXTURE_ROUTERS: RouterConfig[] = [
  {
    id: 'router_auto',
    name: 'Smart Router',
    enabled: true,
    description: 'Routes coding vs. research tasks automatically.',
  } as RouterConfig,
];

export function ComposerPickerShowcase() {
  const [mode, setMode] = useState<'standard' | 'router' | 'profile'>('standard');
  const [session, setSession] = useState<
    Pick<
      Session,
      'harness' | 'model' | 'thinkingLevel' | 'contextTier' | 'guardianReview' | 'routerId' | 'routedToAgentId'
    >
  >({
    harness: 'antigravity',
    model: 'gemini-3-pro',
    thinkingLevel: 'medium',
    contextTier: 'standard',
    guardianReview: false,
    routerId: null,
    routedToAgentId: null,
  });

  const activeSession =
    mode === 'router'
      ? { ...session, routerId: 'router_auto', routedToAgentId: null }
      : mode === 'profile'
        ? { ...session, harness: 'default', model: 'default' }
        : { ...session, routerId: null };

  return (
    <div className="space-y-6">
      <header className="h-auto flex-col items-start gap-1 border-b border-[var(--border)] px-0 pb-5">
        <h1 className="text-xl font-semibold tracking-tight text-[var(--text)]">ComposerPicker</h1>
        <p className="text-xs text-[var(--muted)]">
          Inline harness, model, thinking level, context tier, and router selector for chat and profiles.
        </p>
      </header>

      <div className="flex flex-wrap gap-1.5">
        {(['standard', 'router', 'profile'] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setMode(m)}
            className={`rounded-md border px-2.5 py-1 text-xs capitalize transition-colors ${
              mode === m
                ? 'border-[var(--accent)] bg-[var(--card)] font-medium text-[var(--text)]'
                : 'border-[var(--border)] bg-[var(--side)] text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            {m}
          </button>
        ))}
      </div>

      <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-6">
        <ComposerPicker
          session={activeSession}
          sandboxes={FIXTURE_SANDBOXES}
          routers={FIXTURE_ROUTERS}
          profileMode={mode === 'profile'}
          onChange={(changes) => setSession((prev) => ({ ...prev, ...changes }))}
        />
      </div>
    </div>
  );
}
