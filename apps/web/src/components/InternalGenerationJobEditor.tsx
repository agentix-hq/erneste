import { RotateCcw } from 'lucide-react';
import type { InternalGenerationConfig } from '../lib/api';
import { Input } from './ui/input';
import { Switch } from './ui/switch';
import { Textarea } from './ui/textarea';

export interface InternalGenerationDirectProviderOption {
  id: string;
  name: string;
  enabled: boolean;
  modelId?: string | null;
  models?: string[];
}

export interface InternalGenerationHarnessOption {
  id: string;
  label: string;
  models?: string[];
}

export function InternalGenerationJobEditor({
  title,
  description,
  toggleLabel = 'Enabled',
  hideToggle = false,
  value,
  defaultPrompt,
  directProviders,
  harnesses,
  onChange,
}: {
  title?: string;
  description?: string;
  toggleLabel?: string;
  hideToggle?: boolean;
  value: InternalGenerationConfig;
  defaultPrompt: string;
  directProviders: InternalGenerationDirectProviderOption[];
  harnesses: InternalGenerationHarnessOption[];
  onChange: (next: InternalGenerationConfig) => void;
}) {
  const enabledDirectProviders = directProviders.filter((dp) => dp.enabled);
  const selectedDirect = enabledDirectProviders.find((dp) => dp.id === value.providerId);
  const selectedHarness = harnesses.find((h) => h.id === value.harness);
  const modelSuggestions =
    value.engineType === 'direct-openai'
      ? Array.from(
          new Set([
            ...(selectedDirect?.modelId ? [selectedDirect.modelId] : []),
            ...(selectedDirect?.models ?? []),
          ]),
        )
      : selectedHarness?.models ?? [];

  const update = (patch: Partial<InternalGenerationConfig>) => {
    onChange({ ...value, ...patch });
  };

  return (
    <div className="space-y-3">
      {(title || !hideToggle) && (
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            {title && <div className="text-sm font-medium">{title}</div>}
            {description && (
              <p className="text-xs text-[var(--muted)]">{description}</p>
            )}
          </div>
          {!hideToggle && (
            <label className="flex shrink-0 items-center gap-2 text-xs">
              <span>{toggleLabel}</span>
              <Switch
                aria-label={title ? `Enable ${title}` : toggleLabel}
                checked={value.enabled}
                onCheckedChange={(enabled) => update({ enabled })}
              />
            </label>
          )}
        </div>
      )}

      {(hideToggle || value.enabled) && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="block space-y-1 text-xs">
              <span className="text-[var(--muted)]">Engine</span>
              <select
                value={value.engineType}
                onChange={(e) => {
                  const engineType = e.target.value as 'direct-openai' | 'harness';
                  if (engineType === 'direct-openai') {
                    const first = enabledDirectProviders[0];
                    update({
                      engineType,
                      providerId: value.providerId || first?.id || '',
                      model: value.model || first?.modelId || first?.models?.[0] || '',
                    });
                  } else {
                    const first = harnesses[0];
                    update({
                      engineType,
                      harness: value.harness || first?.id || '',
                      model: value.model || first?.models?.[0] || '',
                    });
                  }
                }}
              >
                <option value="direct-openai">Direct API</option>
                <option value="harness">Harness / ACP (No tools)</option>
              </select>
            </label>

            {value.engineType === 'direct-openai' ? (
              <label className="block space-y-1 text-xs">
                <span className="text-[var(--muted)]">Direct API provider</span>
                <select
                  value={value.providerId ?? ''}
                  onChange={(e) => {
                    const found = enabledDirectProviders.find((d) => d.id === e.target.value);
                    update({
                      providerId: e.target.value,
                      model: found?.modelId || found?.models?.[0] || value.model,
                    });
                  }}
                >
                  <option value="">Select provider…</option>
                  {enabledDirectProviders.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <label className="block space-y-1 text-xs">
                <span className="text-[var(--muted)]">ACP Harness (No tools)</span>
                <select
                  value={value.harness ?? ''}
                  onChange={(e) => {
                    const found = harnesses.find((h) => h.id === e.target.value);
                    update({
                      harness: e.target.value,
                      model: found?.models?.[0] || value.model,
                    });
                  }}
                >
                  <option value="">Select harness…</option>
                  {harnesses.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_110px]">
            <label className="block space-y-1 text-xs">
              <span className="text-[var(--muted)]">Model</span>
              {modelSuggestions.length > 0 ? (
                <select
                  value={value.model ?? ''}
                  onChange={(e) => update({ model: e.target.value })}
                >
                  <option value="">Provider default</option>
                  {modelSuggestions.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              ) : (
                <Input
                  value={value.model ?? ''}
                  placeholder="Model ID (optional)"
                  onChange={(e) => update({ model: e.target.value })}
                />
              )}
            </label>
            <label className="block space-y-1 text-xs">
              <span className="text-[var(--muted)]">Timeout (ms)</span>
              <Input
                type="number"
                min={1000}
                max={30000}
                step={500}
                value={value.timeoutMs}
                onChange={(e) =>
                  update({
                    timeoutMs: Math.min(30000, Math.max(1000, Number(e.target.value) || 8000)),
                  })
                }
              />
            </label>
          </div>

          <div className="space-y-1 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-[var(--muted)]">System prompt (fail-open on timeout/error)</span>
              <button
                type="button"
                className="inline-flex items-center gap-1 text-[11px] text-[var(--accent)] hover:underline"
                onClick={() => update({ systemPrompt: defaultPrompt })}
              >
                <RotateCcw size={11} />
                Reset default
              </button>
            </div>
            <Textarea
              rows={3}
              value={value.systemPrompt}
              onChange={(e) => update({ systemPrompt: e.target.value })}
            />
          </div>
        </div>
      )}
    </div>
  );
}
