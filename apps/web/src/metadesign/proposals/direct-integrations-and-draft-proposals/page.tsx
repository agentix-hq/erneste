import { useState } from 'react';
import {
  FileText,
  ExternalLink,
  Check,
  X,
  Search,
  Sparkles,
  BookOpen,
  GitPullRequest,
  FolderOpen,
} from 'lucide-react';
import { ProposalShell } from '../../components/ProposalShell';

function DirectIntegrationsOptionA() {
  const [activeTab, setActiveTab] = useState<'edited' | 'related'>('related');
  const [draftStatus, setDraftStatus] = useState<'pending' | 'approved' | 'rejected'>('pending');

  return (
    <div className="space-y-3 text-xs">
      {/* 1. Composer @ Mention Picker */}
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 space-y-2">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]">
          1. Composer @ Mention (Hybrid Local Index + Live Search)
        </div>
        <div className="rounded-md border border-[var(--border)] bg-[var(--bg)] p-2 space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] text-[var(--text)]">
            <span>Summarize</span>
            <span className="inline-flex items-center gap-1 rounded bg-[var(--accent)]/15 text-[var(--accent)] px-1.5 py-0.5 font-medium">
              <BookOpen className="w-3 h-3" /> Heaper: Q4 Roadmap
            </span>
            <span className="text-[var(--muted)]">and compare with @ern</span>
          </div>
          {/* Popover */}
          <div className="rounded-md border border-[var(--border)] bg-[var(--surface)] shadow-md divide-y divide-[var(--border)]">
            <div className="flex items-center justify-between px-2.5 py-1.5 bg-[var(--accent)]/10">
              <div className="flex items-center gap-2">
                <BookOpen className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span className="font-medium text-[var(--text)]">Erneste Strategic Notes</span>
                <span className="text-[10px] text-[var(--muted)]">Heaper · Doc</span>
              </div>
              <span className="text-[9px] rounded bg-[var(--bg)] px-1.5 py-0.5 text-[var(--muted)]">Indexed</span>
            </div>
            <div className="flex items-center justify-between px-2.5 py-1.5">
              <div className="flex items-center gap-2">
                <GitPullRequest className="w-3.5 h-3.5 text-purple-400" />
                <span className="text-[var(--text)]">PR #81: Built-in Server Browser</span>
                <span className="text-[10px] text-[var(--muted)]">GitHub · PR</span>
              </div>
              <span className="inline-flex items-center gap-1 text-[9px] text-emerald-400">
                <Search className="w-2.5 h-2.5" /> Live
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 2. Related Files below Assistant Message */}
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 space-y-2">
        <div className="flex items-center gap-3 border-b border-[var(--border)] pb-1.5 text-[11px]">
          <button
            onClick={() => setActiveTab('edited')}
            className={activeTab === 'edited' ? 'font-semibold text-[var(--text)]' : 'text-[var(--muted)]'}
          >
            Edited Files (1)
          </button>
          <button
            onClick={() => setActiveTab('related')}
            className={activeTab === 'related' ? 'font-semibold text-[var(--accent)]' : 'text-[var(--muted)]'}
          >
            Related Files (2)
          </button>
        </div>
        {activeTab === 'related' ? (
          <div className="flex flex-wrap gap-1.5">
            <div className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 hover:border-[var(--accent)] cursor-pointer">
              <BookOpen className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span className="text-[11px] font-medium text-[var(--text)]">Heaper · Q4 Roadmap</span>
              <ExternalLink className="w-3 h-3 text-[var(--muted)]" />
            </div>
            <div className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 hover:border-[var(--accent)] cursor-pointer">
              <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
              <span className="text-[11px] font-medium text-[var(--text)]">ARCHITECTURE.md</span>
            </div>
          </div>
        ) : (
          <div className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-[11px]">
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            <span>summary.md</span>
            <span className="text-emerald-400">+24</span>
          </div>
        )}
      </div>

      {/* 3. Right-Sidebar Structured Draft Proposal */}
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-3 py-2 bg-[var(--bg)]">
          <div className="flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span className="font-semibold text-[var(--text)]">Draft Proposal · Heaper Document</span>
          </div>
          <span className="text-[10px] rounded-full bg-amber-500/15 text-amber-400 px-2 py-0.5 font-medium">
            {draftStatus === 'pending' ? 'Awaiting Approval' : draftStatus === 'approved' ? 'Created' : 'Rejected'}
          </span>
        </div>
        <div className="p-3 space-y-2">
          <div>
            <div className="text-[10px] text-[var(--muted)]">Title</div>
            <div className="text-[12px] font-semibold text-[var(--text)]">Q4 Strategic Synthesis</div>
          </div>
          <div className="flex gap-1.5">
            <span className="rounded bg-[var(--bg)] border border-[var(--border)] px-1.5 py-0.5 text-[10px] text-[var(--muted)]">
              Workspace: andrew-oid
            </span>
            <span className="rounded bg-[var(--bg)] border border-[var(--border)] px-1.5 py-0.5 text-[10px] text-[var(--muted)]">
              Tag: Erneste
            </span>
          </div>
          <div className="rounded border border-[var(--border)] bg-[var(--bg)] p-2.5 text-[11px] text-[var(--text)] leading-relaxed">
            Key milestones for Q4: ship Built-in Server Browser (#81), unify Direct Integrations with View Templates, and launch Embedded Office Suite.
          </div>
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              onClick={() => setDraftStatus('rejected')}
              className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] px-2.5 py-1 text-[11px] text-[var(--muted)] hover:text-[var(--text)]"
            >
              <X className="w-3 h-3" /> Reject
            </button>
            <button
              onClick={() => setDraftStatus('approved')}
              className="inline-flex items-center gap-1 rounded-md bg-[var(--accent)] text-white font-medium px-3 py-1 text-[11px] hover:opacity-90"
            >
              <Check className="w-3 h-3" /> Approve &amp; Create
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function DirectIntegrationsOptionB() {
  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] overflow-hidden text-xs">
      <div className="flex items-center justify-between border-b border-[var(--border)] px-3 py-2 bg-[var(--bg)]">
        <div className="flex items-center gap-2">
          <FileText className="w-3.5 h-3.5 text-[var(--accent)]" />
          <span className="font-semibold text-[var(--text)]">Heaper · View Template Preview</span>
        </div>
        <button className="inline-flex items-center gap-1 text-[10px] text-[var(--accent)] hover:underline">
          Open original <ExternalLink className="w-3 h-3" />
        </button>
      </div>
      <div className="p-3.5 space-y-2.5">
        <div className="flex items-center justify-between">
          <h4 className="text-[13px] font-semibold text-[var(--text)]">Q4 Roadmap</h4>
          <span className="text-[10px] text-[var(--muted)]">Read-only · Template v2</span>
        </div>
        <p className="text-[11px] text-[var(--muted)] leading-relaxed">
          Rendered via workspace-default GenUI View Template for <code className="text-[var(--text)]">(heaper, document, ID)</code>. Reuses authorized turn data without re-generating UI per link.
        </p>
        <div className="grid grid-cols-2 gap-2 pt-1">
          <div className="rounded border border-[var(--border)] bg-[var(--bg)] p-2">
            <div className="text-[10px] text-[var(--muted)]">Status</div>
            <div className="font-medium text-emerald-400">Active</div>
          </div>
          <div className="rounded border border-[var(--border)] bg-[var(--bg)] p-2">
            <div className="text-[10px] text-[var(--muted)]">Updated</div>
            <div className="font-medium text-[var(--text)]">2 hours ago</div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function DirectIntegrationsProposalPage() {
  return (
    <ProposalShell
      title="Direct Integrations, Draft Proposals & View Templates"
      sourcePath="src/components/DraftProposalPanel.tsx · RelatedFilesBar.tsx"
      whereUsed="ChatInputBar (@ mentions), below AssistantMessage (Related Files), and Right Sidebar (Read-only Viewer & Draft Proposals)."
      summary="Treat external MCP services (Heaper, GitHub, HA) as first-class workspace resources with T3-style @ mentions, Related Files cards, structured right-sidebar Draft Proposals, and reusable GenUI View Templates."
      issues={[
        'Mutating MCP tool calls (e.g. heper.create_document) currently show raw JSON approval cards that are hard to review.',
        'External MCP resources cannot be @-mentioned in chat or inspected in a Related Files tab.',
        'Bespoke UI per integration does not scale without reusable workspace-default View Templates.',
      ]}
      before={
        <div className="rounded-md border border-[var(--border)] bg-[var(--bg)] p-3 font-mono text-[10px] text-[var(--muted)] space-y-1">
          <div className="text-amber-400 font-sans font-medium text-[11px]">Raw MCP Approval Card (Current)</div>
          <div>tool: heper.create_document</div>
          <div>{'{ "title": "Q4 Strategic Synthesis", "content": "Key milestones..." }'}</div>
        </div>
      }
      variants={[
        {
          id: 'a',
          label: 'Option A: Full Flow (@ + Related + Draft)',
          preferred: true,
          note: 'Shows the hybrid @ mention picker, Related Files tab beside Edited Files, and the read-only structured Draft Proposal in the right sidebar.',
          render: () => <DirectIntegrationsOptionA />,
        },
        {
          id: 'b',
          label: 'Option B: Read-Only View Template Surface',
          note: 'Shows how a normalized (connector, type, ID) resource renders in the right sidebar with an active GenUI View Template and Open original link.',
          render: () => <DirectIntegrationsOptionB />,
        },
      ]}
    />
  );
}
