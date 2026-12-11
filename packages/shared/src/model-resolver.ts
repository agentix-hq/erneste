import { z } from 'zod';

export const RouterLocalityPolicySchema = z.enum(['any', 'local_only']);
export type RouterLocalityPolicy = z.infer<typeof RouterLocalityPolicySchema>;

export const AgentModelOverrideSchema = z.object({
  providerId: z.string().nullable().optional(),
  harness: z.string().nullable().optional(),
  model: z.string().min(1),
});
export type AgentModelOverride = z.infer<typeof AgentModelOverrideSchema>;

export const RouterPresetSchema = z.object({
  id: z.string().min(1),
  routerId: z.string().min(1),
  name: z.string().min(1),
  routingProviderId: z.string().nullable().optional(),
  routingHarness: z.string().nullable().optional(),
  routingModel: z.string().default(''),
  policy: RouterLocalityPolicySchema.default('any'),
  agentModelOverrides: z.record(z.string(), AgentModelOverrideSchema).default({}),
  isDefault: z.boolean().default(false),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
});
export type RouterPresetConfig = z.infer<typeof RouterPresetSchema>;

export const ProviderWarmupDriverSchema = z.enum(['none', 'lmstudio', 'ollama', 'custom_load_endpoint']);
export type ProviderWarmupDriver = z.infer<typeof ProviderWarmupDriverSchema>;

export const ProviderWarmupConfigSchema = z.object({
  enabled: z.boolean().default(false),
  driver: ProviderWarmupDriverSchema.default('none'),
  loadEndpointPath: z.string().optional(),
  autoWarmDirectModel: z.boolean().optional(),
});
export type ProviderWarmupConfig = z.infer<typeof ProviderWarmupConfigSchema>;

export interface ConfiguredProviderInfo {
  id: string;
  kind: 'openai' | 'jev';
  name: string;
  baseUrl: string;
  enabled: boolean;
  models?: string[];
  warmupConfig?: ProviderWarmupConfig | null;
}

export interface TargetAgentInfo {
  id: string;
  name?: string;
  defaultHarness: string;
  defaultModel: string;
}

export interface ResolvedExecutionModel {
  harness: string;
  model: string;
  providerId: string | null;
  source: 'preset_override' | 'agent_default';
  isLocal: boolean;
}

export interface ModelResolutionError {
  code: 'LOCAL_ONLY_VIOLATION' | 'UNKNOWN_AGENT';
  message: string;
  agentId: string;
  harness?: string;
  model?: string;
  providerId?: string | null;
}

export type ModelResolutionResult =
  | { ok: true; resolved: ResolvedExecutionModel }
  | { ok: false; error: ModelResolutionError };

