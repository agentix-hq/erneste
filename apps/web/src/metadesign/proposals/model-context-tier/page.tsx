import { useState } from 'react';
import {
  Braces,
  Check,
  Eye,
  EyeOff,
  GripVertical,
  SlidersHorizontal,
  Star,
  X,
} from 'lucide-react';

type ContextTier = 'compact' | 'standard' | 'full';
type ModelTierPref = ContextTier | null; // null = use harness default

interface MockModel {
  id: string;
  name: string;
  contextWindow: string;
  tierPref: ModelTierPref;
}

interface MockHarness {
  id: string;
  name: string;
  kind: 'antigravity' | 'codex' | 'fx';
  subtitle: string;
  defaultTier: ContextTier;
  models: MockModel[];
}

const INITIAL_HARNESSES: MockHarness[] = [
  {
    id: 'conn-antigravity',
    name: 'Antigravity',
    kind: 'antigravity',
    subtitle: 'Cloud harness',
    defaultTier: 'standard',
    models: [
      { id: 'gemini-3-pro', name: 'Gemini 3 Pro', contextWindow: '1M', tierPref: 'full' },
      { id: 'claude-sonnet-4-5', name: 'Claude Sonnet 4.5', contextWindow: '200k', tierPref: null },
    ],
  },
  {
    id: 'conn-fx-local',
    name: 'Local vLLM (fx)',
    kind: 'fx',
    subtitle: 'OpenAI-compatible · http://192.168.1.40:8000/v1',
    defaultTier: 'compact',
    models: [
      { id: 'qwen2.5-14b-instruct', name: 'Qwen 2.5 14B Instruct', contextWindow: '32k', tierPref: null },
      { id: 'qwen2.5-coder-32b', name: 'Qwen 2.5 Coder 32B', contextWindow: '64k', tierPref: 'standard' },
    ],
  },
  {
    id: 'conn-codex',
    name: 'Codex',
    kind: 'codex',
    subtitle: 'Cloud harness',
    defaultTier: 'standard',
    models: [
      { id: 'gpt-5.3-codex', name: 'GPT-5.3 Codex', contextWindow: '256k', tierPref: null },
      { id: 'o4-mini', name: 'o4-mini', contextWindow: '128k', tierPref: 'compact' },
    ],
  },
];

const TIER_META: Record<ContextTier, { label: string; desc: string; badgeClass: string }> = {
  compact: {
    label: 'Compact',
    desc: 'Core instructions, invoked skills, minimal tool names (on-demand search_tools).',
    badgeClass: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  },
  standard: {
    label: 'Standard',
    desc: 'Core instructions, standard skills, and allowed tool definitions.',
    badgeClass: 'border-sky-500/30 bg-sky-500/10 text-sky-300',
  },
  full: {
    label: 'Full',
    desc: 'All assigned skills, full tool definitions, and maximum handoff history.',
    badgeClass: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  },
};

