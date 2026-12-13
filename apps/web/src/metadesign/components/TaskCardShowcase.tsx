import { useState } from 'react';
import { TaskCard, type ScheduledTask } from '../../components/ScheduledTasksView';

const BASE_TASK: ScheduledTask = {
  id: 'task_1',
  title: 'Check dependency advisories',
  targetType: 'bot',
  targetId: 'bot_sec',
  projectId: 'proj_1',
  scheduleKind: 'cron',
  scheduleExpr: '0 9 * * 1-5',
  timezone: 'UTC',
  instructions: 'Scan lockfiles and summarize critical CVEs.',
  goalLabel: 'Security Hygiene',
  sessionMode: 'reused',
  reusedSessionId: 'sess_sec_1',
  deliveryRule: 'on_change',
  enabled: true,
  state: 'upcoming',
  nextRunAt: new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString(),
  lastRunAt: new Date(Date.now() - 21 * 60 * 60 * 1000).toISOString(),
  lastOutputHash: 'abc123',
  blockerKind: null,
  blockerMessage: null,
  createdBy: 'user',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

const STATES: Record<string, ScheduledTask> = {
  upcoming: BASE_TASK,
  needs_you: {
    ...BASE_TASK,
    id: 'task_2',
    state: 'needs_you',
    blockerKind: 'approve_once',
    blockerMessage: 'Needs permission to open a security PR on erneste/core.',
  },
  paused: {
    ...BASE_TASK,
    id: 'task_3',
    enabled: false,
    state: 'paused',
  },
  done: {
    ...BASE_TASK,
    id: 'task_4',
    scheduleKind: 'once',
    state: 'done',
    nextRunAt: null,
  },
};

export function TaskCardShowcase() {
  const [stateKey, setStateKey] = useState<keyof typeof STATES>('upcoming');

  return (
    <div className="space-y-6">
      <header className="h-auto flex-col items-start gap-1 border-b border-[var(--border)] px-0 pb-5">
        <h1 className="text-xl font-semibold tracking-tight text-[var(--text)]">TaskCard</h1>
        <p className="text-xs text-[var(--muted)]">
          Scheduled task card displaying cadence, delivery rule, blocker state, and quick actions.
        </p>
      </header>

      <div className="flex flex-wrap gap-1.5">
        {Object.keys(STATES).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setStateKey(key)}
            className={`rounded-md border px-2.5 py-1 text-xs transition-colors ${
              stateKey === key
                ? 'border-[var(--accent)] bg-[var(--card)] font-medium text-[var(--text)]'
                : 'border-[var(--border)] bg-[var(--side)] text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            {key}
          </button>
        ))}
      </div>

      <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-6">
        <div className="max-w-2xl">
          <TaskCard
            key={stateKey}
            task={STATES[stateKey]}
            targetName="Security Bot"
            onToggleEnabled={() => {}}
            onChangeDeliveryRule={() => {}}
            onDelete={() => {}}
          />
        </div>
      </div>
    </div>
  );
}
