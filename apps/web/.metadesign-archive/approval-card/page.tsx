import { ApprovalCard } from '../../../components/ApprovalCard';
import { ProposalShell } from '../../components/ProposalShell';
import { APPROVAL_FIXTURE } from './fixtures';
import { ApprovalCardVariantB } from './variant-b';
import { ApprovalCardVariantC } from './variant-c';
import { ApprovalCardVariantD } from './variant-d';

export function ApprovalCardProposalPage() {
  return (
    <ProposalShell
      title="ApprovalCard"
      sourcePath="src/components/ApprovalCard.tsx"
      whereUsed="Inline inside ChatWorkspace when an MCP tool call triggers an ask-level permission gate."
      summary="Eliminate hardcoded dark hex colors, pill badge clutter, and oversized raw JSON blocks in the chat stream."
      issues={[
        'Hardcoded dark colors (#1e1b16, #141413, #2e2c28) break light mode and custom Erneste themes.',
        'Amber pill badge ("ask · Approval Required") + amber border + amber timer over-signals urgency.',
        'Raw JSON <pre> always expands vertically even when only 2–3 key fields matter for a decision.',
        'Deny button sits directly next to Approve without spatial separation.',
      ]}
      before={
        <ApprovalCard
          approval={APPROVAL_FIXTURE}
          onChange={() => {}}
          onError={() => {}}
        />
      }
      variants={[
        {
          id: 'd',
          label: 'Option D: Split Allow + Agent',
          preferred: true,
          note: 'Builds on Option C with a "Show details" toggle, split "Allow this time" + secondary caret popover (Allow in this session / Add to agent… / Deny), and the Edit Agent dialog with the permission auto-added and highlighted.',
          render: () => <ApprovalCardVariantD approval={APPROVAL_FIXTURE} />,
        },
        {
          id: 'c',
          label: 'Option C: Inline Bar',
          note: 'Minimizes vertical footprint in long chat threads by putting tool name, arg toggle, timer, and actions on one row.',
          render: () => <ApprovalCardVariantC approval={APPROVAL_FIXTURE} />,
        },
        {
          id: 'b',
          label: 'Option B: Param Table',
          note: 'Renders arguments as a scannable key-value table using theme tokens and a dedicated footer action bar.',
          render: () => <ApprovalCardVariantB approval={APPROVAL_FIXTURE} />,
        },
      ]}
    />
  );
}
