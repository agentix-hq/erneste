import { describe, expect, test } from 'bun:test';
import { createApp } from '../src/app';
import { createDb } from '../src/db';
import * as schema from '../src/db/schema';
import { buildStatistics } from '../src/statistics';

describe('model pricing & statistics', () => {
  test('buildStatistics computes custom pricing, cache savings, and provider fallback', () => {
    const now = new Date('2026-12-20T12:00:00.000Z');
    const res = buildStatistics({
      now,
      range: '7d',
      records: [
        {
          sessionId: 's1',
          harness: 'antigravity',
          model: 'gemini-4-neon',
          inputTokens: 1_000_000,
          outputTokens: 500_000,
          cacheReadInputTokens: 2_000_000,
          cacheCreationInputTokens: 0,
          totalCostUsd: null,
          createdAt: '2026-12-19T10:00:00.000Z',
        },
        {
          sessionId: 's2',
          harness: 'codex',
          model: 'gpt-6.3',
          inputTokens: 100_000,
          outputTokens: 50_000,
          cacheReadInputTokens: 0,
          cacheCreationInputTokens: 0,
          totalCostUsd: '1.25',
          createdAt: '2026-12-20T09:00:00.000Z',
        },
        {
          // Outside 7d window
          sessionId: 'old',
          harness: 'antigravity',
          model: 'gemini-4-neon',
          inputTokens: 9_999_999,
          outputTokens: 0,
          cacheReadInputTokens: 0,
          cacheCreationInputTokens: 0,
          totalCostUsd: '99.00',
          createdAt: '2026-12-01T00:00:00.000Z',
        },
      ],
      pricing: [
        {
          harness: 'antigravity',
          modelId: 'gemini-4-neon',
          inputPerMillionUsd: 2,
          outputPerMillionUsd: 10,
          cacheReadPerMillionUsd: 0.5,
          cacheWritePerMillionUsd: null,
          updatedAt: '2026-12-20T00:00:00.000Z',
        },
      ],
    });

    // antigravity: 1M*2 + 0.5M*10 + 2M*0.5 = 2 + 5 + 1 = 8.0
    // cacheSavings: 2M * (2 - 0.5) = 3.0
    // codex fallback: 1.25
    expect(res.bucketUnit).toBe('day');
    expect(res.series.length).toBe(7);
    expect(res.totals.sessions).toBe(2);
    expect(res.totals.records).toBe(2);
    expect(res.totals.processedTokens).toBe(3_650_000);
    expect(res.totals.inputCostUsd).toBeCloseTo(2, 6);
    expect(res.totals.outputCostUsd).toBeCloseTo(5, 6);
    expect(res.totals.cacheReadCostUsd).toBeCloseTo(1, 6);
    expect(res.totals.reportedCostFallbackUsd).toBeCloseTo(1.25, 6);
    expect(res.totals.costUsd).toBeCloseTo(9.25, 6);
    expect(res.totals.cacheSavingsUsd).toBeCloseTo(3, 6);
    expect(res.byHarness.length).toBe(2);
    expect(res.byHarness[0].harness).toBe('antigravity');
    expect(res.byModel[0].hasPricing).toBe(true);
    expect(res.byModel[1].hasPricing).toBe(false);
    expect(res.byBucket.length).toBe(2);
  });

  test('buildStatistics returns 24 hourly buckets for 24h range and respects harness filter', () => {
    const now = new Date('2026-12-20T12:30:00.000Z');
    const res = buildStatistics({
      now,
      range: '24h',
      harnessFilter: 'pi',
      records: [
        {
          sessionId: 's1',
          harness: 'pi',
          model: 'local-air/bonsai-27b',
          inputTokens: 1000,
          outputTokens: 500,
          cacheReadInputTokens: 0,
          cacheCreationInputTokens: 0,
          totalCostUsd: null,
          createdAt: '2026-12-20T12:05:00.000Z',
        },
        {
          sessionId: 's2',
          harness: 'codex',
          model: 'gpt-6.3',
          inputTokens: 5000,
          outputTokens: 1000,
          cacheReadInputTokens: 0,
          cacheCreationInputTokens: 0,
          totalCostUsd: '2.00',
          createdAt: '2026-12-20T12:10:00.000Z',
        },
      ],
      pricing: [],
    });

    expect(res.bucketUnit).toBe('hour');
    expect(res.series.length).toBe(24);
    expect(res.totals.records).toBe(1);
    expect(res.totals.processedTokens).toBe(1500);
    expect(res.byHarness.map((h) => h.harness)).toEqual(['pi']);
  });

  test('CRUD /api/model-pricing and GET /api/statistics end-to-end', async () => {
    const db = createDb(':memory:');
    const app = createApp(db, { requireAuth: false });

    // Validation error
    const badRes = await app.request('/api/model-pricing', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ harness: '', modelId: 'm1', inputPerMillionUsd: 1, outputPerMillionUsd: 2 }),
    });
    expect(badRes.status).toBe(400);

    const negRes = await app.request('/api/model-pricing', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ harness: 'pi', modelId: 'm1', inputPerMillionUsd: -1, outputPerMillionUsd: 2 }),
    });
    expect(negRes.status).toBe(400);

    // Seed usage record
    db.insert(schema.usageRecords)
      .values({
        id: 'u-1',
        sessionId: 'session-firecrawl-exa',
        agentProfileId: 'agent-default',
        harness: 'pi',
        model: 'local-air/bonsai-27b',
        inputTokens: 500_000,
        outputTokens: 250_000,
        cacheReadInputTokens: 0,
        cacheCreationInputTokens: 0,
        totalCostUsd: null,
        createdAt: new Date().toISOString(),
      })
      .run();

    // Upsert pricing
    const putRes = await app.request('/api/model-pricing', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        harness: 'pi',
        modelId: 'local-air/bonsai-27b',
        inputPerMillionUsd: 4,
        outputPerMillionUsd: 8,
      }),
    });
    expect(putRes.status).toBe(200);

    const listRes = await app.request('/api/model-pricing');
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as { pricing: Array<{ harness: string; modelId: string; inputPerMillionUsd: number; outputPerMillionUsd: number }> };
    expect(listBody.pricing.length).toBe(1);
    expect(listBody.pricing[0].inputPerMillionUsd).toBe(4);
    expect(listBody.pricing[0].outputPerMillionUsd).toBe(8);

    // Statistics reflects configured pricing: 0.5M*4 + 0.25M*8 = 2 + 2 = 4.0
    const statsRes = await app.request('/api/statistics?range=7d');
    expect(statsRes.status).toBe(200);
    const statsBody = (await statsRes.json()) as { totals: { costUsd: number; processedTokens: number } };
    expect(statsBody.totals.costUsd).toBeCloseTo(4, 6);
    expect(statsBody.totals.processedTokens).toBe(750_000);

    // Delete pricing
    const delRes = await app.request('/api/model-pricing?harness=pi&modelId=local-air%2Fbonsai-27b', {
      method: 'DELETE',
    });
    expect(delRes.status).toBe(200);

    const statsAfterRes = await app.request('/api/statistics?range=7d');
    const statsAfter = (await statsAfterRes.json()) as { totals: { costUsd: number } };
    expect(statsAfter.totals.costUsd).toBe(0);
  });
});
