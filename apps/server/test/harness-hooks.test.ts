import { describe, expect, it } from 'bun:test';
import {
  HarnessHookRunner,
  matchesModelPattern,
  renderHookTemplate,
} from '../src/harness-hooks';
import { createModelPreloadManager } from '../src/model-preload';
import type { HarnessHook } from '@erneste/shared';

describe('HarnessHookRunner & ModelPreloadManager.unload', () => {
  it('matches glob and regex model patterns', () => {
    expect(matchesModelPattern('*qwen*', 'local/qwen3-14b')).toBe(true);
    expect(matchesModelPattern('local/*', 'local/llama3')).toBe(true);
    expect(matchesModelPattern('local/*', 'openai/gpt-5')).toBe(false);
    expect(matchesModelPattern('/^qwen\\d+/i', 'qwen3-14b')).toBe(true);
    expect(matchesModelPattern(null, 'anything')).toBe(true);
  });

  it('renders hook templates with event placeholders', () => {
    const rendered = renderHookTemplate(
      '{"event":"{{event}}","harness":"{{harness}}","model":"{{model}}","conn":"{{connectionId}}"}',
      { trigger: 'on_model_select', harness: 'codex', connectionId: 'codex-1', model: 'qwen3-14b' },
    );
    expect(rendered).toBe(
      '{"event":"on_model_select","harness":"codex","model":"qwen3-14b","conn":"codex-1"}',
    );
  });

  it('unloads Ollama models via keep_alive: 0', async () => {
    let seenUrl = '';
    let seenBody = '';
    const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      seenUrl = String(input);
      seenBody = String(init?.body ?? '');
      return new Response('{}', { status: 200 });
    }) as typeof fetch;

    const mgr = createModelPreloadManager({ fetcher: fakeFetch });
    const res = await mgr.unload({
      provider: {
        id: 'ollama-1',
        baseUrl: 'http://localhost:11434/v1',
        warmupConfig: { enabled: true, driver: 'ollama' },
      },
      model: 'qwen3-14b',
    });

    expect(res.status).toBe('ready');
    expect(seenUrl).toBe('http://localhost:11434/api/generate');
    expect(JSON.parse(seenBody)).toEqual({ model: 'qwen3-14b', keep_alive: 0 });
  });

  it('executes http_webhook hook and records non-blocking errors cleanly', async () => {
    const fakeFetch = (async () => new Response('boom', { status: 500 })) as unknown as typeof fetch;
    const runner = new HarnessHookRunner({
      preloadManager: createModelPreloadManager({ fetcher: fakeFetch }),
      resolveProvider: () => null,
      fetcher: fakeFetch,
    });

    const hook: HarnessHook = {
      id: 'h1',
      connectionId: 'codex',
      name: 'Notify',
      enabled: true,
      trigger: 'on_connect',
      action: 'http_webhook',
      webhookUrl: 'http://homelab.local/hook',
      webhookMethod: 'POST',
      webhookHeaders: {},
      webhookBodyTemplate: '{"event":"{{event}}"}',
      timeoutMs: 2000,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    };

    const result = await runner.executeHook(hook, {
      trigger: 'on_connect',
      connectionId: 'codex',
      harness: 'codex',
    });

    expect(result.status).toBe('error');
    expect(result.error).toContain('HTTP 500');
  });
});
