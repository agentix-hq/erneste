import { useState } from 'react';
import {
  FileText,
  Table2,
  Presentation,
  History,
  Undo2,
  Download,
  Sparkles,
  ShieldCheck,
} from 'lucide-react';
import { ProposalShell } from '../../components/ProposalShell';

function OfficeOptionA() {
  const [format, setFormat] = useState<'doc' | 'sheet' | 'slides'>('doc');

  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] overflow-hidden text-xs">
      {/* Header with format distinction + version select */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2 bg-[var(--bg)]">
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setFormat('doc')}
            className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] ${
              format === 'doc' ? 'bg-[var(--accent)]/15 text-[var(--accent)] font-medium' : 'text-[var(--muted)]'
            }`}
          >
            <FileText className="w-3.5 h-3.5" /> Spec.edoc.json
          </button>
          <button
            onClick={() => setFormat('sheet')}
            className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] ${
              format === 'sheet' ? 'bg-emerald-500/15 text-emerald-400 font-medium' : 'text-[var(--muted)]'
            }`}
          >
            <Table2 className="w-3.5 h-3.5" /> Budget.esheet.json
          </button>
          <button
            onClick={() => setFormat('slides')}
            className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] ${
              format === 'slides' ? 'bg-amber-500/15 text-amber-400 font-medium' : 'text-[var(--muted)]'
            }`}
          >
            <Presentation className="w-3.5 h-3.5" /> Deck.eslides.json
          </button>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[10px] text-[var(--text)]">
            <History className="w-3 h-3 text-[var(--muted)]" /> v4 (Current)
          </span>
          <button className="inline-flex items-center gap-1 rounded border border-[var(--border)] px-1.5 py-0.5 text-[10px] text-[var(--muted)] hover:text-[var(--text)]">
            <Undo2 className="w-3 h-3" /> Revert
          </button>
          <button className="p-1 rounded border border-[var(--border)] text-[var(--muted)] hover:text-[var(--text)]">
            <Download className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Live agent edit indicator */}
      <div className="flex items-center justify-between border-b border-[var(--border)] px-3 py-1 bg-[var(--accent)]/5 text-[10px]">
        <span className="inline-flex items-center gap-1.5 text-[var(--accent)]">
          <Sparkles className="w-3 h-3" />
          Agent edited in place (v4 · 12s ago) — no duplicate file created
        </span>
        <span className="inline-flex items-center gap-1 text-emerald-400">
          <ShieldCheck className="w-3 h-3" /> Office: Allow
        </span>
      </div>

      {/* Body per format */}
      <div className="p-4 bg-[var(--bg)] min-h-[180px]">
        {format === 'doc' && (
          <div className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2.5 max-w-md mx-auto">
            <div className="text-sm font-semibold text-[var(--text)]">Q4 Architecture Proposal</div>
            <p className="text-[11px] text-[var(--muted)] leading-relaxed">
              Erneste separates lightweight <code className="text-[var(--text)]">.md</code> notes from rich Office documents.
            </p>
            <div className="rounded border-l-2 border-[var(--accent)] bg-[var(--accent)]/10 px-2.5 py-1.5 text-[11px] text-[var(--text)]">
              Updated executive summary: Added live in-place editing with instant version rollback.
            </div>
          </div>
        )}
        {format === 'sheet' && (
          <div className="rounded-md border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
            <table className="w-full text-[11px] border-collapse">
              <thead>
                <tr className="bg-[var(--bg)] text-[var(--muted)] border-b border-[var(--border)]">
                  <th className="text-left px-2.5 py-1.5 font-medium">Item</th>
                  <th className="text-right px-2.5 py-1.5 font-medium">Q3</th>
                  <th className="text-right px-2.5 py-1.5 font-medium">Q4 (Formula)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                <tr>
                  <td className="px-2.5 py-1.5 text-[var(--text)]">Homelab GPU</td>
                  <td className="px-2.5 py-1.5 text-right font-mono text-[var(--muted)]">$45</td>
                  <td className="px-2.5 py-1.5 text-right font-mono bg-emerald-500/10 text-emerald-400">$42</td>
                </tr>
                <tr>
                  <td className="px-2.5 py-1.5 text-[var(--text)]">API Credits</td>
                  <td className="px-2.5 py-1.5 text-right font-mono text-[var(--muted)]">$80</td>
                  <td className="px-2.5 py-1.5 text-right font-mono text-[var(--text)]">$65</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
        {format === 'slides' && (
          <div className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-5 text-center space-y-2 aspect-[16/8] flex flex-col items-center justify-center">
            <div className="text-[10px] uppercase tracking-widest text-amber-400">Slide 2 of 6</div>
            <div className="text-sm font-bold text-[var(--text)]">Modular AI Desktop Workspace</div>
            <div className="text-[11px] text-[var(--muted)]">ACP + MCP · Any Provider · In-Place Collaboration</div>
          </div>
        )}
      </div>
    </div>
  );
}

function OfficeOptionB() {
  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3 text-xs">
      <div className="flex items-center justify-between">
        <span className="font-semibold text-[var(--text)]">Minimalist Focus Canvas (.edoc.json)</span>
        <span className="text-[10px] text-[var(--muted)]">Export: .docx · PDF</span>
      </div>
      <div className="rounded-md border border-[var(--border)] bg-[var(--bg)] p-4 space-y-2 text-[11px] text-[var(--text)]">
        <div className="font-semibold">Clean Word-Processor Mode</div>
        <p className="text-[var(--muted)]">
          Hides toolbar chrome until text is selected, keeping the right panel calm while chatting side-by-side.
        </p>
      </div>
    </div>
  );
}

export function EmbeddedOfficeSuiteProposalPage() {
  return (
    <ProposalShell
      title="Embedded Office Suite (Docs, Sheets, Slides)"
      sourcePath="src/components/OfficePanel.tsx"
      whereUsed="Right side panel tab for .edoc.json, .esheet.json, and .eslides.json files (distinct from plain .md files)."
      summary="Modular web-native Docs, Sheets, and Slides in the right panel with live in-place agent editing, one-click Version History revert, and opt-in per-agent permissions."
      issues={[
        'Plain Markdown files are great for notes, but users need a full-on Word/Excel/PowerPoint alternative.',
        'Agents should edit documents in place rather than creating duplicate copies or dumping text into chat.',
        'Office editing must be opt-in per agent (default deny) with instant rollback.',
      ]}
      before={
        <div className="rounded-md border border-dashed border-[var(--border)] px-3 py-8 text-center text-[11px] text-[var(--muted)]">
          Right panel currently supports plain Markdown rendering and raw file viewing only.
        </div>
      }
      variants={[
        {
          id: 'a',
          label: 'Option A: Format Tabs + Live Edit Highlight',
          preferred: true,
          note: 'Clear .edoc/.esheet/.eslides format distinction, top Version select + Revert, and subtle live highlight when the agent edits in place.',
          render: () => <OfficeOptionA />,
        },
        {
          id: 'b',
          label: 'Option B: Minimalist Focus Canvas',
          note: 'Distraction-free canvas with floating formatting controls for long-form writing alongside chat.',
          render: () => <OfficeOptionB />,
        },
      ]}
    />
  );
}
