import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, DollarSign, Plus, RefreshCw, Trash2 } from 'lucide-react';
import {
  ernesteApi,
  type ModelPricingEntry,
  type Sandbox,
  type StatisticsRange,
  type StatisticsResponse,
} from '../lib/api';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Badge } from './ui/badge';

const SERIES_COLORS = [
  '#d9622b', // Erneste terracotta accent
  '#6c8ebf', // muted slate blue
  '#63a375', // muted sage
  '#c99b3b', // warm ochre
  '#9d7cd8', // muted violet
  '#5da9a6', // muted teal
];

const RANGE_OPTIONS: Array<{ value: StatisticsRange; label: string }> = [
  { value: '24h', label: '24h' },
  { value: '7d', label: '7d' },
  { value: '30d', label: '30d' },
  { value: '90d', label: '90d' },
];

type StatsViewMode = 'cost' | 'tokens' | 'pricing';
type BreakdownMode = 'model' | 'bucket';

export function formatUsd(value: number): string {
  if (!Number.isFinite(value) || value === 0) return '$0.00';
  if (Math.abs(value) < 0.01) return `$${value.toFixed(4)}`;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: value >= 100 ? 2 : 2,
  }).format(value);
}

export function formatTokensCompact(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0';
  if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(2).replace(/\.00$/, '')}B`;
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2).replace(/\.00$/, '')}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(Math.round(value));
}

function formatPct(fraction: number): string {
  if (!Number.isFinite(fraction) || fraction <= 0) return '0%';
  const pct = fraction * 100;
  if (pct < 0.1) return '<0.1%';
  return `${pct.toFixed(1)}%`;
}

function buildSmoothPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const cx = (p0.x + p1.x) / 2;
    d += ` C ${cx.toFixed(2)} ${p0.y.toFixed(2)}, ${cx.toFixed(2)} ${p1.y.toFixed(2)}, ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`;
  }
  return d;
}

function pricingKey(harness: string, modelId: string): string {
  return `${harness}\0${modelId}`;
}

export function StatisticsSettings({
  sandboxes,
  pricing,
  onPricingChanged,
  onError,
  initialViewMode = 'cost',
  focusModel,
}: {
  sandboxes: Sandbox[];
  pricing: ModelPricingEntry[];
  onPricingChanged: () => void;
  onError: (msg: string) => void;
  initialViewMode?: StatsViewMode;
  focusModel?: { harness: string; modelId: string } | null;
}) {
  const [range, setRange] = useState<StatisticsRange>('30d');
  const [harnessFilter, setHarnessFilter] = useState<string>('');
  const [viewMode, setViewMode] = useState<StatsViewMode>(initialViewMode);
  const [breakdownMode, setBreakdownMode] = useState<BreakdownMode>('model');
  const [stats, setStats] = useState<StatisticsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  // Pricing editor drafts keyed by `${harness}\0${modelId}`
  const [drafts, setDrafts] = useState<
    Record<string, { in: string; out: string; cacheRead: string; cacheWrite: string }>
  >({});
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [savedKey, setSavedKey] = useState<string | null>(null);
  const [newHarness, setNewHarness] = useState('');
  const [newModelId, setNewModelId] = useState('');
  const [newIn, setNewIn] = useState('');
  const [newOut, setNewOut] = useState('');

  useEffect(() => {
    if (focusModel) {
      setViewMode('pricing');
      setHarnessFilter(focusModel.harness);
    }
  }, [focusModel]);

  const loadStats = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      try {
        const res = await ernesteApi.statistics.get({
          range,
          harness: harnessFilter || null,
          signal,
        });
        if (!signal?.aborted) setStats(res);
      } catch (err) {
        if (!signal?.aborted) onError(err instanceof Error ? err.message : String(err));
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [range, harnessFilter, onError],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadStats(controller.signal);
    return () => controller.abort();
  }, [loadStats]);

  const harnessNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const sb of sandboxes) {
      map.set(sb.harness, sb.name || sb.harness);
    }
    return map;
  }, [sandboxes]);

  const harnessIds = useMemo(() => {
    const set = new Set<string>();
    for (const sb of sandboxes) set.add(sb.harness);
    for (const h of stats?.byHarness ?? []) set.add(h.harness);
    for (const p of pricing) set.add(p.harness);
    return [...set].sort();
  }, [sandboxes, stats, pricing]);

  const harnessColor = useMemo(() => {
    const map = new Map<string, string>();
    harnessIds.forEach((id, idx) => {
      map.set(id, SERIES_COLORS[idx % SERIES_COLORS.length]);
    });
    return map;
  }, [harnessIds]);

  const pricingMap = useMemo(() => {
    const map = new Map<string, ModelPricingEntry>();
    for (const p of pricing) {
      map.set(pricingKey(p.harness, p.modelId), p);
    }
    return map;
  }, [pricing]);

  const allKnownModels = useMemo(() => {
    const map = new Map<string, { harness: string; modelId: string; label: string }>();
    for (const sb of sandboxes) {
      for (const m of sb.models ?? []) {
        const id = typeof m === 'string' ? m : m.id;
        const name = typeof m === 'string' ? m : m.name || m.id;
        const key = pricingKey(sb.harness, id);
        if (!map.has(key)) map.set(key, { harness: sb.harness, modelId: id, label: name });
      }
    }
    for (const m of stats?.byModel ?? []) {
      const key = pricingKey(m.harness, m.model);
      if (!map.has(key)) map.set(key, { harness: m.harness, modelId: m.model, label: m.model });
    }
    for (const p of pricing) {
      const key = pricingKey(p.harness, p.modelId);
      if (!map.has(key)) map.set(key, { harness: p.harness, modelId: p.modelId, label: p.modelId });
    }
    return [...map.values()]
      .filter((m) => !harnessFilter || m.harness === harnessFilter)
      .sort((a, b) => a.harness.localeCompare(b.harness) || a.label.localeCompare(b.label));
  }, [sandboxes, stats, pricing, harnessFilter]);

  function getDraft(harness: string, modelId: string) {
    const key = pricingKey(harness, modelId);
    if (drafts[key]) return drafts[key];
    const existing = pricingMap.get(key);
    return {
      in: existing ? String(existing.inputPerMillionUsd) : '',
      out: existing ? String(existing.outputPerMillionUsd) : '',
      cacheRead: existing?.cacheReadPerMillionUsd != null ? String(existing.cacheReadPerMillionUsd) : '',
      cacheWrite: existing?.cacheWritePerMillionUsd != null ? String(existing.cacheWritePerMillionUsd) : '',
    };
  }

  function updateDraft(
    harness: string,
    modelId: string,
    field: 'in' | 'out' | 'cacheRead' | 'cacheWrite',
    value: string,
  ) {
    const key = pricingKey(harness, modelId);
    const cur = getDraft(harness, modelId);
    setDrafts((prev) => ({
      ...prev,
      [key]: { ...cur, [field]: value },
    }));
  }

  async function savePrice(harness: string, modelId: string) {
    const key = pricingKey(harness, modelId);
    const draft = getDraft(harness, modelId);
    const inputPerMillionUsd = draft.in.trim() === '' ? 0 : Number(draft.in);
    const outputPerMillionUsd = draft.out.trim() === '' ? 0 : Number(draft.out);
    const cacheReadPerMillionUsd = draft.cacheRead.trim() === '' ? null : Number(draft.cacheRead);
    const cacheWritePerMillionUsd = draft.cacheWrite.trim() === '' ? null : Number(draft.cacheWrite);
    if (
      !Number.isFinite(inputPerMillionUsd) ||
      inputPerMillionUsd < 0 ||
      !Number.isFinite(outputPerMillionUsd) ||
      outputPerMillionUsd < 0 ||
      (cacheReadPerMillionUsd !== null && (!Number.isFinite(cacheReadPerMillionUsd) || cacheReadPerMillionUsd < 0)) ||
      (cacheWritePerMillionUsd !== null && (!Number.isFinite(cacheWritePerMillionUsd) || cacheWritePerMillionUsd < 0))
    ) {
      onError('Prices must be non-negative numbers.');
      return;
    }
    setSavingKey(key);
    try {
      await ernesteApi.modelPricing.upsert({
        harness,
        modelId,
        inputPerMillionUsd,
        outputPerMillionUsd,
        cacheReadPerMillionUsd,
        cacheWritePerMillionUsd,
      });
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      setSavedKey(key);
      window.setTimeout(() => setSavedKey((cur) => (cur === key ? null : cur)), 1500);
      onPricingChanged();
      void loadStats();
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingKey(null);
    }
  }

  async function deletePrice(harness: string, modelId: string) {
    const key = pricingKey(harness, modelId);
    setSavingKey(key);
    try {
      await ernesteApi.modelPricing.delete(harness, modelId);
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      onPricingChanged();
      void loadStats();
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingKey(null);
    }
  }

  // Chart calculations
  const series = stats?.series ?? [];
  const chartHarnesses = useMemo(() => {
    if (harnessFilter) return [harnessFilter];
    return (stats?.byHarness ?? []).map((h) => h.harness);
  }, [harnessFilter, stats]);

  const maxChartValue = useMemo(() => {
    let max = 0;
    for (const pt of series) {
      if (chartHarnesses.length <= 1) {
        const v = viewMode === 'cost' ? pt.totalCostUsd : pt.totalTokens;
        if (v > max) max = v;
      } else {
        for (const h of chartHarnesses) {
          const v = viewMode === 'cost' ? (pt.byHarness[h]?.costUsd ?? 0) : (pt.byHarness[h]?.tokens ?? 0);
          if (v > max) max = v;
        }
      }
    }
    return max > 0 ? max * 1.15 : 1;
  }, [series, chartHarnesses, viewMode]);

  const totals = stats?.totals;
  const isCost = viewMode === 'cost';

  // Stacked breakdown segments
  const breakdownSegments = useMemo(() => {
    if (!totals) return [];
    if (isCost) {
      return [
        { key: 'input', label: 'Input', value: totals.inputCostUsd, color: '#6c8ebf' },
        { key: 'cacheRead', label: 'Cache read', value: totals.cacheReadCostUsd, color: '#9d7cd8' },
        { key: 'cacheWrite', label: 'Cache write', value: totals.cacheWriteCostUsd, color: '#c99b3b' },
        { key: 'output', label: 'Output', value: totals.outputCostUsd, color: '#d9622b' },
        ...(totals.reportedCostFallbackUsd > 0
          ? [{ key: 'reported', label: 'Provider-reported', value: totals.reportedCostFallbackUsd, color: '#5da9a6' }]
          : []),
      ].filter((s) => s.value > 0);
    }
    return [
      { key: 'input', label: 'Uncached in', value: totals.inputTokens, color: '#6c8ebf' },
      { key: 'cacheRead', label: 'Cache read', value: totals.cacheReadTokens, color: '#9d7cd8' },
      { key: 'cacheWrite', label: 'Cache write', value: totals.cacheWriteTokens, color: '#c99b3b' },
      { key: 'output', label: 'Output', value: totals.outputTokens, color: '#d9622b' },
    ].filter((s) => s.value > 0);
  }, [totals, isCost]);

  const breakdownSum = breakdownSegments.reduce((acc, s) => acc + s.value, 0);

  // SVG chart dimensions
  const W = 420;
  const H = 132;
  const PAD_L = 44;
  const PAD_R = 8;
  const PAD_T = 10;
  const PAD_B = 22;
  const plotW = W - PAD_L - PAD_R;
  const plotH = H - PAD_T - PAD_B;
  const xFor = (i: number) => (series.length <= 1 ? PAD_L + plotW / 2 : PAD_L + (i / (series.length - 1)) * plotW);
  const yFor = (v: number) => PAD_T + plotH - (Math.max(0, v) / maxChartValue) * plotH;

  return (
    <div className="space-y-4">
      {/* Compact top control bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="!m-0">Statistics</h3>
          <select
            aria-label="Filter harness"
            value={harnessFilter}
            onChange={(e) => setHarnessFilter(e.target.value)}
            className="!m-0 rounded-md border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-xs text-[var(--text)]"
          >
            <option value="">All harnesses</option>
            {harnessIds.map((id) => (
              <option key={id} value={id}>
                {harnessNames.get(id) || id}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {viewMode !== 'pricing' && (
            <div className="inline-flex rounded-md border border-[var(--border)] bg-[var(--bg)] p-0.5">
              {RANGE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setRange(opt.value)}
                  className={`!m-0 cursor-pointer rounded border-0 px-2 py-1 text-[11px] font-medium transition-colors ${
                    range === opt.value
                      ? '!bg-[var(--card)] !text-[var(--text)]'
                      : '!bg-transparent !text-[var(--muted-foreground)] hover:!text-[var(--text)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
          <div className="inline-flex rounded-md border border-[var(--border)] bg-[var(--bg)] p-0.5" role="tablist" aria-label="Statistics view">
            {([
              ['cost', 'Cost'],
              ['tokens', 'Tokens'],
              ['pricing', 'Pricing'],
            ] as const).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                role="tab"
                aria-selected={viewMode === mode}
                onClick={() => setViewMode(mode)}
                className={`!m-0 cursor-pointer rounded border-0 px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  viewMode === mode
                    ? '!bg-[var(--card)] !text-[var(--text)]'
                    : '!bg-transparent !text-[var(--muted-foreground)] hover:!text-[var(--text)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            aria-label="Refresh statistics"
            title="Refresh statistics"
            onClick={() => void loadStats()}
            className="!m-0 inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-[var(--border)] bg-[var(--card)] !p-0 text-[var(--muted-foreground)] transition-colors hover:text-[var(--text)]"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {viewMode === 'pricing' ? (
        <div className="space-y-3">
          <p className="!m-0 text-xs text-[var(--muted-foreground)]">
            Set price per 1M tokens (USD) for models across your harnesses. Costs in Statistics use these rates and fall back to provider-reported cost when unset.
          </p>

          <div className="overflow-x-auto rounded-md border border-[var(--border)] bg-[var(--card)]">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border)] text-[10px] uppercase tracking-wider text-[var(--muted-foreground)]">
                  <th className="px-2.5 py-2 font-medium">Harness / Model</th>
                  <th className="w-24 px-2 py-2 font-medium">In $/1M</th>
                  <th className="w-24 px-2 py-2 font-medium">Out $/1M</th>
                  <th className="w-24 px-2 py-2 font-medium">Cache R</th>
                  <th className="w-24 px-2 py-2 font-medium">Cache W</th>
                  <th className="w-16 px-2 py-2 text-right font-medium">Save</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {allKnownModels.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-6 text-center text-xs text-[var(--muted-foreground)]">
                      No models discovered or recorded yet. Add one below or start a harness to discover models.
                    </td>
                  </tr>
                ) : (
                  allKnownModels.map((m) => {
                    const key = pricingKey(m.harness, m.modelId);
                    const draft = getDraft(m.harness, m.modelId);
                    const hasSaved = pricingMap.has(key);
                    const isFocused =
                      focusModel?.harness === m.harness && focusModel?.modelId === m.modelId;
                    const isDirty = Boolean(drafts[key]);
                    return (
                      <tr
                        key={key}
                        className={isFocused ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--side)]/50'}
                      >
                        <td className="px-2.5 py-1.5">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className="h-1.5 w-1.5 shrink-0 rounded-full"
                              style={{ backgroundColor: harnessColor.get(m.harness) || '#d9622b' }}
                            />
                            <span className="truncate font-medium text-[var(--text)]">{m.label}</span>
                          </div>
                          <div className="truncate pl-3 text-[10px] text-[var(--muted-foreground)]">
                            {harnessNames.get(m.harness) || m.harness}
                            {m.label !== m.modelId ? ` · ${m.modelId}` : ''}
                          </div>
                        </td>
                        {(['in', 'out', 'cacheRead', 'cacheWrite'] as const).map((field) => (
                          <td key={field} className="px-1.5 py-1.5">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              aria-label={`${m.modelId} ${field} price per 1M tokens`}
                              placeholder={field === 'in' || field === 'out' ? '0' : '—'}
                              value={draft[field]}
                              onChange={(e) => updateDraft(m.harness, m.modelId, field, e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') void savePrice(m.harness, m.modelId);
                              }}
                              className="!m-0 w-full rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 py-1 font-mono text-[11px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
                            />
                          </td>
                        ))}
                        <td className="px-2 py-1.5 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              aria-label={`Save pricing for ${m.modelId}`}
                              disabled={savingKey === key || (!isDirty && hasSaved)}
                              onClick={() => void savePrice(m.harness, m.modelId)}
                              className={`!m-0 inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded border border-[var(--border)] !p-0 transition-colors disabled:opacity-40 ${
                                savedKey === key
                                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-400'
                                  : isDirty
                                    ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]'
                                    : 'bg-[var(--bg)] text-[var(--muted-foreground)] hover:text-[var(--text)]'
                              }`}
                            >
                              <Check size={12} />
                            </button>
                            {hasSaved && (
                              <button
                                type="button"
                                aria-label={`Clear pricing for ${m.modelId}`}
                                disabled={savingKey === key}
                                onClick={() => void deletePrice(m.harness, m.modelId)}
                                className="!m-0 inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded border border-[var(--border)] bg-[var(--bg)] !p-0 text-[var(--muted-foreground)] transition-colors hover:text-red-400 disabled:opacity-40"
                              >
                                <Trash2 size={11} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <form
            className="flex flex-wrap items-end gap-2 rounded-md border border-[var(--border)] bg-[var(--card)] p-2.5"
            onSubmit={(e) => {
              e.preventDefault();
              const h = (newHarness || harnessFilter || harnessIds[0] || '').trim();
              const m = newModelId.trim();
              if (!h || !m) return;
              void (async () => {
                try {
                  await ernesteApi.modelPricing.upsert({
                    harness: h,
                    modelId: m,
                    inputPerMillionUsd: newIn.trim() === '' ? 0 : Number(newIn),
                    outputPerMillionUsd: newOut.trim() === '' ? 0 : Number(newOut),
                  });
                  setNewModelId('');
                  setNewIn('');
                  setNewOut('');
                  onPricingChanged();
                  void loadStats();
                } catch (err) {
                  onError(err instanceof Error ? err.message : String(err));
                }
              })();
            }}
          >
            <label className="!m-0 flex-1 min-w-[110px] space-y-1 text-[10px] uppercase tracking-wider text-[var(--muted-foreground)]">
              <span>Harness</span>
              <select
                value={newHarness || harnessFilter || harnessIds[0] || ''}
                onChange={(e) => setNewHarness(e.target.value)}
                className="!m-0 w-full rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-xs normal-case tracking-normal text-[var(--text)]"
              >
                {harnessIds.map((id) => (
                  <option key={id} value={id}>
                    {harnessNames.get(id) || id}
                  </option>
                ))}
              </select>
            </label>
            <label className="!m-0 flex-[2] min-w-[140px] space-y-1 text-[10px] uppercase tracking-wider text-[var(--muted-foreground)]">
              <span>Model ID</span>
              <Input
                value={newModelId}
                onChange={(e) => setNewModelId(e.target.value)}
                placeholder="e.g. claude-sonnet-4-6"
                className="!m-0 !h-7 !text-xs normal-case tracking-normal"
                required
              />
            </label>
            <label className="!m-0 w-20 space-y-1 text-[10px] uppercase tracking-wider text-[var(--muted-foreground)]">
              <span>In $/1M</span>
              <Input
                type="number"
                min="0"
                step="any"
                value={newIn}
                onChange={(e) => setNewIn(e.target.value)}
                placeholder="0"
                className="!m-0 !h-7 !font-mono !text-xs normal-case tracking-normal"
              />
            </label>
            <label className="!m-0 w-20 space-y-1 text-[10px] uppercase tracking-wider text-[var(--muted-foreground)]">
              <span>Out $/1M</span>
              <Input
                type="number"
                min="0"
                step="any"
                value={newOut}
                onChange={(e) => setNewOut(e.target.value)}
                placeholder="0"
                className="!m-0 !h-7 !font-mono !text-xs normal-case tracking-normal"
              />
            </label>
            <Button type="submit" size="sm" className="!m-0 !h-7 gap-1 px-2.5 text-xs">
              <Plus size={12} /> Add
            </Button>
          </form>
        </div>
      ) : (
        <>
          {/* Hero KPI + Chart */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,220px)_1fr]">
            <div className="rounded-md border border-[var(--border)] bg-[var(--card)] p-3 flex flex-col justify-between gap-3">
              <div>
                <div className="font-mono text-2xl font-semibold tracking-tight text-[var(--text)]">
                  {isCost
                    ? formatUsd(totals?.costUsd ?? 0)
                    : formatTokensCompact(totals?.processedTokens ?? 0)}
                </div>
                <div className="mt-0.5 text-[11px] text-[var(--muted-foreground)]">
                  {totals?.sessions ?? 0} {(totals?.sessions ?? 0) === 1 ? 'session' : 'sessions'} ·{' '}
                  {isCost ? 'Configured & reported' : 'Processed tokens'}
                </div>
              </div>
              <div className="space-y-1.5">
                {(stats?.byHarness ?? []).length === 0 ? (
                  <p className="!m-0 text-[11px] text-[var(--muted-foreground)]">
                    No usage recorded in this window.
                  </p>
                ) : (
                  (stats?.byHarness ?? []).map((h) => {
                    const color = harnessColor.get(h.harness) || '#d9622b';
                    const share = isCost ? h.shareCost : h.shareTokens;
                    return (
                      <div key={h.harness} className="space-y-0.5 text-[11px]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex min-w-0 items-center gap-1.5">
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ backgroundColor: color }}
                            />
                            <span className="truncate font-medium text-[var(--text)]">
                              {harnessNames.get(h.harness) || h.harness}
                            </span>
                            <span className="shrink-0 text-[10px] text-[var(--muted-foreground)]">
                              {h.sessions}s
                            </span>
                          </span>
                          <span className="shrink-0 font-mono text-[var(--text)]">
                            {isCost ? formatUsd(h.costUsd) : formatTokensCompact(h.processedTokens)}
                          </span>
                        </div>
                        <div className="pl-3.5 text-[10px] text-[var(--muted-foreground)]">
                          {formatPct(share)} ·{' '}
                          {isCost
                            ? `${formatTokensCompact(h.processedTokens)} tok`
                            : formatUsd(h.costUsd)}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <div className="rounded-md border border-[var(--border)] bg-[var(--card)] p-3 flex flex-col">
              <div className="mb-1 flex items-center justify-between text-[11px] text-[var(--muted-foreground)]">
                <span>
                  {stats?.bucketUnit === 'hour' ? 'Hourly' : 'Daily'} {isCost ? 'cost' : 'tokens'}
                </span>
                {hoveredIdx !== null && series[hoveredIdx] && (
                  <span className="font-mono text-[var(--text)]">
                    {series[hoveredIdx].label}:{' '}
                    {isCost
                      ? formatUsd(series[hoveredIdx].totalCostUsd)
                      : formatTokensCompact(series[hoveredIdx].totalTokens)}
                  </span>
                )}
              </div>
              <div className="relative flex-1 min-h-[132px]">
                <svg
                  viewBox={`0 0 ${W} ${H}`}
                  className="h-full w-full overflow-visible"
                  onMouseLeave={() => setHoveredIdx(null)}
                >
                  {/* Gridlines */}
                  {[0, 0.5, 1].map((t) => {
                    const y = PAD_T + plotH * (1 - t);
                    const val = maxChartValue * t;
                    return (
                      <g key={t}>
                        <line
                          x1={PAD_L}
                          x2={W - PAD_R}
                          y1={y}
                          y2={y}
                          stroke="var(--border)"
                          strokeWidth="1"
                          strokeDasharray={t === 0 ? undefined : '2 3'}
                        />
                        <text
                          x={PAD_L - 6}
                          y={y + 3}
                          textAnchor="end"
                          fill="var(--muted-foreground)"
                          fontSize="9"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {isCost
                            ? val === 0
                              ? '$0'
                              : val >= 100
                                ? `$${Math.round(val)}`
                                : `$${val.toFixed(val < 1 ? 2 : 1)}`
                            : formatTokensCompact(val)}
                        </text>
                      </g>
                    );
                  })}

                  {/* Series paths */}
                  {(chartHarnesses.length > 0 ? chartHarnesses : ['__total__']).map((hId) => {
                    const color = hId === '__total__' ? '#d9622b' : harnessColor.get(hId) || '#d9622b';
                    const pts = series.map((pt, i) => {
                      const val =
                        hId === '__total__'
                          ? isCost
                            ? pt.totalCostUsd
                            : pt.totalTokens
                          : isCost
                            ? (pt.byHarness[hId]?.costUsd ?? 0)
                            : (pt.byHarness[hId]?.tokens ?? 0);
                      return { x: xFor(i), y: yFor(val) };
                    });
                    const lineD = buildSmoothPath(pts);
                    const areaD =
                      pts.length > 0
                        ? `${lineD} L ${pts[pts.length - 1].x.toFixed(2)} ${(PAD_T + plotH).toFixed(2)} L ${pts[0].x.toFixed(2)} ${(PAD_T + plotH).toFixed(2)} Z`
                        : '';
                    return (
                      <g key={hId}>
                        {areaD && <path d={areaD} fill={color} fillOpacity="0.12" />}
                        {lineD && (
                          <path
                            d={lineD}
                            fill="none"
                            stroke={color}
                            strokeWidth="1.75"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        )}
                      </g>
                    );
                  })}

                  {/* X-axis labels (start / mid / end) */}
                  {series.length > 0 &&
                    [0, Math.floor((series.length - 1) / 2), series.length - 1]
                      .filter((idx, i, arr) => arr.indexOf(idx) === i)
                      .map((idx) => (
                        <text
                          key={idx}
                          x={xFor(idx)}
                          y={H - 5}
                          textAnchor={idx === 0 ? 'start' : idx === series.length - 1 ? 'end' : 'middle'}
                          fill="var(--muted-foreground)"
                          fontSize="9"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {series[idx].label}
                        </text>
                      ))}

                  {/* Hover guide */}
                  {hoveredIdx !== null && series[hoveredIdx] && (
                    <line
                      x1={xFor(hoveredIdx)}
                      x2={xFor(hoveredIdx)}
                      y1={PAD_T}
                      y2={PAD_T + plotH}
                      stroke="var(--muted-foreground)"
                      strokeWidth="1"
                      strokeDasharray="2 2"
                    />
                  )}

                  {/* Invisible hit targets */}
                  {series.map((pt, i) => {
                    const step = series.length <= 1 ? plotW : plotW / (series.length - 1);
                    return (
                      <rect
                        key={pt.bucket}
                        x={Math.max(PAD_L, xFor(i) - step / 2)}
                        y={PAD_T}
                        width={step}
                        height={plotH}
                        fill="transparent"
                        onMouseEnter={() => setHoveredIdx(i)}
                      />
                    );
                  })}
                </svg>
              </div>
            </div>
          </div>

          {/* Totals strip */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {[
              { label: 'Processed', value: formatTokensCompact(totals?.processedTokens ?? 0) },
              { label: 'Cache read', value: formatTokensCompact(totals?.cacheReadTokens ?? 0) },
              { label: 'Uncached in', value: formatTokensCompact(totals?.inputTokens ?? 0) },
              { label: 'Output', value: formatTokensCompact(totals?.outputTokens ?? 0) },
              isCost && (totals?.cacheSavingsUsd ?? 0) > 0
                ? { label: 'Cache savings', value: formatUsd(totals?.cacheSavingsUsd ?? 0) }
                : { label: 'Cache write', value: formatTokensCompact(totals?.cacheWriteTokens ?? 0) },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-md border border-[var(--border)] bg-[var(--card)] px-2.5 py-2"
              >
                <div className="text-[10px] text-[var(--muted-foreground)]">{item.label}</div>
                <div className="mt-0.5 font-mono text-sm font-medium text-[var(--text)]">
                  {item.value}
                </div>
              </div>
            ))}
          </div>

          {/* Stacked bar breakdown */}
          {breakdownSum > 0 && (
            <div className="space-y-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] p-3">
              <div className="flex items-center justify-between text-[11px] text-[var(--muted-foreground)]">
                <span>{isCost ? 'Cost by type' : 'Tokens by type'}</span>
                <span className="font-mono text-[var(--text)]">
                  {isCost ? formatUsd(breakdownSum) : formatTokensCompact(breakdownSum)}
                </span>
              </div>
              <div className="flex h-2 w-full overflow-hidden rounded-full bg-[var(--bg)]">
                {breakdownSegments.map((seg) => (
                  <div
                    key={seg.key}
                    style={{
                      width: `${Math.max(1, (seg.value / breakdownSum) * 100)}%`,
                      backgroundColor: seg.color,
                    }}
                    title={`${seg.label}: ${isCost ? formatUsd(seg.value) : formatTokensCompact(seg.value)}`}
                  />
                ))}
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--muted-foreground)]">
                {breakdownSegments.map((seg) => (
                  <span key={seg.key} className="inline-flex items-center gap-1.5">
                    <span
                      className="h-2 w-2 rounded-sm"
                      style={{ backgroundColor: seg.color }}
                    />
                    <span>{seg.label}</span>
                    <span className="font-mono text-[var(--text)]">
                      {isCost ? formatUsd(seg.value) : formatTokensCompact(seg.value)}
                    </span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Breakdown table */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="!m-0 text-xs font-medium text-[var(--text)]">Breakdown</h4>
              <div className="inline-flex rounded-md border border-[var(--border)] bg-[var(--bg)] p-0.5">
                {([
                  ['model', 'Model'],
                  ['bucket', stats?.bucketUnit === 'hour' ? 'Hour' : 'Day'],
                ] as const).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setBreakdownMode(mode)}
                    className={`!m-0 cursor-pointer rounded border-0 px-2 py-0.5 text-[11px] font-medium transition-colors ${
                      breakdownMode === mode
                        ? '!bg-[var(--card)] !text-[var(--text)]'
                        : '!bg-transparent !text-[var(--muted-foreground)] hover:!text-[var(--text)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {breakdownMode === 'model' ? (
              <div className="overflow-hidden rounded-md border border-[var(--border)] bg-[var(--card)]">
                {(stats?.byModel ?? []).length === 0 ? (
                  <div className="px-3 py-6 text-center text-xs text-[var(--muted-foreground)]">
                    No model usage recorded for this period yet.{' '}
                    <button
                      type="button"
                      className="!m-0 !border-0 !bg-transparent !p-0 text-[var(--accent)] underline cursor-pointer"
                      onClick={() => setViewMode('pricing')}
                    >
                      Configure model pricing
                    </button>
                  </div>
                ) : (
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--border)] text-[10px] uppercase tracking-wider text-[var(--muted-foreground)]">
                        <th className="w-8 px-2.5 py-2 font-medium">#</th>
                        <th className="px-2 py-2 font-medium">Model</th>
                        <th className="w-24 px-2 py-2 text-right font-medium">
                          {isCost ? 'Cost' : 'Tokens'}
                        </th>
                        <th className="w-16 px-2 py-2 text-right font-medium">Share</th>
                        <th className="w-20 px-2 py-2 text-right font-medium">
                          {isCost ? 'Tokens' : 'Cost'}
                        </th>
                        <th className="w-9 px-2 py-2" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {(stats?.byModel ?? []).map((m, idx) => {
                        const share = isCost ? m.shareCost : m.shareTokens;
                        const color = harnessColor.get(m.harness) || '#d9622b';
                        return (
                          <tr key={`${m.harness}::${m.model}`} className="hover:bg-[var(--side)]/40">
                            <td className="px-2.5 py-2 font-mono text-[11px] text-[var(--muted-foreground)]">
                              {idx + 1}
                            </td>
                            <td className="px-2 py-2">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="truncate font-medium text-[var(--text)]">{m.model}</span>
                                <Badge className="shrink-0 px-1.5 py-0 text-[9px]">
                                  {harnessNames.get(m.harness) || m.harness}
                                </Badge>
                              </div>
                              <div className="mt-1 h-1 w-full max-w-[180px] overflow-hidden rounded-full bg-[var(--bg)]">
                                <div
                                  className="h-full rounded-full"
                                  style={{
                                    width: `${Math.max(share > 0 ? 2 : 0, Math.round(share * 100))}%`,
                                    backgroundColor: color,
                                  }}
                                />
                              </div>
                            </td>
                            <td className="px-2 py-2 text-right font-mono text-[var(--text)]">
                              {isCost ? formatUsd(m.costUsd) : formatTokensCompact(m.processedTokens)}
                            </td>
                            <td className="px-2 py-2 text-right font-mono text-[11px] text-[var(--muted-foreground)]">
                              {formatPct(share)}
                            </td>
                            <td className="px-2 py-2 text-right font-mono text-[11px] text-[var(--muted-foreground)]">
                              {isCost ? formatTokensCompact(m.processedTokens) : formatUsd(m.costUsd)}
                            </td>
                            <td className="px-2 py-2 text-right">
                              <button
                                type="button"
                                aria-label={`Edit pricing for ${m.model}`}
                                title={m.hasPricing ? 'Edit pricing' : 'Set pricing'}
                                onClick={() => {
                                  setHarnessFilter(m.harness);
                                  setViewMode('pricing');
                                }}
                                className={`!m-0 inline-flex cursor-pointer items-center justify-center !border-0 !bg-transparent !p-1 transition-colors ${
                                  m.hasPricing
                                    ? 'text-[var(--accent)]'
                                    : 'text-[var(--muted-foreground)] hover:text-[var(--text)]'
                                }`}
                              >
                                <DollarSign size={13} />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            ) : (
              <div className="overflow-hidden rounded-md border border-[var(--border)] bg-[var(--card)]">
                {(stats?.byBucket ?? []).length === 0 ? (
                  <div className="px-3 py-6 text-center text-xs text-[var(--muted-foreground)]">
                    No activity recorded for this period.
                  </div>
                ) : (
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--border)] text-[10px] uppercase tracking-wider text-[var(--muted-foreground)]">
                        <th className="px-2.5 py-2 font-medium">
                          {stats?.bucketUnit === 'hour' ? 'Hour' : 'Day'}
                        </th>
                        <th className="px-2 py-2 text-right font-medium">Sessions</th>
                        <th className="px-2 py-2 text-right font-medium">Cost</th>
                        <th className="px-2 py-2 text-right font-medium">Input</th>
                        <th className="px-2 py-2 text-right font-medium">Cache read</th>
                        <th className="px-2 py-2 text-right font-medium">Output</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {(stats?.byBucket ?? []).map((b) => (
                        <tr key={b.bucket} className="hover:bg-[var(--side)]/40">
                          <td className="px-2.5 py-1.5 font-mono text-[var(--text)]">{b.label}</td>
                          <td className="px-2 py-1.5 text-right font-mono text-[var(--muted-foreground)]">
                            {b.sessions}
                          </td>
                          <td className="px-2 py-1.5 text-right font-mono text-[var(--text)]">
                            {formatUsd(b.costUsd)}
                          </td>
                          <td className="px-2 py-1.5 text-right font-mono text-[var(--muted-foreground)]">
                            {formatTokensCompact(b.inputTokens)}
                          </td>
                          <td className="px-2 py-1.5 text-right font-mono text-[var(--muted-foreground)]">
                            {formatTokensCompact(b.cacheReadTokens)}
                          </td>
                          <td className="px-2 py-1.5 text-right font-mono text-[var(--muted-foreground)]">
                            {formatTokensCompact(b.outputTokens)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
