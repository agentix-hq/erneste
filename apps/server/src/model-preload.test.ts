import { describe, expect, it } from 'bun:test';
import { createModelPreloadManager, resolveSafeProviderUrl } from './model-preload';

interface RecordedCall {
  url: string;
  init: RequestInit & { tls?: { rejectUnauthorized: boolean } };
}

function makeMockFetcher(
  handler: (url: string, init: RequestInit & { tls?: { rejectUnauthorized: boolean } }) => Response | Promise<Response>,
) {
  const calls: RecordedCall[] = [];
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const typedInit = (init ?? {}) as RequestInit & { tls?: { rejectUnauthorized: boolean } };
    calls.push({ url, init: typedInit });
    return handler(url, typedInit);
  }) as unknown as typeof fetch;
  return { fetcher, calls };
}

describe('resolveSafeProviderUrl', () => {
  it('resolves relative paths strictly against the provider origin', () => {
    expect(resolveSafeProviderUrl('http://127.0.0.1:1234/v1', '/api/v1/models/load')).toBe(
      'http://127.0.0.1:1234/api/v1/models/load',
    );
    expect(resolveSafeProviderUrl('http://localhost:11434/v1/', 'api/generate')).toBe(
      'http://localhost:11434/api/generate',
    );
  });

  it('rejects external URLs, protocol-relative URLs, and protocol changes', () => {
    expect(() => resolveSafeProviderUrl('http://127.0.0.1:1234/v1', 'https://evil.com/load')).toThrow();
    expect(() => resolveSafeProviderUrl('http://127.0.0.1:1234/v1', 'http://127.0.0.1:9999/load')).toThrow();
    expect(() => resolveSafeProviderUrl('http://127.0.0.1:1234/v1', '//evil.com/load')).toThrow();
    expect(() => resolveSafeProviderUrl('http://127.0.0.1:1234/v1', 'javascript:alert(1)')).toThrow();
    expect(() => resolveSafeProviderUrl('http://127.0.0.1:1234/v1', '\\\\evil.com\\load')).toThrow();
    expect(() => resolveSafeProviderUrl('http://127.0.0.1:1234/v1', '')).toThrow();
  });
});

