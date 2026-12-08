import { useState } from 'react';
import {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogContent,
  DialogTitle,
  DialogClose,
} from './ui/dialog';
import { Button } from './ui/button';
import { Input } from './ui/input';

interface DiscoveredAgent {
  id: string;
  name: string;
  description: string;
  instructions: string;
  baseModel: string;
}

interface DiscoveredMcp {
  id: string;
  name: string;
  url: string;
  description: string;
}

export function OpenWebUiImportModal({
  open,
  onClose,
  onImported,
}: {
  open: boolean;
  onClose: () => void;
  onImported: () => Promise<void> | void;
}) {
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [step, setStep] = useState<'connect' | 'select' | 'done'>('connect');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [agents, setAgents] = useState<DiscoveredAgent[]>([]);
  const [mcpServers, setMcpServers] = useState<DiscoveredMcp[]>([]);
  const [selectedAgents, setSelectedAgents] = useState<Set<string>>(new Set());
  const [selectedMcps, setSelectedMcps] = useState<Set<string>>(new Set());
  const [replaceDefaults, setReplaceDefaults] = useState(false);
  const [summary, setSummary] = useState<{ importedAgents: number; importedMcps: number } | null>(null);

  function reset() {
    setStep('connect');
    setError('');
    setWarnings([]);
    setAgents([]);
    setMcpServers([]);
    setSelectedAgents(new Set());
    setSelectedMcps(new Set());
    setSummary(null);
  }

  async function discover() {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/import/open-webui/discover', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseUrl: baseUrl.trim(), apiKey: apiKey.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const foundAgents: DiscoveredAgent[] = data.agents ?? [];
      const foundMcps: DiscoveredMcp[] = data.mcpServers ?? [];
      setAgents(foundAgents);
      setMcpServers(foundMcps);
      setSelectedAgents(new Set(foundAgents.map((a) => a.id)));
      setSelectedMcps(new Set(foundMcps.map((m) => m.id)));
      setWarnings(data.warnings ?? []);
      setStep('select');
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  }

  async function applyImport() {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/import/open-webui/apply', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          agents: agents
            .filter((a) => selectedAgents.has(a.id))
            .map((a) => ({
              name: a.name,
              description: a.description,
              instructions: a.instructions,
              defaultModel: a.baseModel,
            })),
          mcpServers: mcpServers
            .filter((m) => selectedMcps.has(m.id))
            .map((m) => ({ name: m.name, url: m.url })),
          replaceDefaults,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setSummary(data);
      setStep('done');
      await onImported();
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  }

  function toggleSet(setter: React.Dispatch<React.SetStateAction<Set<string>>>, id: string) {
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) { reset(); onClose(); } }}>
      <DialogPortal>
        <DialogOverlay className="modalbg" />
        <DialogContent className="modal max-w-xl space-y-5 p-6" aria-describedby={undefined}>
          <div className="flex items-center justify-between">
            <div>
              <DialogTitle className="text-lg font-semibold">Import from Open WebUI</DialogTitle>
              <p className="text-xs text-[var(--muted-foreground)]">
                Connect to your Open WebUI API to choose which agents and MCP servers to import.
              </p>
            </div>
            <DialogClose className="text-xs text-[var(--muted-foreground)] hover:text-[var(--text)]">
              Close
            </DialogClose>
          </div>

          {step === 'connect' && (
            <div className="space-y-3">
              <div className="space-y-1">
                <label htmlFor="owui-url" className="block text-xs font-medium">
                  Open WebUI Base URL
                </label>
                <Input
                  id="owui-url"
                  placeholder="https://chat.home.lab or http://localhost:3000"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="owui-token" className="block text-xs font-medium">
                  API Token (Bearer)
                </label>
                <Input
                  id="owui-token"
                  type="password"
                  placeholder="sk-..."
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                />
              </div>
              {error && <p className="text-xs text-red-400">{error}</p>}
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="secondary" type="button" onClick={() => { reset(); onClose(); }}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  disabled={busy || !baseUrl.trim() || !apiKey.trim()}
                  onClick={() => void discover()}
                >
                  {busy ? 'Connecting...' : 'Connect & Discover'}
                </Button>
              </div>
            </div>
          )}

          {step === 'select' && (
            <div className="space-y-4">
              {warnings.length > 0 && (
                <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-300">
                  {warnings.map((w, i) => <div key={i}>{w}</div>)}
                </div>
              )}

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-medium">
                  <span>Agents ({selectedAgents.size}/{agents.length})</span>
                  <div className="flex gap-2">
                    <button type="button" className="underline" onClick={() => setSelectedAgents(new Set(agents.map((a) => a.id)))}>All</button>
                    <button type="button" className="underline" onClick={() => setSelectedAgents(new Set())}>None</button>
                  </div>
                </div>
                <div className="max-h-40 space-y-1 overflow-y-auto rounded-md border border-[var(--border)] bg-[var(--card)] p-2">
                  {agents.length === 0 ? (
                    <p className="text-xs text-[var(--muted-foreground)]">No agents discovered.</p>
                  ) : (
                    agents.map((a) => (
                      <label key={a.id} className="flex items-start gap-2 rounded px-1.5 py-1 text-xs hover:bg-white/5">
                        <input
                          type="checkbox"
                          checked={selectedAgents.has(a.id)}
                          onChange={() => toggleSet(setSelectedAgents, a.id)}
                        />
                        <div className="min-w-0">
                          <div className="truncate font-medium">{a.name}</div>
                          {a.description && <div className="truncate text-[var(--muted-foreground)]">{a.description}</div>}
                        </div>
                      </label>
                    ))
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-medium">
                  <span>MCP Servers ({selectedMcps.size}/{mcpServers.length})</span>
                  <div className="flex gap-2">
                    <button type="button" className="underline" onClick={() => setSelectedMcps(new Set(mcpServers.map((m) => m.id)))}>All</button>
                    <button type="button" className="underline" onClick={() => setSelectedMcps(new Set())}>None</button>
                  </div>
                </div>
                <div className="max-h-36 space-y-1 overflow-y-auto rounded-md border border-[var(--border)] bg-[var(--card)] p-2">
                  {mcpServers.length === 0 ? (
                    <p className="text-xs text-[var(--muted-foreground)]">No MCP servers discovered.</p>
                  ) : (
                    mcpServers.map((m) => (
                      <label key={m.id} className="flex items-start gap-2 rounded px-1.5 py-1 text-xs hover:bg-white/5">
                        <input
                          type="checkbox"
                          checked={selectedMcps.has(m.id)}
                          onChange={() => toggleSet(setSelectedMcps, m.id)}
                        />
                        <div className="min-w-0">
                          <div className="truncate font-medium">{m.name}</div>
                          <div className="truncate font-mono text-[11px] text-[var(--muted-foreground)]">{m.url}</div>
                        </div>
                      </label>
                    ))
                  )}
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={replaceDefaults}
                  onChange={(e) => setReplaceDefaults(e.target.checked)}
                />
                <span>Replace default seeded agents</span>
              </label>

              {error && <p className="text-xs text-red-400">{error}</p>}

              <div className="flex justify-between pt-2">
                <Button variant="secondary" type="button" onClick={() => setStep('connect')} disabled={busy}>
                  Back
                </Button>
                <Button
                  type="button"
                  disabled={busy || (selectedAgents.size === 0 && selectedMcps.size === 0)}
                  onClick={() => void applyImport()}
                >
                  {busy ? 'Importing...' : `Import (${selectedAgents.size} agents, ${selectedMcps.size} MCPs)`}
                </Button>
              </div>
            </div>
          )}

          {step === 'done' && summary && (
            <div className="space-y-4">
              <p className="text-sm">
                Imported <strong>{summary.importedAgents}</strong> agent(s) and{' '}
                <strong>{summary.importedMcps}</strong> MCP server(s) from Open WebUI.
              </p>
              <div className="flex justify-end">
                <Button type="button" onClick={() => { reset(); onClose(); }}>
                  Done
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}
