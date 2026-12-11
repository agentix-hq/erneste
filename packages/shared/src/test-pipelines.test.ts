import { describe, expect, test } from 'bun:test';
import {
  TestSuiteV1Schema,
  expandTestSuiteMatrix,
  scoreRouterCase,
  summarizeTestPipelineResults,
  type TestPipelineResultRow,
  type TestSuiteV1,
} from './test-pipelines';

describe('TestSuiteV1Schema', () => {
  test('accepts a valid v1 test suite', () => {
    const parsed = TestSuiteV1Schema.safeParse({
      version: 1,
      name: 'Router Smoke Suite',
      defaults: { presetId: 'preset-default', model: 'qwen3-8b' },
      variants: [{ id: 'v1' }],
      set: [{ id: 'c1', prompt: 'Fix the CSS layout', expectAgent: 'agent-ui' }],
    });

    expect(parsed.success).toBe(true);
  });

  test('rejects missing or invalid version', () => {
    const missing = TestSuiteV1Schema.safeParse({
      variants: [{ id: 'v1' }],
      set: [{ id: 'c1', prompt: 'Hello', expectAgent: 'agent-1' }],
    });
    expect(missing.success).toBe(false);

    const wrong = TestSuiteV1Schema.safeParse({
      version: 2,
      variants: [{ id: 'v1' }],
      set: [{ id: 'c1', prompt: 'Hello', expectAgent: 'agent-1' }],
    });
    expect(wrong.success).toBe(false);
  });

  test('rejects empty variants or empty set', () => {
    const emptyVariants = TestSuiteV1Schema.safeParse({
      version: 1,
      variants: [],
      set: [{ id: 'c1', prompt: 'Hello', expectAgent: 'agent-1' }],
    });
    expect(emptyVariants.success).toBe(false);

    const emptySet = TestSuiteV1Schema.safeParse({
      version: 1,
      variants: [{ id: 'v1' }],
      set: [],
    });
    expect(emptySet.success).toBe(false);
  });
});

describe('expandTestSuiteMatrix', () => {
  test('expands 2 variants x 2 cases = 4 items with defaults -> variant -> case precedence and preserves prompt', () => {
    const suite: TestSuiteV1 = {
      version: 1,
      defaults: {
        agentId: 'router-default',
        presetId: 'preset-default',
        model: 'model-default',
        modifiedPrompt: 'default instructions',
      },
      variants: [
        { id: 'v1', model: 'model-v1', modifiedPrompt: 'v1 instructions' },
        { id: 'v2', presetId: 'preset-v2' },
      ],
      set: [
        { id: 'c1', prompt: 'Original prompt 1', expectAgent: 'agent-a' },
        {
          id: 'c2',
          prompt: 'Original prompt 2',
          expectAgent: 'agent-b',
          model: 'model-c2',
          modifiedPrompt: 'c2 instructions',
        },
      ],
    };

    const items = expandTestSuiteMatrix(suite);
    expect(items).toHaveLength(4);

    // v1 x c1: variant overrides default
    expect(items[0]).toEqual({
      variantId: 'v1',
      caseId: 'c1',
      prompt: 'Original prompt 1',
      expectAgent: 'agent-a',
      agentId: 'router-default',
      presetId: 'preset-default',
      model: 'model-v1',
      modifiedPrompt: 'v1 instructions',
    });

    // v1 x c2: case overrides variant & default; prompt is untouched
    expect(items[1]).toEqual({
      variantId: 'v1',
      caseId: 'c2',
      prompt: 'Original prompt 2',
      expectAgent: 'agent-b',
      agentId: 'router-default',
      presetId: 'preset-default',
      model: 'model-c2',
      modifiedPrompt: 'c2 instructions',
    });

    // v2 x c1: variant presetId wins, model & modifiedPrompt fall back to defaults
    expect(items[2]).toEqual({
      variantId: 'v2',
      caseId: 'c1',
      prompt: 'Original prompt 1',
      expectAgent: 'agent-a',
      agentId: 'router-default',
      presetId: 'preset-v2',
      model: 'model-default',
      modifiedPrompt: 'default instructions',
    });

    // v2 x c2: case wins over variant and default
    expect(items[3]).toEqual({
      variantId: 'v2',
      caseId: 'c2',
      prompt: 'Original prompt 2',
      expectAgent: 'agent-b',
      agentId: 'router-default',
      presetId: 'preset-v2',
      model: 'model-c2',
      modifiedPrompt: 'c2 instructions',
    });
  });
});

