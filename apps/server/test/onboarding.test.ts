import { describe, expect, test } from 'bun:test';
import { createApp } from '../src/app';
import { createDb } from '../src/db';

describe('Onboarding flow API', () => {
  test('reports initial status, saves fx provider, imports with replaceDefaults, and marks onboarding complete', async () => {
    const db = createDb(':memory:');
    const app = createApp(db, { requireAuth: false });

    const s1 = await app.request('/api/onboarding/status');
    expect(s1.status).toBe(200);
    expect(await s1.json()).toEqual({ hasOwner: false, completed: false });

    const fxRes = await app.request('/api/sandboxes/fx/providers', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'LM Studio',
        baseUrl: 'http://brique-de-gaming:1234/v1',
      }),
    });
    expect(fxRes.status).toBe(201);
    const fxJson = (await fxRes.json()) as any;
    expect(fxJson.provider.name).toBe('LM Studio');

    const impRes = await app.request('/api/agents/import/openwebui', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        replaceDefaults: true,
        models: [{ id: 'omni', name: 'Omni', base_model_id: 'gpt-6-luna' }],
      }),
    });
    expect(impRes.status).toBe(201);
    const agentsRes = await app.request('/api/agents');
    const { agents } = (await agentsRes.json()) as any;
    expect(agents.map((a: any) => a.id)).toEqual(['agent-omni']);

    const doneRes = await app.request('/api/onboarding/complete', { method: 'POST' });
    expect(doneRes.status).toBe(200);
    const s2 = await app.request('/api/onboarding/status');
    expect(await s2.json()).toEqual({ hasOwner: false, completed: true });
  });
});
