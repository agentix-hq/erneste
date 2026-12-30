import { useState } from 'react';
import { ChevronDown, ChevronRight, MoreHorizontal, Play, Plus } from 'lucide-react';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Switch } from '../../../components/ui/switch';
import { Popover, PopoverContent, PopoverPortal, PopoverTrigger } from '../../../components/ui/popover';

const MOCK_PIPELINES = [
  {
    id: 'pl-1',
    name: 'Home Assistant',
    isDefault: true,
    enabled: true,
    wakeWord: 'Hey Jarvis',
    stt: 'Whisper Local',
    staticStage: 'Home Assistant',
    target: 'Productivity Agent',
    tts: 'Kokoro (af_heart)',
  },
  {
    id: 'pl-2',
    name: 'Quick Research',
    isDefault: false,
    enabled: true,
    wakeWord: 'Manual trigger',
    stt: 'Whisper Local',
    staticStage: 'Bypassed',
    target: 'Research Router',
    tts: 'Browser Default',
  },
];

const STEPS = [
  { key: 'wake', label: 'Wake word', value: 'Hey Jarvis', detail: 'Threshold 0.50 · 1 model bound' },
  { key: 'stt', label: 'STT', value: 'Whisper Local', detail: 'Uses active Wyoming/OpenAI input provider' },
  { key: 'static', label: 'Static pipelines', value: 'Home Assistant', detail: 'Deterministic handler; falls through on no match' },
  { key: 'target', label: 'Target', value: 'Productivity Agent', detail: 'Permission scope: Read-only + Ask' },
  { key: 'tts', label: 'Voice output', value: 'Kokoro (af_heart)', detail: 'Streams spoken reply to satellite or browser' },
] as const;

function BeforeCurrent() {
  return (
    <div className="overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg)] shadow-lg">
      <div className="grid grid-cols-1 lg:grid-cols-[200px_minmax(0,1fr)]">
        <aside className="border-b border-[var(--border)] bg-[var(--side)]/55 p-3 lg:border-b-0 lg:border-r">
          <div className="mb-2 flex items-center justify-between px-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]">
              Pipelines (2)
            </span>
            <Plus size={14} className="text-[var(--muted)]" />
          </div>
          <div className="space-y-1.5">
            {MOCK_PIPELINES.map((pl, idx) => (
              <div
                key={pl.id}
                className="rounded-lg p-2 text-xs"
                style={{
                  background: idx === 0 ? '#1d2130' : 'transparent',
                  border: `1px solid ${idx === 0 ? 'rgba(124,156,255,0.45)' : 'transparent'}`,
                }}
              >
                <div className="flex items-center justify-between">
                  <span className="font-medium text-[var(--text)]">{pl.name}</span>
                  {pl.isDefault && <Badge className="px-1 py-0 text-[9px]">Default</Badge>}
                </div>
                <div className="mt-1 text-[10px] text-[var(--muted)]">{pl.wakeWord} → {pl.target}</div>
              </div>
            ))}
          </div>
        </aside>
        <div className="flex flex-col">
          <div className="relative border-b border-[var(--border)] bg-[#0c0e14] px-4 py-6">
            <div className="mb-3 flex items-center justify-between text-[10px] text-[var(--muted)]">
              <span>PIPELINE GRAPH</span>
              <span className="rounded border border-[var(--border)] px-2 py-0.5 font-mono">− 100% +</span>
            </div>
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {STEPS.map((s, i) => (
                <div key={s.key} className="flex items-center gap-2">
                  <div className="min-w-[96px] rounded-lg border border-[var(--border)] bg-[var(--card)] px-2.5 py-2 text-[11px]">
                    <div className="text-[9px] uppercase text-[var(--muted)]">{s.label}</div>
                    <div className="truncate font-medium text-[var(--text)]">{s.value}</div>
                  </div>
                  {i < STEPS.length - 1 && <span className="text-emerald-400">→</span>}
                </div>
              ))}
            </div>
          </div>
          <div className="p-4 text-xs text-[var(--muted)]">
            <div className="mb-2 flex items-center justify-between">
              <strong className="text-[var(--text)]">Static pipelines · Home Assistant</strong>
              <div className="flex items-center gap-2">
                <Button type="button" size="sm" variant="secondary" className="h-7 text-[11px]">
                  <Play size={11} /> Test
                </Button>
                <Switch checked />
              </div>
            </div>
            <p>Node inspector form renders below the graph canvas.</p>
          </div>
        </div>
      </div>
    </div>
  );
}

