import { and, desc, eq } from 'drizzle-orm';
import {
  resolveEffectiveRouterModel,
  TestSuiteV1Schema,
  expandTestSuiteMatrix,
  scoreRouterCase,
  summarizeTestPipelineResults,
  type ConfiguredProviderInfo,
  type ExpandedTestMatrixItem,
  type ProviderWarmupConfig,
  type RouterPresetConfig,
  type TestCaseOutcome,
  type TestPipelineResultRow,
  type TestPipelineSummary,
  type TestSuiteV1,
} from '@erneste/shared';
import { decryptSecret } from '@erneste/mcp-gateway';
import type { Harness } from '@erneste/sandbox';
import type { ErnesteDb } from './db/index';
import * as schema from './db/schema';
import {
  buildRouterPrompt,
  filterEligibleAgents,
  parseRoutedAgentId,
  runJevChoice,
  runOpenAiChatCompletion,
  type RoutableAgent,
} from './direct-api';
import { getOAuthSecretKey } from './oauth-store';
import type { ErnesteRuntime } from './runtime';

export interface EffectiveTestSetting {
  key: string;
  requestedAgentId: string | null;
  requestedPresetId: string | null;
  requestedModel: string | null;
  routerId: string | null;
  routerName: string | null;
  presetId: string | null;
  presetName: string | null;
  engineType: 'harness' | 'direct-openai' | 'jev' | null;
  providerId: string | null;
  harness: string | null;
  model: string | null;
  isLocal: boolean;
  error?: string;
}

export type ValidateTestPipelineSuiteResult =
  | {
      valid: true;
      suite: TestSuiteV1;
      expanded: ExpandedTestMatrixItem[];
      totalRuns: number;
      effectiveSettings: EffectiveTestSetting[];
    }
  | {
      valid: false;
      errors: string[];
    };

export interface TestPipelineSuiteSnapshot {
  suite: TestSuiteV1;
  effectiveSettings: EffectiveTestSetting[];
}

export interface ExecuteTestPipelineOptions {
  suite: TestSuiteV1;
  userId?: string | null;
  fetcher?: typeof fetch;
}

export interface RerunTestPipelineOptions {
  userId?: string | null;
  fetcher?: typeof fetch;
}

export type TestPipelineRuntime = Pick<ErnesteRuntime, 'adapters' | 'workspace'> | null | undefined;

