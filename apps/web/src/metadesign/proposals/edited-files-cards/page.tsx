import { useState } from 'react';
import { EditedFilesGrid } from '../../../components/EditedFilesGrid';
import { ProposalShell } from '../../components/ProposalShell';
import { MULTI_EDITED_FILES_FIXTURE, SINGLE_EDITED_FILE_FIXTURE } from './fixtures';
import { CodexSummaryCard } from './variant-a';
import { IndividualFileCards } from './variant-b';
import { CompactExpandableCard } from './variant-c';

function ScenarioPair({
  render,
}: {
  render: (
    files: typeof MULTI_EDITED_FILES_FIXTURE,
    activePath: string | null,
    onSelect: (path: string) => void,
  ) => React.ReactNode;
}) {
  const [activeMulti, setActiveMulti] = useState<string | null>(null);
  const [activeSingle, setActiveSingle] = useState<string | null>(null);

  return (
    <div className="space-y-5">
      <div>
        <div className="mb-1.5 text-[10px] font-medium uppercase tracking-wider text-[var(--muted)]">
          Multi-file turn (5 files)
        </div>
        {render(MULTI_EDITED_FILES_FIXTURE, activeMulti, setActiveMulti)}
      </div>
      <div>
        <div className="mb-1.5 text-[10px] font-medium uppercase tracking-wider text-[var(--muted)]">
          Single-file turn (1 file)
        </div>
        {render(SINGLE_EDITED_FILE_FIXTURE, activeSingle, setActiveSingle)}
      </div>
    </div>
  );
}

export function EditedFilesCardsProposalPage() {
  return (
    <ProposalShell
      title="Edited Files Cards"
      sourcePath="src/components/EditedFilesGrid.tsx"
      whereUsed="Below assistant messages in ChatWorkspace whenever workspace_file creates, edits, or deletes files."
      summary="Replace the flat pill strip with compact Codex-style card variants that surface file totals, parent/basename hierarchy, line deltas, and a clear Review entry point."
      issues={[
        'Current pills show the entire path in uniform muted monospace, hiding the filename inside long directories.',
        'There is no aggregate summary (+N / -M across the turn) or clear Review action for multi-file edits.',
        'A single-file edit looks like a tiny floating pill that blends into the action buttons directly below it.',
      ]}
      before={
        <ScenarioPair
          render={(files, activePath, onSelect) => (
            <EditedFilesGrid files={files} activePath={activePath} onSelectFile={onSelect} />
          )}
        />
      }
      variants={[
        {
          id: 'a',
          label: 'Option A: Codex Summary Card',
          preferred: true,
          note: 'Closest to Codex: FileDiff icon tile, aggregate +A/-R totals, Review pill button, muted-dir/bold-filename rows, and "+N more" expansion.',
          render: () => (
            <ScenarioPair
              render={(files, activePath, onSelect) => (
                <CodexSummaryCard files={files} activePath={activePath} onSelectFile={onSelect} />
              )}
            />
          ),
        },
        {
          id: 'b',
          label: 'Option B: Individual File Cards',
          note: 'One compact card per file in a 2-column grid with operation icons and stacked deltas. Strong for 1-3 files; taller for large turns.',
          render: () => (
            <ScenarioPair
              render={(files, activePath, onSelect) => (
                <IndividualFileCards files={files} activePath={activePath} onSelectFile={onSelect} />
              )}
            />
          ),
        },
        {
          id: 'c',
          label: 'Option C: Compact Expandable',
          note: 'Single slim header bar by default to keep long transcripts tight, expanding inline for multi-file turns and opening directly on single-file turns.',
          render: () => (
            <ScenarioPair
              render={(files, activePath, onSelect) => (
                <CompactExpandableCard files={files} activePath={activePath} onSelectFile={onSelect} />
              )}
            />
          ),
        },
      ]}
    />
  );
}
