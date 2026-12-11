import { describe, expect, test } from 'bun:test';
import { createApp } from './app';
import { createDb } from './db/index';
import * as schema from './db/schema';

describe('Router Presets API (#12)', () => {
  test('CRUD lifecycle for /api/routers/:id/presets', async () => {
    const db = createDb(':memory:');
    const app = createApp(db, { requireAuth: false });

    // Create a router
    const createRouterRes = await app.request('/api/routers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Primary Router',
        engineType: 'direct-openai',
        model: 'qwen-router',
      }),
    });
    expect(createRouterRes.status).toBe(201);
    const { router } = (await createRouterRes.json()) as { router: { id: string } };
    expect(router.id).toBeTruthy();

    // Create first preset: Local Fast (local_only, default)
    const createLocalRes = await app.request(`/api/routers/${router.id}/presets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Local Fast',
        routingModel: 'qwen2.5-7b',
        policy: 'local_only',
        isDefault: true,
      }),
    });
    expect(createLocalRes.status).toBe(201);
    const { preset: localPreset } = (await createLocalRes.json()) as {
      preset: {
        id: string;
        routerId: string;
        name: string;
        policy: string;
        isDefault: boolean;
        agentModelOverrides: Record<string, { providerId?: string | null; harness?: string | null; model: string }>;
      };
    };
    expect(localPreset.routerId).toBe(router.id);
    expect(localPreset.name).toBe('Local Fast');
    expect(localPreset.policy).toBe('local_only');
    expect(localPreset.isDefault).toBe(true);

    // Create second preset: Cloud Frontier (any)
    const createCloudRes = await app.request(`/api/routers/${router.id}/presets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Cloud Frontier',
        routingModel: 'claude-sonnet-4-6',
        policy: 'any',
        isDefault: false,
      }),
    });
    expect(createCloudRes.status).toBe(201);
    const { preset: cloudPreset } = (await createCloudRes.json()) as {
      preset: {
        id: string;
        name: string;
        policy: string;
        isDefault: boolean;
      };
    };
    expect(cloudPreset.name).toBe('Cloud Frontier');
    expect(cloudPreset.policy).toBe('any');
    expect(cloudPreset.isDefault).toBe(false);

    // List presets
    const listRes = await app.request(`/api/routers/${router.id}/presets`);
    expect(listRes.status).toBe(200);
    const { presets } = (await listRes.json()) as { presets: Array<{ id: string; name: string; isDefault: boolean }> };
    expect(presets).toHaveLength(2);
    expect(presets.map((p) => p.name).sort()).toEqual(['Cloud Frontier', 'Local Fast']);

    // Patch Cloud Frontier's agentModelOverrides and promote it to isDefault: true
    const patchRes = await app.request(`/api/routers/${router.id}/presets/${cloudPreset.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        isDefault: true,
        agentModelOverrides: {
          'agent-coder': { harness: 'claude', model: 'claude-opus-4-6' },
        },
      }),
    });
    expect(patchRes.status).toBe(200);
    const { preset: patchedCloud } = (await patchRes.json()) as {
      preset: {
        id: string;
        isDefault: boolean;
        agentModelOverrides: Record<string, { harness?: string | null; model: string }>;
      };
    };
    expect(patchedCloud.isDefault).toBe(true);
    expect(patchedCloud.agentModelOverrides['agent-coder']).toEqual({
      harness: 'claude',
      model: 'claude-opus-4-6',
    });

    // Verify Local Fast is no longer default
    const listAfterPatchRes = await app.request(`/api/routers/${router.id}/presets`);
    const { presets: presetsAfterPatch } = (await listAfterPatchRes.json()) as {
      presets: Array<{ id: string; isDefault: boolean }>;
    };
    expect(presetsAfterPatch.find((p) => p.id === localPreset.id)?.isDefault).toBe(false);
    expect(presetsAfterPatch.find((p) => p.id === cloudPreset.id)?.isDefault).toBe(true);

    // Delete Local Fast preset
    const deleteRes = await app.request(`/api/routers/${router.id}/presets/${localPreset.id}`, {
      method: 'DELETE',
    });
    expect(deleteRes.status).toBe(200);
    expect(await deleteRes.json()).toEqual({ deleted: true });

    // Confirm only Cloud Frontier remains
    const listAfterDeleteRes = await app.request(`/api/routers/${router.id}/presets`);
    const { presets: presetsAfterDelete } = (await listAfterDeleteRes.json()) as {
      presets: Array<{ id: string }>;
    };
    expect(presetsAfterDelete).toHaveLength(1);
    expect(presetsAfterDelete[0]?.id).toBe(cloudPreset.id);
  });
});

describe('Preloading Local Models API (#14)', () => {
  test('harness-based router returns harness_internal_model on status and preload', async () => {
    const db = createDb(':memory:');
    const app = createApp(db, { requireAuth: false });
    const now = new Date().toISOString();

    db.insert(schema.routers)
      .values({
        id: 'router-harness',
        name: 'Harness Router',
        description: 'Uses codex harness',
        instructions: '',
        engineType: 'harness',
        harness: 'codex',
        model: 'gpt-5',
        directProviderId: null,
        whitelistAgentIdsJson: '[]',
        blacklistAgentIdsJson: '[]',
        fallbackAgentId: null,
        enabled: true,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const statusRes = await app.request('/api/models/preload/status?routerId=router-harness');
    expect(statusRes.status).toBe(200);
    const statusBody = (await statusRes.json()) as { canPreload: boolean; skipReason?: string };
    expect(statusBody.canPreload).toBe(false);
    expect(statusBody.skipReason).toBe('harness_internal_model');

    const preloadRes = await app.request('/api/models/preload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ routerId: 'router-harness' }),
    });
    expect(preloadRes.status).toBe(200);
    const preloadBody = (await preloadRes.json()) as { status: string; reason?: string };
    expect(preloadBody.status).toBe('unsupported');
    expect(preloadBody.reason).toBe('harness_internal_model');
  });

  test('direct OpenAI provider with warmup disabled returns warmup_disabled', async () => {
    const db = createDb(':memory:');
    const app = createApp(db, { requireAuth: false });
    const now = new Date().toISOString();

    db.insert(schema.directApiProviders)
      .values({
        id: 'prov-no-warmup',
        kind: 'openai',
        name: 'OpenAI Cloud',
        baseUrl: 'https://api.openai.com/v1',
        modelId: 'gpt-4o-mini',
        enabled: true,
        modelsJson: JSON.stringify(['gpt-4o-mini']),
        warmupConfigJson: JSON.stringify({ enabled: false, driver: 'none' }),
        createdAt: now,
      })
      .run();

    db.insert(schema.routers)
      .values({
        id: 'router-no-warmup',
        name: 'Cloud Router',
        description: 'Uses OpenAI without warmup',
        instructions: '',
        engineType: 'direct-openai',
        harness: 'codex',
        model: 'gpt-4o-mini',
        directProviderId: 'prov-no-warmup',
        whitelistAgentIdsJson: '[]',
        blacklistAgentIdsJson: '[]',
        fallbackAgentId: null,
        enabled: true,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const statusRes = await app.request('/api/models/preload/status?providerId=prov-no-warmup&model=gpt-4o-mini');
    expect(statusRes.status).toBe(200);
    const statusBody = (await statusRes.json()) as { canPreload: boolean; skipReason?: string };
    expect(statusBody.canPreload).toBe(false);
    expect(statusBody.skipReason).toBe('warmup_disabled');

    const preloadViaRouterRes = await app.request('/api/models/preload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ routerId: 'router-no-warmup' }),
    });
    expect(preloadViaRouterRes.status).toBe(200);
    const preloadViaRouterBody = (await preloadViaRouterRes.json()) as { status: string; reason?: string };
    expect(preloadViaRouterBody.status).toBe('unsupported');
    expect(preloadViaRouterBody.reason).toBe('warmup_disabled');

    const preloadDirectRes = await app.request('/api/models/preload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ providerId: 'prov-no-warmup', model: 'gpt-4o-mini' }),
    });
    expect(preloadDirectRes.status).toBe(200);
    const preloadDirectBody = (await preloadDirectRes.json()) as { status: string; reason?: string };
    expect(preloadDirectBody.status).toBe('unsupported');
    expect(preloadDirectBody.reason).toContain('warm-up is disabled');
  });
});

describe('Test Pipelines API & Test-Scoped API Tokens (#20)', () => {
  test('test-scoped API token is allowed on /api/test-pipelines/* and 403 on other API routes; full token is allowed on both', async () => {
    const db = createDb(':memory:');
    const setupApp = createApp(db, { requireAuth: false });
    const authedApp = createApp(db, { requireAuth: true });
    const now = new Date().toISOString();

    // Seed an agent and router so /api/test-pipelines/validate can validate a real suite
    db.insert(schema.agentProfiles)
      .values({
        id: 'agent-eval-target',
        name: 'Eval Target',
        description: 'Target agent for test pipeline',
        defaultHarness: 'claude',
        defaultModel: 'claude-sonnet',
        createdAt: now,
        updatedAt: now,
      })
      .run();

    db.insert(schema.routers)
      .values({
        id: 'router-eval',
        name: 'Eval Router',
        description: '',
        instructions: '',
        engineType: 'harness',
        harness: 'codex',
        model: 'gpt-5',
        directProviderId: null,
        whitelistAgentIdsJson: '[]',
        blacklistAgentIdsJson: '[]',
        fallbackAgentId: 'agent-eval-target',
        enabled: true,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    // Create a test-scoped API token
    const testTokenRes = await setupApp.request('/api/settings/tokens', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tokenType: 'api', scope: 'test', label: 'CI Test Runner' }),
    });
    expect(testTokenRes.status).toBe(201);
    const { secret: testToken, token: testTokenMeta } = (await testTokenRes.json()) as {
      secret: string;
      token: { scope: string; tokenType: string };
    };
    expect(testTokenMeta.tokenType).toBe('api');
    expect(testTokenMeta.scope).toBe('test');

    // Create a full-scoped API token
    const fullTokenRes = await setupApp.request('/api/settings/tokens', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tokenType: 'api', scope: 'full', label: 'Full API Token' }),
    });
    expect(fullTokenRes.status).toBe(201);
    const { secret: fullToken, token: fullTokenMeta } = (await fullTokenRes.json()) as {
      secret: string;
      token: { scope: string; tokenType: string };
    };
    expect(fullTokenMeta.tokenType).toBe('api');
    expect(fullTokenMeta.scope).toBe('full');

    // Test-scoped token is allowed on POST /api/test-pipelines/validate
    const validateRes = await authedApp.request('/api/test-pipelines/validate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${testToken}`,
      },
      body: JSON.stringify({
        version: 1,
        name: 'Auth Scope Check',
        defaults: { agentId: 'router-eval' },
        variants: [{ id: 'v1' }],
        set: [{ id: 'c1', prompt: 'Hello', expectAgent: 'agent-eval-target' }],
      }),
    });
    expect(validateRes.status).toBe(200);
    const validateBody = (await validateRes.json()) as { valid: boolean; totalRuns?: number };
    expect(validateBody.valid).toBe(true);
    expect(validateBody.totalRuns).toBe(1);

    // Test-scoped token is allowed on GET /api/test-pipelines/runs
    const runsRes = await authedApp.request('/api/test-pipelines/runs', {
      headers: { Authorization: `Bearer ${testToken}` },
    });
    expect(runsRes.status).toBe(200);
    const runsBody = (await runsRes.json()) as { runs: unknown[] };
    expect(Array.isArray(runsBody.runs)).toBe(true);

    // Test-scoped token is rejected with 403 Forbidden on non-test routes
    const agentsForbiddenRes = await authedApp.request('/api/agents', {
      headers: { Authorization: `Bearer ${testToken}` },
    });
    expect(agentsForbiddenRes.status).toBe(403);

    const sessionsForbiddenRes = await authedApp.request('/api/sessions', {
      headers: { Authorization: `Bearer ${testToken}` },
    });
    expect(sessionsForbiddenRes.status).toBe(403);

    // Full-scoped token is allowed on both /api/agents and /api/test-pipelines/runs
    const agentsAllowedRes = await authedApp.request('/api/agents', {
      headers: { Authorization: `Bearer ${fullToken}` },
    });
    expect(agentsAllowedRes.status).toBe(200);

    const runsFullRes = await authedApp.request('/api/test-pipelines/runs', {
      headers: { Authorization: `Bearer ${fullToken}` },
    });
    expect(runsFullRes.status).toBe(200);
  });
});