export function ModelContextTierProposalPage() {
  const [view, setView] = useState<'after' | 'before'>('after');
  const [harnesses, setHarnesses] = useState<MockHarness[]>(INITIAL_HARNESSES);
  const [selectedHarnessId, setSelectedHarnessId] = useState<string>('conn-fx-local');
  const [modalTarget, setModalTarget] = useState<{ harnessId: string; modelId: string } | null>(null);
  const [modalDraftTier, setModalDraftTier] = useState<ModelTierPref>(null);
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(new Set());
  const [favIds, setFavIds] = useState<Set<string>>(new Set(['gemini-3-pro', 'qwen2.5-14b-instruct']));

  const activeSettingsHarness =
    harnesses.find((h) => h.id === selectedHarnessId) ?? harnesses[0];

  const modalHarness = modalTarget ? harnesses.find((h) => h.id === modalTarget.harnessId) : null;
  const modalModel =
    modalHarness && modalTarget
      ? modalHarness.models.find((m) => m.id === modalTarget.modelId) ?? null
      : null;

  function updateHarnessDefault(harnessId: string, tier: ContextTier) {
    setHarnesses((prev) =>
      prev.map((h) => (h.id === harnessId ? { ...h, defaultTier: tier } : h)),
    );
  }

  function saveModelTierPref(harnessId: string, modelId: string, pref: ModelTierPref) {
    setHarnesses((prev) =>
      prev.map((h) =>
        h.id !== harnessId
          ? h
          : {
              ...h,
              models: h.models.map((m) =>
                m.id === modelId ? { ...m, tierPref: pref } : m,
              ),
            },
      ),
    );
    setModalTarget(null);
  }

  return (
    <div className="space-y-6">
      <header className="h-auto flex-col items-start gap-1 border-b border-[var(--border)] px-0 pb-5">
        <div className="flex items-center gap-2">
          <span className="rounded bg-[#d9622b]/15 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-[#d9622b]">
            Proposal · Issue #45
          </span>
          <span className="text-xs text-[var(--muted)]">Settings → Harnesses → Models</span>
        </div>
        <h1 className="text-xl font-semibold tracking-tight text-[var(--text)]">
          Model &amp; Harness Context Tier Preferences
        </h1>
        <p className="max-w-2xl text-xs text-[var(--muted)]">
          Move Context Tier out of Agent Profiles and Project Overrides into per-harness defaults and
          per-model preferences (including OpenAI-compatible <code>fx</code> harnesses). Composer
          picker UI remains unchanged.
        </p>
      </header>

      {/* Before / After Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex gap-1.5">
          {(
            [
              ['after', 'After (Proposed)'],
              ['before', 'Before (Current)'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setView(key)}
              className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                view === key
                  ? 'border-[var(--accent)] bg-[var(--card)] text-[var(--text)]'
                  : 'border-[var(--border)] bg-[var(--side)] text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="text-[11px] text-[var(--muted)]">
          Precedence:{' '}
          <span className="font-mono text-[var(--text)]">
            session override → model pref → harness default → standard
          </span>
        </div>
      </div>

      {view === 'before' ? (
        <div className="max-w-xl rounded-lg border border-[var(--border)] bg-[var(--card)] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[var(--text)]">
              Before: Edit Agent Profile (Research)
            </h2>
            <span className="rounded border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-[10px] text-rose-300">
              Coupled to Agent
            </span>
          </div>
          <p className="text-xs text-[var(--muted)]">
            Context Tier is stored on the agent, so switching the same Research agent from Gemini 3
            Pro to a local 14B model keeps the agent&apos;s tier unless manually changed.
          </p>
          <div className="space-y-3 rounded-md border border-[var(--border)] bg-[var(--bg)] p-4">
            <div>
              <div className="mb-1 text-[11px] font-medium text-[var(--muted)]">Agent Name</div>
              <div className="rounded border border-[var(--border)] bg-[var(--side)] px-2.5 py-1.5 text-xs text-[var(--text)]">
                Research
              </div>
            </div>
            <div className="rounded-md border border-rose-500/40 bg-rose-500/5 p-3">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-[11px] font-medium text-rose-200">
                  Context Tier (removed in After)
                </span>
                <span className="text-[10px] text-rose-300">Inherited by every session</span>
              </div>
              <div className="grid grid-cols-3 gap-1">
                {(['compact', 'standard', 'full'] as const).map((t) => (
                  <div
                    key={t}
                    className={`rounded px-2 py-1 text-center text-[11px] capitalize ${
                      t === 'standard'
                        ? 'bg-[#d9622b] text-white'
                        : 'bg-[var(--side)] text-[var(--muted)]'
                    }`}
                  >
                    {t}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <section className="max-w-3xl rounded-lg border border-[var(--border)] bg-[var(--card)] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-[var(--text)]">
                Settings → Harnesses → Models
              </h2>
              <p className="text-[11px] text-[var(--muted)]">
                Per-harness default fallback + per-model preference via each model&apos;s action
                menu.
              </p>
            </div>
            <SlidersHorizontal size={15} className="text-[var(--muted)]" />
          </div>

          {/* Harness selector tabs */}
          <div className="flex flex-wrap gap-1.5 border-b border-[var(--border)] pb-3">
            {harnesses.map((h) => (
              <button
                key={h.id}
                type="button"
                onClick={() => {
                  setSelectedHarnessId(h.id);
                }}
                className={`flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs transition-colors ${
                  h.id === activeSettingsHarness.id
                    ? 'border-[var(--accent)] bg-[var(--bg)] font-medium text-[var(--text)]'
                    : 'border-[var(--border)] bg-[var(--side)] text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                <span>{h.name}</span>
                <span
                  className={`rounded border px-1.5 py-0 text-[10px] capitalize ${TIER_META[h.defaultTier].badgeClass}`}
                >
                  {h.defaultTier}
                </span>
              </button>
            ))}
          </div>

          {/* Per-harness default context tier (flat section matching HarnessDetailCard) */}
          <div className="harness-detail-section border-t border-[var(--border)] pt-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="!m-0 text-sm font-medium text-[var(--text)]">
                  Default Context Tier
                </h4>
                <p className="!m-0 mt-0.5 text-xs text-[var(--muted-foreground)]">
                  Used when a model has no specific preference.
                </p>
              </div>
              <div className="flex rounded-md border border-[var(--border)] bg-[var(--side)] p-0.5">
                {(['compact', 'standard', 'full'] as const).map((tier) => (
                  <button
                    key={tier}
                    type="button"
                    onClick={() => updateHarnessDefault(activeSettingsHarness.id, tier)}
                    className={`rounded px-2.5 py-1 text-[11px] capitalize transition-colors ${
                      activeSettingsHarness.defaultTier === tier
                        ? 'bg-[#d9622b] font-medium text-white'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {tier}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Models list (matching HarnessDetailCard) */}
          <div className="harness-detail-section border-t border-[var(--border)] pt-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h4 className="!m-0 text-sm font-medium text-[var(--text)]">Models</h4>
              <button type="button" className="harness-refresh !m-0 text-xs">
                Rerun discovery
              </button>
            </div>
            <div className="divide-y divide-[var(--border)] rounded-md border border-[var(--border)] bg-[var(--bg)]">
              {activeSettingsHarness.models.map((m) => {
                const hidden = hiddenIds.has(m.id);
                const fav = favIds.has(m.id);
                return (
                  <div
                    key={m.id}
                    className="relative flex items-center gap-2.5 px-2.5 py-2 text-xs transition-colors hover:bg-[var(--side)]"
                  >
                    <GripVertical
                      size={14}
                      className="shrink-0 cursor-grab text-[var(--muted-foreground)]"
                    />
                    <div className={`min-w-0 flex-1 ${hidden ? 'opacity-45' : ''}`}>
                      <div className={`truncate font-medium text-[var(--text)] ${hidden ? 'line-through' : ''}`}>
                        {m.name}
                      </div>
                      <div className="truncate text-[11px] text-[var(--muted-foreground)]">
                        {m.id}
                      </div>
                    </div>

                    <button
                      type="button"
                      aria-label={`Set preferred context tier for ${m.name}`}
                      title={`Context tier: ${m.tierPref ?? `${activeSettingsHarness.defaultTier} (harness default)`}`}
                      onClick={() => {
                        setModalTarget({
                          harnessId: activeSettingsHarness.id,
                          modelId: m.id,
                        });
                        setModalDraftTier(m.tierPref);
                      }}
                      className={`!m-0 !border-0 !bg-transparent !p-1 inline-flex shrink-0 cursor-pointer items-center justify-center transition-colors ${
                        m.tierPref
                          ? 'text-[var(--accent)]'
                          : 'text-[var(--muted-foreground)] hover:text-[var(--text)]'
                      }`}
                    >
                      <Braces size={14} />
                    </button>

                    <button
                      type="button"
                      aria-label={hidden ? 'Show model in picker' : 'Hide model from picker'}
                      onClick={() =>
                        setHiddenIds((prev) => {
                          const next = new Set(prev);
                          if (next.has(m.id)) next.delete(m.id);
                          else next.add(m.id);
                          return next;
                        })
                      }
                      className={`!m-0 !border-0 !bg-transparent !p-1 inline-flex shrink-0 cursor-pointer items-center justify-center transition-colors ${
                        hidden
                          ? 'text-[var(--text)]'
                          : 'text-[var(--muted-foreground)] hover:text-[var(--text)]'
                      }`}
                    >
                      {hidden ? <Eye size={14} /> : <EyeOff size={14} />}
                    </button>

                    <button
                      type="button"
                      aria-label={fav ? 'Unfavorite model' : 'Favorite model'}
                      onClick={() =>
                        setFavIds((prev) => {
                          const next = new Set(prev);
                          if (next.has(m.id)) next.delete(m.id);
                          else next.add(m.id);
                          return next;
                        })
                      }
                      className={`!m-0 !border-0 !bg-transparent !p-1 inline-flex shrink-0 cursor-pointer items-center justify-center transition-colors ${
                        fav
                          ? 'text-[var(--accent)]'
                          : 'text-[var(--muted-foreground)] hover:text-[var(--text)]'
                      }`}
                    >
                      <Star size={14} fill={fav ? 'currentColor' : 'none'} />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* Set preferred context tier Modal */}
      {modalHarness && modalModel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-lg border border-[var(--border)] bg-[var(--card)] p-5 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-[var(--text)]">
                  Set preferred context tier
                </h3>
                <p className="text-xs text-[var(--muted)]">
                  {modalHarness.name} · <span className="font-mono">{modalModel.id}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalTarget(null)}
                className="rounded p-1 text-[var(--muted)] hover:bg-white/5 hover:text-[var(--text)]"
              >
                <X size={15} />
              </button>
            </div>

            <div className="space-y-1.5">
              {(
                [
                  {
                    value: null as ModelTierPref,
                    label: `Use harness default (${modalHarness.defaultTier})`,
                    desc: `Inherits ${modalHarness.name}'s default context tier.`,
                  },
                  {
                    value: 'compact' as ModelTierPref,
                    label: 'Compact',
                    desc: TIER_META.compact.desc,
                  },
                  {
                    value: 'standard' as ModelTierPref,
                    label: 'Standard',
                    desc: TIER_META.standard.desc,
                  },
                  {
                    value: 'full' as ModelTierPref,
                    label: 'Full',
                    desc: TIER_META.full.desc,
                  },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.value ?? 'inherit'}
                  type="button"
                  onClick={() => setModalDraftTier(opt.value)}
                  className={`flex w-full items-start gap-2.5 rounded-md border px-3 py-2.5 text-left transition-colors ${
                    modalDraftTier === opt.value
                      ? 'border-[#d9622b] bg-[#d9622b]/10'
                      : 'border-[var(--border)] bg-[var(--bg)] hover:border-[var(--muted)]'
                  }`}
                >
                  <span
                    className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border ${
                      modalDraftTier === opt.value
                        ? 'border-[#d9622b] bg-[#d9622b] text-white'
                        : 'border-[var(--muted)]'
                    }`}
                  >
                    {modalDraftTier === opt.value && <Check size={10} />}
                  </span>
                  <span>
                    <span className="block text-xs font-medium text-[var(--text)]">
                      {opt.label}
                    </span>
                    <span className="block text-[11px] text-[var(--muted)]">{opt.desc}</span>
                  </span>
                </button>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setModalTarget(null)}
                className="rounded-md border border-[var(--border)] bg-[var(--side)] px-3 py-1.5 text-xs text-[var(--muted)] hover:text-[var(--text)]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() =>
                  saveModelTierPref(modalHarness.id, modalModel.id, modalDraftTier)
                }
                className="rounded-md bg-[#d9622b] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#e06d36]"
              >
                Save preference
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
