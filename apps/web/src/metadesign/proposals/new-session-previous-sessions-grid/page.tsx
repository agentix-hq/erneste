import { ProposalShell } from '../../components/ProposalShell';
import { NewSessionFrame } from './shared';
import { PreviousSessionsGridVariantA } from './variant-a';
import { PreviousSessionsGridVariantB } from './variant-b';
import { PreviousSessionsGridVariantC } from './variant-c';
import { PreviousSessionsGridVariantD } from './variant-d';

export function NewSessionPreviousSessionsGridProposalPage() {
  return (
    <ProposalShell
      title="New Session: Previous Sessions Grid"
      sourcePath="src/components/ChatWorkspace.tsx"
      whereUsed="Directly under the chat input bar in the New Session tab (isNewChat), scoped to the currently selected Agent Profile."
      summary="Show the selected agent's previous sessions in a clean grid directly below the chat input bar so users can jump back into recent threads or start a fresh one without hunting through the left sidebar. Try switching agents in the header to see the grid update (including the empty state on Research Scout)."
      issues={[
        'The New Session tab leaves empty vertical space under the chat input bar with no context about prior work with the selected agent.',
        'Resuming a recent conversation with a specific agent requires scanning the full sidebar list across all agents.',
        'Switching agents in the New Session header gives no immediate cue of what that agent has been working on recently.',
      ]}
      before={
        <NewSessionFrame>
          {() => (
            <div className="mt-5 rounded-md border border-dashed border-[var(--border)] px-3 py-3 text-center text-[11px] text-[var(--muted)]">
              Nothing renders below the chat input bar on the New Session tab today.
            </div>
          )}
        </NewSessionFrame>
      }
      variants={[
        {
          id: 'd',
          label: 'Option D: 1/2/3-Col Card Grid',
          preferred: true,
          note: 'Responsive 1/2/3-column grid of session cards (no date grouping, no checkboxes) with title, muted snippet, relative timestamp, and subtle project/attachment/automation pills.',
          render: () => <PreviousSessionsGridVariantD />,
        },
        {
          id: 'a',
          label: 'Option A: 2-Col Compact Cards',
          note: 'Balanced 2-column grid showing status dot, title, 1-line last message snippet, model, message count, and relative time. Caps at 4 cards with an inline "Show all" toggle to keep the New Session tab uncluttered.',
          render: () => <PreviousSessionsGridVariantA />,
        },
        {
          id: 'b',
          label: 'Option B: 3-Col Dense Tiles',
          note: 'Compact 3-column tile grid (up to 6 recent sessions) with 2-line title clamp, status dot, relative timestamp, and harness footer. Maximizes above-the-fold density with minimal vertical height.',
          render: () => <PreviousSessionsGridVariantB />,
        },
        {
          id: 'c',
          label: 'Option C: Filterable Grid',
          note: '2-column grid with inline Recent / Active / Archived tabs and a quick search input, plus a 2-line snippet and hover open-arrow affordance for agents with many sessions.',
          render: () => <PreviousSessionsGridVariantC />,
        },
      ]}
    />
  );
}
