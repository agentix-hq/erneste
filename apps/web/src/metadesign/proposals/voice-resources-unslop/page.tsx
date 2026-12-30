import { useState } from 'react';
import { Check, ChevronDown, ChevronRight, MoreHorizontal, Plus, Trash2, Upload, Wifi, WifiOff } from 'lucide-react';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Popover, PopoverContent, PopoverPortal, PopoverTrigger } from '../../../components/ui/popover';

const MOCK_WAKE_WORDS = [
  { id: 'ww-1', name: 'Hey Jarvis', slug: 'hey_jarvis', size: '1.3 MB', sha: 'a91f4c2e', threshold: 0.5, isDefault: true, downloaded: true },
  { id: 'ww-2', name: 'Alexa', slug: 'alexa', size: '1.2 MB', sha: '8b2e710d', threshold: 0.5, isDefault: true, downloaded: true },
  { id: 'ww-3', name: 'Hey Erneste', slug: 'hey_erneste', size: '1.4 MB', sha: '4c109a3b', threshold: 0.55, isDefault: false, downloaded: true },
];

const MOCK_BASE_MODELS = [
  { kind: 'melspectrogram', file: 'melspectrogram.onnx', size: '1.1 MB', sha: 'c209f1a1', ready: true },
  { kind: 'embedding_model', file: 'embedding_model.onnx', size: '1.3 MB', sha: 'f74b2109', ready: true },
];

const MOCK_SATELLITES = [
  { id: 'sat-1', name: 'Living Room', status: 'paired', online: true, pipelines: 'All enabled' },
  { id: 'sat-2', name: 'Kitchen Display', status: 'paired', online: false, pipelines: '2 pipelines' },
];

