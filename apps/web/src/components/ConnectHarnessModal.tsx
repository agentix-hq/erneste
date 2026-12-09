import { useState } from 'react';
import { ernesteApi, type Sandbox } from '../lib/api';
import {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogContent,
  DialogTitle,
  DialogClose,
} from './ui/dialog';
import { Button } from './ui/button';

type HarnessId = 'codex' | 'opencode' | 'antigravity' | 'fx' | 'pi' | 'claude';

const HARNESS_META: Record<
  HarnessId,
  { name: string; badge: string; description: string; defaultAuthHint: string }
> = {
  codex: {
    name: 'Codex',
    badge: 'C',
    description: 'OpenAI Codex via @agentclientprotocol/codex-acp in an isolated Docker sandbox.',
    defaultAuthHint: 'Uses local ~/.codex/auth.json automatically if present, or native login.',
  },
  pi: {
    name: 'Pi',
    badge: 'P',
    description: 'Pi coding agent with Pi Durable checkpoints over ACP; MCP Gateway tools only.',
    defaultAuthHint: 'Configure provider API key or OAuth inside erneste-pi (persisted in erneste-auth-pi).',
  },
  claude: {
    name: 'Claude Code',
    badge: 'CL',
    description: 'Claude Code via @anthropic-ai/claude-agent-sdk in a dedicated Docker sandbox; MCP Gateway tools only.',
    defaultAuthHint: 'Sign in with Claude OAuth inside erneste-claude or provide an Anthropic API key.',
  },
  opencode: {
    name: 'OpenCode',
    badge: 'O',
    description: 'OpenCode native ACP harness with multi-provider model support.',
    defaultAuthHint: 'Authenticate inside the sandbox with opencode auth login.',
  },
  antigravity: {
    name: 'Antigravity',
    badge: 'A',
    description: 'Antigravity ACP harness (agy acp) with Gemini models.',
    defaultAuthHint: 'Authenticate inside the sandbox with agy auth login --no-browser.',
  },
  fx: {
    name: 'fx',
    badge: 'F',
    description: 'Custom OpenAI-compatible provider harness via fx CLI.',
    defaultAuthHint: 'Provide an API key (and optional base URL) to configure fx.',
  },
};

export function ConnectHarnessModal({
  open,
  sandboxes,
  onClose,
  onConnected,
}: {
  open: boolean;
  sandboxes: Sandbox[];
  onClose: () => void;
  onConnected: (harness: HarnessId) => Promise<void> | void;
}) {
  const available = (['codex', 'claude', 'pi', 'opencode', 'antigravity', 'fx'] as const).filter(
    (h) => !sandboxes.some((item) => item.harness === h && item.added),
  );
  const [harness, setHarness] = useState<HarnessId>(available[0] ?? 'codex');
  const [autoStart, setAutoStart] = useState(true);
  const [runAuth, setRunAuth] = useState(true);
  const [apiKey, setApiKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const meta = HARNESS_META[harness];

  async function submit() {
    setBusy(true);
    setError('');
    try {
      await ernesteApi.sandboxes.add(harness);
      if (autoStart) {
        await ernesteApi.sandboxes.start(harness);
      }
      if (runAuth && (harness !== 'fx' || apiKey.trim())) {
        await ernesteApi.sandboxes.login(harness, apiKey.trim() || undefined).catch(() => {});
      }
      await onConnected(harness);
      onClose();
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogPortal>
        <DialogOverlay className="modalbg" />
        <DialogContent
          className="modal max-w-lg space-y-5 p-6"
          aria-describedby={undefined}
        >
          <div className="flex items-center justify-between">
            <div>
              <DialogTitle className="text-lg font-semibold">Connect a New Harness</DialogTitle>
              <p className="text-xs text-[var(--muted-foreground)]">
                Select a harness and configure its sandbox and authentication options.
              </p>
            </div>
            <DialogClose className="text-xs text-[var(--muted-foreground)] hover:text-[var(--text)]">
              Close
            </DialogClose>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
              Harness
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(['codex', 'claude', 'pi', 'opencode', 'antigravity', 'fx'] as const).map((h) => {
                const alreadyAdded = sandboxes.some((item) => item.harness === h && item.added);
                const selected = harness === h;
                return (
                  <button
                    key={h}
                    type="button"
                    disabled={alreadyAdded}
                    onClick={() => setHarness(h)}
                    className={
                      'flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-colors ' +
                      (selected
                        ? 'border-[var(--accent)] bg-[var(--accent)]/10'
                        : 'border-[var(--border)] bg-[var(--card)] hover:border-[var(--muted-foreground)]/50') +
                      (alreadyAdded ? ' cursor-not-allowed opacity-50' : '')
                    }
                  >
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-[var(--bg)] text-xs font-semibold">
                      {HARNESS_META[h].badge}
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">{HARNESS_META[h].name}</div>
                      <div className="truncate text-[11px] text-[var(--muted-foreground)]">
                        {alreadyAdded ? 'Already connected' : h}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-[var(--muted-foreground)]">{meta.description}</p>
          </div>

          <div className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--card)] p-3.5 text-sm">
            <div className="text-xs font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
              Sandbox & Auth Properties
            </div>
            <label className="!m-0 !flex !flex-row cursor-pointer items-center gap-2.5 text-sm">
              <input
                type="checkbox"
                className="!m-0 !h-4 !w-4 shrink-0 cursor-pointer accent-[var(--accent)]"
                checked={autoStart}
                onChange={(e) => setAutoStart(e.target.checked)}
              />
              <span>Start Docker sandbox automatically on connect</span>
            </label>
            <label className="!m-0 !flex !flex-row cursor-pointer items-center gap-2.5 text-sm">
              <input
                type="checkbox"
                className="!m-0 !h-4 !w-4 shrink-0 cursor-pointer accent-[var(--accent)]"
                checked={runAuth}
                onChange={(e) => setRunAuth(e.target.checked)}
              />
              <span>
                {harness === 'codex'
                  ? 'Auto-sync local ~/.codex/auth.json (default)'
                  : 'Run authentication setup on connect'}
              </span>
            </label>
            <p className="text-xs text-[var(--muted-foreground)]">{meta.defaultAuthHint}</p>
            {(harness === 'fx' || harness === 'opencode' || harness === 'pi' || harness === 'claude') && (
              <div className="space-y-1">
                <label htmlFor="connect-harness-apikey" className="block text-xs font-medium">
                  API Key {harness === 'fx' ? '(required for fx)' : '(optional)'}
                </label>
                <input
                  id="connect-harness-apikey"
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="sk-..."
                  className="w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-sm"
                />
              </div>
            )}
          </div>

          {error && <p className="text-xs text-red-400">{error}</p>}

          <div className="flex items-center justify-end gap-2">
            <Button variant="secondary" type="button" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="button" onClick={() => void submit()} disabled={busy || available.length === 0}>
              {busy ? 'Connecting...' : `Connect ${meta.name}`}
            </Button>
          </div>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}
