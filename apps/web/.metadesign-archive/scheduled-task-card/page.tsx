import { TaskCard } from '../../../components/ScheduledTasksView';
import { ProposalShell } from '../../components/ProposalShell';
import { TASK_FIXTURE } from './fixtures';
import { TaskCardVariantA } from './variant-a';
import { TaskCardVariantB } from './variant-b';
import { TaskCardVariantC } from './variant-c';

export function ScheduledTaskCardProposalPage() {
  return (
    <ProposalShell
      title="TaskCard"
      sourcePath="src/components/ScheduledTasksView.tsx"
      whereUsed="Each row inside ScheduledTasksView and inside BotWorkspace for recurring/one-off bot & agent tasks."
      summary="Eliminate metadata badge soup, nested boxes, and competing icon buttons on scheduled tasks."
      issues={[
        'Stacks state pill, target pill, goal pill, cron pill, and delivery dropdown into a noisy header.',
        'Blocker resolution box nests a second bordered card inside the task card.',
        'Hard to scan 10+ scheduled tasks at once because each card consumes ~180px of height.',
      ]}
      before={
        <TaskCard
          task={TASK_FIXTURE}
          targetName="Security Bot"
          onToggleEnabled={() => {}}
          onChangeDeliveryRule={() => {}}
          onDelete={() => {}}
        />
      }
      variants={[
        {
          id: 'b',
          label: 'Option B: Split Spec',
          preferred: true,
          note: 'Overview-first layout: task spec and properties on the left, a status-dotted link to the most recent run session underneath, and Run/Pause controls on the right (blocker triage stays in Notifications).',
          render: () => <TaskCardVariantB task={TASK_FIXTURE} />,
        },
        {
          id: 'a',
          label: 'Option A: Flat Row',
          note: 'Replaces bordered card + pills with a clean divider row, inline metadata line, and 2px left-rail blocker.',
          render: () => <TaskCardVariantA task={TASK_FIXTURE} />,
        },
        {
          id: 'c',
          label: 'Option C: Cron Table',
          note: 'Tabular row layout optimized for scanning cadence, state, and actions across many scheduled tasks.',
          render: () => <TaskCardVariantC task={TASK_FIXTURE} />,
        },
      ]}
    />
  );
}
