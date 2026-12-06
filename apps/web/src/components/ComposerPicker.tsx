import { useState } from 'react';
import type { Sandbox, Session } from '../lib/api';
import { Popover, PopoverContent, PopoverPortal, PopoverTrigger } from './ui/popover';

const harnesses = [
  { id: 'antigravity', label: 'agy' },
  { id: 'opencode', label: 'OC' },
  { id: 'codex', label: 'Codex' },
  { id: 'fx', label: 'fx' },
];

export function ComposerPicker({ session, sandboxes, onChange }: { session: Session; sandboxes: Sandbox[]; onChange: (changes: Partial<Session>) => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const sandbox = sandboxes.find((s) => s.harness === session.harness);
  const models = (sandbox?.models ?? []).map((model) => typeof model === 'string' ? { id: model, name: model } : model);
  const modelName = models.find((model) => model.id === session.model)?.name || session.model;
  const harnessLabel = harnesses.find((harness) => harness.id === session.harness)?.label || session.harness;
  const running = sandbox?.status === 'running';
  const filteredModels = models.filter((model) => (model.name || model.id).toLowerCase().includes(query.toLowerCase()));

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" className="flex max-w-full items-center gap-2 rounded-full border border-[#393630] bg-[#24221f] px-3 py-1.5 text-xs text-[#e9e4dc]">
          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${running ? 'bg-emerald-400' : 'bg-[#77736c]'}`} />
          <span className="truncate">{harnessLabel} · {modelName} · {session.thinkingLevel}</span>
          <span className="rounded border border-[#45413b] px-1.5 py-0.5 text-[10px] text-[#aaa49b]">Docker</span>
        </button>
      </PopoverTrigger>
      <PopoverPortal>
        <PopoverContent side="top" align="start" sideOffset={8} className="z-50 w-[620px] max-w-[92vw] overflow-hidden rounded-xl border border-[#2e2c28] bg-[#1a1917] p-0 text-[#e9e4dc] shadow-2xl">
          <div className="flex min-h-[280px]">
            <div className="w-24 shrink-0 border-r border-[#2e2c28] p-2">
              <div className="px-2 py-2 text-[10px] font-medium uppercase tracking-wide text-[#8e8980]">Sandboxes</div>
              {harnesses.map((harness) => {
                const active = harness.id === session.harness;
                const isRunning = sandboxes.find((s) => s.harness === harness.id)?.status === 'running';
                return <button type="button" key={harness.id} onClick={() => { onChange({ harness: harness.id }); setQuery(''); }} className={`flex w-full items-center justify-between rounded-md px-2 py-2 text-left text-xs ${active ? 'bg-[#d9622b]/15 text-[#ec956c]' : 'text-[#b5afa6] hover:bg-[#292723]'}`}><span>{harness.label}</span><span className={`h-1.5 w-1.5 rounded-full ${isRunning ? 'bg-emerald-400' : 'bg-[#6b6760]'}`} /></button>;
              })}
            </div>
            <div className="min-w-0 flex-1 border-r border-[#2e2c28] p-3">
              <input aria-label="Search models" className="mb-2 w-full rounded-md border border-[#393630] bg-[#24221f] px-3 py-2 text-xs text-[#e9e4dc] outline-none placeholder:text-[#77736c] focus:border-[#d9622b]" placeholder={`Search models in ${harnessLabel} sandbox...`} value={query} onChange={(event) => setQuery(event.target.value)} />
              <div className="max-h-64 overflow-y-auto">
                {filteredModels.map((model, index) => <button type="button" key={model.id} onClick={() => onChange({ model: model.id })} className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-xs hover:bg-[#292723] ${session.model === model.id ? 'text-[#ed9871]' : 'text-[#d1cbc2]'}`}><span className="min-w-0 flex-1 truncate">{model.name || model.id}</span>{session.model === model.id && <span aria-label="Selected">✓</span>}{index < 5 && <span className="text-[#77736c]">⌘{index + 1}</span>}</button>)}
              </div>
            </div>
            <div className="w-44 shrink-0 p-3">
              <div className="mb-2 text-[10px] font-medium uppercase tracking-wide text-[#8e8980]">Thinking Level</div>
              {['Low', 'Medium', 'High', 'Extra'].map((level) => <button type="button" key={level} onClick={() => onChange({ thinkingLevel: level })} className={`flex w-full justify-between rounded-md px-2 py-1.5 text-left text-xs hover:bg-[#292723] ${session.thinkingLevel === level ? 'text-[#ed9871]' : 'text-[#b5afa6]'}`}><span>{level}</span>{session.thinkingLevel === level && <span>✓</span>}</button>)}
              <div className="mb-2 mt-5 text-[10px] font-medium uppercase tracking-wide text-[#8e8980]">Context Tier</div>
              <div className="flex rounded-md bg-[#24221f] p-0.5">{['compact', 'standard', 'full'].map((tier) => <button type="button" key={tier} onClick={() => onChange({ contextTier: tier })} className={`flex-1 rounded px-1 py-1.5 text-[10px] ${session.contextTier === tier ? 'bg-[#d9622b] text-white' : 'text-[#aaa49b] hover:text-white'}`}>{tier === 'standard' ? 'std' : tier}</button>)}</div>
            </div>
          </div>
          <footer className="flex justify-between gap-2 border-t border-[#2e2c28] px-3 py-2 text-xs text-[#8e8980]"><span>Docker · {harnessLabel} · persistent auth vol · internal net</span><span className={running ? 'whitespace-nowrap text-emerald-400' : 'whitespace-nowrap'}>{running ? '● Running' : '○ Stopped'}</span></footer>
        </PopoverContent>
      </PopoverPortal>
    </Popover>
  );
}