describe('scoreRouterCase', () => {
  test('returns pass for exact match and expected no_match', () => {
    expect(scoreRouterCase('agent-coder', 'agent-coder')).toBe('pass');
    expect(scoreRouterCase('no_match', null)).toBe('pass');
    expect(scoreRouterCase('no_match', 'no_match')).toBe('pass');
  });

  test('returns wrong_agent when routed to a different agent', () => {
    expect(scoreRouterCase('agent-coder', 'agent-writer')).toBe('wrong_agent');
  });

  test('returns no_match when actual agent is null or no_match but an agent was expected', () => {
    expect(scoreRouterCase('agent-coder', null)).toBe('no_match');
    expect(scoreRouterCase('agent-coder', 'no_match')).toBe('no_match');
  });

  test('returns error when errorMessage is present', () => {
    expect(scoreRouterCase('agent-coder', 'agent-coder', 'timeout')).toBe('error');
  });
});

describe('summarizeTestPipelineResults', () => {
  test('computes per-variant accuracy, latency p50/p95, and disagreements', () => {
    const results: TestPipelineResultRow[] = [
      // Case 1: both pass (agreement, no failure -> not in disagreements)
      {
        variantId: 'v1',
        caseId: 'c1',
        prompt: 'Write SQL',
        expectedAgent: 'agent-db',
        actualAgent: 'agent-db',
        outcome: 'pass',
        latencyMs: 100,
      },
      {
        variantId: 'v2',
        caseId: 'c1',
        prompt: 'Write SQL',
        expectedAgent: 'agent-db',
        actualAgent: 'agent-db',
        outcome: 'pass',
        latencyMs: 200,
      },
      // Case 2: v1 passes, v2 wrong_agent -> disagreement
      {
        variantId: 'v1',
        caseId: 'c2',
        prompt: 'Fix button',
        expectedAgent: 'agent-ui',
        actualAgent: 'agent-ui',
        outcome: 'pass',
        latencyMs: 300,
      },
      {
        variantId: 'v2',
        caseId: 'c2',
        prompt: 'Fix button',
        expectedAgent: 'agent-ui',
        actualAgent: 'agent-db',
        outcome: 'wrong_agent',
        latencyMs: 400,
      },
      // Case 3: v1 no_match, v2 error -> disagreement
      {
        variantId: 'v1',
        caseId: 'c3',
        prompt: 'Unknown',
        expectedAgent: 'agent-ui',
        actualAgent: null,
        outcome: 'no_match',
        latencyMs: 500,
      },
      {
        variantId: 'v2',
        caseId: 'c3',
        prompt: 'Unknown',
        expectedAgent: 'agent-ui',
        actualAgent: null,
        outcome: 'error',
        latencyMs: 600,
        errorMessage: 'upstream 500',
      },
    ];

    const summary = summarizeTestPipelineResults(results, ['v1', 'v2']);
    expect(summary.totalCases).toBe(6);
    expect(summary.variants).toHaveLength(2);

    const v1 = summary.variants[0];
    expect(v1.variantId).toBe('v1');
    expect(v1.total).toBe(3);
    expect(v1.pass).toBe(2);
    expect(v1.noMatch).toBe(1);
    expect(v1.accuracy).toBe(0.6667);
    expect(v1.avgLatencyMs).toBe(300);
    expect(v1.p50LatencyMs).toBe(300);
    expect(v1.p95LatencyMs).toBe(500);

    const v2 = summary.variants[1];
    expect(v2.variantId).toBe('v2');
    expect(v2.total).toBe(3);
    expect(v2.pass).toBe(1);
    expect(v2.wrongAgent).toBe(1);
    expect(v2.error).toBe(1);
    expect(v2.accuracy).toBe(0.3333);
    expect(v2.avgLatencyMs).toBe(400);
    expect(v2.p50LatencyMs).toBe(400);
    expect(v2.p95LatencyMs).toBe(600);

    expect(summary.disagreements.map((d) => d.caseId)).toEqual(['c2', 'c3']);
    expect(summary.disagreements[0].byVariant['v1'].outcome).toBe('pass');
    expect(summary.disagreements[0].byVariant['v2'].outcome).toBe('wrong_agent');
    expect(summary.disagreements[1].byVariant['v2'].errorMessage).toBe('upstream 500');
  });
});
