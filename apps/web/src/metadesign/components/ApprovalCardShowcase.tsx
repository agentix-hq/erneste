import { useState } from 'react';
import { ApprovalCard } from '../../components/ApprovalCard';
import type { Approval } from '../../lib/api';

const futureIso = new Date(Date.now() + 4 * 60 * 1000).toISOString();
const pastIso = new Date(Date.now() - 60 * 1000).toISOString();

const STATES: Record<string, Approval> = {
  pending: {
    id: 'apr_pending_1',
    toolName: 'github.create_pull_request',
    argsJson: JSON.stringify({
      repo: 'erneste/core',
      base: 'main',
      head: 'feat/metadesign',
      title: 'Add /metadesign design wiki',
    }),
    status: 'pending',
    expiresAt: futureIso,
  },
  approved_once: {
    id: 'apr_once_2',
    toolName: 'docker.restart_container',
    argsJson: JSON.stringify({ container: 'erneste-sandbox-codex' }),
    status: 'approved_once',
    expiresAt: futureIso,
  },
  approved_session: {
    id: 'apr_sess_3',
    toolName: 'fs.write_file',
    argsJson: JSON.stringify({ path: 'apps/web/src/style.css', bytes: 1842 }),
    status: 'approved_session',
    expiresAt: futureIso,
  },
  denied: {
    id: 'apr_denied_4',
    toolName: 'shell.exec',
    argsJson: JSON.stringify({ cmd: 'rm -rf /workspace/tmp' }),
    status: 'denied',
    expiresAt: futureIso,
  },
  expired: {
    id: 'apr_exp_5',
    toolName: 'github.merge_pull_request',
    argsJson: JSON.stringify({ repo: 'erneste/core', pull_number: 42 }),
    status: 'pending',
    expiresAt: pastIso,
  },
};

export function ApprovalCardShowcase() {
  const [stateKey, setStateKey] = useState<keyof typeof STATES>('pending');

  return (
    <div className="space-y-6">
      <header className="h-auto flex-col items-start gap-1 border-b border-[var(--border)] px-0 pb-5">
        <h1 className="text-xl font-semibold tracking-tight text-[var(--text)]">ApprovalCard</h1>
        <p className="text-xs text-[var(--muted)]">
          Fail-closed permission gate rendered inline in chat when an MCP tool requires user approval.
        </p>
      </header>

      <div className="flex flex-wrap gap-1.5">
        {Object.keys(STATES).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setStateKey(key)}
            className={`rounded-md border px-2.5 py-1 text-xs transition-colors ${
              stateKey === key
                ? 'border-[var(--accent)] bg-[var(--card)] font-medium text-[var(--text)]'
                : 'border-[var(--border)] bg-[var(--side)] text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            {key}
          </button>
        ))}
      </div>

      <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-6">
        <div className="max-w-xl">
          <ApprovalCard
            key={stateKey}
            approval={STATES[stateKey]}
            onChange={() => {}}
            onError={() => {}}
          />
        </div>
      </div>
    </div>
  );
}
