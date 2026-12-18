import { useState } from 'react';
import { ArrowRight, Play, Sparkles, Volume2 } from 'lucide-react';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Switch } from '../../../components/ui/switch';
import { Textarea } from '../../../components/ui/textarea';

const selectClass =
  'h-9 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--text)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]';
import {
  DEFAULT_CLEANUP_PROMPT,
  INITIAL_PIPELINES,
  MOCK_DIRECT_PROVIDERS,
  MOCK_HARNESSES,
  MOCK_OUTPUTS,
  SAMPLE_CLEANUP_INPUT,
  simulateCleanup,
} from './fixtures';

export function VoicePipelinesVariantB() {
  const [tab, setTab] = useState<'pipelines' | 'outputs'>('pipelines');
  const [pipeline, setPipeline] = useState(INITIAL_PIPELINES[0]!);
  const [sample, setSample] = useState(SAMPLE_CLEANUP_INPUT);
  const [preview, setPreview] = useState<string | null>(null);

  const selectedOutput = MOCK_OUTPUTS.find((o) => o.id === pipeline.outputProviderId);
  const engineLabel =
    pipeline.cleanup.engineType === 'harness'
      ? `ACP · ${MOCK_HARNESSES.find((h) => h.id === pipeline.cleanup.harness)?.name ?? 'Harness'} (no tools)`
      : `Direct API · ${MOCK_DIRECT_PROVIDERS.find((d) => d.id === pipeline.cleanup.providerId)?.modelId ?? 'Model'}`;

  return (
    <div className="space-y-4 rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
      <div className="flex items-center justify-between border-b border-[var(--border)] pb-2">
        <div className="flex gap-1">
          <button
            type="button"
            onClick={() => setTab('outputs')}
            className={`rounded-md px-2.5 py-1 text-xs font-medium ${
              tab === 'outputs' ? 'bg-[var(--bg)] text-[var(--text)]' : 'text-[var(--muted)]'
            }`}
          >
            Voice Output
          </button>
          <button
            type="button"
            onClick={() => setTab('pipelines')}
            className={`rounded-md px-2.5 py-1 text-xs font-medium ${
              tab === 'pipelines' ? 'bg-[var(--bg)] text-[var(--text)]' : 'text-[var(--muted)]'
            }`}
          >
            Voice Pipelines
          </button>
        </div>
        <Badge className="text-[10px]">
          {pipeline.active ? 'Pipeline active' : 'Raw output active'}
        </Badge>
      </div>

      {tab === 'outputs' ? (
        <div className="space-y-2 text-xs text-[var(--muted)]">
          {MOCK_OUTPUTS.map((o) => (
            <div
              key={o.id}
              className="flex items-center justify-between rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 py-2"
            >
              <span className="font-medium text-[var(--text)]">{o.name}</span>
              <span className="text-[11px]">{o.provider}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1 rounded bg-[var(--card)] px-2 py-1 font-medium text-[var(--text)]">
                <Sparkles size={12} className="text-[var(--accent)]" />
                1. {pipeline.cleanup.enabled ? engineLabel : 'Cleanup bypassed'}
              </span>
              <ArrowRight size={13} className="text-[var(--muted)]" />
              <span className="inline-flex items-center gap-1 rounded bg-[var(--card)] px-2 py-1 font-medium text-[var(--text)]">
                <Volume2 size={12} />
                2. {selectedOutput?.name ?? 'TTS Output'}
              </span>
            </div>
            <Switch
              checked={pipeline.active}
              onCheckedChange={(active) => setPipeline((prev) => ({ ...prev, active }))}
            />
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <select
              className={selectClass}
              value={pipeline.cleanup.engineType}
              onChange={(e) =>
                setPipeline((prev) => ({
                  ...prev,
                  cleanup: {
                    ...prev.cleanup,
                    engineType: e.target.value as 'direct-openai' | 'harness',
                  },
                }))
              }
            >
              <option value="direct-openai">Stage 1: Direct API</option>
              <option value="harness">Stage 1: ACP Harness (No tools)</option>
            </select>
            <select
              className={selectClass}
              value={pipeline.outputProviderId}
              onChange={(e) => setPipeline((prev) => ({ ...prev, outputProviderId: e.target.value }))}
            >
              {MOCK_OUTPUTS.map((o) => (
                <option key={o.id} value={o.id}>
                  Stage 2: {o.name}
                </option>
              ))}
            </select>
          </div>

          <Textarea
            rows={2}
            value={pipeline.cleanup.systemPrompt || DEFAULT_CLEANUP_PROMPT}
            onChange={(e) =>
              setPipeline((prev) => ({
                ...prev,
                cleanup: { ...prev.cleanup, systemPrompt: e.target.value },
              }))
            }
          />

          <div className="flex items-start gap-2">
            <Textarea rows={2} value={sample} onChange={(e) => setSample(e.target.value)} />
            <Button type="button" size="sm" onClick={() => setPreview(simulateCleanup(sample))}>
              <Play size={12} className="mr-1" />
              Test
            </Button>
          </div>

          {preview && (
            <div className="rounded-md border border-[var(--border)] bg-[var(--bg)] p-2.5 text-xs text-[var(--text)]">
              {preview}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
