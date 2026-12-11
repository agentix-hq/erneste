import { describe, expect, test } from 'bun:test';
import {
  resolveEffectiveExecutionModel,
  resolveEffectiveRouterModel,
  type ConfiguredProviderInfo,
  type RouterModelSource,
  type TargetAgentInfo,
} from './model-resolver';

const localLmStudio: ConfiguredProviderInfo = {
  id: 'prov-lmstudio',
  kind: 'openai',
  name: 'Local LM Studio',
  baseUrl: 'http://localhost:1234/v1',
  enabled: true,
  warmupConfig: { enabled: true, driver: 'lmstudio' },
};

const localOllamaLan: ConfiguredProviderInfo = {
  id: 'prov-ollama-lan',
  kind: 'openai',
  name: 'LAN Ollama',
  baseUrl: 'http://192.168.1.50:11434/v1',
  enabled: true,
  warmupConfig: { enabled: true, driver: 'ollama' },
};

const localOllamaMdns: ConfiguredProviderInfo = {
  id: 'prov-ollama-mdns',
  kind: 'openai',
  name: 'mDNS Ollama',
  baseUrl: 'http://ollama.local:11434/v1',
  enabled: true,
  warmupConfig: { enabled: false, driver: 'ollama' },
};

const cloudProvider: ConfiguredProviderInfo = {
  id: 'prov-openai',
  kind: 'openai',
  name: 'OpenAI Cloud',
  baseUrl: 'https://api.openai.com/v1',
  enabled: true,
  warmupConfig: { enabled: false, driver: 'none' },
};

const providers: ConfiguredProviderInfo[] = [
  localLmStudio,
  localOllamaLan,
  localOllamaMdns,
  cloudProvider,
];

const targetAgent: TargetAgentInfo = {
  id: 'agent-coder',
  name: 'Coder',
  defaultHarness: 'codex',
  defaultModel: 'gpt-5-codex',
};

describe('resolveEffectiveExecutionModel', () => {
  test('preset per-agent override wins over agent default', () => {
    const res = resolveEffectiveExecutionModel({
      preset: {
        policy: 'any',
        agentModelOverrides: {
          'agent-coder': {
            providerId: 'prov-openai',
            model: 'gpt-4.1',
          },
        },
      },
      targetAgent,
      providers,
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.resolved).toEqual({
        harness: 'direct:prov-openai',
        model: 'gpt-4.1',
        providerId: 'prov-openai',
        source: 'preset_override',
        isLocal: false,
      });
    }
  });

  test('missing override falls back to agent default', () => {
    const res = resolveEffectiveExecutionModel({
      preset: {
        policy: 'any',
        agentModelOverrides: {},
      },
      targetAgent,
      providers,
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.resolved).toEqual({
        harness: 'codex',
        model: 'gpt-5-codex',
        providerId: null,
        source: 'agent_default',
        isLocal: false,
      });
    }
  });

  test('local_only rejects cloud override with LOCAL_ONLY_VIOLATION', () => {
    const res = resolveEffectiveExecutionModel({
      preset: {
        policy: 'local_only',
        agentModelOverrides: {
          'agent-coder': {
            providerId: 'prov-openai',
            model: 'gpt-4.1',
          },
        },
      },
      targetAgent,
      providers,
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe('LOCAL_ONLY_VIOLATION');
      expect(res.error.agentId).toBe('agent-coder');
      expect(res.error.providerId).toBe('prov-openai');
    }
  });

  test('local_only rejects cloud agent default with LOCAL_ONLY_VIOLATION', () => {
    const res = resolveEffectiveExecutionModel({
      preset: {
        policy: 'local_only',
        agentModelOverrides: {},
      },
      targetAgent,
      providers,
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe('LOCAL_ONLY_VIOLATION');
      expect(res.error.agentId).toBe('agent-coder');
      expect(res.error.harness).toBe('codex');
    }
  });

  test('local_only allows local provider overrides (localhost, LAN IP, .local)', () => {
    for (const providerId of ['prov-lmstudio', 'prov-ollama-lan', 'prov-ollama-mdns']) {
      const res = resolveEffectiveExecutionModel({
        preset: {
          policy: 'local_only',
          agentModelOverrides: {
            'agent-coder': {
              providerId,
              model: 'qwen2.5-coder:32b',
            },
          },
        },
        targetAgent,
        providers,
      });

      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.resolved.isLocal).toBe(true);
        expect(res.resolved.providerId).toBe(providerId);
        expect(res.resolved.harness).toBe(`direct:${providerId}`);
        expect(res.resolved.source).toBe('preset_override');
      }
    }
  });

  test('missing/unknown target agent returns UNKNOWN_AGENT', () => {
    const resNull = resolveEffectiveExecutionModel({
      preset: { policy: 'any', agentModelOverrides: {} },
      targetAgent: null,
      providers,
    });
    expect(resNull.ok).toBe(false);
    if (!resNull.ok) {
      expect(resNull.error.code).toBe('UNKNOWN_AGENT');
    }

    const resEmpty = resolveEffectiveExecutionModel({
      preset: { policy: 'any', agentModelOverrides: {} },
      targetAgent: { id: '', defaultHarness: 'codex', defaultModel: 'gpt-5' },
      providers,
    });
    expect(resEmpty.ok).toBe(false);
    if (!resEmpty.ok) {
      expect(resEmpty.error.code).toBe('UNKNOWN_AGENT');
    }
  });
});

