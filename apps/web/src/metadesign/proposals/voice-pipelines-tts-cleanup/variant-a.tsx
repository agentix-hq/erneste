import { useState } from 'react';
import { Pencil, Play, Plus, RotateCcw, Sparkles, Trash2 } from 'lucide-react';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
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
  type MockVoicePipeline,
} from './fixtures';

export function VoicePipelinesVariantA() {
  const [pipelines, setPipelines] = useState<MockVoicePipeline[]>(INITIAL_PIPELINES);
  const [editingId, setEditingId] = useState<string | null>(INITIAL_PIPELINES[0]!.id);
  const [sampleText, setSampleText] = useState(SAMPLE_CLEANUP_INPUT);
  const [testResult, setTestResult] = useState<{ text: string; latencyMs: number } | null>(null);

  const editing = pipelines.find((p) => p.id === editingId) ?? null;

  function updateEditing(patch: Partial<MockVoicePipeline>) {
    if (!editing) return;
    setPipelines((prev) => prev.map((p) => (p.id === editing.id ? { ...p, ...patch } : p)));
  }

  function updateCleanup(patch: Partial<MockVoicePipeline['cleanup']>) {
    if (!editing) return;
    updateEditing({ cleanup: { ...editing.cleanup, ...patch } });
  }

  function addPipeline() {
    const id = `pipe-${Date.now()}`;
    const next: MockVoicePipeline = {
      id,
      name: 'New TTS Pipeline',
      active: false,
      outputProviderId: MOCK_OUTPUTS[0]!.id,
      cleanup: {
        enabled: true,
        engineType: 'direct-openai',
        providerId: MOCK_DIRECT_PROVIDERS[0]!.id,
        model: MOCK_DIRECT_PROVIDERS[0]!.modelId,
        systemPrompt: DEFAULT_CLEANUP_PROMPT,
        timeoutMs: 8000,
      },
    };
    setPipelines((prev) => [...prev, next]);
    setEditingId(id);
    setTestResult(null);
  }

  function engineSummary(p: MockVoicePipeline) {
    if (!p.cleanup.enabled) return 'Cleanup off';
    if (p.cleanup.engineType === 'harness') {
      const h = MOCK_HARNESSES.find((item) => item.id === p.cleanup.harness);
      return `ACP · ${h?.name ?? 'Harness'} (no tools)`;
    }
    const d = MOCK_DIRECT_PROVIDERS.find((item) => item.id === p.cleanup.providerId);
    return `Direct API · ${d?.name ?? 'Provider'} (${p.cleanup.model || d?.modelId || 'default'})`;
  }

  return (
    <div className="space-y-5 rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text)]">Voice pipelines</h3>
            <p className="text-xs text-[var(--muted)]">
              Chain a text-cleanup pass before sending text to your TTS output provider.
            </p>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={addPipeline}>
            <Plus size={14} className="mr-1" />
            Add pipeline
          </Button>
        </div>

        <div className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)] bg-[var(--bg)]">
          {pipelines.map((p) => {
            const out = MOCK_OUTPUTS.find((o) => o.id === p.outputProviderId);
            return (
              <div key={p.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                <div className="flex min-w-0 items-center gap-3">
                  <Switch
                    checked={p.active}
                    aria-label={`Activate ${p.name}`}
                    onCheckedChange={(checked) =>
                      setPipelines((prev) =>
                        prev.map((item) => ({ ...item, active: item.id === p.id ? checked : false })),
                      )
                    }
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-xs font-medium text-[var(--text)]">{p.name}</span>
                      <Badge className="px-1.5 py-0 text-[10px]">
                        {engineSummary(p)}
                      </Badge>
                    </div>
                    <p className="truncate text-[11px] text-[var(--muted)]">
                      Output → {out?.name ?? p.outputProviderId}
                      {p.voice ? ` (${p.voice})` : ''}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    type="button"
                    variant={editingId === p.id ? 'secondary' : 'ghost'}
                    size="sm"
                    onClick={() => {
                      setEditingId(editingId === p.id ? null : p.id);
                      setTestResult(null);
                    }}
                  >
                    <Pencil size={13} />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setPipelines((prev) => prev.filter((item) => item.id !== p.id));
                      if (editingId === p.id) setEditingId(null);
                    }}
                  >
                    <Trash2 size={13} />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {editing && (
        <section className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3.5">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
              <Sparkles size={13} className="text-[var(--accent)]" />
              Configure: {editing.name}
            </span>
            <label className="flex items-center gap-2 text-xs text-[var(--text)]">
              <span>Enable cleanup pass</span>
              <Switch
                checked={editing.cleanup.enabled}
                onCheckedChange={(enabled) => updateCleanup({ enabled })}
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs">
              <span className="text-[var(--muted)]">Pipeline name</span>
              <Input value={editing.name} onChange={(e) => updateEditing({ name: e.target.value })} />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-[var(--muted)]">Target Voice Output</span>
              <select
                className={selectClass}
                value={editing.outputProviderId}
                onChange={(e) => updateEditing({ outputProviderId: e.target.value })}
              >
                {MOCK_OUTPUTS.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {editing.cleanup.enabled && (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="space-y-1 text-xs">
                  <span className="text-[var(--muted)]">Cleanup engine</span>
                  <select
                    className={selectClass}
                    value={editing.cleanup.engineType}
                    onChange={(e) =>
                      updateCleanup({
                        engineType: e.target.value as 'direct-openai' | 'harness',
                      })
                    }
                  >
                    <option value="direct-openai">Direct API</option>
                    <option value="harness">Harness / ACP (No tools)</option>
                  </select>
                </label>

                {editing.cleanup.engineType === 'direct-openai' ? (
                  <label className="space-y-1 text-xs">
                    <span className="text-[var(--muted)]">Direct API provider</span>
                    <select
                      className={selectClass}
                      value={editing.cleanup.providerId ?? ''}
                      onChange={(e) => {
                        const found = MOCK_DIRECT_PROVIDERS.find((d) => d.id === e.target.value);
                        updateCleanup({ providerId: e.target.value, model: found?.modelId });
                      }}
                    >
                      {MOCK_DIRECT_PROVIDERS.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <label className="space-y-1 text-xs">
                    <span className="text-[var(--muted)]">ACP Harness (No tools)</span>
                    <select
                      className={selectClass}
                      value={editing.cleanup.harness ?? ''}
                      onChange={(e) => {
                        const found = MOCK_HARNESSES.find((h) => h.id === e.target.value);
                        updateCleanup({ harness: e.target.value, model: found?.model });
                      }}
                    >
                      {MOCK_HARNESSES.map((h) => (
                        <option key={h.id} value={h.id}>
                          {h.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <label className="space-y-1 text-xs">
                  <span className="text-[var(--muted)]">Model &amp; timeout (ms)</span>
                  <div className="flex gap-1.5">
                    <Input
                      value={editing.cleanup.model ?? ''}
                      placeholder="Model ID"
                      onChange={(e) => updateCleanup({ model: e.target.value })}
                    />
                    <Input
                      className="w-20"
                      type="number"
                      value={editing.cleanup.timeoutMs}
                      onChange={(e) => updateCleanup({ timeoutMs: Number(e.target.value) || 8000 })}
                    />
                  </div>
                </label>
              </div>

              <div className="space-y-1 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[var(--muted)]">Cleanup system prompt (fail-open on timeout/error)</span>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 text-[11px] text-[var(--accent)] hover:underline"
                    onClick={() => updateCleanup({ systemPrompt: DEFAULT_CLEANUP_PROMPT })}
                  >
                    <RotateCcw size={11} />
                    Reset default
                  </button>
                </div>
                <Textarea
                  rows={3}
                  value={editing.cleanup.systemPrompt}
                  onChange={(e) => updateCleanup({ systemPrompt: e.target.value })}
                />
              </div>

              <div className="space-y-2 rounded-md border border-dashed border-[var(--border)] p-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-[var(--muted)]">Test cleanup pass</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      setTestResult({
                        text: simulateCleanup(sampleText),
                        latencyMs: editing.cleanup.engineType === 'direct-openai' ? 185 : 640,
                      })
                    }
                  >
                    <Play size={12} className="mr-1" />
                    Run test
                  </Button>
                </div>
                <Textarea
                  rows={2}
                  value={sampleText}
                  onChange={(e) => setSampleText(e.target.value)}
                />
                {testResult && (
                  <div className="rounded bg-[var(--card)] p-2 text-xs">
                    <div className="mb-1 flex items-center justify-between text-[10px] text-[var(--muted)]">
                      <span>Spoken output preview</span>
                      <span>{testResult.latencyMs} ms</span>
                    </div>
                    <p className="text-[var(--text)]">{testResult.text}</p>
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}
