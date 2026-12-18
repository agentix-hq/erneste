import type { ConfiguredProviderInfo, ProviderWarmupConfig, ProviderWarmupDriver } from '@erneste/shared';

export type ModelPreloadStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface ModelPreloadState {
  providerId: string;
  model: string;
  status: ModelPreloadStatus;
  updatedAt: string;
  error?: string;
}

export type ModelPreloadResultStatus = 'already_warm' | 'ready' | 'unsupported' | 'error';

export interface ModelPreloadResult {
  status: ModelPreloadResultStatus;
  providerId: string;
  model: string;
  driver?: ProviderWarmupDriver;
  reason?: string;
  error?: string;
  state: ModelPreloadState;
}

export interface ModelPreloadTarget {
  provider: Pick<ConfiguredProviderInfo, 'id' | 'baseUrl' | 'warmupConfig'>;
  model: string;
  apiKey?: string;
  allowInsecureTls?: boolean;
  timeoutMs?: number;
  fetcher?: typeof fetch;
}

export interface ModelPreloadManagerOptions {
  fetcher?: typeof fetch;
  defaultTimeoutMs?: number;
}

type FetchInitWithTls = RequestInit & { tls?: { rejectUnauthorized: boolean } };

/**
 * Resolve a provider-relative endpoint path strictly against the configured
 * provider's base URL origin. Rejects external URLs, protocol-relative URLs,
 * protocol changes, and host/port mismatches.
 */
export function resolveSafeProviderUrl(baseUrl: string, path: string): string {
  const rawBase = baseUrl.trim();
  if (!rawBase) {
    throw new Error('Provider base URL is required');
  }

  let parsedBase: URL;
  try {
    parsedBase = new URL(rawBase);
  } catch {
    throw new Error(`Invalid provider base URL: "${baseUrl}"`);
  }

  if (parsedBase.protocol !== 'http:' && parsedBase.protocol !== 'https:') {
    throw new Error(`Unsupported provider protocol: "${parsedBase.protocol}"`);
  }

  const trimmedPath = path.trim();
  if (!trimmedPath) {
    throw new Error('Provider endpoint path is required');
  }

  if (trimmedPath.startsWith('//') || /^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(trimmedPath)) {
    throw new Error(`Endpoint path must be relative to the provider host: "${path}"`);
  }

  if (trimmedPath.includes('\\')) {
    throw new Error(`Endpoint path contains invalid backslash character: "${path}"`);
  }

  const normalizedPath = trimmedPath.startsWith('/') ? trimmedPath : `/${trimmedPath}`;
  const resolved = new URL(normalizedPath, parsedBase.origin);

  if (
    resolved.origin !== parsedBase.origin ||
    resolved.protocol !== parsedBase.protocol ||
    resolved.host !== parsedBase.host
  ) {
    throw new Error(
      `Endpoint path "${path}" escapes configured provider origin "${parsedBase.origin}"`,
    );
  }

  return resolved.toString();
}

function buildFetchInit(
  opts: Pick<ModelPreloadTarget, 'apiKey' | 'allowInsecureTls' | 'timeoutMs'>,
  defaultTimeoutMs: number,
  extra: RequestInit = {},
): FetchInitWithTls {
  const headers = new Headers(extra.headers);
  if (opts.apiKey) {
    headers.set('Authorization', `Bearer ${opts.apiKey}`);
  }
  headers.set('Accept', 'application/json');

  return {
    ...extra,
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(opts.timeoutMs ?? defaultTimeoutMs),
    ...(opts.allowInsecureTls ? { tls: { rejectUnauthorized: false } } : {}),
  };
}

function makeKey(providerId: string, model: string): string {
  return `${providerId}:${model}`;
}

async function checkLmStudioAlreadyWarm(
  target: ModelPreloadTarget,
  fetcher: typeof fetch,
  defaultTimeoutMs: number,
): Promise<boolean> {
  const candidatePaths = ['/api/v1/models', '/v1/models'];
  const model = target.model.trim();

  for (const path of candidatePaths) {
    try {
      const url = resolveSafeProviderUrl(target.provider.baseUrl, path);
      const res = await fetcher(url, buildFetchInit(target, defaultTimeoutMs, { method: 'GET' }));
      if (!res.ok) continue;

      const payload = (await res.json()) as
        | { data?: unknown[]; models?: unknown[] }
        | unknown[];
      const items = Array.isArray(payload)
        ? payload
        : Array.isArray(payload?.data)
          ? payload.data
          : Array.isArray(payload?.models)
            ? payload.models
            : [];

      for (const raw of items) {
        if (!raw || typeof raw !== 'object') continue;
        const entry = raw as Record<string, unknown>;
        const idMatch =
          entry.id === model ||
          entry.key === model ||
          entry.model === model ||
          entry.name === model;
        if (!idMatch) continue;

        if (
          entry.state === 'loaded' ||
          entry.loaded === true ||
          (Array.isArray(entry.loaded_instances) && entry.loaded_instances.length > 0)
        ) {
          return true;
        }
      }
      return false;
    } catch {
      // Try next candidate path; if both fail, proceed to load attempt.
    }
  }

  return false;
}

