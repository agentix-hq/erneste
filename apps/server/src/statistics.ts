export type StatisticsRange = '24h' | '7d' | '30d' | '90d';

export interface ModelPricingEntry {
  harness: string;
  modelId: string;
  inputPerMillionUsd: number;
  outputPerMillionUsd: number;
  cacheReadPerMillionUsd: number | null;
  cacheWritePerMillionUsd: number | null;
  updatedAt: string;
}

export interface UsageRecordLike {
  sessionId: string;
  harness: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadInputTokens: number;
  cacheCreationInputTokens: number;
  totalCostUsd: string | null;
  createdAt: string;
}

export interface StatisticsTotals {
  sessions: number;
  records: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  processedTokens: number;
  costUsd: number;
  inputCostUsd: number;
  outputCostUsd: number;
  cacheReadCostUsd: number;
  cacheWriteCostUsd: number;
  cacheSavingsUsd: number;
  reportedCostFallbackUsd: number;
}

export interface HarnessStatistics {
  harness: string;
  sessions: number;
  records: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  processedTokens: number;
  costUsd: number;
  shareCost: number;
  shareTokens: number;
}

export interface SeriesPoint {
  bucket: string;
  label: string;
  totalCostUsd: number;
  totalTokens: number;
  byHarness: Record<string, { costUsd: number; tokens: number }>;
}

export interface ModelStatistics {
  harness: string;
  model: string;
  sessions: number;
  records: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  processedTokens: number;
  costUsd: number;
  shareCost: number;
  shareTokens: number;
  hasPricing: boolean;
}

export interface BucketStatistics {
  bucket: string;
  label: string;
  sessions: number;
  records: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  processedTokens: number;
  costUsd: number;
}

export interface StatisticsResponse {
  range: StatisticsRange;
  harness: string | null;
  since: string;
  bucketUnit: 'hour' | 'day';
  totals: StatisticsTotals;
  byHarness: HarnessStatistics[];
  series: SeriesPoint[];
  byModel: ModelStatistics[];
  byBucket: BucketStatistics[];
  pricing: ModelPricingEntry[];
}

export function normalizeStatisticsRange(raw?: string | null): StatisticsRange {
  if (raw === '24h' || raw === '7d' || raw === '30d' || raw === '90d') return raw;
  return '30d';
}

export function parseOptionalPrice(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num < 0) return null;
  return num;
}

export function parseRequiredPrice(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return 0;
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num < 0) return null;
  return num;
}

export function toModelPricingEntry(row: {
  harness: string;
  modelId: string;
  inputPerMillionUsd: string;
  outputPerMillionUsd: string;
  cacheReadPerMillionUsd: string | null;
  cacheWritePerMillionUsd: string | null;
  updatedAt: string;
}): ModelPricingEntry {
  return {
    harness: row.harness,
    modelId: row.modelId,
    inputPerMillionUsd: Number(row.inputPerMillionUsd) || 0,
    outputPerMillionUsd: Number(row.outputPerMillionUsd) || 0,
    cacheReadPerMillionUsd:
      row.cacheReadPerMillionUsd === null || row.cacheReadPerMillionUsd === ''
        ? null
        : Number(row.cacheReadPerMillionUsd),
    cacheWritePerMillionUsd:
      row.cacheWritePerMillionUsd === null || row.cacheWritePerMillionUsd === ''
        ? null
        : Number(row.cacheWritePerMillionUsd),
    updatedAt: row.updatedAt,
  };
}

function pricingKey(harness: string, modelId: string): string {
  return `${harness}\0${modelId}`;
}

