import { useState } from 'react';
import {
  Terminal,
  Box,
  Laptop,
  Server,
  Shield,
  FolderGit2,
  Check,
  X,
} from 'lucide-react';
import { ProposalShell } from '../../components/ProposalShell';

function TerminalsOptionA() {
  const [target, setTarget] = useState<'docker' | 'macbook'>('docker');

  return (
    <div className="space-y-3 text-xs">
      {/* 1. Right-Panel Integrated Terminal */}
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-3 py-2 bg-[var(--bg)]">
          <div className="flex items-center gap-2">
            <Terminal className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span className="font-semibold text-[var(--text)]">Execution Terminal</span>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 text-emerald-400 px-2 py-0.5 text-[10px]">
              {target === 'docker' ? (
                <>
                  <Box className="w-3 h-3" /> Docker · Workspace Bound
                </>
              ) : (
                <>
                  <Laptop className="w-3 h-3" /> SSH MacBook · Scoped
                </>
              )}
            </span>
          </div>
          <div className="flex items-center gap-1 text-[10px]">
            <button
              onClick={() => setTarget('docker')}
              className={`rounded px-2 py-0.5 ${target === 'docker' ? 'bg-[var(--accent)] text-white' : 'text-[var(--muted)]'}`}
            >
              Docker
            </button>
            <button
              onClick={() => setTarget('macbook')}
              className={`rounded px-2 py-0.5 ${target === 'macbook' ? 'bg-[var(--accent)] text-white' : 'text-[var(--muted)]'}`}
            >
              MacBook SSH
            </button>
          </div>
        </div>

        {/* Terminal output */}
        <div className="p-3 bg-[#0d1117] text-[#e6edf3] font-mono text-[11px] space-y-1">
          {target === 'docker' ? (
            <>
              <div className="text-emerald-400">agent@exec-sandbox:/workspace$ bun test</div>
              <div className="text-slate-400"> 42 pass · 0 fail · 184ms</div>
              <div className="text-slate-500">↳ Separate from unmounted harness container · diffs synced to Edited Files</div>
            </>
          ) : (
            <>
              <div className="text-amber-400">andrew@macbook:~$ opencode-browse open https://localhost:3000</div>
              <div className="text-slate-400">Opened tab #3 in local Chrome</div>
              <div className="text-slate-500">↳ Non-sandbox SSH target · Allowed prefix: opencode-browse*</div>
            </>
          )}
        </div>

        {/* Inline approval gate */}
        <div className="flex items-center justify-between border-t border-[var(--border)] px-3 py-2 bg-amber-500/10">
          <div className="flex items-center gap-2 text-[11px]">
            <Shield className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="text-[var(--text)]">
              Approve command: <code className="text-amber-300">git commit -m &quot;feat: sync&quot;</code>
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button className="inline-flex items-center gap-1 rounded border border-[var(--border)] px-2 py-0.5 text-[10px] text-[var(--muted)]">
              <X className="w-3 h-3" /> Deny
            </button>
            <button className="inline-flex items-center gap-1 rounded bg-emerald-600 text-white px-2 py-0.5 text-[10px] font-medium">
              <Check className="w-3 h-3" /> Allow
            </button>
          </div>
        </div>
      </div>

      {/* 2. Settings -> Terminal Sandboxes */}
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 space-y-2">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]">
          Settings → Terminal Sandboxes
        </div>
        <div className="space-y-1.5">
          <div className="flex items-center justify-between rounded border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5">
            <div className="flex items-center gap-2">
              <Box className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span className="font-medium text-[var(--text)]">Local Docker Sandbox</span>
              <span className="text-[10px] text-[var(--muted)]">Lazy on-demand · Auto-stop 15m</span>
            </div>
            <span className="text-[10px] text-emerald-400">Full Sandbox</span>
          </div>
          <div className="flex items-center justify-between rounded border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5">
            <div className="flex items-center gap-2">
              <Laptop className="w-3.5 h-3.5 text-amber-400" />
              <span className="font-medium text-[var(--text)]">MacBook (SSH)</span>
              <span className="text-[10px] text-[var(--muted)]">Command scope: opencode-browse</span>
            </div>
            <span className="text-[10px] text-amber-400">Non-Sandbox · Scoped</span>
          </div>
          <div className="flex items-center justify-between rounded border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5">
            <div className="flex items-center gap-2">
              <Server className="w-3.5 h-3.5 text-purple-400" />
              <span className="font-medium text-[var(--text)]">Homelab GPU VM</span>
              <span className="text-[10px] text-[var(--muted)]">Remote Worker · Egress allowlist</span>
            </div>
            <span className="text-[10px] text-purple-400">Remote VM</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function TerminalsOptionB() {
  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 space-y-2 text-xs">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 font-semibold text-[var(--text)]">
          <FolderGit2 className="w-3.5 h-3.5 text-[var(--accent)]" />
          <span>Compact Workspace &amp; Scope Inspector</span>
        </div>
        <span className="text-[10px] text-[var(--muted)]">/workspace → Project: erneste</span>
      </div>
      <div className="rounded bg-[var(--bg)] border border-[var(--border)] p-2.5 text-[11px] text-[var(--muted)]">
        Displays mounted workspace path, active egress rules, and optional command allowlist in a collapsible drawer directly above the PTY.
      </div>
    </div>
  );
}

export function IntegratedTerminalsProposalPage() {
  return (
    <ProposalShell
      title="Integrated Terminals & Pluggable Execution Sandboxes"
      sourcePath="src/components/TerminalPanel.tsx · TerminalSandboxesSettings.tsx"
      whereUsed="Right side panel Terminal tab and Settings → Terminal Sandboxes."
      summary="Separate execution sandboxes (Docker, Bare-Metal, Remote VM/SSH) with workspace binding, ApprovalManager gating, and optional scoping for non-sandbox targets."
      issues={[
        'Harness containers stay unmounted by design, so coding/DevOps workflows need a dedicated execution sandbox.',
        'Users need one place (Settings → Terminal Sandboxes) to manage local Docker, remote VMs, and scoped SSH targets like a MacBook.',
        'Non-sandbox targets need optional command/network scoping without restricting real Docker sandboxes.',
      ]}
      before={
        <div className="rounded-md border border-dashed border-[var(--border)] px-3 py-8 text-center text-[11px] text-[var(--muted)]">
          No integrated terminal or Terminal Sandboxes settings tab exists today.
        </div>
      }
      variants={[
        {
          id: 'a',
          label: 'Option A: Open Terminal + Settings Targets',
          preferred: true,
          note: 'Right-panel interactive terminal with target switcher, inline ApprovalManager gate, and Settings → Terminal Sandboxes target list.',
          render: () => <TerminalsOptionA />,
        },
        {
          id: 'b',
          label: 'Option B: Compact Scope Inspector',
          note: 'Adds a collapsible workspace mount & egress/command scope drawer directly inside the terminal header.',
          render: () => <TerminalsOptionB />,
        },
      ]}
    />
  );
}