async function checkOllamaAlreadyWarm(
  target: ModelPreloadTarget,
  fetcher: typeof fetch,
  defaultTimeoutMs: number,
): Promise<boolean> {
  const model = target.model.trim();
  try {
    const url = resolveSafeProviderUrl(target.provider.baseUrl, '/api/ps');
    const res = await fetcher(url, buildFetchInit(target, defaultTimeoutMs, { method: 'GET' }));
    if (!res.ok) return false;

    const payload = (await res.json()) as {
      models?: Array<{ name?: string; model?: string }>;
    };
    const models = Array.isArray(payload?.models) ? payload.models : [];
    const prefix = `${model}:`;
    return models.some((item) => {
      const name = typeof item?.name === 'string' ? item.name : '';
      const itemModel = typeof item?.model === 'string' ? item.model : '';
      return (
        name === model ||
        itemModel === model ||
        name.startsWith(prefix) ||
        itemModel.startsWith(prefix)
      );
    });
  } catch {
    return false;
  }
}

export class ModelPreloadManager {
  private readonly states = new Map<string, ModelPreloadState>();
  private readonly defaultFetcher: typeof fetch;
  private readonly defaultTimeoutMs: number;

  constructor(opts: ModelPreloadManagerOptions = {}) {
    this.defaultFetcher = opts.fetcher ?? fetch;
    this.defaultTimeoutMs = opts.defaultTimeoutMs ?? 120_000;
  }

  getState(providerId: string, model: string): ModelPreloadState {
    const existing = this.states.get(makeKey(providerId, model));
    if (existing) return { ...existing };
    return {
      providerId,
      model,
      status: 'idle',
      updatedAt: new Date(0).toISOString(),
    };
  }

  listStates(): ModelPreloadState[] {
    return Array.from(this.states.values(), (state) => ({ ...state }));
  }

  clear(providerId?: string, model?: string): void {
    if (providerId && model) {
      this.states.delete(makeKey(providerId, model));
      return;
    }
    this.states.clear();
  }

  private setState(
    providerId: string,
    model: string,
    status: ModelPreloadStatus,
    error?: string,
  ): ModelPreloadState {
    const next: ModelPreloadState = {
      providerId,
      model,
      status,
      updatedAt: new Date().toISOString(),
      ...(error ? { error } : {}),
    };
    this.states.set(makeKey(providerId, model), next);
    return { ...next };
  }

  async preload(target: ModelPreloadTarget): Promise<ModelPreloadResult> {
    const providerId = target.provider.id;
    const model = target.model.trim();
    const warmup: ProviderWarmupConfig | null | undefined = target.provider.warmupConfig;

    if (!model) {
      return {
        status: 'unsupported',
        providerId,
        model,
        driver: warmup?.driver ?? 'none',
        reason: 'No model specified for preload.',
        state: this.getState(providerId, model),
      };
    }

    if (!warmup || !warmup.enabled || warmup.driver === 'none') {
      return {
        status: 'unsupported',
        providerId,
        model,
        driver: warmup?.driver ?? 'none',
        reason: 'Provider warm-up is disabled or uses no native load driver.',
        state: this.getState(providerId, model),
      };
    }

    const fetcher = target.fetcher ?? this.defaultFetcher;
    const driver = warmup.driver;

    try {
      if (driver === 'lmstudio') {
        const alreadyWarm = await checkLmStudioAlreadyWarm(target, fetcher, this.defaultTimeoutMs);
        if (alreadyWarm) {
          const state = this.setState(providerId, model, 'ready');
          return {
            status: 'already_warm',
            providerId,
            model,
            driver,
            state,
          };
        }

        const loadUrl = resolveSafeProviderUrl(target.provider.baseUrl, '/api/v1/models/load');
        this.setState(providerId, model, 'loading');

        const res = await fetcher(
          loadUrl,
          buildFetchInit(target, this.defaultTimeoutMs, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ model }),
          }),
        );

        if (!res.ok) {
          const error = `LM Studio model load failed with HTTP ${res.status}`;
          const state = this.setState(providerId, model, 'error', error);
          return { status: 'error', providerId, model, driver, error, state };
        }

