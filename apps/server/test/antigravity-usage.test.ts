import { describe, expect, test } from 'bun:test';
import { createApp } from '../src/app';
import { createDb } from '../src/db';
import { createRuntime } from '../src/runtime';
import * as schema from '../src/db/schema';

describe('antigravity usage persistence & quota endpoint', () => {
  test('persists run_usage_records with messageId and rawUsageJson and returns session usage totals', async () => {
    const db = createDb(':memory:');
    const app = createApp(db, { requireAuth: false });

    // 404 for non-existent session
    const missingRes = await app.request('/api/sessions/non-existent/usage');
    expect(missingRes.status).toBe(404);

    // Seed two run usage records for the default seeded session
    const t1 = '2026-12-11T08:00:00.000Z';
    const t2 = '2026-12-11T08:05:00.000Z';
    db.insert(schema.runUsageRecords)
      .values([
        {
          id: 'run-usage-2',
          sessionId: 'session-firecrawl-exa',
          messageId: 'msg-2',
          harness: 'antigravity',
          model: 'gemini-4-neon',
          inputTokens: 200,
          outputTokens: 80,
          cacheReadTokens: 50,
          cacheWriteTokens: 10,
          rawUsageJson: JSON.stringify({ promptTokens: 200, completionTokens: 80 }),
          createdAt: t2,
        },
        {
          id: 'run-usage-1',
          sessionId: 'session-firecrawl-exa',
          messageId: 'msg-1',
          harness: 'antigravity',
          model: 'gemini-4-neon',
          inputTokens: 120,
          outputTokens: 45,
          cacheReadTokens: 30,
          cacheWriteTokens: 5,
          rawUsageJson: JSON.stringify({ promptTokens: 120, completionTokens: 45 }),
          createdAt: t1,
        },
      ])
      .run();

    const res = await app.request('/api/sessions/session-firecrawl-exa/usage');
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      sessionId: string;
      totals: {
        inputTokens: number;
        outputTokens: number;
        cacheReadTokens: number;
        cacheWriteTokens: number;
      };
      runs: Array<{
        id: string;
        messageId: string | null;
        inputTokens: number;
        outputTokens: number;
        cacheReadTokens: number;
        cacheWriteTokens: number;
        rawUsageJson: string;
        createdAt: string;
      }>;
    };

    expect(body.sessionId).toBe('session-firecrawl-exa');
    expect(body.totals).toEqual({
      inputTokens: 320,
      outputTokens: 125,
      cacheReadTokens: 80,
      cacheWriteTokens: 15,
    });
    // Ordered by createdAt ascending
    expect(body.runs.map((r) => r.id)).toEqual(['run-usage-1', 'run-usage-2']);
    expect(body.runs[0]!.messageId).toBe('msg-1');
    expect(body.runs[0]!.rawUsageJson).toBe(JSON.stringify({ promptTokens: 120, completionTokens: 45 }));
    expect(body.runs[1]!.messageId).toBe('msg-2');
  });

  test('GET /api/harnesses/antigravity/quota returns account/model quota separate from run_usage_records', async () => {
    const db = createDb(':memory:');
    const runtime = createRuntime(db);

    const clearedIds: string[] = [];
    const checkedCalls: Array<{ harness: string; connectionId?: string }> = [];

    runtime.harnessAuth.clearAntigravityUsageCache = (connectionId?: string) => {
      clearedIds.push(connectionId ?? 'default');
    };
    runtime.harnessAuth.checkStatus = async (harness, connectionId) => {
      checkedCalls.push({ harness, connectionId });
      return {
        authenticated: true,
        authStatus: 'Logged in to Antigravity',
        usageLimits: {
          summary: 'Antigravity Pro Quota',
          windows: [
            { label: 'Gemini 4 Neon', usedPercent: 35, resetsAt: '2026-12-12T00:00:00.000Z' },
            { label: 'Claude Sonnet', usedPercent: 100, resetsAt: '2026-12-12T00:00:00.000Z' },
          ],
        },
      };
    };

    // Insert run usage to ensure quota endpoint does not mix it in
    db.insert(schema.runUsageRecords)
      .values({
        id: 'run-usage-separate',
        sessionId: 'session-firecrawl-exa',
        messageId: 'msg-2',
        harness: 'antigravity',
        model: 'gemini-4-neon',
        inputTokens: 9999,
        outputTokens: 8888,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        rawUsageJson: '{}',
        createdAt: new Date().toISOString(),
      })
      .run();

    const app = createApp(db, { requireAuth: false, runtime });
    const res = await app.request('/api/harnesses/antigravity/quota?connectionId=antigravity-work&refresh=true');
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      harness: string;
      connectionId: string;
      authenticated: boolean;
      summary: string;
      windows: Array<{
        label: string;
        usedPercent: number;
        remainingPercent: number;
        resetsAt?: string;
      }>;
      fetchedAt: string;
      totals?: unknown;
      runs?: unknown;
    };

    expect(clearedIds).toEqual(['antigravity-work']);
    expect(checkedCalls).toEqual([{ harness: 'antigravity', connectionId: 'antigravity-work' }]);
    expect(body.harness).toBe('antigravity');
    expect(body.connectionId).toBe('antigravity-work');
    expect(body.authenticated).toBe(true);
    expect(body.summary).toBe('Antigravity Pro Quota');
    expect(body.windows).toEqual([
      {
        label: 'Gemini 4 Neon',
        usedPercent: 35,
        remainingPercent: 65,
        resetsAt: '2026-12-12T00:00:00.000Z',
      },
      {
        label: 'Claude Sonnet',
        usedPercent: 100,
        remainingPercent: 0,
        resetsAt: '2026-12-12T00:00:00.000Z',
      },
    ]);
    expect(typeof body.fetchedAt).toBe('string');
    // Strictly account/model quota — never mixed with run_usage_records
    expect(body.totals).toBeUndefined();
    expect(body.runs).toBeUndefined();
  });
});