describe('ModelPreloadManager', () => {
  it('loads an LM Studio model via POST /api/v1/models/load and tracks state', async () => {
    const manager = createModelPreloadManager();
    const observedDuringLoad: string[] = [];

    const { fetcher, calls } = makeMockFetcher((url, init) => {
      if (url.endsWith('/api/v1/models') && init.method === 'GET') {
        return Response.json({
          data: [{ id: 'qwen2.5-7b-instruct', state: 'not-loaded' }],
        });
      }
      if (url.endsWith('/api/v1/models/load') && init.method === 'POST') {
        observedDuringLoad.push(manager.getState('lm-local', 'qwen2.5-7b-instruct').status);
        return Response.json({ status: 'loaded' }, { status: 200 });
      }
      return new Response('not found', { status: 404 });
    });

    const result = await manager.preload({
      provider: {
        id: 'lm-local',
        baseUrl: 'http://127.0.0.1:1234/v1',
        warmupConfig: { enabled: true, driver: 'lmstudio' },
      },
      model: 'qwen2.5-7b-instruct',
      apiKey: 'secret-token',
      allowInsecureTls: true,
      fetcher,
    });

    expect(result.status).toBe('ready');
    expect(result.state.status).toBe('ready');
    expect(observedDuringLoad).toEqual(['loading']);
    expect(calls).toHaveLength(2);

    expect(calls[0]?.url).toBe('http://127.0.0.1:1234/api/v1/models');
    expect(calls[0]?.init.redirect).toBe('error');

    expect(calls[1]?.url).toBe('http://127.0.0.1:1234/api/v1/models/load');
    expect(calls[1]?.init.method).toBe('POST');
    expect(calls[1]?.init.redirect).toBe('error');
    expect(calls[1]?.init.tls).toEqual({ rejectUnauthorized: false });
    expect(new Headers(calls[1]?.init.headers).get('Authorization')).toBe('Bearer secret-token');
    expect(JSON.parse(String(calls[1]?.init.body))).toEqual({ model: 'qwen2.5-7b-instruct' });
  });

  it('skips LM Studio reload when model is already warm', async () => {
    const manager = createModelPreloadManager();
    const { fetcher, calls } = makeMockFetcher((url) => {
      if (url.endsWith('/api/v1/models')) {
        return Response.json({
          data: [{ id: 'qwen2.5-7b-instruct', state: 'loaded' }],
        });
      }
      throw new Error(`Unexpected call to ${url}`);
    });

    const result = await manager.preload({
      provider: {
        id: 'lm-local',
        baseUrl: 'http://127.0.0.1:1234/v1',
        warmupConfig: { enabled: true, driver: 'lmstudio' },
      },
      model: 'qwen2.5-7b-instruct',
      fetcher,
    });

    expect(result.status).toBe('already_warm');
    expect(result.state.status).toBe('ready');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('http://127.0.0.1:1234/api/v1/models');
  });

  it('loads an Ollama model with model-only payload (no prompt key)', async () => {
    const manager = createModelPreloadManager();
    const { fetcher, calls } = makeMockFetcher((url, init) => {
      if (url.endsWith('/api/ps') && init.method === 'GET') {
        return Response.json({ models: [] });
      }
      if (url.endsWith('/api/generate') && init.method === 'POST') {
        return Response.json({ done: true }, { status: 200 });
      }
      return new Response('not found', { status: 404 });
    });

    const result = await manager.preload({
      provider: {
        id: 'ollama-local',
        baseUrl: 'http://127.0.0.1:11434/v1',
        warmupConfig: { enabled: true, driver: 'ollama' },
      },
      model: 'llama3.2',
      fetcher,
    });

    expect(result.status).toBe('ready');
    expect(result.state.status).toBe('ready');
    expect(calls).toHaveLength(2);
    expect(calls[0]?.url).toBe('http://127.0.0.1:11434/api/ps');
    expect(calls[0]?.init.redirect).toBe('error');

    expect(calls[1]?.url).toBe('http://127.0.0.1:11434/api/generate');
    expect(calls[1]?.init.redirect).toBe('error');
    const body = JSON.parse(String(calls[1]?.init.body)) as Record<string, unknown>;
    expect(body).toEqual({ model: 'llama3.2' });
    expect('prompt' in body).toBe(false);
  });

  it('skips Ollama reload when /api/ps reports the model is already warm', async () => {
    const manager = createModelPreloadManager();
    const { fetcher, calls } = makeMockFetcher((url) => {
      if (url.endsWith('/api/ps')) {
        return Response.json({
          models: [{ name: 'llama3.2:latest', model: 'llama3.2:latest' }],
        });
      }
      throw new Error(`Unexpected call to ${url}`);
    });

    const result = await manager.preload({
      provider: {
        id: 'ollama-local',
        baseUrl: 'http://127.0.0.1:11434/v1',
        warmupConfig: { enabled: true, driver: 'ollama' },
      },
      model: 'llama3.2',
      fetcher,
    });

    expect(result.status).toBe('already_warm');
    expect(result.state.status).toBe('ready');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('http://127.0.0.1:11434/api/ps');
  });

  it('enforces host containment on custom_load_endpoint and rejects external/protocol-relative URLs', async () => {
    const manager = createModelPreloadManager();
    const { fetcher, calls } = makeMockFetcher(() => Response.json({ ok: true }));

    const externalResult = await manager.preload({
      provider: {
        id: 'custom-1',
        baseUrl: 'http://127.0.0.1:8080/v1',
        warmupConfig: {
          enabled: true,
          driver: 'custom_load_endpoint',
          loadEndpointPath: 'https://evil.com/load',
        },
      },
      model: 'air-router',
      fetcher,
    });

    expect(externalResult.status).toBe('error');
    expect(externalResult.state.status).toBe('error');
    expect(calls).toHaveLength(0);

    const protoRelativeResult = await manager.preload({
      provider: {
        id: 'custom-1',
        baseUrl: 'http://127.0.0.1:8080/v1',
        warmupConfig: {
          enabled: true,
          driver: 'custom_load_endpoint',
          loadEndpointPath: '//evil.com/load',
        },
      },
      model: 'air-router',
      fetcher,
    });

    expect(protoRelativeResult.status).toBe('error');
    expect(protoRelativeResult.state.status).toBe('error');
    expect(calls).toHaveLength(0);

    const safeResult = await manager.preload({
      provider: {
        id: 'custom-1',
        baseUrl: 'http://127.0.0.1:8080/v1',
        warmupConfig: {
          enabled: true,
          driver: 'custom_load_endpoint',
          loadEndpointPath: '/internal/load',
        },
      },
      model: 'air-router',
      fetcher,
    });

    expect(safeResult.status).toBe('ready');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('http://127.0.0.1:8080/internal/load');
    expect(calls[0]?.init.redirect).toBe('error');
  });

  it('returns unsupported and makes 0 fetch calls when driver is none or warmup is disabled', async () => {
    const manager = createModelPreloadManager();
    const { fetcher, calls } = makeMockFetcher(() => {
      throw new Error('Should never be called');
    });

    const disabledResult = await manager.preload({
      provider: {
        id: 'openai-generic',
        baseUrl: 'http://127.0.0.1:8000/v1',
        warmupConfig: { enabled: false, driver: 'lmstudio' },
      },
      model: 'some-model',
      fetcher,
    });

    expect(disabledResult.status).toBe('unsupported');
    expect(calls).toHaveLength(0);

    const noneDriverResult = await manager.preload({
      provider: {
        id: 'openai-generic',
        baseUrl: 'http://127.0.0.1:8000/v1',
        warmupConfig: { enabled: true, driver: 'none' },
      },
      model: 'some-model',
      fetcher,
    });

    expect(noneDriverResult.status).toBe('unsupported');
    expect(calls).toHaveLength(0);
  });

  it('sets state to error and never claims ready on HTTP error responses', async () => {
    const manager = createModelPreloadManager();
    const { fetcher } = makeMockFetcher((url) => {
      if (url.endsWith('/api/ps')) {
        return Response.json({ models: [] });
      }
      return new Response('model not found', { status: 500 });
    });

    const result = await manager.preload({
      provider: {
        id: 'ollama-local',
        baseUrl: 'http://127.0.0.1:11434/v1',
        warmupConfig: { enabled: true, driver: 'ollama' },
      },
      model: 'missing-model',
      fetcher,
    });

    expect(result.status).toBe('error');
    expect(result.state.status).toBe('error');
    expect(result.state.error).toContain('HTTP 500');
    expect(manager.getState('ollama-local', 'missing-model').status).toBe('error');
  });
});
