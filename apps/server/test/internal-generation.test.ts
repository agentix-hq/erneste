import { describe, expect, test } from 'bun:test';
import type { HarnessAdapter } from '@erneste/acp-bridge';
import { createDb } from '../src/db';
import * as schema from '../src/db/schema';
import {
  DEFAULT_FOLLOW_UP_SUGGESTIONS_PROMPT,
  DEFAULT_SESSION_SUMMARY_PROMPT,
  DEFAULT_TTS_CLEANUP_PROMPT,
  parseFollowUpSuggestions,
  runInternalGeneration,
} from '../src/internal-generation';

describe('internal-generation', () => {
  test('returns input unchanged when disabled', async () => {
    const db = createDb(':memory:');
    const result = await runInternalGeneration(
      'Hello 404 world',
      {
        enabled: false,
        engineType: 'direct-openai',
        systemPrompt: DEFAULT_TTS_CLEANUP_PROMPT,
        timeoutMs: 8000,
      },
      { db },
    );
    expect(result.ok).toBe(true);
    expect(result.usedFallback).toBe(false);
    expect(result.text).toBe('Hello 404 world');
  });

  test('executes direct-openai internal generation and strips think tags / outer quotes', async () => {
    const db = createDb(':memory:');
    const now = new Date().toISOString();
    db.insert(schema.directApiProviders)
      .values({
        id: 'dp-1',
        name: 'Local Ollama',
        kind: 'openai',
        baseUrl: 'http://127.0.0.1:11434',
        modelId: 'qwen3:4b',
        modelsJson: '["qwen3:4b"]',
        allowInsecureTls: false,
        enabled: true,
        createdAt: now,
      })
      .run();

    let capturedBody: { model?: string; messages?: Array<{ role: string; content: string }> } = {};
    const mockFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      capturedBody = JSON.parse(String(init?.body ?? '{}'));
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: '<think>reasoning</think>\n"The server returned four oh four."',
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch;

    const result = await runInternalGeneration(
      'The server returned 404.',
      {
        enabled: true,
        engineType: 'direct-openai',
        providerId: 'dp-1',
        systemPrompt: DEFAULT_TTS_CLEANUP_PROMPT,
        timeoutMs: 5000,
      },
      { db, fetcher: mockFetch },
    );

    expect(result.ok).toBe(true);
    expect(result.usedFallback).toBe(false);
    expect(result.text).toBe('The server returned four oh four.');
    expect(capturedBody.model).toBe('qwen3:4b');
    expect(capturedBody.messages?.[0]?.role).toBe('system');
    expect(capturedBody.messages?.[1]?.content).toBe('The server returned 404.');
  });

  test('executes ACP harness internal generation with empty mcpServers (zero tools)', async () => {
    const db = createDb(':memory:');
    let receivedMcpServers: unknown;
    let receivedModel: string | undefined;
    let receivedPrompt = '';

    const fakeAdapter: HarnessAdapter = {
      id: 'claude-code',
      harness: 'claude',
      async startSession(_cwd, mcpServers) {
        receivedMcpServers = mcpServers;
        return 'ephemeral-sess-1';
      },
      async setModel(_sessId, model) {
        receivedModel = model;
      },
      async *sendPrompt(_sessId, prompt) {
        receivedPrompt = prompt;
        yield { type: 'text_delta', text: 'Refactored the auth helper to use JWT tokens.' };
        yield { type: 'done' };
      },
      async cancel() {},
      async healthCheck() {
        return true;
      },
      async listModels() {
        return [];
      },
    };

    const adapters = new Map<string, HarnessAdapter>([['claude-code', fakeAdapter]]);
    const result = await runInternalGeneration(
      'User: Refactor auth\nAssistant: Done!',
      {
        enabled: true,
        engineType: 'harness',
        harness: 'claude-code',
        model: 'claude-haiku-4-5',
        systemPrompt: DEFAULT_SESSION_SUMMARY_PROMPT,
        timeoutMs: 5000,
      },
      { db, adapters, workspaceDir: '/tmp' },
    );

    expect(receivedMcpServers).toEqual([]);
    expect(receivedModel).toBe('claude-haiku-4-5');
    expect(receivedPrompt).toContain(DEFAULT_SESSION_SUMMARY_PROMPT);
    expect(result.ok).toBe(true);
    expect(result.usedFallback).toBe(false);
    expect(result.text).toBe('Refactored the auth helper to use JWT tokens.');
  });

  test('fails open to original input when direct-openai errors or returns empty', async () => {
    const db = createDb(':memory:');
    const now = new Date().toISOString();
    db.insert(schema.directApiProviders)
      .values({
        id: 'dp-fail',
        name: 'Broken Provider',
        kind: 'openai',
        baseUrl: 'http://127.0.0.1:9999',
        modelId: 'm1',
        modelsJson: '[]',
        allowInsecureTls: false,
        enabled: true,
        createdAt: now,
      })
      .run();

    const failingFetch = (async () => new Response('boom', { status: 500 })) as unknown as typeof fetch;
    const result = await runInternalGeneration(
      'Original input text',
      {
        enabled: true,
        engineType: 'direct-openai',
        providerId: 'dp-fail',
        systemPrompt: DEFAULT_TTS_CLEANUP_PROMPT,
        timeoutMs: 5000,
      },
      { db, fetcher: failingFetch },
    );

    expect(result.ok).toBe(false);
    expect(result.usedFallback).toBe(true);
    expect(result.text).toBe('Original input text');
    expect(result.error).toContain('500');
  });

  test('parses follow-up suggestions from JSON or fenced code blocks', () => {
    expect(
      parseFollowUpSuggestions(
        '```json\n{"suggestions": ["Run the unit tests", "Show me the diff", "Explain the fallback", "Extra 4th"]}\n```',
      ),
    ).toEqual(['Run the unit tests', 'Show me the diff', 'Explain the fallback']);

    expect(parseFollowUpSuggestions('not valid json')).toEqual([]);
    expect(DEFAULT_FOLLOW_UP_SUGGESTIONS_PROMPT).toContain('suggestions');
  });
});