describe('resolveEffectiveRouterModel', () => {
  const baseRouter: RouterModelSource = {
    id: 'router-1',
    engineType: 'direct-openai',
    harness: 'codex',
    model: 'default-router-model',
    directProviderId: 'prov-openai',
  };

  test('resolves preset routing model and provider over router defaults', () => {
    const res = resolveEffectiveRouterModel({
      router: baseRouter,
      preset: {
        routingProviderId: 'prov-lmstudio',
        routingModel: 'qwen3-8b',
        policy: 'local_only',
      },
      providers,
    });

    expect(res.providerId).toBe('prov-lmstudio');
    expect(res.model).toBe('qwen3-8b');
    expect(res.engineType).toBe('direct-openai');
    expect(res.isLocal).toBe(true);
    expect(res.canPreload).toBe(true);
  });

  test('returns canPreload: false with harness_internal_model for harness-based routers', () => {
    const res = resolveEffectiveRouterModel({
      router: {
        id: 'router-harness',
        engineType: 'harness',
        harness: 'claude-code',
        model: 'claude-sonnet-4-5',
        directProviderId: null,
      },
      providers,
    });

    expect(res.canPreload).toBe(false);
    expect(res.skipReason).toBe('harness_internal_model');
    expect(res.engineType).toBe('harness');
  });

  test('returns canPreload: false with warmup_disabled when provider warmup is disabled', () => {
    const res = resolveEffectiveRouterModel({
      router: {
        id: 'router-no-warmup',
        engineType: 'direct-openai',
        harness: 'codex',
        model: 'llama3.2',
        directProviderId: 'prov-ollama-mdns',
      },
      providers,
    });

    expect(res.canPreload).toBe(false);
    expect(res.skipReason).toBe('warmup_disabled');
    expect(res.isLocal).toBe(true);
  });

  test('returns canPreload: true when provider has warmup enabled (lmstudio or ollama)', () => {
    const resLmStudio = resolveEffectiveRouterModel({
      router: {
        id: 'router-lms',
        engineType: 'direct-openai',
        harness: 'codex',
        model: 'qwen3-8b',
        directProviderId: 'prov-lmstudio',
      },
      providers,
    });
    expect(resLmStudio.canPreload).toBe(true);
    expect(resLmStudio.skipReason).toBeUndefined();

    const resOllama = resolveEffectiveRouterModel({
      router: {
        id: 'router-ollama',
        engineType: 'direct-openai',
        harness: 'codex',
        model: 'qwen3-8b',
        directProviderId: 'prov-ollama-lan',
      },
      providers,
    });
    expect(resOllama.canPreload).toBe(true);
    expect(resOllama.skipReason).toBeUndefined();
  });
});
