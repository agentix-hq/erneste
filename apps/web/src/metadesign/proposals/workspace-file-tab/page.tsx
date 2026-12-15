import { ProposalShell } from '../../components/ProposalShell';
import { WorkspaceFileTabVariantA } from './variant-a';
import { WorkspaceFileTabVariantB } from './variant-b';
import { WorkspaceFileTabVariantC } from './variant-c';

export function WorkspaceFileTabProposalPage() {
  return (
    <ProposalShell
      title="WorkspaceFilePanel (Right-Sidebar File Tab)"
      sourcePath="src/components/WorkspaceFilePanel.tsx"
      whereUsed="Right sidebar drawer in ChatWorkspace opened when clicking any file in EditedFilesGrid."
      summary="Display open file tabs with the latest file content by default and a top Version select to inspect compact thread-wide diff hunks (3-line context) across every update."
      issues={[
        'No right-sidebar tabbed viewer exists for workspace files edited during a chat thread.',
        'Users need a top Version select to switch cleanly between Current file, Version history (all thread diffs), and individual version diffs.',
        'Diffs must show only the relevant changed hunks rather than dumping entire unchanged files.',
      ]}
      before={
        <div className="rounded-md border border-dashed border-[var(--border)] px-3 py-6 text-center text-[11px] text-[var(--muted)]">
          No right-sidebar file tab or version history drawer exists in production today.
        </div>
      }
      variants={[
        {
          id: 'a',
          label: "Option A + B's Tab Bar",
          preferred: true,
          note: "Selected: Option B's compact icon+filename pill tab bar paired with Option A's top Version select dropdown switching between Current file (vN), Version history (all thread diffs with 3-line-context hunks & line numbers), and individual versions.",
          render: () => <WorkspaceFileTabVariantA />,
        },
        {
          id: 'b',
          label: 'Option B: Segmented + Native Select',
          note: 'File | History segmented toggle next to a native Version <select> filter.',
          render: () => <WorkspaceFileTabVariantB />,
        },
        {
          id: 'c',
          label: 'Option C: Collapsible History Cards',
          note: 'Dropdown file switcher and collapsible per-version diff cards.',
          render: () => <WorkspaceFileTabVariantC />,
        },
      ]}
    />
  );
}
