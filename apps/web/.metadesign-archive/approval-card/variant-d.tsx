import { useState } from 'react';
import { ChevronDown, Check, Sparkles } from 'lucide-react';
import type { Approval } from '../../../lib/api';

/** Option D: Inline Bar + Split Allow Button + Add-to-Agent Permissions Preview */
export function ApprovalCardVariantD({ approval }: { approval: Approval }) {
  const [showDetails, setShowDetails] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [decision, setDecision] = useState<string | null>(null);
  const [agentModalOpen, setAgentModalOpen] = useState(true);
  const [agentSaved, setAgentSaved] = useState(false);

  return (
    <div className="space-y-4">
      <div className="rounded-md border border-[var(--border)] bg-[var(--side)] px-3 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono font-medium text-[var(--text)]">{approval.toolName}</span>
          <button
            type="button"
            onClick={() => setShowDetails((v) => !v)}
            className="rounded border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 text-[11px] text-[var(--muted)] hover:text-[var(--text)]"
          >
            {showDetails ? 'Hide details' : 'Show details'}
          </button>

          <span className="ml-auto font-mono text-[11px] text-[var(--muted)]">04:35</span>

          {decision ? (
            <span className="font-mono text-[11px] text-[var(--text)]">{decision}</span>
          ) : (
            <div className="relative inline-flex items-stretch">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setDecision('allowed_once');
                }}
                className="rounded-l-md bg-[var(--accent)] px-2.5 py-1 text-[11px] font-medium text-white hover:brightness-110"
              >
                Allow this time
              </button>
              <button
                type="button"
                aria-label="More approval options"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((v) => !v)}
                className="-ml-px inline-flex items-center justify-center rounded-r-md border border-[var(--border)] bg-[var(--card)] px-1.5 py-1 text-[var(--text)] hover:bg-[var(--bg)]"
              >
                <ChevronDown size={13} />
              </button>

              {menuOpen && (
                <div className="absolute right-0 top-full z-20 mt-1 w-44 overflow-hidden rounded-md border border-[var(--border)] bg-[var(--card)] p-1 shadow-lg">
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setDecision('allowed_session');
                    }}
                    className="flex w-full items-center rounded px-2 py-1.5 text-left text-[11px] text-[var(--text)] hover:bg-[var(--side)]"
                  >
                    Allow in this session
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setAgentModalOpen(true);
                      setAgentSaved(false);
                    }}
                    className="flex w-full items-center rounded px-2 py-1.5 text-left text-[11px] text-[var(--text)] hover:bg-[var(--side)]"
                  >
                    Add to agent…
                  </button>
                  <div className="my-1 h-px bg-[var(--border)]" />
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setDecision('denied');
                    }}
                    className="flex w-full items-center rounded px-2 py-1.5 text-left text-[11px] text-red-400 hover:bg-[var(--side)]"
                  >
                    Deny
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {showDetails && (
          <pre className="mt-2 overflow-x-auto rounded border border-[var(--border)] bg-[var(--bg)] p-2.5 font-mono text-[11px] text-[var(--muted)]">
            {approval.argsJson}
          </pre>
        )}
      </div>

      {/* Edit Agent Dialog Preview (triggered by "Add to agent…") */}
      {agentModalOpen && (
        <div className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--side)] text-xs">
          <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-2.5">
            <div>
              <div className="font-medium text-[var(--text)]">Edit Agent — Architect</div>
              <div className="text-[11px] text-[var(--muted)]">
                Permission pre-added from approval request. Save to persist.
              </div>
            </div>
            <button
              type="button"
              onClick={() => setAgentModalOpen(false)}
              className="text-[11px] text-[var(--muted)] hover:text-[var(--text)]"
            >
              Close
            </button>
          </div>

          <div className="space-y-3 p-4">
            <div>
              <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                MCP Permissions
              </div>
              <div className="divide-y divide-[var(--border)] rounded-md border border-[var(--border)] bg-[var(--bg)]">
                <div className="flex items-center justify-between px-3 py-2 text-[11px]">
                  <span className="font-mono text-[var(--muted)]">fs.read_file</span>
                  <span className="font-mono text-[var(--muted)]">allow</span>
                </div>
                <div className="flex items-center justify-between px-3 py-2 text-[11px]">
                  <span className="font-mono text-[var(--muted)]">git.status</span>
                  <span className="font-mono text-[var(--muted)]">allow</span>
                </div>
                <div className="flex items-center justify-between border-l-2 border-[var(--accent)] bg-[var(--accent)]/10 px-3 py-2 text-[11px]">
                  <div className="flex items-center gap-2">
                    <Sparkles size={12} className="text-[var(--accent)]" />
                    <span className="font-mono font-medium text-[var(--text)]">
                      {approval.toolName}
                    </span>
                    <span className="rounded bg-[var(--accent)]/20 px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent)]">
                      Added
                    </span>
                  </div>
                  <select
                    aria-label="Permission policy"
                    defaultValue="allow"
                    className="rounded border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 font-mono text-[11px] text-[var(--text)] outline-none"
                  >
                    <option value="allow">allow</option>
                    <option value="ask">ask</option>
                    <option value="deny">deny</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setAgentModalOpen(false)}
                className="rounded-md border border-[var(--border)] px-3 py-1.5 text-[11px] text-[var(--muted)] hover:text-[var(--text)]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setAgentSaved(true);
                  setDecision('added_to_agent');
                }}
                className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-3 py-1.5 text-[11px] font-medium text-white hover:brightness-110"
              >
                {agentSaved && <Check size={12} />}
                {agentSaved ? 'Saved' : 'Save Agent'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
