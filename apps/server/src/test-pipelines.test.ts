import { describe, expect, test } from 'bun:test';
import type { TestSuiteV1 } from '@erneste/shared';
import { createDb } from './db/index';
import * as schema from './db/schema';
import {
  executeTestPipelineRun,
  getTestPipelineRun,
  listTestPipelineRuns,
  rerunTestPipeline,
  validateTestPipelineSuite,
} from './test-pipelines';

function seedRouterFixture() {
  const db = createDb(':memory:');
  const now = new Date().toISOString();

  db.insert(schema.agentProfiles)
    .values([
      {
        id: 'agent-code',
        name: 'Coder',
        description: 'Writes and debugs software',
        defaultHarness: 'claude',
        defaultModel: 'claude-sonnet',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'agent-home',
        name: 'Smart Home',
        description: 'Controls lights and thermostat',
        defaultHarness: 'codex',
        defaultModel: 'gpt-5',
        createdAt: now,
        updatedAt: now,
      },
    ])
    .run();

  db.insert(schema.directApiProviders)
    .values({
      id: 'prov-local',
      kind: 'openai',
      name: 'Local LM Studio',
      baseUrl: 'http://127.0.0.1:1234/v1',
      modelId: 'qwen-router',
      enabled: true,
      modelsJson: JSON.stringify(['qwen-router', 'llama-router']),
      warmupConfigJson: JSON.stringify({ enabled: true, driver: 'lmstudio' }),
      createdAt: now,
    })
    .run();

  db.insert(schema.routers)
    .values({
      id: 'router-main',
      name: 'Main Router',
      description: 'Routes incoming prompts',
      instructions: 'BASE_ROUTER_INSTRUCTIONS',
      engineType: 'direct-openai',
      harness: 'codex',
      model: 'qwen-router',
      directProviderId: 'prov-local',
      whitelistAgentIdsJson: '[]',
      blacklistAgentIdsJson: '[]',
      fallbackAgentId: 'agent-code',
      enabled: true,
      createdAt: now,
      updatedAt: now,
    })
    .run();

  db.insert(schema.routerPresets)
    .values({
      id: 'preset-fast',
      routerId: 'router-main',
      name: 'Fast Local',
      routingProviderId: 'prov-local',
      routingHarness: null,
      routingModel: 'llama-router',
      policy: 'local_only',
      agentModelOverridesJson: '{}',
      isDefault: false,
      createdAt: now,
      updatedAt: now,
    })
    .run();

  return db;
}

function makeJsonResponse(content: string, status = 200): Response {
  return new Response(
    JSON.stringify({
      choices: [{ message: { content } }],
    }),
    {
      status,
      headers: { 'Content-Type': 'application/json' },
    },
  );
}

