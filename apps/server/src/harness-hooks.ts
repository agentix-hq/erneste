import type { HarnessHook, HarnessHookTrigger } from '@erneste/shared';
import type { ModelPreloadManager, ModelPreloadTarget } from './model-preload';

export interface HarnessHookEvent {
  trigger: HarnessHookTrigger;
  connectionId: string;
  harness: string;
  model?: string;
}

export interface HarnessHookRunResult {
  hookId: string;
  status: 'ok' | 'error';
  durationMs: number;
  error?: string;
  ranAt: string;
}

export function matchesModelPattern(pattern: string | null | undefined, model: string | undefined): boolean {
  const trimmed = pattern?.trim();
  if (!trimmed) return true;
  if (!model) return false;
  const regexMatch = trimmed.match(/^\/(.+)\/([gimsuy]*)$/);
  if (regexMatch) {
    try {
      return new RegExp(regexMatch[1], regexMatch[2] || 'i').test(model);
    } catch {
      return false;
    }
  }
  const escaped = trimmed.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`, 'i').test(model);
}

export function renderHookTemplate(template: string, event: HarnessHookEvent): string {
  return template
    .replaceAll('{{model}}', event.model ?? '')
    .replaceAll('{{harness}}', event.harness)
    .replaceAll('{{connectionId}}', event.connectionId)
    .replaceAll('{{event}}', event.trigger);
}

export class HarnessHookRunner {
  constructor(
    private deps: {
      preloadManager: ModelPreloadManager;
      resolveProvider: (providerId: string) => ModelPreloadTarget['provider'] | null;
      onResult?: (result: HarnessHookRunResult) => void;
      fetcher?: typeof fetch;
    },
  ) {}

  async executeHook(hook: HarnessHook, event: HarnessHookEvent): Promise<HarnessHookRunResult> {
    const start = Date.now();
    const ranAt = new Date().toISOString();
    const timeoutMs = Math.max(500, Math.min(hook.timeoutMs || 10_000, 60_000));
    const fetcher = this.deps.fetcher ?? globalThis.fetch;

    try {
      if (hook.action === 'preload_model' || hook.action === 'unload_model') {
        const providerId = hook.providerId?.trim();
        if (!providerId) throw new Error('Provider ID is required for model preload/unload hook');
        const provider = this.deps.resolveProvider(providerId);
        if (!provider) throw new Error(`Direct API provider "${providerId}" not found`);
        const rawModel = hook.model ? renderHookTemplate(hook.model, event) : (event.model ?? '');
        const model = rawModel.trim();
        if (!model) throw new Error('Model ID is required for model preload/unload hook');
        const res =
          hook.action === 'preload_model'
            ? await this.deps.preloadManager.preload({ provider, model, timeoutMs, fetcher })
            : await this.deps.preloadManager.unload({ provider, model, timeoutMs, fetcher });
        if (res.status === 'error' || res.status === 'unsupported') {
          throw new Error(res.error || res.reason || `Model ${hook.action} failed`);
        }
      } else if (hook.action === 'http_webhook') {
        const rawUrl = hook.webhookUrl?.trim();
        if (!rawUrl) throw new Error('Webhook URL is required');
        const renderedUrl = renderHookTemplate(rawUrl, event);
        const parsed = new URL(renderedUrl);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          throw new Error(`Unsupported webhook protocol: ${parsed.protocol}`);
        }
        const method = hook.webhookMethod || 'POST';
        const headers: Record<string, string> = {};
        for (const [k, v] of Object.entries(hook.webhookHeaders ?? {})) {
          headers[k] = renderHookTemplate(v, event);
        }
        const body =
          method !== 'GET' && hook.webhookBodyTemplate
            ? renderHookTemplate(hook.webhookBodyTemplate, event)
            : undefined;
        if (body && !Object.keys(headers).some((k) => k.toLowerCase() === 'content-type')) {
          headers['Content-Type'] = 'application/json';
        }
        const res = await fetcher(parsed.toString(), {
          method,
          headers,
          body,
          redirect: 'error',
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!res.ok) {
          throw new Error(`Webhook returned HTTP ${res.status}`);
        }
      }

      const result: HarnessHookRunResult = {
        hookId: hook.id,
        status: 'ok',
        durationMs: Date.now() - start,
        ranAt,
      };
      this.deps.onResult?.(result);
      return result;
    } catch (err) {
      const result: HarnessHookRunResult = {
        hookId: hook.id,
        status: 'error',
        durationMs: Date.now() - start,
        error: err instanceof Error ? err.message : String(err),
        ranAt,
      };
      this.deps.onResult?.(result);
      return result;
    }
  }

  dispatchNonBlocking(hooks: HarnessHook[], event: HarnessHookEvent): void {
    const matching = hooks.filter(
      (h) =>
        h.enabled &&
        h.connectionId === event.connectionId &&
        h.trigger === event.trigger &&
        (event.trigger !== 'on_model_select' || matchesModelPattern(h.modelPattern, event.model)),
    );
    for (const hook of matching) {
      void this.executeHook(hook, event);
    }
  }
}