function VariantAFlatStepper() {
  const [expandedId, setExpandedId] = useState<string | null>('pl-1');
  const [activeStep, setActiveStep] = useState<string>('static');
  const [testOpen, setTestOpen] = useState(false);

  return (
    <section className="space-y-2">
      <div className="tools-section-heading">
        <h3>Pipelines</h3>
        <button type="button" aria-label="Add pipeline" title="Add pipeline">
          <Plus size={18} />
        </button>
      </div>

      <div className="divide-y divide-[var(--border)]">
        {MOCK_PIPELINES.map((pl) => {
          const open = expandedId === pl.id;
          return (
            <div key={pl.id} className="py-2.5">
              <div className="group flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <Switch checked={pl.enabled} aria-label={`Enable ${pl.name}`} />
                  <button
                    type="button"
                    onClick={() => setExpandedId(open ? null : pl.id)}
                    className="min-w-0 cursor-pointer text-left"
                    style={{ background: 'transparent', border: 'none' }}
                  >
                    <div className="flex items-center gap-2 text-sm">
                      <span className="truncate font-medium text-[var(--text)]">{pl.name}</span>
                      {pl.isDefault && (
                        <span className="text-[11px] text-emerald-400">Default</span>
                      )}
                    </div>
                    <div className="truncate text-xs text-[var(--muted)]">
                      {pl.wakeWord} → {pl.staticStage} → {pl.target}
                    </div>
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setExpandedId(pl.id);
                      setTestOpen((v) => !v);
                    }}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs text-[var(--muted)] hover:bg-white/5 hover:text-[var(--text)]"
                    style={{ background: 'transparent', border: 'none' }}
                  >
                    <Play size={12} /> Test
                  </button>
                  <Popover>
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        aria-label={`Actions for ${pl.name}`}
                        className="flex size-7 cursor-pointer items-center justify-center rounded-md text-[var(--muted)] opacity-0 transition-opacity group-hover:opacity-100 data-[state=open]:opacity-100 hover:bg-white/5 hover:text-[var(--text)]"
                        style={{ background: 'transparent', border: 'none' }}
                      >
                        <MoreHorizontal size={15} />
                      </button>
                    </PopoverTrigger>
                    <PopoverPortal>
                      <PopoverContent align="end" className="session-action-menu z-[200]">
                        {!pl.isDefault && <button type="button">Set default</button>}
                        <button type="button" className="session-action-delete">Delete</button>
                      </PopoverContent>
                    </PopoverPortal>
                  </Popover>
                </div>
              </div>

              {open && (
                <div className="mt-3 space-y-3 pl-11">
                  {testOpen && (
                    <div className="flex items-center gap-2">
                      <Input
                        defaultValue="Turn on the living room lights"
                        className="h-8 flex-1 text-xs"
                      />
                      <Button type="button" size="sm" className="h-8 gap-1.5 text-xs">
                        <Play size={11} /> Run
                      </Button>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-1 border-b border-[var(--border)] pb-2">
                    {STEPS.map((step) => {
                      const active = activeStep === step.key;
                      return (
                        <button
                          key={step.key}
                          type="button"
                          onClick={() => setActiveStep(step.key)}
                          className="cursor-pointer rounded-md px-2.5 py-1 text-xs transition-colors"
                          style={{
                            background: active ? 'var(--card)' : 'transparent',
                            color: active ? 'var(--text)' : 'var(--muted)',
                            border: `1px solid ${active ? 'var(--border)' : 'transparent'}`,
                          }}
                        >
                          {step.label}
                        </button>
                      );
                    })}
                  </div>

                  {STEPS.filter((s) => s.key === activeStep).map((step) => (
                    <div key={step.key} className="space-y-1 text-xs">
                      <div className="font-medium text-[var(--text)]">{step.value}</div>
                      <div className="text-[var(--muted)]">{step.detail}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function VariantBCompactAccordion() {
  const [selectedId, setSelectedId] = useState('pl-1');
  const [openStep, setOpenStep] = useState<string>('static');

  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-[180px_minmax(0,1fr)]">
      <div className="space-y-1">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-xs font-medium text-[var(--muted)]">Pipelines</span>
          <button type="button" aria-label="Add pipeline" className="text-[var(--muted)] hover:text-[var(--text)]">
            <Plus size={15} />
          </button>
        </div>
        {MOCK_PIPELINES.map((pl) => (
          <button
            key={pl.id}
            type="button"
            onClick={() => setSelectedId(pl.id)}
            className="flex w-full cursor-pointer items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs transition-colors"
            style={{
              background: selectedId === pl.id ? 'var(--card)' : 'transparent',
              color: selectedId === pl.id ? 'var(--text)' : 'var(--muted)',
              border: 'none',
            }}
          >
            <span className="truncate font-medium">{pl.name}</span>
            {pl.isDefault && <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />}
          </button>
        ))}
      </div>

      <div className="space-y-3">
        <div className="flex items-center justify-between border-b border-[var(--border)] pb-2">
          <div className="text-sm font-medium text-[var(--text)]">
            {MOCK_PIPELINES.find((p) => p.id === selectedId)?.name}
          </div>
          <div className="flex items-center gap-2">
            <button type="button" className="inline-flex items-center gap-1 text-xs text-[var(--muted)] hover:text-[var(--text)]">
              <Play size={12} /> Test
            </button>
            <Switch checked />
          </div>
        </div>

        <div className="divide-y divide-[var(--border)]">
          {STEPS.map((step, idx) => {
            const open = openStep === step.key;
            return (
              <div key={step.key} className="py-2">
                <button
                  type="button"
                  onClick={() => setOpenStep(open ? '' : step.key)}
                  className="flex w-full cursor-pointer items-center justify-between text-left text-xs"
                  style={{ background: 'transparent', border: 'none' }}
                >
                  <span className="flex items-center gap-2">
                    {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                    <span className="text-[var(--muted)]">{idx + 1}. {step.label}</span>
                  </span>
                  <span className="font-medium text-[var(--text)]">{step.value}</span>
                </button>
                {open && (
                  <div className="mt-2 pl-6 text-xs text-[var(--muted)]">{step.detail}</div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export default function DispatchPipelinesUnslopProposalPage() {
  const [view, setView] = useState<'before' | 'a' | 'b'>('a');

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-[var(--text)]">
          Dispatch → Pipelines Unslop
        </h1>
        <p className="mt-1 text-xs text-[var(--muted)]">
          Replace the heavy 2-column card and zoomable node graph with a flat, native Settings layout matching Dispatch → Routers.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {([
          ['before', 'Before (Current)'],
          ['a', 'Variant A — Flat List + Linear Stepper (Recommended)'],
          ['b', 'Variant B — Borderless Split + Vertical Stages'],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setView(key)}
            className="cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium transition-colors"
            style={{
              background: view === key ? 'var(--card)' : 'transparent',
              color: view === key ? 'var(--text)' : 'var(--muted)',
              border: `1px solid ${view === key ? 'var(--accent)' : 'var(--border)'}`,
            }}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="max-w-3xl rounded-xl border border-[var(--border)] bg-[var(--bg)] p-6">
        {view === 'before' && <BeforeCurrent />}
        {view === 'a' && <VariantAFlatStepper />}
        {view === 'b' && <VariantBCompactAccordion />}
      </div>
    </div>
  );
}