describe('test-pipelines execution engine', () => {
  test('validateTestPipelineSuite rejects invalid suites and resolves effective settings for valid suites', () => {
    const db = seedRouterFixture();

    const invalid = validateTestPipelineSuite(db, { version: 2, variants: [], set: [] });
    expect(invalid.valid).toBe(false);
    if (!invalid.valid) {
      expect(invalid.errors.length).toBeGreaterThan(0);
    }

    const suite: TestSuiteV1 = {
      version: 1,
      name: 'Validation Preview',
      defaults: { agentId: 'router-main' },
      variants: [
        { id: 'base' },
        { id: 'preset-override', presetId: 'preset-fast' },
        { id: 'model-override', presetId: 'preset-fast', model: 'custom-router-model' },
      ],
      set: [
        { id: 'c1', prompt: 'Fix the TypeScript build', expectAgent: 'agent-code' },
        { id: 'c2', prompt: 'Turn off the kitchen lights', expectAgent: 'agent-home' },
      ],
    };

    const valid = validateTestPipelineSuite(db, suite);
    expect(valid.valid).toBe(true);
    if (valid.valid) {
      expect(valid.totalRuns).toBe(6);
      expect(valid.expanded).toHaveLength(6);
      expect(valid.effectiveSettings).toHaveLength(3);

      const baseSetting = valid.effectiveSettings.find((s) => !s.requestedPresetId && !s.requestedModel);
      expect(baseSetting?.routerId).toBe('router-main');
      expect(baseSetting?.model).toBe('qwen-router');
      expect(baseSetting?.engineType).toBe('direct-openai');
      expect(baseSetting?.isLocal).toBe(true);

      const presetSetting = valid.effectiveSettings.find((s) => s.requestedPresetId === 'preset-fast' && !s.requestedModel);
      expect(presetSetting?.model).toBe('llama-router');

      const modelSetting = valid.effectiveSettings.find((s) => s.requestedModel === 'custom-router-model');
      expect(modelSetting?.model).toBe('custom-router-model');
    }
  });

  test('expectAgent is never sent to router, modifiedPrompt only overrides instructions, and target agent is never invoked', async () => {
    const db = seedRouterFixture();
    const capturedBodies: Array<{ url: string; body: { model: string; messages: Array<{ role: string; content: string }> } }> = [];
    let targetHarnessCalled = false;

    const mockRuntime = {
      workspace: '/tmp',
      adapters: {
        get: () => ({
          startSession: async () => {
            targetHarnessCalled = true;
            return 'should-not-run';
          },
          sendPrompt: async function* () {
            targetHarnessCalled = true;
          },
        }),
      },
    } as unknown as Parameters<typeof executeTestPipelineRun>[1];

    const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const parsed = JSON.parse(String(init?.body ?? '{}'));
      capturedBodies.push({ url, body: parsed });
      return makeJsonResponse('agent-code');
    }) as typeof fetch;

    const suite: TestSuiteV1 = {
      version: 1,
      name: 'Leak & Isolation Check',
      defaults: { agentId: 'router-main' },
      variants: [
        { id: 'base' },
        { id: 'custom-instructions', modifiedPrompt: 'CUSTOM_MODIFIED_INSTRUCTIONS' },
      ],
      set: [
        {
          id: 'c1',
          prompt: 'USER_PROMPT_MUST_STAY_INTACT',
          expectAgent: 'SECRET_EXPECTED_AGENT_SENTINEL',
        },
      ],
    };

    const { results } = await executeTestPipelineRun(db, mockRuntime, {
      suite,
      userId: 'user-1',
      fetcher,
    });

    expect(results).toHaveLength(2);
    expect(capturedBodies).toHaveLength(2);
    expect(targetHarnessCalled).toBe(false);

    // 1. expectAgent sentinel must NEVER appear in any outgoing request body
    for (const req of capturedBodies) {
      const raw = JSON.stringify(req.body);
      expect(raw).not.toContain('SECRET_EXPECTED_AGENT_SENTINEL');
      expect(raw).toContain('USER_PROMPT_MUST_STAY_INTACT');
    }

    // 2. Base variant uses router's base instructions; modifiedPrompt variant overrides instructions only
    const baseUserMsg = capturedBodies[0].body.messages[0].content;
    const modUserMsg = capturedBodies[1].body.messages[0].content;

    expect(baseUserMsg).toContain('BASE_ROUTER_INSTRUCTIONS');
    expect(baseUserMsg).toContain('Route this request: USER_PROMPT_MUST_STAY_INTACT');

    expect(modUserMsg).toContain('CUSTOM_MODIFIED_INSTRUCTIONS');
    expect(modUserMsg).not.toContain('BASE_ROUTER_INSTRUCTIONS');
    expect(modUserMsg).toContain('Route this request: USER_PROMPT_MUST_STAY_INTACT');
  });

  test('scores pass, wrong_agent, no_match, and error outcomes with disagreements and latency', async () => {
    const db = seedRouterFixture();

    const fetcher = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body ?? '{}')) as {
        model: string;
        messages: Array<{ content: string }>;
      };
      const prompt = parsed.messages[0]?.content ?? '';
      const isStrictVariant = prompt.includes('STRICT_VARIANT');

      if (prompt.includes('CASE_PASS')) {
        return makeJsonResponse('agent-code');
      }
      if (prompt.includes('CASE_WRONG_VS_PASS')) {
        return makeJsonResponse(isStrictVariant ? 'agent-home' : 'agent-code');
      }
      if (prompt.includes('CASE_NO_MATCH')) {
        return makeJsonResponse('no_match');
      }
      if (prompt.includes('CASE_ERROR')) {
        return makeJsonResponse('internal error', 500);
      }
      return makeJsonResponse('no_match');
    }) as typeof fetch;

    const suite: TestSuiteV1 = {
      version: 1,
      name: 'Outcome Classification Suite',
      defaults: { agentId: 'router-main' },
      variants: [
        { id: 'v1' },
        { id: 'v2', modifiedPrompt: 'STRICT_VARIANT' },
      ],
      set: [
        { id: 'c-pass', prompt: 'CASE_PASS', expectAgent: 'agent-code' },
        { id: 'c-wrong', prompt: 'CASE_WRONG_VS_PASS', expectAgent: 'agent-home' },
        { id: 'c-nomatch', prompt: 'CASE_NO_MATCH', expectAgent: 'agent-code' },
        { id: 'c-error', prompt: 'CASE_ERROR', expectAgent: 'agent-code' },
      ],
    };

    const { run, summary, results } = await executeTestPipelineRun(db, null, {
      suite,
      userId: 'user-1',
      fetcher,
    });

    expect(run.status).toBe('completed');
    expect(run.finishedAt).toBeTruthy();
    expect(results).toHaveLength(8);
    expect(summary.totalCases).toBe(8);

    const v1 = summary.variants.find((v) => v.variantId === 'v1')!;
    expect(v1.total).toBe(4);
    expect(v1.pass).toBe(1);
    expect(v1.wrongAgent).toBe(1);
    expect(v1.noMatch).toBe(1);
    expect(v1.error).toBe(1);
    expect(v1.accuracy).toBe(0.25);
    expect(v1.avgLatencyMs).toBeGreaterThanOrEqual(0);
    expect(v1.p50LatencyMs).toBeGreaterThanOrEqual(0);
    expect(v1.p95LatencyMs).toBeGreaterThanOrEqual(0);

    const v2 = summary.variants.find((v) => v.variantId === 'v2')!;
    expect(v2.pass).toBe(2);
    expect(v2.wrongAgent).toBe(0);
    expect(v2.noMatch).toBe(1);
    expect(v2.error).toBe(1);
    expect(v2.accuracy).toBe(0.5);

    // c-wrong, c-nomatch, c-error should all appear in disagreements (c-pass passed in both)
    const disagreementIds = summary.disagreements.map((d) => d.caseId).sort();
    expect(disagreementIds).toEqual(['c-error', 'c-nomatch', 'c-wrong']);

    const wrongDisagreement = summary.disagreements.find((d) => d.caseId === 'c-wrong')!;
    expect(wrongDisagreement.byVariant.v1.outcome).toBe('wrong_agent');
    expect(wrongDisagreement.byVariant.v1.actualAgent).toBe('agent-code');
    expect(wrongDisagreement.byVariant.v2.outcome).toBe('pass');
    expect(wrongDisagreement.byVariant.v2.actualAgent).toBe('agent-home');
  });

  test('rerunTestPipeline reproduces a run from its saved snapshot and helpers read runs', async () => {
    const db = seedRouterFixture();
    const modelsSeen: string[] = [];

    const fetcher = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body ?? '{}')) as { model: string };
      modelsSeen.push(parsed.model);
      return makeJsonResponse('agent-home');
    }) as typeof fetch;

    const suite: TestSuiteV1 = {
      version: 1,
      name: 'Snapshot Rerun Suite',
      defaults: { agentId: 'router-main', model: 'pinned-router-model' },
      variants: [{ id: 'default' }],
      set: [{ id: 'c1', prompt: 'Dim bedroom lights', expectAgent: 'agent-home' }],
    };

    const first = await executeTestPipelineRun(db, null, {
      suite,
      userId: 'user-42',
      fetcher,
    });

    const loaded = getTestPipelineRun(db, first.run.id);
    expect(loaded).not.toBeNull();
    expect(loaded?.run.id).toBe(first.run.id);
    expect(loaded?.snapshot?.suite.name).toBe('Snapshot Rerun Suite');
    expect(loaded?.results).toHaveLength(1);
    expect(loaded?.summary?.variants[0].pass).toBe(1);

    const rerun = await rerunTestPipeline(db, null, first.run.id, { fetcher });
    expect(rerun.run.id).not.toBe(first.run.id);
    expect(rerun.run.suiteName).toBe('Snapshot Rerun Suite');
    expect(rerun.run.userId).toBe('user-42');
    expect(rerun.summary.variants[0].pass).toBe(1);
    expect(modelsSeen).toEqual(['pinned-router-model', 'pinned-router-model']);

    const allRuns = listTestPipelineRuns(db);
    expect(allRuns).toHaveLength(2);
    expect(allRuns.map((r) => r.id).sort()).toEqual([first.run.id, rerun.run.id].sort());
  });
});
