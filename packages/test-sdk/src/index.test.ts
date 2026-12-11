import { describe, expect, test } from 'bun:test';
import { createTestClient, type TestSuiteV1 } from './index';

const sampleSuite: TestSuiteV1 = {
  version: 1,
  name: 'SDK Smoke',
  variants: [{ id: 'v1', model: 'qwen3-8b' }],
  set: [{ id: 'c1', prompt: 'Write a unit test', expectAgent: 'agent-coder' }],
};

interface RecordedCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
}

function createMockFetcher(responseFactory: (call: RecordedCall) => Response) {
  const calls: RecordedCall[] = [];
  const fetcher: typeof fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const headers: Record<string, string> = {};
    if (init?.headers) {
      const h = new Headers(init.headers);
      h.forEach((value, key) => {
        headers[key.toLowerCase()] = value;
      });
    }
    const call: RecordedCall = {
      url,
      method: init?.method ?? 'GET',
      headers,
      body: typeof init?.body === 'string' ? init.body : undefined,
    };
    calls.push(call);
    return responseFactory(call);
  }) as typeof fetch;

  return { calls, fetcher };
}

describe('createTestClient', () => {
  test('normalizes trailing slashes and sends auth + json headers on validateSuite', async () => {
    const { calls, fetcher } = createMockFetcher(() =>
      new Response(JSON.stringify({ ok: true, expandedCount: 1 }), { status: 200 }),
    );
    const client = createTestClient({
      baseUrl: 'http://localhost:3001///',
      apiKey: 'secret-key-123',
      fetcher,
    });

    const result = await client.validateSuite<{ ok: boolean; expandedCount: number }>(sampleSuite);
    expect(result).toEqual({ ok: true, expandedCount: 1 });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('http://localhost:3001/api/test-pipelines/validate');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].headers['authorization']).toBe('Bearer secret-key-123');
    expect(calls[0].headers['content-type']).toBe('application/json');
    expect(JSON.parse(calls[0].body!)).toEqual(sampleSuite);
  });

  test('calls runSuite, listRuns, getRun, and rerun endpoints correctly', async () => {
    const { calls, fetcher } = createMockFetcher((call) =>
      new Response(JSON.stringify({ url: call.url, method: call.method }), { status: 200 }),
    );
    const client = createTestClient({
      baseUrl: 'http://localhost:3001',
      apiKey: 'token-abc',
      fetcher,
    });

    await client.runSuite(sampleSuite);
    await client.listRuns();
    await client.getRun('run-42');
    await client.rerun('run-42');

    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'POST http://localhost:3001/api/test-pipelines/runs',
      'GET http://localhost:3001/api/test-pipelines/runs',
      'GET http://localhost:3001/api/test-pipelines/runs/run-42',
      'POST http://localhost:3001/api/test-pipelines/runs/run-42/rerun',
    ]);
    for (const call of calls) {
      expect(call.headers['authorization']).toBe('Bearer token-abc');
      expect(call.headers['content-type']).toBe('application/json');
    }
  });

  test('throws descriptive Error on non-OK HTTP status', async () => {
    const { fetcher } = createMockFetcher(() =>
      new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        statusText: 'Unauthorized',
      }),
    );
    const client = createTestClient({
      baseUrl: 'http://localhost:3001',
      apiKey: 'bad-key',
      fetcher,
    });

    await expect(client.getRun('run-42')).rejects.toThrow(/401 Unauthorized/);
  });
});
