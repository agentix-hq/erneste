import { z } from 'zod';

export const TestSuiteOverridesSchema = z.object({
  agentId: z.string().min(1).optional(),
  presetId: z.string().min(1).optional(),
  model: z.string().min(1).optional(),
  modifiedPrompt: z.string().optional(),
});

export const TestSuiteVariantSchema = TestSuiteOverridesSchema.extend({
  id: z.string().min(1),
});

export const TestSuiteCaseSchema = TestSuiteOverridesSchema.extend({
  id: z.string().min(1),
  prompt: z.string().min(1),
  expectAgent: z.string().min(1),
});

export const TestSuiteV1Schema = z.object({
  version: z.literal(1),
  name: z.string().min(1).optional(),
  defaults: TestSuiteOverridesSchema.optional(),
  variants: z.array(TestSuiteVariantSchema).min(1),
  set: z.array(TestSuiteCaseSchema).min(1),
});

export type TestSuiteV1 = z.infer<typeof TestSuiteV1Schema>;
export type TestSuiteVariant = z.infer<typeof TestSuiteVariantSchema>;
export type TestSuiteCase = z.infer<typeof TestSuiteCaseSchema>;

export interface ExpandedTestMatrixItem {
  variantId: string;
  caseId: string;
  prompt: string;
  expectAgent: string;
  agentId?: string;
  presetId?: string;
  model?: string;
  modifiedPrompt?: string;
}

/**
 * Expand a TestSuiteV1 into variants.length × set.length concrete runs,
 * resolving defaults -> variant -> case with later values winning.
 * `modifiedPrompt` overrides router instructions only; `prompt` is never mutated.
 */
export function expandTestSuiteMatrix(suite: TestSuiteV1): ExpandedTestMatrixItem[] {
  const defaults = suite.defaults ?? {};
  const items: ExpandedTestMatrixItem[] = [];
  for (const variant of suite.variants) {
    for (const testCase of suite.set) {
      items.push({
        variantId: variant.id,
        caseId: testCase.id,
        prompt: testCase.prompt,
        expectAgent: testCase.expectAgent,
        agentId: testCase.agentId ?? variant.agentId ?? defaults.agentId,
        presetId: testCase.presetId ?? variant.presetId ?? defaults.presetId,
        model: testCase.model ?? variant.model ?? defaults.model,
        modifiedPrompt: testCase.modifiedPrompt ?? variant.modifiedPrompt ?? defaults.modifiedPrompt,
      });
    }
  }
  return items;
}

export type TestCaseOutcome = 'pass' | 'wrong_agent' | 'no_match' | 'error';

export function scoreRouterCase(
  expectedAgent: string,
  actualAgent: string | null,
  errorMessage?: string | null,
): TestCaseOutcome {
  if (errorMessage) return 'error';
  const normalizedExpected = expectedAgent.trim();
  const normalizedActual = actualAgent ? actualAgent.trim() : null;
  if (!normalizedActual || normalizedActual === 'no_match') {
    return normalizedExpected === 'no_match' ? 'pass' : 'no_match';
  }
  if (normalizedActual === normalizedExpected) return 'pass';
  return 'wrong_agent';
}

export interface TestPipelineResultRow {
  variantId: string;
  caseId: string;
  prompt: string;
  expectedAgent: string;
  actualAgent: string | null;
  outcome: TestCaseOutcome;
  latencyMs: number;
  errorMessage?: string | null;
}

export interface VariantSummary {
  variantId: string;
  total: number;
  pass: number;
  wrongAgent: number;
  noMatch: number;
  error: number;
  accuracy: number;
  avgLatencyMs: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
}

export interface CaseDisagreement {
  caseId: string;
  prompt: string;
  expectedAgent: string;
  byVariant: Record<string, { actualAgent: string | null; outcome: TestCaseOutcome; latencyMs: number; errorMessage?: string | null }>;
}

export interface TestPipelineSummary {
  totalCases: number;
  variants: VariantSummary[];
  disagreements: CaseDisagreement[];
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

export function summarizeTestPipelineResults(
  results: TestPipelineResultRow[],
  variantIds?: string[],
): TestPipelineSummary {
  const orderedVariants = variantIds?.length
    ? variantIds
    : Array.from(new Set(results.map((r) => r.variantId)));

  const variants: VariantSummary[] = orderedVariants.map((variantId) => {
    const rows = results.filter((r) => r.variantId === variantId);
    const total = rows.length;
    const pass = rows.filter((r) => r.outcome === 'pass').length;
    const wrongAgent = rows.filter((r) => r.outcome === 'wrong_agent').length;
    const noMatch = rows.filter((r) => r.outcome === 'no_match').length;
    const error = rows.filter((r) => r.outcome === 'error').length;
    const latencies = rows.map((r) => r.latencyMs).sort((a, b) => a - b);
    const avgLatencyMs = total > 0 ? Math.round(latencies.reduce((s, v) => s + v, 0) / total) : 0;
    return {
      variantId,
      total,
      pass,
      wrongAgent,
      noMatch,
      error,
      accuracy: total > 0 ? Number((pass / total).toFixed(4)) : 0,
      avgLatencyMs,
      p50LatencyMs: percentile(latencies, 50),
      p95LatencyMs: percentile(latencies, 95),
    };
  });

  const byCase = new Map<string, TestPipelineResultRow[]>();
  for (const row of results) {
    const arr = byCase.get(row.caseId) ?? [];
    arr.push(row);
    byCase.set(row.caseId, arr);
  }

  const disagreements: CaseDisagreement[] = [];
  for (const [caseId, rows] of byCase.entries()) {
    const uniqueActuals = new Set(rows.map((r) => `${r.outcome}:${r.actualAgent ?? 'no_match'}`));
    const hasFailure = rows.some((r) => r.outcome !== 'pass');
    if (uniqueActuals.size > 1 || hasFailure) {
      const byVariant: CaseDisagreement['byVariant'] = {};
      for (const r of rows) {
        byVariant[r.variantId] = {
          actualAgent: r.actualAgent,
          outcome: r.outcome,
          latencyMs: r.latencyMs,
          errorMessage: r.errorMessage ?? null,
        };
      }
      disagreements.push({
        caseId,
        prompt: rows[0].prompt,
        expectedAgent: rows[0].expectedAgent,
        byVariant,
      });
    }
  }

  return {
    totalCases: results.length,
    variants,
    disagreements,
  };
}
