import { useState } from 'react';
import type { RouterConfig, Sandbox, Session } from '../lib/api';
import {
  Popover,
  PopoverContent,
  PopoverPortal,
  PopoverTrigger,
} from './ui/popover';
import { ChevronDown, Route, Star } from 'lucide-react';
import { isModelFavorite, isModelHidden, sortModelsForHarness, useModelPrefs } from '../lib/model-prefs';

const harnesses = [
  { id: 'antigravity', label: 'agy' },
  { id: 'opencode', label: 'OC' },
  { id: 'codex', label: 'Codex' },
  { id: 'fx', label: 'fx' },
];

export function ComposerPicker({
  session,
  sandboxes,
  routers = [],
  onChange,
  profileMode = false,
}: {
  session: Pick<Session, 'harness' | 'model' | 'thinkingLevel' | 'contextTier' | 'guardianReview' | 'routerId' | 'routedToAgentId'>;
  sandboxes: Sandbox[];
  routers?: RouterConfig[];
  onChange: (changes: Partial<Session>) => void;
  profileMode?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [showingFavorites, setShowingFavorites] = useState(false);
  const { prefs: modelPrefs, toggleFavorite } = useModelPrefs();
  const enabledRouters = routers.filter((r) => r.enabled);
  const activeRouter = !profileMode && session.routerId && !session.routedToAgentId
    ? enabledRouters.find((r) => r.id === session.routerId)
    : undefined;
  const isDefaultProfile = profileMode && session.harness === 'default';
  const sandbox = isDefaultProfile
    ? undefined
    : sandboxes.find((s) => s.harness === session.harness);
  const models = isDefaultProfile
    ? []
    : sortModelsForHarness(session.harness, sandbox?.models ?? [], modelPrefs).filter(
        (m) => !isModelHidden(modelPrefs, session.harness, m.id),
      );
  const modelName = isDefaultProfile
    ? 'Default'
    : models.find((model) => model.id === session.model)?.name || session.model;
  const harnessLabel = isDefaultProfile
    ? 'Default'
    : sandbox?.name ||
      harnesses.find((harness) => harness.id === (sandbox?.kind ?? session.harness))?.label ||
      session.harness;
  const running = sandbox?.status === 'running';
  const enabledHarnesses = sandboxes
    .filter((item) => item.added)
    .map((item) => ({
      id: item.harness,
      label:
        item.name ||
        harnesses.find((h) => h.id === (item.kind ?? item.harness))?.label ||
        item.harness,
    }));
  const favoriteModels = enabledHarnesses.flatMap((h) => {
    const sb = sandboxes.find((item) => item.harness === h.id);
    const sorted = sortModelsForHarness(h.id, sb?.models ?? [], modelPrefs);
    return sorted
      .filter((m) => isModelFavorite(modelPrefs, h.id, m.id) && !isModelHidden(modelPrefs, h.id, m.id))
      .map((m) => ({ harnessId: h.id, harnessLabel: h.label, model: m }));
  });
  const filteredModels = models.filter((model) =>
    `${model.name ?? ''} ${model.id}`
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const filteredFavorites = favoriteModels.filter((entry) =>
    `${entry.model.name ?? ''} ${entry.model.id} ${entry.harnessLabel}`
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );

  return (
    <Popover
      open={open}
      onOpenChange={(value) => {
        setOpen(value);
        setQuery('');
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          className="composer-picker-trigger"
          aria-label={`${harnessLabel} · ${modelName} · ${session.thinkingLevel} · Docker`}
        >
          <span className={`composer-picker-status${running ? ' is-running' : ''}`} />
          {activeRouter && <Route size={13} className="text-[#ed9871]" />}
          <span className="composer-picker-label">{activeRouter ? activeRouter.name : modelName || 'Choose model'}</span>
          <ChevronDown size={14} className="composer-picker-chevron" />
        </button>
      </PopoverTrigger>
      <PopoverPortal>
        <PopoverContent
          side="top"
          align="end"
          sideOffset={8}
          collisionPadding={12}
          onKeyDown={(event) => {
            if (!(event.metaKey || event.ctrlKey) || !/^[1-5]$/.test(event.key))
              return;
            const model = filteredModels[Number(event.key) - 1];
            if (model) {
              event.preventDefault();
              onChange({ model: model.id });
            }
          }}
          className="z-[1200] w-[620px] max-w-[92vw] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--side)] p-0 text-[var(--text)] shadow-2xl"
        >
          <div className={profileMode ? "grid min-h-[280px] grid-cols-[6rem_minmax(0,1fr)]" : "grid min-h-[280px] grid-cols-[auto_minmax(0,1fr)] sm:grid-cols-[6rem_minmax(0,1fr)_11rem]"}>
            <div className="w-24 shrink-0 border-r border-[var(--border)] p-2">
              {!profileMode && enabledRouters.length > 0 && (
                <div className="mb-2 border-b border-[var(--border)] pb-2">
                  <div className="flex items-center gap-1 px-2 py-1.5 text-[10px] font-medium uppercase tracking-wide text-[#8e8980]">
                    <Route size={11} />
                    <span>Routers</span>
                  </div>
                  {enabledRouters.map((rt) => {
                    const active = session.routerId === rt.id;
                    return (
                      <button
                        type="button"
                        key={rt.id}
                        aria-pressed={active}
                        onClick={() => {
                          onChange({ routerId: active ? null : rt.id });
                          setOpen(false);
                        }}
                        className={`flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-xs ${active ? 'bg-[#d9622b]/15 text-[#ec956c]' : 'text-[var(--muted)] hover:bg-[var(--card)]'}`}
                      >
                        <Route size={11} className="shrink-0" />
                        <span className="truncate">{rt.name}</span>
                      </button>
                    );
                  })}
                </div>
              )}
              {favoriteModels.length > 0 && (
                <div className="mb-1 border-b border-[var(--border)] pb-1">
                  <button
                    type="button"
                    aria-pressed={showingFavorites}
                    onClick={() => {
                      setShowingFavorites(true);
                      setQuery('');
                    }}
                    className={`flex w-full items-center justify-between rounded-md px-2 py-2 text-left text-xs ${showingFavorites ? 'bg-[#d9622b]/15 text-[#ec956c]' : 'text-[var(--muted)] hover:bg-[var(--card)]'}`}
                  >
                    <span className="flex items-center gap-1.5">
                      <Star size={11} className="shrink-0 text-[var(--accent)]" fill="currentColor" />
                      <span>Favorites</span>
                    </span>
                    <span className="text-[10px] opacity-70">{favoriteModels.length}</span>
                  </button>
                </div>
              )}
              <div className="px-2 py-2 text-[10px] font-medium uppercase tracking-wide text-[#8e8980]">
                {profileMode ? 'Runtime' : 'Sandboxes'}
              </div>
              {profileMode && (
                <button
                  type="button"
                  aria-pressed={!showingFavorites && isDefaultProfile}
                  onClick={() => {
                    setShowingFavorites(false);
                    onChange({ harness: 'default', model: 'default' });
                    setQuery('');
                  }}
                  className={`mb-1 flex w-full items-center justify-between rounded-md px-2 py-2 text-left text-xs ${!showingFavorites && isDefaultProfile ? 'bg-[#d9622b]/15 text-[#ec956c]' : 'text-[var(--muted)] hover:bg-[var(--card)]'}`}
                >
                  <span>Default</span>
                </button>
              )}
              {enabledHarnesses.length ? enabledHarnesses.map((harness) => {
                const active = !showingFavorites && harness.id === session.harness;
                return (
                  <button
                    type="button"
                    key={harness.id}
                    aria-pressed={active}
                    onClick={() => {
                      setShowingFavorites(false);
                      if (harness.id === session.harness) return;
                      const sorted = sortModelsForHarness(
                        harness.id,
                        sandboxes.find((item) => item.harness === harness.id)?.models ?? [],
                        modelPrefs,
                      );
                      const first = sorted[0];
                      onChange({
                        harness: harness.id,
                        model: first?.id ?? '',
                        routerId: null,
                      });
                      setQuery('');
                    }}
                    className={`flex w-full items-center justify-between rounded-md px-2 py-2 text-left text-xs ${active ? 'bg-[#d9622b]/15 text-[#ec956c]' : 'text-[var(--muted)] hover:bg-[var(--card)]'}`}
                  >
                    <span>{harness.label}</span>
                    <span className={`h-1.5 w-1.5 rounded-full ${sandboxes.find((item) => item.harness === harness.id)?.status === 'running' ? 'bg-emerald-400' : 'bg-[#6b6760]'}`} />
                  </button>
                );
              }) : (
                <p className="px-2 py-2 text-xs text-[var(--muted)]">Start a sandbox to enable it here.</p>
              )}
            </div>
            <div className="min-w-0 flex-1 border-r border-[var(--border)] p-3">
              {showingFavorites ? (
                <>
                  <input
                    aria-label="Search favorite models"
                    className="mb-2 w-full rounded-md border border-[#393630] bg-[var(--card)] px-3 py-2 text-xs text-[var(--text)] outline-none placeholder:text-[#77736c] focus:border-[#d9622b]"
                    placeholder="Search favorite models across all harnesses..."
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                  <div className="max-h-64 overflow-y-auto">
                    {!filteredFavorites.length && (
                      <p className="px-3 py-2 text-xs text-[var(--muted)]">
                        No favorite models found
                      </p>
                    )}
                    {filteredFavorites.map((entry) => {
                      const isSelected = session.harness === entry.harnessId && session.model === entry.model.id;
                      return (
                        <div
                          key={`${entry.harnessId}::${entry.model.id}`}
                          className="group/row flex items-center gap-1 rounded-md hover:bg-[var(--card)]"
                        >
                          <button
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() => {
                              onChange({ harness: entry.harnessId, model: entry.model.id, routerId: null });
                              setOpen(false);
                            }}
                            className={`flex min-w-0 flex-1 items-center gap-2 px-3 py-2 text-left text-xs ${isSelected ? 'text-[#ed9871]' : 'text-[var(--text)]'}`}
                          >
                            <span className="min-w-0 flex-1 truncate">{entry.model.name || entry.model.id}</span>
                            <span className="shrink-0 rounded border border-[var(--border)] px-1.5 py-0.5 text-[10px] text-[var(--muted-foreground)]">
                              {entry.harnessLabel}
                            </span>
                            {isSelected && <span aria-label="Selected">✓</span>}
                          </button>
                          <button
                            type="button"
                            aria-label="Remove from favorites"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleFavorite(entry.harnessId, entry.model.id);
                            }}
                            className="mr-1.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--accent)]"
                          >
                            <Star size={12} fill="currentColor" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </>
              ) : isDefaultProfile ? (
                <div className="flex h-full min-h-[220px] flex-col items-center justify-center px-4 text-center">
                  <p className="text-sm font-medium text-[var(--text)]">Default</p>
                  <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                    Uses your workspace default harness and model without pinning a specific runtime.
                  </p>
                </div>
              ) : (
                <>
                  <input
                    aria-label="Search models"
                    className="mb-2 w-full rounded-md border border-[#393630] bg-[var(--card)] px-3 py-2 text-xs text-[var(--text)] outline-none placeholder:text-[#77736c] focus:border-[#d9622b]"
                    placeholder={`Search models in ${harnessLabel} sandbox...`}
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                  <div className="max-h-64 overflow-y-auto">
                    {!filteredModels.length && (
                      <p className="px-3 py-2 text-xs text-[var(--muted)]">
                        No models found
                      </p>
                    )}
                    {filteredModels.map((model, index) => {
                      const fav = isModelFavorite(modelPrefs, session.harness, model.id);
                      return (
                        <div
                          key={model.id}
                          className="group/row flex items-center gap-1 rounded-md hover:bg-[var(--card)]"
                        >
                          <button
                            type="button"
                            aria-pressed={session.model === model.id}
                            onClick={() => onChange({ model: model.id })}
                            className={`flex min-w-0 flex-1 items-center gap-2 px-3 py-2 text-left text-xs ${session.model === model.id ? 'text-[#ed9871]' : 'text-[var(--text)]'}`}
                          >
                            <span className="min-w-0 flex-1 truncate">
                              {model.name || model.id}
                            </span>
                            {session.model === model.id && (
                              <span aria-label="Selected">✓</span>
                            )}
                            {index < 5 && (
                              <span className="text-[#77736c]">⌘{index + 1}</span>
                            )}
                          </button>
                          <button
                            type="button"
                            aria-label={fav ? 'Remove from favorites' : 'Add to favorites'}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleFavorite(session.harness, model.id);
                            }}
                            className={
                              'mr-1.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded transition-opacity ' +
                              (fav
                                ? 'text-[var(--accent)] opacity-100'
                                : 'text-[var(--muted-foreground)] opacity-0 group-hover/row:opacity-100 hover:text-[var(--text)]')
                            }
                          >
                            <Star size={12} fill={fav ? 'currentColor' : 'none'} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
            {!profileMode && <div className="col-span-2 border-t border-[var(--border)] p-3 sm:col-span-1 sm:border-t-0">
              <div className="mb-2 text-[10px] font-medium uppercase tracking-wide text-[#8e8980]">
                Thinking Level
              </div>
              {['Low', 'Medium', 'High', 'Extra'].map((level) => (
                <button
                  type="button"
                  key={level}
                  aria-pressed={
                    session.thinkingLevel.toLowerCase() === level.toLowerCase()
                  }
                  onClick={() => onChange({ thinkingLevel: level })}
                  className={`flex w-full justify-between rounded-md px-2 py-1.5 text-left text-xs hover:bg-[var(--card)] ${session.thinkingLevel.toLowerCase() === level.toLowerCase() ? 'text-[#ed9871]' : 'text-[var(--muted)]'}`}
                >
                  <span>{level}</span>
                  {session.thinkingLevel.toLowerCase() ===
                    level.toLowerCase() && <span>✓</span>}
                </button>
              ))}
              <div className="mb-2 mt-5 text-[10px] font-medium uppercase tracking-wide text-[#8e8980]">
                Context Tier
              </div>
              <div className="flex rounded-md bg-[var(--card)] p-0.5">
                {['compact', 'standard', 'full'].map((tier) => (
                  <button
                    type="button"
                    key={tier}
                    aria-pressed={session.contextTier === tier}
                    onClick={() => onChange({ contextTier: tier })}
                    className={`flex-1 rounded px-1 py-1.5 text-[10px] ${session.contextTier === tier ? 'bg-[#d9622b] text-white' : 'text-[#aaa49b] hover:text-white'}`}
                  >
                    {tier === 'standard' ? 'std' : tier}
                  </button>
                ))}
              </div>
              <div className="mb-2 mt-5 text-[10px] font-medium uppercase tracking-wide text-[#8e8980]">
                Guardian Review
              </div>
              <div className="flex rounded-md bg-[var(--card)] p-0.5">
                {([
                  [true, 'On'],
                  [false, 'Off'],
                ] as const).map(([val, label]) => {
                  const active = (session.guardianReview ?? true) === val;
                  return (
                    <button
                      type="button"
                      key={label}
                      aria-pressed={active}
                      onClick={() => onChange({ guardianReview: val })}
                      className={`flex-1 rounded px-1 py-1.5 text-[10px] ${active ? 'bg-[#d9622b] text-white' : 'text-[#aaa49b] hover:text-white'}`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>}
          </div>
          <div className="flex justify-between gap-2 border-t border-[var(--border)] px-3 py-2 text-xs text-[#8e8980]">
            <span>
              Docker · {harnessLabel} · persistent auth vol · internal net
            </span>
            <span
              className={
                running
                  ? 'whitespace-nowrap text-emerald-400'
                  : 'whitespace-nowrap'
              }
            >
              {running ? '● Running' : '○ Stopped'}
            </span>
          </div>
        </PopoverContent>
      </PopoverPortal>
    </Popover>
  );
}
