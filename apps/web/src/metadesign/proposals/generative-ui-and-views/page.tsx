import { useState } from 'react';
import {
  BarChart3,
  RefreshCw,
  Share2,
  Clock,
  Lock,
  Sparkles,
  Eye,
  Code2,
} from 'lucide-react';
import { ProposalShell } from '../../components/ProposalShell';

function GenUiOptionA() {
  const [showMarkdown, setShowMarkdown] = useState(false);
  const [shareLatest, setShareLatest] = useState(true);
  const [shareSpecific, setShareSpecific] = useState(false);

  return (
    <div className="space-y-3 text-xs">
      {/* 1. In-Chat One-Off Visual */}
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-3 py-1.5 bg-[var(--bg)]">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text)]">
            <BarChart3 className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>In-Chat Visual (OpenUI Lang · Persisted)</span>
          </div>
          <button
            onClick={() => setShowMarkdown(!showMarkdown)}
            className="inline-flex items-center gap-1 text-[10px] text-[var(--muted)] hover:text-[var(--text)]"
          >
            {showMarkdown ? <Eye className="w-3 h-3" /> : <Code2 className="w-3 h-3" />}
            {showMarkdown ? 'Visual' : 'Markdown Fallback'}
          </button>
        </div>
        <div className="p-3">
          {showMarkdown ? (
            <pre className="text-[10px] font-mono text-[var(--muted)] bg-[var(--bg)] p-2 rounded">
{`| Model       | Tokens | Cost  |
|-------------|--------|-------|
| Gemini Neon | 42.1k  | $0.14 |
| Claude 4.5  | 38.4k  | $0.41 |`}
            </pre>
          ) : (
            <div className="space-y-2.5">
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded border border-[var(--border)] bg-[var(--bg)] p-2">
                  <div className="text-[10px] text-[var(--muted)]">Total Spend</div>
                  <div className="text-sm font-semibold text-[var(--text)]">$0.55</div>
                </div>
                <div className="rounded border border-[var(--border)] bg-[var(--bg)] p-2">
                  <div className="text-[10px] text-[var(--muted)]">Avg Latency</div>
                  <div className="text-sm font-semibold text-[var(--text)]">1.4s</div>
                </div>
                <div className="rounded border border-[var(--border)] bg-[var(--bg)] p-2">
                  <div className="text-[10px] text-[var(--muted)]">Cache Hit</div>
                  <div className="text-sm font-semibold text-emerald-400">78%</div>
                </div>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 text-[10px]">
                  <span className="w-20 text-[var(--muted)]">Gemini Neon</span>
                  <div className="flex-1 h-2 rounded-full bg-[var(--bg)] overflow-hidden">
                    <div className="h-full bg-[var(--accent)] w-[72%]" />
                  </div>
                  <span className="w-10 text-right font-mono text-[var(--text)]">42.1k</span>
                </div>
                <div className="flex items-center gap-2 text-[10px]">
                  <span className="w-20 text-[var(--muted)]">Claude 4.5</span>
                  <div className="flex-1 h-2 rounded-full bg-[var(--bg)] overflow-hidden">
                    <div className="h-full bg-purple-500 w-[64%]" />
                  </div>
                  <span className="w-10 text-right font-mono text-[var(--text)]">38.4k</span>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 2. Personal View + Frozen Snapshot Publishing */}
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-3 py-2 bg-[var(--bg)]">
          <div className="flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span className="font-semibold text-[var(--text)]">View: Morning Briefing</span>
            <span className="text-[10px] text-[var(--muted)]">· Code Mode v3</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-[10px] text-[var(--muted)]">
              <Clock className="w-3 h-3" /> Cached 4m ago
            </span>
            <button className="inline-flex items-center gap-1 rounded border border-[var(--border)] px-2 py-0.5 text-[10px] text-[var(--text)] hover:bg-[var(--surface)]">
              <RefreshCw className="w-3 h-3" /> Refresh
            </button>
          </div>
        </div>
        <div className="p-3 space-y-2.5">
          <div className="flex items-center justify-between rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-2">
            <div className="flex items-center gap-1.5 text-[11px] text-[var(--text)]">
              <Share2 className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span className="font-medium">Publish Frozen Snapshot</span>
            </div>
            <div className="flex items-center gap-2 text-[10px]">
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input type="checkbox" checked={shareLatest} onChange={(e) => setShareLatest(e.target.checked)} />
                Share Latest
              </label>
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input type="checkbox" checked={shareSpecific} onChange={(e) => setShareSpecific(e.target.checked)} />
                Specific Version
              </label>
            </div>
          </div>
          <div className="flex items-center gap-1.5 text-[10px] text-[var(--muted)]">
            <Lock className="w-3 h-3" />
            <span>Visitors can sort/filter locally only · Zero MCP calls or credentials exposed</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function GenUiOptionB() {
  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 space-y-2.5 text-xs">
      <div className="flex items-center justify-between">
        <div>
          <div className="font-semibold text-[var(--text)]">Library → Views · Home Energy Summary</div>
          <div className="text-[10px] text-[var(--muted)]">Schedule: Every 30m · Quiet hours 23:00–07:00</div>
        </div>
        <span className="rounded-full bg-emerald-500/15 text-emerald-400 px-2 py-0.5 text-[10px] font-medium">
          Healthy
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5 text-[10px]">
        <span className="rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-0.5">
          ha.get_states: <strong className="text-emerald-400">Allow</strong>
        </span>
        <span className="rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-0.5">
          workspace_file: <strong className="text-[var(--muted)]">Inherit</strong>
        </span>
        <span className="rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-0.5">
          ha.call_service: <strong className="text-rose-400">Block</strong>
        </span>
      </div>
    </div>
  );
}

export function GenerativeUiAndViewsProposalPage() {
  return (
    <ProposalShell
      title="Generative UI, Personal Views & Snapshot Publishing"
      sourcePath="src/components/VisualRenderer.tsx · ViewsPanel.tsx"
      whereUsed="Inline in AssistantMessage (show_visual), Right Panel, and Library → Views."
      summary="Declarative in-chat visualizations (OpenUI Lang pilot, zero generated JS), server-side Code Mode personal Views with per-View permissions, and immutable frozen-snapshot publishing."
      issues={[
        'Complex comparisons and recurring summaries are currently cramped into plain Markdown tables.',
        'Personal data views need isolated server-side Code Mode execution without re-prompting the LLM on every refresh.',
        'Sharing a View must freeze data and never expose MCP credentials or live queries to visitors.',
      ]}
      before={
        <div className="rounded-md border border-dashed border-[var(--border)] px-3 py-8 text-center text-[11px] text-[var(--muted)]">
          Chat responses render plain Markdown only; no declarative visuals or personal Views exist yet.
        </div>
      }
      variants={[
        {
          id: 'a',
          label: 'Option A: In-Chat Visual + View Publish Bar',
          preferred: true,
          note: 'Declarative React primitives with Markdown fallback toggle, plus a Personal View showing timestamped cache, Refresh, and frozen Share Latest / Specific Version toggles.',
          render: () => <GenUiOptionA />,
        },
        {
          id: 'b',
          label: 'Option B: Library View Card & Tool Permissions',
          note: 'Highlights per-View tool permission overrides (Inherit / Allow / Ask / Block) and quiet-hours schedule metadata.',
          render: () => <GenUiOptionB />,
        },
      ]}
    />
  );
}
