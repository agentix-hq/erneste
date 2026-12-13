import { AssistantMessage } from '../../../components/AssistantMessage';
import { ProposalShell } from '../../components/ProposalShell';
import {
  ASSISTANT_AGENT_FIXTURE,
  ASSISTANT_MESSAGE_FIXTURE,
  ASSISTANT_USAGE_FIXTURE,
} from './fixtures';
import { EditedFilesGridVariantA } from './variant-a';
import { EditedFilesGridVariantB } from './variant-b';
import { EditedFilesGridVariantC } from './variant-c';

export function EditedFilesGridProposalPage() {
  return (
    <ProposalShell
      title="EditedFilesGrid"
      sourcePath="src/components/EditedFilesGrid.tsx"
      whereUsed="Directly below any assistant message in ChatWorkspace that created, edited, or deleted workspace files via workspace_file."
      summary="Surface per-turn workspace mutations (created, edited, deleted + line deltas) below assistant responses so clicking any file opens its tab in the right sidebar."
      issues={[
        'No per-message summary exists when an agent creates, edits, or deletes workspace files.',
        'Users have no inline visibility into line deltas (+N/-M) or one-click access from the response.',
      ]}
      before={
        <div className="space-y-3">
          <AssistantMessage
            message={ASSISTANT_MESSAGE_FIXTURE}
            agent={ASSISTANT_AGENT_FIXTURE}
            isLastAssistant
            durationSeconds={3}
            runUsage={ASSISTANT_USAGE_FIXTURE}
            onRegenerate={() => {}}
            onFork={() => {}}
          />
          <div className="rounded-md border border-dashed border-[var(--border)] px-3 py-2 text-[11px] text-[var(--muted)]">
            No Edited files section renders below assistant responses today.
          </div>
        </div>
      }
      variants={[
        {
          id: 'b',
          label: 'Option B: Pill Strip',
          preferred: true,
          note: 'Selected: minimal-height wrapping pills with status dot, path, and +N/-M counts.',
          render: () => <EditedFilesGridVariantB />,
        },
        {
          id: 'a',
          label: 'Option A: 2-Col File Grid',
          note: 'Compact 2-column grid showing filename, directory, Created/Edited/Deleted icon+label, and +N/-M counts without dominating the message column.',
          render: () => <EditedFilesGridVariantA />,
        },
        {
          id: 'c',
          label: 'Option C: Mini-Table',
          note: 'Structured single-column list with right-aligned operation badge, delta, and chevron.',
          render: () => <EditedFilesGridVariantC />,
        },
      ]}
    />
  );
}