function BeforeCurrent() {
  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <div className="tools-section-heading">
          <h3>Wake words</h3>
        </div>
        <div className="space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
            <div>
              <h3 className="text-sm font-semibold text-[var(--text)]">Wake words</h3>
              <p className="text-[11px] text-[var(--muted)]">
                openWakeWord .onnx models used by satellites.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button type="button" size="sm" className="h-7 gap-1.5 text-[11px]">
                <Upload size={12} /> Upload .onnx
              </Button>
            </div>
          </div>
          <div className="divide-y divide-[var(--border)]">
            {MOCK_WAKE_WORDS.map((ww) => (
              <div key={ww.id} className="flex items-center justify-between py-2.5 text-xs">
                <div>
                  <div className="flex items-center gap-1.5 font-medium text-[var(--text)]">
                    <span>{ww.name}</span>
                    {ww.isDefault && <Badge className="px-1.5 py-0 text-[9px]">Default</Badge>}
                    {ww.isDefault && (
                      <Badge className="border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0 text-[9px] text-emerald-400">
                        Cached
                      </Badge>
                    )}
                  </div>
                  <div className="font-mono text-[10px] text-[var(--muted)]">
                    {ww.slug}.onnx · {ww.size} · sha256 {ww.sha}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-mono text-[10px] text-[var(--muted)]">
                    default ≥ {ww.threshold.toFixed(2)}
                  </span>
                  <button type="button" className="p-1 text-[var(--muted)]">
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ))}
          </div>
          <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-3 text-[11px]">
            <div className="mb-1.5 flex items-center gap-1.5 font-medium text-[var(--text)]">
              <Check size={12} className="text-emerald-400" /> Shared base models
            </div>
            {MOCK_BASE_MODELS.map((bm) => (
              <div key={bm.kind} className="flex items-center justify-between py-1 text-[10px] text-[var(--muted)]">
                <span className="font-mono">{bm.file}</span>
                <span className="flex items-center gap-2">
                  <span>{bm.size} · {bm.sha}</span>
                  <button type="button" className="rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-0.5 text-[10px] text-[var(--text)]">
                    Upload
                  </button>
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="space-y-2">
        <div className="tools-section-heading">
          <h3>Satellites</h3>
        </div>
        <div className="space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
            <div>
              <h3 className="text-sm font-semibold text-[var(--text)]">Voice satellites</h3>
              <p className="text-[11px] text-[var(--muted)]">
                Paired room satellites connected to Erneste voice pipelines.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Input placeholder="Satellite name" className="h-7 w-36 text-xs" readOnly />
              <Button type="button" size="sm" className="h-7 gap-1.5 text-[11px]">
                <Plus size={12} /> Pair satellite
              </Button>
            </div>
          </div>
          <div className="divide-y divide-[var(--border)]">
            {MOCK_SATELLITES.map((sat) => (
              <div key={sat.id} className="flex items-center justify-between py-3 text-xs">
                <div className="flex items-center gap-2.5">
                  {sat.online ? <Wifi size={14} className="text-emerald-400" /> : <WifiOff size={14} className="text-[var(--muted)]" />}
                  <div>
                    <div className="font-medium text-[var(--text)]">{sat.name}</div>
                    <div className="text-[10px] text-[var(--muted)]">{sat.status} · {sat.pipelines}</div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge className={sat.online ? 'border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0 text-[9px] text-emerald-400' : 'px-1.5 py-0 text-[9px] text-[var(--muted)]'}>
                    {sat.online ? 'Online' : sat.status}
                  </Badge>
                  <button type="button" className="rounded border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 text-[10px] text-[var(--muted)]">
                    Revoke
                  </button>
                  <button type="button" className="p-1 text-[var(--muted)]">
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}

function VariantAFlatSettings() {
  const [baseOpen, setBaseOpen] = useState(false);
  const [pairingOpen, setPairingOpen] = useState(false);

  return (
    <div className="space-y-6">
      <section className="space-y-1">
        <div className="tools-section-heading">
          <h3>Wake words</h3>
          <button
            type="button"
            aria-label="Upload wake word (.onnx)"
            title="Upload .onnx wake word"
          >
            <Plus size={18} />
          </button>
        </div>

        <div className="divide-y divide-[var(--border)]">
          {MOCK_WAKE_WORDS.map((ww) => (
            <div key={ww.id} className="group flex items-center justify-between gap-3 py-2.5 text-sm">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="truncate font-medium text-[var(--text)]">{ww.name}</span>
                  {!ww.isDefault && (
                    <span className="text-[11px] text-[var(--muted)]">Custom</span>
                  )}
                </div>
                <div className="truncate font-mono text-[11px] text-[var(--muted)]">
                  {ww.slug}.onnx · {ww.size} · ≥ {ww.threshold.toFixed(2)}
                </div>
              </div>
              <Popover>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    aria-label={`Actions for ${ww.name}`}
                    className="flex size-7 items-center justify-center rounded-md text-[var(--muted)] opacity-0 transition-opacity group-hover:opacity-100 data-[state=open]:opacity-100 hover:bg-white/5 hover:text-[var(--text)]"
                  >
                    <MoreHorizontal size={15} />
                  </button>
                </PopoverTrigger>
                <PopoverPortal>
                  <PopoverContent align="end" className="session-action-menu z-[200]">
                    <button type="button" className="session-action-delete">Delete</button>
                  </PopoverContent>
                </PopoverPortal>
              </Popover>
            </div>
          ))}
        </div>

        <div className="pt-1">
          <button
            type="button"
            onClick={() => setBaseOpen((v) => !v)}
            className="flex items-center gap-1.5 text-xs text-[var(--muted)] hover:text-[var(--text)]"
          >
            {baseOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            <span>Base models ({MOCK_BASE_MODELS.length}/{MOCK_BASE_MODELS.length} ready)</span>
          </button>
          {baseOpen && (
            <div className="mt-1.5 divide-y divide-[var(--border)] pl-5">
              {MOCK_BASE_MODELS.map((bm) => (
                <div key={bm.kind} className="flex items-center justify-between py-1.5 text-xs text-[var(--muted)]">
                  <span className="font-mono">{bm.file}</span>
                  <div className="flex items-center gap-3">
                    <span>{bm.size}</span>
                    <button type="button" className="text-[var(--text)] underline-offset-2 hover:underline">
                      Replace
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="space-y-1">
        <div className="tools-section-heading">
          <h3>Satellites</h3>
          <button
            type="button"
            aria-label="Pair satellite"
            title="Pair satellite"
            onClick={() => setPairingOpen((v) => !v)}
          >
            <Plus size={18} />
          </button>
        </div>

        {pairingOpen && (
          <div className="flex items-center gap-2 py-2">
            <Input placeholder="Room or device name" className="h-8 flex-1 text-xs" />
            <Button type="button" size="sm" className="h-8 text-xs">Pair</Button>
          </div>
        )}

        <div className="divide-y divide-[var(--border)]">
          {MOCK_SATELLITES.map((sat) => (
            <div key={sat.id} className="group flex items-center justify-between gap-3 py-2.5 text-sm">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    className={`inline-block h-1.5 w-1.5 rounded-full ${
                      sat.online ? 'bg-emerald-400' : 'bg-[var(--muted)]/50'
                    }`}
                  />
                  <span className="truncate font-medium text-[var(--text)]">{sat.name}</span>
                </div>
                <div className="truncate text-[11px] text-[var(--muted)]">
                  {sat.online ? 'Online' : 'Offline'} · {sat.pipelines}
                </div>
              </div>
              <Popover>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    aria-label={`Actions for ${sat.name}`}
                    className="flex size-7 items-center justify-center rounded-md text-[var(--muted)] opacity-0 transition-opacity group-hover:opacity-100 data-[state=open]:opacity-100 hover:bg-white/5 hover:text-[var(--text)]"
                  >
                    <MoreHorizontal size={15} />
                  </button>
                </PopoverTrigger>
                <PopoverPortal>
                  <PopoverContent align="end" className="session-action-menu z-[200]">
                    <button type="button">Revoke</button>
                    <button type="button" className="session-action-delete">Delete</button>
                  </PopoverContent>
                </PopoverPortal>
              </Popover>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function VariantBCompactTable() {
  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <div className="tools-section-heading">
          <h3>Wake words</h3>
          <button type="button" aria-label="Upload wake word"><Plus size={18} /></button>
        </div>
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[var(--border)] text-[10px] uppercase tracking-wider text-[var(--muted)]">
            <tr>
              <th className="py-1.5 font-medium">Model</th>
              <th className="py-1.5 font-medium">Threshold</th>
              <th className="py-1.5 font-medium">Size</th>
              <th className="py-1.5 text-right font-medium" />
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {MOCK_WAKE_WORDS.map((ww) => (
              <tr key={ww.id} className="group">
                <td className="py-2 font-medium text-[var(--text)]">{ww.name}</td>
                <td className="py-2 font-mono text-[var(--muted)]">≥ {ww.threshold.toFixed(2)}</td>
                <td className="py-2 font-mono text-[var(--muted)]">{ww.size}</td>
                <td className="py-2 text-right">
                  <button type="button" className="text-[var(--muted)] opacity-0 group-hover:opacity-100 hover:text-red-400">
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="space-y-2">
        <div className="tools-section-heading">
          <h3>Satellites</h3>
          <button type="button" aria-label="Pair satellite"><Plus size={18} /></button>
        </div>
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[var(--border)] text-[10px] uppercase tracking-wider text-[var(--muted)]">
            <tr>
              <th className="py-1.5 font-medium">Name</th>
              <th className="py-1.5 font-medium">Status</th>
              <th className="py-1.5 font-medium">Scope</th>
              <th className="py-1.5 text-right font-medium" />
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {MOCK_SATELLITES.map((sat) => (
              <tr key={sat.id} className="group">
                <td className="py-2 font-medium text-[var(--text)]">{sat.name}</td>
                <td className="py-2 text-[var(--muted)]">
                  <span className={sat.online ? 'text-emerald-400' : ''}>{sat.online ? 'Online' : 'Offline'}</span>
                </td>
                <td className="py-2 text-[var(--muted)]">{sat.pipelines}</td>
                <td className="py-2 text-right">
                  <button type="button" className="mr-3 text-[var(--muted)] opacity-0 group-hover:opacity-100 hover:text-[var(--text)]">
                    Revoke
                  </button>
                  <button type="button" className="text-[var(--muted)] opacity-0 group-hover:opacity-100 hover:text-red-400">
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

export default function VoiceResourcesUnslopProposalPage() {
  const [view, setView] = useState<'before' | 'a' | 'b'>('a');

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-[var(--text)]">
          Voice Resources Unslop (Wake Words &amp; Satellites)
        </h1>
        <p className="mt-1 text-xs text-[var(--muted)]">
          Eliminate duplicate headers, stacked pills, nested cards, and inconsistent controls so Wake words and Satellites match Settings → Sessions → Voice.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {([
          ['before', 'Before (Current)'],
          ['a', 'Variant A — Flat Settings Rows (Recommended)'],
          ['b', 'Variant B — Compact Tables'],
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

      <div className="max-w-2xl rounded-xl border border-[var(--border)] bg-[var(--bg)] p-6">
        {view === 'before' && <BeforeCurrent />}
        {view === 'a' && <VariantAFlatSettings />}
        {view === 'b' && <VariantBCompactTable />}
      </div>
    </div>
  );
}