describe('internal-generation HTTP endpoints', () => {
  test('GET and PATCH /api/settings/internal-generation persist summary and followUps configs', async () => {
    const { createApp } = await import('../src/app');
    const db = createDb(':memory:');
    const app = createApp(db, { requireAuth: false });

    const initialRes = await app.request('/api/settings/internal-generation');
    expect(initialRes.status).toBe(200);
    const initialBody = (await initialRes.json()) as {
      summary: { enabled: boolean };
      followUps: { enabled: boolean };
    };
    expect(initialBody.summary.enabled).toBe(false);
    expect(initialBody.followUps.enabled).toBe(false);

    const patchRes = await app.request('/api/settings/internal-generation', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        summary: { enabled: true, engineType: 'direct-openai', providerId: 'dp-1', timeoutMs: 5000 },
        followUps: { enabled: true, engineType: 'harness', harness: 'claude', timeoutMs: 7000 },
      }),
    });
    expect(patchRes.status).toBe(200);
    const patchBody = (await patchRes.json()) as {
      summary: { enabled: boolean; providerId?: string; timeoutMs: number };
      followUps: { enabled: boolean; harness?: string; timeoutMs: number };
    };
    expect(patchBody.summary.enabled).toBe(true);
    expect(patchBody.summary.providerId).toBe('dp-1');
    expect(patchBody.followUps.enabled).toBe(true);
    expect(patchBody.followUps.harness).toBe('claude');
  });

  test('voice pipelines settings and /api/voice/prepare + /api/voice/pipelines/test-cleanup work', async () => {
    const { createApp } = await import('../src/app');
    const db = createDb(':memory:');
    const app = createApp(db, { requireAuth: true });
    const signUp = await app.request('/api/auth/sign-up/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'operator@example.com', name: 'Operator', password: 'test-password-123' }),
    });
    expect(signUp.status).toBe(200);
    const cookie = signUp.headers.getSetCookie()[0]!.split(';')[0]!;
    const voiceHeaders = { 'Content-Type': 'application/json', cookie, 'X-Erneste-Voice': '1' };

    const saveRes = await app.request('/api/voice/settings', {
      method: 'PUT',
      headers: voiceHeaders,
      body: JSON.stringify({
        providers: [],
        outputProviders: [{ id: 'browser-1', name: 'Browser', active: true, provider: 'browser' }],
        pipelines: [
          {
            id: 'pipe-1',
            name: 'Natural Browser',
            kind: 'tts',
            active: true,
            outputProviderId: 'browser-1',
            cleanup: {
              enabled: true,
              engineType: 'direct-openai',
              providerId: 'missing-provider',
              systemPrompt: DEFAULT_TTS_CLEANUP_PROMPT,
              timeoutMs: 3000,
            },
          },
        ],
      }),
    });
    expect(saveRes.status).toBe(200);

    const getRes = await app.request('/api/voice/settings', {
      headers: { cookie, 'X-Erneste-Voice': '1' },
    });
    expect(getRes.status).toBe(200);
    const getBody = (await getRes.json()) as { pipelines: Array<{ id: string; active: boolean }> };
    expect(getBody.pipelines).toHaveLength(1);
    expect(getBody.pipelines[0]?.id).toBe('pipe-1');

    // Fail-open when cleanup provider is missing
    const prepRes = await app.request('/api/voice/prepare', {
      method: 'POST',
      headers: voiceHeaders,
      body: JSON.stringify({ text: 'Error 404 occurred.' }),
    });
    expect(prepRes.status).toBe(200);
    const prepBody = (await prepRes.json()) as { text: string; usedFallback: boolean };
    expect(prepBody.text).toBe('Error 404 occurred.');
    expect(prepBody.usedFallback).toBe(true);
  });
});