        const state = this.setState(providerId, model, 'ready');
        return { status: 'ready', providerId, model, driver, state };
      }

      if (driver === 'ollama') {
        const alreadyWarm = await checkOllamaAlreadyWarm(target, fetcher, this.defaultTimeoutMs);
        if (alreadyWarm) {
          const state = this.setState(providerId, model, 'ready');
          return {
            status: 'already_warm',
            providerId,
            model,
            driver,
            state,
          };
        }

        const loadUrl = resolveSafeProviderUrl(target.provider.baseUrl, '/api/generate');
        this.setState(providerId, model, 'loading');

        const res = await fetcher(
          loadUrl,
          buildFetchInit(target, this.defaultTimeoutMs, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ model }),
          }),
        );

        if (!res.ok) {
          const error = `Ollama model load failed with HTTP ${res.status}`;
          const state = this.setState(providerId, model, 'error', error);
          return { status: 'error', providerId, model, driver, error, state };
        }

        const state = this.setState(providerId, model, 'ready');
        return { status: 'ready', providerId, model, driver, state };
      }

      if (driver === 'custom_load_endpoint') {
        if (!warmup.loadEndpointPath?.trim()) {
          const error = 'Custom load endpoint path is required.';
          const state = this.setState(providerId, model, 'error', error);
          return { status: 'error', providerId, model, driver, error, state };
        }

        const loadUrl = resolveSafeProviderUrl(target.provider.baseUrl, warmup.loadEndpointPath);
        this.setState(providerId, model, 'loading');

        const res = await fetcher(
          loadUrl,
          buildFetchInit(target, this.defaultTimeoutMs, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ model }),
          }),
        );

        if (!res.ok) {
          const error = `Custom model load endpoint failed with HTTP ${res.status}`;
          const state = this.setState(providerId, model, 'error', error);
          return { status: 'error', providerId, model, driver, error, state };
        }

        const state = this.setState(providerId, model, 'ready');
        return { status: 'ready', providerId, model, driver, state };
      }

      return {
        status: 'unsupported',
        providerId,
        model,
        driver,
        reason: `Unsupported warmup driver: ${String(driver)}`,
        state: this.getState(providerId, model),
      };
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      const state = this.setState(providerId, model, 'error', error);
      return { status: 'error', providerId, model, driver, error, state };
    }
  }

  async unload(
    target: ModelPreloadTarget & { unloadEndpointPath?: string },
  ): Promise<ModelPreloadResult> {
    const providerId = target.provider.id;
    const model = target.model.trim();
    const warmup = target.provider.warmupConfig;
    const driver = warmup?.driver ?? 'none';

    if (!model) {
      const state = this.setState(providerId, model, 'error', 'Model ID is required');
      return { status: 'error', providerId, model, driver, error: state.error, state };
    }

    if (driver === 'none') {
      return {
        status: 'unsupported',
        providerId,
        model,
        driver,
        reason: 'Provider does not configure a model warmup/unload driver',
        state: this.getState(providerId, model),
      };
    }

    const fetcher = target.fetcher ?? this.defaultFetcher;
    try {
      if (driver === 'ollama') {
        const unloadUrl = resolveSafeProviderUrl(target.provider.baseUrl, '/api/generate');
        const res = await fetcher(
          unloadUrl,
          buildFetchInit(target, this.defaultTimeoutMs, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ model, keep_alive: 0 }),
          }),
        );
        if (!res.ok) {
          const error = `Ollama unload failed with HTTP ${res.status}`;
          const state = this.setState(providerId, model, 'error', error);
          return { status: 'error', providerId, model, driver, error, state };
        }
        const state = this.setState(providerId, model, 'idle');
        return { status: 'ready', providerId, model, driver, state };
      }

      if (driver === 'lmstudio') {
        const unloadUrl = resolveSafeProviderUrl(target.provider.baseUrl, '/api/v1/models/unload');
        const res = await fetcher(
          unloadUrl,
          buildFetchInit(target, this.defaultTimeoutMs, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ model }),
          }),
        );
        if (!res.ok) {
          const error = `LM Studio unload failed with HTTP ${res.status}`;
          const state = this.setState(providerId, model, 'error', error);
          return { status: 'error', providerId, model, driver, error, state };
        }
        const state = this.setState(providerId, model, 'idle');
        return { status: 'ready', providerId, model, driver, state };
      }

      if (driver === 'custom_load_endpoint') {
        const customUnloadPath =
          target.unloadEndpointPath ??
          (warmup as ProviderWarmupConfig & { unloadEndpointPath?: string })?.unloadEndpointPath;
        if (!customUnloadPath) {
          return {
            status: 'unsupported',
            providerId,
            model,
            driver,
            reason: 'Custom unload endpoint path is not configured',
            state: this.getState(providerId, model),
          };
        }
        const unloadUrl = resolveSafeProviderUrl(target.provider.baseUrl, customUnloadPath);
        const res = await fetcher(
          unloadUrl,
          buildFetchInit(target, this.defaultTimeoutMs, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ model }),
          }),
        );
        if (!res.ok) {
          const error = `Custom unload endpoint failed with HTTP ${res.status}`;
          const state = this.setState(providerId, model, 'error', error);
          return { status: 'error', providerId, model, driver, error, state };
        }
        const state = this.setState(providerId, model, 'idle');
        return { status: 'ready', providerId, model, driver, state };
      }

      return {
        status: 'unsupported',
        providerId,
        model,
        driver,
        reason: `Unsupported warmup driver: ${String(driver)}`,
        state: this.getState(providerId, model),
      };
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      const state = this.setState(providerId, model, 'error', error);
      return { status: 'error', providerId, model, driver, error, state };
    }
  }
}

export function createModelPreloadManager(
  opts: ModelPreloadManagerOptions = {},
): ModelPreloadManager {
  return new ModelPreloadManager(opts);
}

export const modelPreloadManager = createModelPreloadManager();