function formatHourBucket(d: Date): { key: string; label: string } {
  const iso = d.toISOString();
  const key = iso.slice(0, 13); // YYYY-MM-DDTHH
  const hh = String(d.getUTCHours()).padStart(2, '0');
  return { key, label: `${hh}:00` };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatDayBucket(d: Date): { key: string; label: string } {
  const iso = d.toISOString();
  const key = iso.slice(0, 10); // YYYY-MM-DD
  return { key, label: `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}` };
}

export function buildStatistics(opts: {
  records: UsageRecordLike[];
  pricing: ModelPricingEntry[];
  range: StatisticsRange;
  harnessFilter?: string | null;
  now?: Date;
}): StatisticsResponse {
  const now = opts.now ?? new Date();
  const bucketUnit: 'hour' | 'day' = opts.range === '24h' ? 'hour' : 'day';
  const count = opts.range === '24h' ? 24 : opts.range === '7d' ? 7 : opts.range === '90d' ? 90 : 30;

  const start = new Date(now);
  const buckets: Array<{ key: string; label: string }> = [];
  if (bucketUnit === 'hour') {
    start.setUTCMinutes(0, 0, 0);
    start.setUTCHours(start.getUTCHours() - (count - 1));
    for (let i = 0; i < count; i++) {
      const d = new Date(start.getTime() + i * 3600 * 1000);
      buckets.push(formatHourBucket(d));
    }
  } else {
    start.setUTCHours(0, 0, 0, 0);
    start.setUTCDate(start.getUTCDate() - (count - 1));
    for (let i = 0; i < count; i++) {
      const d = new Date(start.getTime() + i * 86400 * 1000);
      buckets.push(formatDayBucket(d));
    }
  }

  const sinceMs = start.getTime();
  const pricingMap = new Map<string, ModelPricingEntry>();
  for (const p of opts.pricing) {
    pricingMap.set(pricingKey(p.harness, p.modelId), p);
  }

  const harnessFilter = opts.harnessFilter?.trim() || null;
  const filtered = opts.records.filter((r) => {
    if (harnessFilter && r.harness !== harnessFilter) return false;
    const ts = Date.parse(r.createdAt);
    if (Number.isNaN(ts)) return false;
    return ts >= sinceMs && ts <= now.getTime() + 60_000;
  });

  const totalSessions = new Set<string>();
  const harnessAgg = new Map<
    string,
    {
      sessions: Set<string>;
      records: number;
      inputTokens: number;
      outputTokens: number;
      cacheReadTokens: number;
      cacheWriteTokens: number;
      costUsd: number;
    }
  >();
  const modelAgg = new Map<
    string,
    {
      harness: string;
      model: string;
      sessions: Set<string>;
      records: number;
      inputTokens: number;
      outputTokens: number;
      cacheReadTokens: number;
      cacheWriteTokens: number;
      costUsd: number;
      hasPricing: boolean;
    }
  >();
  const bucketAgg = new Map<
    string,
    {
      label: string;
      sessions: Set<string>;
      records: number;
      inputTokens: number;
      outputTokens: number;
      cacheReadTokens: number;
      cacheWriteTokens: number;
      costUsd: number;
      byHarness: Map<string, { costUsd: number; tokens: number }>;
    }
  >();

  for (const b of buckets) {
    bucketAgg.set(b.key, {
      label: b.label,
      sessions: new Set(),
      records: 0,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      costUsd: 0,
      byHarness: new Map(),
    });
  }

  let inputTokens = 0;
  let outputTokens = 0;
  let cacheReadTokens = 0;
  let cacheWriteTokens = 0;
  let inputCostUsd = 0;
  let outputCostUsd = 0;
  let cacheReadCostUsd = 0;
  let cacheWriteCostUsd = 0;
  let cacheSavingsUsd = 0;
  let reportedCostFallbackUsd = 0;

  for (const r of filtered) {
    const inp = Math.max(0, Number(r.inputTokens) || 0);
    const out = Math.max(0, Number(r.outputTokens) || 0);
    const cread = Math.max(0, Number(r.cacheReadInputTokens) || 0);
    const cwrite = Math.max(0, Number(r.cacheCreationInputTokens) || 0);
    const processed = inp + out + cread + cwrite;

    const price = pricingMap.get(pricingKey(r.harness, r.model));
    let recCost = 0;
    if (price) {
      const iCost = (inp / 1_000_000) * price.inputPerMillionUsd;
      const oCost = (out / 1_000_000) * price.outputPerMillionUsd;
      const crRate = price.cacheReadPerMillionUsd ?? 0;
      const cwRate = price.cacheWritePerMillionUsd ?? 0;
      const crCost = (cread / 1_000_000) * crRate;
      const cwCost = (cwrite / 1_000_000) * cwRate;
      inputCostUsd += iCost;
      outputCostUsd += oCost;
      cacheReadCostUsd += crCost;
      cacheWriteCostUsd += cwCost;
      recCost = iCost + oCost + crCost + cwCost;
      if (price.cacheReadPerMillionUsd !== null && price.inputPerMillionUsd > price.cacheReadPerMillionUsd) {
        cacheSavingsUsd += (cread / 1_000_000) * (price.inputPerMillionUsd - price.cacheReadPerMillionUsd);
      }
    } else if (r.totalCostUsd !== null && r.totalCostUsd !== '') {
      const reported = Number(r.totalCostUsd);
      if (Number.isFinite(reported) && reported > 0) {
        recCost = reported;
        reportedCostFallbackUsd += reported;
      }
    }

    inputTokens += inp;
    outputTokens += out;
    cacheReadTokens += cread;
    cacheWriteTokens += cwrite;
    totalSessions.add(r.sessionId);

    let h = harnessAgg.get(r.harness);
    if (!h) {
      h = {
        sessions: new Set(),
        records: 0,
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        costUsd: 0,
      };
      harnessAgg.set(r.harness, h);
    }
    h.sessions.add(r.sessionId);
    h.records += 1;
    h.inputTokens += inp;
    h.outputTokens += out;
    h.cacheReadTokens += cread;
    h.cacheWriteTokens += cwrite;
    h.costUsd += recCost;

    const mKey = pricingKey(r.harness, r.model || 'unknown');
    let m = modelAgg.get(mKey);
    if (!m) {
      m = {
        harness: r.harness,
        model: r.model || 'unknown',
        sessions: new Set(),
        records: 0,
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        costUsd: 0,
        hasPricing: Boolean(price),
      };
      modelAgg.set(mKey, m);
    }
    m.sessions.add(r.sessionId);
    m.records += 1;
    m.inputTokens += inp;
    m.outputTokens += out;
    m.cacheReadTokens += cread;
    m.cacheWriteTokens += cwrite;
    m.costUsd += recCost;

    const d = new Date(r.createdAt);
    const bKey = bucketUnit === 'hour' ? formatHourBucket(d).key : formatDayBucket(d).key;
    const b = bucketAgg.get(bKey);
    if (b) {
      b.sessions.add(r.sessionId);
      b.records += 1;
      b.inputTokens += inp;
      b.outputTokens += out;
      b.cacheReadTokens += cread;
      b.cacheWriteTokens += cwrite;
      b.costUsd += recCost;
      const bh = b.byHarness.get(r.harness) ?? { costUsd: 0, tokens: 0 };
      bh.costUsd += recCost;
      bh.tokens += processed;
      b.byHarness.set(r.harness, bh);
    }
  }

  const processedTokens = inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens;
  const costUsd = inputCostUsd + outputCostUsd + cacheReadCostUsd + cacheWriteCostUsd + reportedCostFallbackUsd;

  const byHarness: HarnessStatistics[] = [...harnessAgg.entries()]
    .map(([harness, h]) => {
      const hTokens = h.inputTokens + h.outputTokens + h.cacheReadTokens + h.cacheWriteTokens;
      return {
        harness,
        sessions: h.sessions.size,
        records: h.records,
        inputTokens: h.inputTokens,
        outputTokens: h.outputTokens,
        cacheReadTokens: h.cacheReadTokens,
        cacheWriteTokens: h.cacheWriteTokens,
        processedTokens: hTokens,
        costUsd: h.costUsd,
        shareCost: costUsd > 0 ? h.costUsd / costUsd : 0,
        shareTokens: processedTokens > 0 ? hTokens / processedTokens : 0,
      };
    })
    .sort((a, b) => b.costUsd - a.costUsd || b.processedTokens - a.processedTokens);

  const byModel: ModelStatistics[] = [...modelAgg.values()]
    .map((m) => {
      const mTokens = m.inputTokens + m.outputTokens + m.cacheReadTokens + m.cacheWriteTokens;
      return {
        harness: m.harness,
        model: m.model,
        sessions: m.sessions.size,
        records: m.records,
        inputTokens: m.inputTokens,
        outputTokens: m.outputTokens,
        cacheReadTokens: m.cacheReadTokens,
        cacheWriteTokens: m.cacheWriteTokens,
        processedTokens: mTokens,
        costUsd: m.costUsd,
        shareCost: costUsd > 0 ? m.costUsd / costUsd : 0,
        shareTokens: processedTokens > 0 ? mTokens / processedTokens : 0,
        hasPricing: m.hasPricing,
      };
    })
    .sort((a, b) => b.costUsd - a.costUsd || b.processedTokens - a.processedTokens);

  const series: SeriesPoint[] = buckets.map((bk) => {
    const b = bucketAgg.get(bk.key)!;
    const byHarnessObj: Record<string, { costUsd: number; tokens: number }> = {};
    for (const [h, vals] of b.byHarness.entries()) {
      byHarnessObj[h] = vals;
    }
    const bTokens = b.inputTokens + b.outputTokens + b.cacheReadTokens + b.cacheWriteTokens;
    return {
      bucket: bk.key,
      label: bk.label,
      totalCostUsd: b.costUsd,
      totalTokens: bTokens,
      byHarness: byHarnessObj,
    };
  });

  const byBucket: BucketStatistics[] = buckets
    .map((bk) => {
      const b = bucketAgg.get(bk.key)!;
      return {
        bucket: bk.key,
        label: bk.label,
        sessions: b.sessions.size,
        records: b.records,
        inputTokens: b.inputTokens,
        outputTokens: b.outputTokens,
        cacheReadTokens: b.cacheReadTokens,
        cacheWriteTokens: b.cacheWriteTokens,
        processedTokens: b.inputTokens + b.outputTokens + b.cacheReadTokens + b.cacheWriteTokens,
        costUsd: b.costUsd,
      };
    })
    .filter((b) => b.records > 0)
    .reverse();

  return {
    range: opts.range,
    harness: harnessFilter,
    since: start.toISOString(),
    bucketUnit,
    totals: {
      sessions: totalSessions.size,
      records: filtered.length,
      inputTokens,
      outputTokens,
      cacheReadTokens,
      cacheWriteTokens,
      processedTokens,
      costUsd,
      inputCostUsd,
      outputCostUsd,
      cacheReadCostUsd,
      cacheWriteCostUsd,
      cacheSavingsUsd,
      reportedCostFallbackUsd,
    },
    byHarness,
    series,
    byModel,
    byBucket,
    pricing: opts.pricing,
  };
}