function parseJsonArray<T = string>(raw: string | null | undefined): T[] {
  try {
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function parseJsonObject<T extends Record<string, unknown>>(raw: string | null | undefined): T {
  try {
    const parsed = JSON.parse(raw || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as T)
      : ({} as T);
  } catch {
    return {} as T;
  }
}

function settingKey(agentId?: string, presetId?: string, model?: string): string {
  return `${agentId ?? ''}|${presetId ?? ''}|${model ?? ''}`;
}

function loadConfiguredProviders(db: ErnesteDb): ConfiguredProviderInfo[] {
  const rows = db.select().from(schema.directApiProviders).all();
  return rows.map((row) => ({
    id: row.id,
    kind: row.kind === 'jev' ? 'jev' : 'openai',
    name: row.name,
    baseUrl: row.baseUrl,
    enabled: row.enabled,
    models: parseJsonArray<string>(row.modelsJson),
    warmupConfig: parseJsonObject<Record<string, unknown>>(row.warmupConfigJson) as unknown as ProviderWarmupConfig,
  }));
}

function toPresetConfig(row: typeof schema.routerPresets.$inferSelect): RouterPresetConfig {
  return {
    id: row.id,
    routerId: row.routerId,
    name: row.name,
    routingProviderId: row.routingProviderId,
    routingHarness: row.routingHarness,
    routingModel: row.routingModel,
    policy: row.policy === 'local_only' ? 'local_only' : 'any',
    agentModelOverrides: parseJsonObject(row.agentModelOverridesJson) as RouterPresetConfig['agentModelOverrides'],
    isDefault: row.isDefault,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

interface ResolvedCaseConfig {
  setting: EffectiveTestSetting;
  routerRow: typeof schema.routers.$inferSelect | null;
  presetRow: typeof schema.routerPresets.$inferSelect | null;
}

function resolveCaseRouterConfig(
  db: ErnesteDb,
  providers: ConfiguredProviderInfo[],
  input: { agentId?: string; presetId?: string; model?: string },
): ResolvedCaseConfig {
  const key = settingKey(input.agentId, input.presetId, input.model);
  const routerRow = input.agentId
    ? db.select().from(schema.routers).where(eq(schema.routers.id, input.agentId)).get() ?? null
    : db.select().from(schema.routers).where(eq(schema.routers.enabled, true)).get() ?? null;

  if (!routerRow) {
    return {
      routerRow: null,
      presetRow: null,
      setting: {
        key,
        requestedAgentId: input.agentId ?? null,
        requestedPresetId: input.presetId ?? null,
        requestedModel: input.model ?? null,
        routerId: null,
        routerName: null,
        presetId: null,
        presetName: null,
        engineType: null,
        providerId: null,
        harness: null,
        model: input.model ?? null,
        isLocal: false,
        error: input.agentId
          ? `Router "${input.agentId}" not found`
          : 'No enabled router found',
      },
    };
  }

  let presetRow: typeof schema.routerPresets.$inferSelect | null = null;
  if (input.presetId) {
    presetRow =
      db.select().from(schema.routerPresets).where(eq(schema.routerPresets.id, input.presetId)).get() ??
      null;
    if (!presetRow) {
      return {
        routerRow,
        presetRow: null,
        setting: {
          key,
          requestedAgentId: input.agentId ?? null,
          requestedPresetId: input.presetId ?? null,
          requestedModel: input.model ?? null,
          routerId: routerRow.id,
          routerName: routerRow.name,
          presetId: null,
          presetName: null,
          engineType: null,
          providerId: null,
          harness: null,
          model: input.model ?? null,
          isLocal: false,
          error: `Router preset "${input.presetId}" not found`,
        },
      };
    }
  } else {
    presetRow =
      db
        .select()
        .from(schema.routerPresets)
        .where(
          and(
            eq(schema.routerPresets.routerId, routerRow.id),
            eq(schema.routerPresets.isDefault, true),
          ),
        )
        .get() ?? null;
  }

  const presetConfig = presetRow ? toPresetConfig(presetRow) : null;
  const resolved = resolveEffectiveRouterModel({
    router: {
      id: routerRow.id,
      engineType: routerRow.engineType,
      harness: routerRow.harness,
      model: routerRow.model,
      directProviderId: routerRow.directProviderId,
    },
    preset: presetConfig,
    providers,
  });

  const effectiveModel = input.model?.trim() ? input.model.trim() : resolved.model;

  return {
    routerRow,
    presetRow,
    setting: {
      key,
      requestedAgentId: input.agentId ?? null,
      requestedPresetId: input.presetId ?? null,
      requestedModel: input.model ?? null,
      routerId: routerRow.id,
      routerName: routerRow.name,
      presetId: presetRow?.id ?? null,
      presetName: presetRow?.name ?? null,
      engineType: resolved.engineType,
      providerId: resolved.providerId,
      harness: resolved.harness,
      model: effectiveModel,
      isLocal: resolved.isLocal,
    },
  };
}

export function validateTestPipelineSuite(
  db: ErnesteDb,
  rawSuite: unknown,
): ValidateTestPipelineSuiteResult {
  const parsed = TestSuiteV1Schema.safeParse(rawSuite);
  if (!parsed.success) {
    return {
      valid: false,
      errors: parsed.error.issues.map(
        (issue) => `${issue.path.length > 0 ? issue.path.join('.') : 'root'}: ${issue.message}`,
      ),
    };
  }

  const suite = parsed.data;
  const expanded = expandTestSuiteMatrix(suite);
  const providers = loadConfiguredProviders(db);

  const seen = new Map<string, EffectiveTestSetting>();
  for (const item of expanded) {
    const key = settingKey(item.agentId, item.presetId, item.model);
    if (!seen.has(key)) {
      const { setting } = resolveCaseRouterConfig(db, providers, {
        agentId: item.agentId,
        presetId: item.presetId,
        model: item.model,
      });
      seen.set(key, setting);
    }
  }

  return {
    valid: true,
    suite,
    expanded,
    totalRuns: expanded.length,
    effectiveSettings: Array.from(seen.values()),
  };
}

export async function executeTestPipelineRun(
  db: ErnesteDb,
  runtime: TestPipelineRuntime,
  options: ExecuteTestPipelineOptions,
) {
  const validation = validateTestPipelineSuite(db, options.suite);
  if (!validation.valid) {
    throw new Error(`Invalid test suite: ${validation.errors.join('; ')}`);
  }

  const { suite, expanded, effectiveSettings } = validation;
  const runId = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  const snapshot: TestPipelineSuiteSnapshot = { suite, effectiveSettings };

  db.insert(schema.testPipelineRuns)
    .values({
      id: runId,
      userId: options.userId ?? null,
      suiteName: suite.name?.trim() || 'Untitled Suite',
      suiteSnapshotJson: JSON.stringify(snapshot),
      status: 'running',
      summaryJson: '{}',
      createdAt,
      finishedAt: null,
    })
    .run();

  const providers = loadConfiguredProviders(db);
  const allAgents: RoutableAgent[] = db
    .select({
      id: schema.agentProfiles.id,
      name: schema.agentProfiles.name,
      description: schema.agentProfiles.description,
    })
    .from(schema.agentProfiles)
    .all();

  const resultRows: TestPipelineResultRow[] = [];
  const insertedResults: Array<typeof schema.testPipelineResults.$inferSelect> = [];

  for (const item of expanded) {
    const startMs = Date.now();
    let actualAgent: string | null = null;
    let errorMessage: string | null = null;

    try {
      const resolved = resolveCaseRouterConfig(db, providers, {
        agentId: item.agentId,
        presetId: item.presetId,
        model: item.model,
      });

      if (resolved.setting.error || !resolved.routerRow) {
        throw new Error(resolved.setting.error ?? 'Router could not be resolved');
      }

      const routerRow = resolved.routerRow;
      const whitelist = parseJsonArray<string>(routerRow.whitelistAgentIdsJson);
      const blacklist = parseJsonArray<string>(routerRow.blacklistAgentIdsJson);
      const candidates = filterEligibleAgents(allAgents, whitelist, blacklist);

      if (candidates.length === 0) {
        throw new Error(`Router "${routerRow.id}" has no eligible target agents`);
      }

      // CRITICAL: modifiedPrompt ONLY overrides router instructions, NEVER item.prompt.
      // CRITICAL: item.expectAgent is NEVER passed to the router or included in any prompt.
      const effectiveInstructions =
        item.modifiedPrompt !== undefined ? item.modifiedPrompt : routerRow.instructions;

      let rawOutput = '';
      const engineType = resolved.setting.engineType;

      if (engineType === 'direct-openai') {
        const providerId = resolved.setting.providerId;
        if (!providerId) {
          throw new Error(`Router "${routerRow.id}" has no direct API provider configured`);
        }
        const dp = db
          .select()
          .from(schema.directApiProviders)
          .where(eq(schema.directApiProviders.id, providerId))
          .get();
        if (!dp || !dp.enabled) {
          throw new Error(`Direct API provider "${providerId}" not found or disabled`);
        }
        const apiKey = dp.apiKeyEnc
          ? decryptSecret(dp.apiKeyEnc, getOAuthSecretKey())
          : undefined;
        const routerPrompt = buildRouterPrompt(item.prompt, candidates, effectiveInstructions);
        rawOutput = await runOpenAiChatCompletion({
          baseUrl: dp.baseUrl,
          model: resolved.setting.model || dp.modelId || '',
          apiKey,
          allowInsecureTls: dp.allowInsecureTls,
          prompt: routerPrompt,
          fetcher: options.fetcher,
        });
      } else if (engineType === 'jev') {
        const providerId = resolved.setting.providerId;
        if (!providerId) {
          throw new Error(`Router "${routerRow.id}" has no Jev provider configured`);
        }
        const dp = db
          .select()
          .from(schema.directApiProviders)
          .where(eq(schema.directApiProviders.id, providerId))
          .get();
        if (!dp || !dp.enabled) {
          throw new Error(`Jev provider "${providerId}" not found or disabled`);
        }
        const apiKey = dp.apiKeyEnc
          ? decryptSecret(dp.apiKeyEnc, getOAuthSecretKey())
          : undefined;
        const jevRes = await runJevChoice({
          baseUrl: dp.baseUrl,
          model: resolved.setting.model || dp.modelId || 'jev-latest',
          apiKey,
          allowInsecureTls: dp.allowInsecureTls,
          state: item.prompt,
          instructions:
            effectiveInstructions?.trim() ||
            'Select the best agent to handle this user request.',
          options: candidates.map((a) => a.id),
          fetcher: options.fetcher,
        });
        rawOutput = jevRes.selected;
      } else {
        const harnessName = resolved.setting.harness || routerRow.harness;
        const routerAdapter = runtime?.adapters?.get(harnessName as Harness);
        if (!routerAdapter) {
          throw new Error(`Harness adapter "${harnessName}" is not available`);
        }
        const rSessId = await routerAdapter.startSession(runtime?.workspace ?? process.cwd(), []);
        if (resolved.setting.model) {
          await routerAdapter.setModel?.(rSessId, resolved.setting.model);
        }
        const routerPrompt = buildRouterPrompt(item.prompt, candidates, effectiveInstructions);
        for await (const ev of routerAdapter.sendPrompt(rSessId, routerPrompt)) {
          if (ev.type === 'text_delta') rawOutput += ev.text;
        }
      }

      // Router-only mode: NEVER invoke or forward to the chosen target agent.
      const trimmedOutput = rawOutput.trim();
      if (!trimmedOutput || trimmedOutput.toLowerCase() === 'no_match') {
        actualAgent = null;
      } else {
        actualAgent = parseRoutedAgentId(trimmedOutput, candidates);
      }
    } catch (err) {
      errorMessage = err instanceof Error ? err.message : String(err);
      actualAgent = null;
    }

    const latencyMs = Math.max(0, Date.now() - startMs);
    const outcome: TestCaseOutcome = scoreRouterCase(item.expectAgent, actualAgent, errorMessage);

    const rowId = crypto.randomUUID();
    const record: typeof schema.testPipelineResults.$inferInsert = {
      id: rowId,
      runId,
      variantId: item.variantId,
      caseId: item.caseId,
      prompt: item.prompt,
      expectedAgent: item.expectAgent,
      actualAgent,
      outcome,
      latencyMs,
      errorMessage,
    };

    db.insert(schema.testPipelineResults).values(record).run();
    insertedResults.push(record as typeof schema.testPipelineResults.$inferSelect);
    resultRows.push({
      variantId: item.variantId,
      caseId: item.caseId,
      prompt: item.prompt,
      expectedAgent: item.expectAgent,
      actualAgent,
      outcome,
      latencyMs,
      errorMessage,
    });
  }

  const summary: TestPipelineSummary = summarizeTestPipelineResults(
    resultRows,
    suite.variants.map((v) => v.id),
  );
  const finishedAt = new Date().toISOString();

  db.update(schema.testPipelineRuns)
    .set({
      status: 'completed',
      summaryJson: JSON.stringify(summary),
      finishedAt,
    })
    .where(eq(schema.testPipelineRuns.id, runId))
    .run();

  const run = db
    .select()
    .from(schema.testPipelineRuns)
    .where(eq(schema.testPipelineRuns.id, runId))
    .get()!;

  return {
    run,
    summary,
    results: insertedResults,
  };
}

export async function rerunTestPipeline(
  db: ErnesteDb,
  runtime: TestPipelineRuntime,
  runId: string,
  options: RerunTestPipelineOptions = {},
) {
  const existing = db
    .select()
    .from(schema.testPipelineRuns)
    .where(eq(schema.testPipelineRuns.id, runId))
    .get();
  if (!existing) {
    throw new Error(`Test pipeline run "${runId}" not found`);
  }

  let parsedSnapshot: unknown;
  try {
    parsedSnapshot = JSON.parse(existing.suiteSnapshotJson);
  } catch {
    throw new Error(`Test pipeline run "${runId}" has invalid suite snapshot JSON`);
  }

  const rawSuite =
    parsedSnapshot && typeof parsedSnapshot === 'object' && 'suite' in parsedSnapshot
      ? (parsedSnapshot as TestPipelineSuiteSnapshot).suite
      : parsedSnapshot;

  const validated = TestSuiteV1Schema.safeParse(rawSuite);
  if (!validated.success) {
    throw new Error(`Saved snapshot for run "${runId}" is not a valid TestSuiteV1`);
  }

  return executeTestPipelineRun(db, runtime, {
    suite: validated.data,
    userId: options.userId !== undefined ? options.userId : existing.userId,
    fetcher: options.fetcher,
  });
}

export function getTestPipelineRun(db: ErnesteDb, runId: string) {
  const run = db
    .select()
    .from(schema.testPipelineRuns)
    .where(eq(schema.testPipelineRuns.id, runId))
    .get();
  if (!run) return null;

  const results = db
    .select()
    .from(schema.testPipelineResults)
    .where(eq(schema.testPipelineResults.runId, runId))
    .all();

  let snapshot: TestPipelineSuiteSnapshot | null = null;
  try {
    snapshot = JSON.parse(run.suiteSnapshotJson) as TestPipelineSuiteSnapshot;
  } catch {
    snapshot = null;
  }

  let summary: TestPipelineSummary | null = null;
  try {
    const parsed = JSON.parse(run.summaryJson);
    summary = parsed && typeof parsed === 'object' && 'variants' in parsed
      ? (parsed as TestPipelineSummary)
      : null;
  } catch {
    summary = null;
  }

  return {
    run,
    snapshot,
    summary,
    results,
  };
}

export function listTestPipelineRuns(db: ErnesteDb) {
  const runs = db
    .select()
    .from(schema.testPipelineRuns)
    .orderBy(desc(schema.testPipelineRuns.createdAt))
    .all();

  return runs.map((run) => {
    let summary: TestPipelineSummary | null = null;
    try {
      const parsed = JSON.parse(run.summaryJson);
      summary = parsed && typeof parsed === 'object' && 'variants' in parsed
        ? (parsed as TestPipelineSummary)
        : null;
    } catch {
      summary = null;
    }
    return {
      ...run,
      summary,
    };
  });
}