/** Determine whether a provider base URL points to a local/LAN host. */
export function isLocalProviderBaseUrl(baseUrl: string): boolean {
  const raw = baseUrl.trim();
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host === 'host.docker.internal' ||
      host.endsWith('.local') ||
      host.endsWith('.lan') ||
      host.endsWith('.home') ||
      host.endsWith('.home.lab') ||
      host.endsWith('.internal')
    ) {
      return true;
    }
    if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
    if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
    const m172 = host.match(/^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
    if (m172) {
      const second = Number(m172[1]);
      if (second >= 16 && second <= 31) return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function extractDirectProviderId(harness?: string | null): string | null {
  if (!harness) return null;
  if (harness.startsWith('direct:')) {
    const id = harness.slice('direct:'.length).trim();
    return id || null;
  }
  return null;
}

export function isExecutionTargetLocal(input: {
  harness: string;
  providerId?: string | null;
  providers: ConfiguredProviderInfo[];
}): boolean {
  const providerId = input.providerId ?? extractDirectProviderId(input.harness);
  if (!providerId) return false;
  const provider = input.providers.find((p) => p.id === providerId);
  if (!provider) return false;
  return isLocalProviderBaseUrl(provider.baseUrl);
}

/**
 * Canonical effective execution model resolver shared across:
 * - #12 Router Presets & Per-Agent Execution Models
 * - #14 Preloading Local Models
 * - #20 Test Pipelines
 */
export function resolveEffectiveExecutionModel(input: {
  preset?: Pick<RouterPresetConfig, 'policy' | 'agentModelOverrides'> | null;
  targetAgent?: TargetAgentInfo | null;
  providers: ConfiguredProviderInfo[];
  fallbackHarness?: string;
  fallbackModel?: string;
}): ModelResolutionResult {
  const { preset, targetAgent, providers, fallbackHarness = 'antigravity', fallbackModel = '' } = input;
  if (!targetAgent || !targetAgent.id) {
    return {
      ok: false,
      error: {
        code: 'UNKNOWN_AGENT',
        message: 'Target agent profile could not be found.',
        agentId: targetAgent?.id ?? '',
      },
    };
  }

  const override = preset?.agentModelOverrides?.[targetAgent.id];
  let harness: string;
  let model: string;
  let providerId: string | null = null;
  let source: 'preset_override' | 'agent_default';

  if (override && override.model.trim()) {
    source = 'preset_override';
    model = override.model.trim();
    providerId = override.providerId ? override.providerId.trim() : extractDirectProviderId(override.harness);
    if (override.harness && override.harness.trim()) {
      harness = override.harness.trim();
    } else if (providerId) {
      harness = `direct:${providerId}`;
    } else {
      harness =
        targetAgent.defaultHarness && targetAgent.defaultHarness !== 'default'
          ? targetAgent.defaultHarness
          : fallbackHarness;
    }
  } else {
    source = 'agent_default';
    harness =
      targetAgent.defaultHarness && targetAgent.defaultHarness !== 'default'
        ? targetAgent.defaultHarness
        : fallbackHarness;
    model =
      targetAgent.defaultModel && targetAgent.defaultModel !== 'default'
        ? targetAgent.defaultModel
        : fallbackModel;
    providerId = extractDirectProviderId(harness);
  }

  const isLocal = isExecutionTargetLocal({ harness, providerId, providers });

  if (preset?.policy === 'local_only' && !isLocal) {
    const label = targetAgent.name ? `${targetAgent.name} (${targetAgent.id})` : targetAgent.id;
    return {
      ok: false,
      error: {
        code: 'LOCAL_ONLY_VIOLATION',
        message: `Local-only preset blocks cloud execution for agent ${label}: resolved model "${model}" via "${harness}" is not backed by a local provider.`,
        agentId: targetAgent.id,
        harness,
        model,
        providerId,
      },
    };
  }

  return {
    ok: true,
    resolved: {
      harness,
      model,
      providerId,
      source,
      isLocal,
    },
  };
}

export interface RouterModelSource {
  id: string;
  engineType: string;
  harness: string;
  model: string;
  directProviderId?: string | null;
}

export interface ResolvedRouterModel {
  engineType: 'harness' | 'direct-openai' | 'jev';
  providerId: string | null;
  provider: ConfiguredProviderInfo | null;
  harness: string;
  model: string;
  isLocal: boolean;
  canPreload: boolean;
  skipReason?: 'harness_internal_model' | 'provider_not_found' | 'warmup_disabled' | 'no_model';
}

/**
 * Canonical effective router model resolver shared across Router Presets (#12),
 * Model Preloading (#14), and Test Pipelines (#20).
 * Always resolves ONLY the routing model (never downstream target agents).
 */
export function resolveEffectiveRouterModel(input: {
  router: RouterModelSource;
  preset?: Pick<RouterPresetConfig, 'routingProviderId' | 'routingHarness' | 'routingModel' | 'policy'> | null;
  providers: ConfiguredProviderInfo[];
}): ResolvedRouterModel {
  const { router, preset, providers } = input;
  const providerId =
    (preset?.routingProviderId !== undefined ? preset.routingProviderId : router.directProviderId) ?? null;
  const harness = (preset?.routingHarness && preset.routingHarness.trim()) || router.harness || 'codex';
  const model = (preset?.routingModel && preset.routingModel.trim()) || router.model || '';

  const provider = providerId ? providers.find((p) => p.id === providerId) ?? null : null;
  let engineType: 'harness' | 'direct-openai' | 'jev' =
    router.engineType === 'jev' || router.engineType === 'direct-openai' ? router.engineType : 'harness';
  if (providerId && provider) {
    engineType = provider.kind === 'jev' ? 'jev' : 'direct-openai';
  }

  const isLocal = provider ? isLocalProviderBaseUrl(provider.baseUrl) : false;

  if (!model) {
    return {
      engineType,
      providerId,
      provider,
      harness,
      model,
      isLocal,
      canPreload: false,
      skipReason: 'no_model',
    };
  }

  if (engineType === 'harness' || !providerId) {
    return {
      engineType,
      providerId: null,
      provider: null,
      harness,
      model,
      isLocal: false,
      canPreload: false,
      skipReason: 'harness_internal_model',
    };
  }

  if (!provider) {
    return {
      engineType,
      providerId,
      provider: null,
      harness,
      model,
      isLocal: false,
      canPreload: false,
      skipReason: 'provider_not_found',
    };
  }

  const warmup = provider.warmupConfig;
  if (!warmup || !warmup.enabled || warmup.driver === 'none') {
    return {
      engineType,
      providerId,
      provider,
      harness,
      model,
      isLocal,
      canPreload: false,
      skipReason: 'warmup_disabled',
    };
  }

  return {
    engineType,
    providerId,
    provider,
    harness,
    model,
    isLocal,
    canPreload: true,
  };
}
