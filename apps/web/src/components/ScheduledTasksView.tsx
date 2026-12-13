import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Bot as BotIcon,
  CalendarClock,
  CheckCircle2,
  CirclePlay,
  Minus,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  RefreshCw,
  X,
} from 'lucide-react';

export type ScheduleTargetType = 'bot' | 'agent';
export type ScheduleKind = 'once' | 'interval' | 'cron';
export type SessionMode = 'fresh' | 'reused';
export type DeliveryRule = 'always' | 'on_change' | 'only_needs_you';
export type ScheduledTaskState = 'upcoming' | 'in_progress' | 'needs_you' | 'done' | 'paused';
export type TaskRunStatus = 'running' | 'succeeded' | 'failed' | 'cancelled' | 'needs_you' | 'dry_run';
export type CompactionStatus = 'yes' | 'unsupported' | 'skipped' | 'failed';
export type BlockerActionType = 'approve_once' | 'answer' | 'reconnect';

export interface ScheduledTask {
  id: string;
  title: string;
  targetType: ScheduleTargetType;
  targetId: string;
  projectId: string | null;
  scheduleKind: ScheduleKind;
  scheduleExpr: string;
  timezone: string;
  instructions: string;
  goalLabel: string | null;
  sessionMode: SessionMode;
  reusedSessionId: string | null;
  deliveryRule: DeliveryRule;
  enabled: boolean;
  state: ScheduledTaskState;
  nextRunAt: string | null;
  lastRunAt: string | null;
  lastOutputHash: string | null;
  blockerKind: BlockerActionType | null;
  blockerMessage: string | null;
  createdBy: 'user' | 'bot';
  createdAt: string;
  updatedAt: string;
}

export interface TaskRun {
  id: string;
  taskId: string;
  sessionId: string | null;
  status: TaskRunStatus;
  missedCount: number;
  notified: boolean;
  compacted: CompactionStatus;
  outputSummary: string | null;
  errorMessage: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface TaskCardProps {
  task: ScheduledTask;
  targetName?: string;
  onToggleEnabled: (task: ScheduledTask) => Promise<void> | void;
  onChangeDeliveryRule: (task: ScheduledTask, rule: DeliveryRule) => Promise<void> | void;
  onEdit?: (task: ScheduledTask) => void;
  onDelete: (task: ScheduledTask) => Promise<void> | void;
  onRunTest?: (task: ScheduledTask) => Promise<{ preview?: string; outputSummary?: string | null } | void>;
  onResolve?: (taskId: string, action: BlockerActionType, answerText?: string) => Promise<void> | void;
  runsEndpoint?: string;
}

const DELIVERY_LABELS: Record<DeliveryRule, string> = {
  always: 'Always notify',
  on_change: 'Only on change',
  only_needs_you: 'Only when you need me',
};

const STATE_STYLES: Record<ScheduledTaskState, { label: string; className: string }> = {
  needs_you: {
    label: 'Needs you',
    className: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  },
  in_progress: {
    label: 'In progress',
    className: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  },
  upcoming: {
    label: 'Upcoming',
    className: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  },
  done: {
    label: 'Done',
    className: 'bg-white/10 text-[var(--muted)] border-[var(--border)]',
  },
  paused: {
    label: 'Paused',
    className: 'bg-white/5 text-[var(--muted)] border-[var(--border)]',
  },
};

const RUN_STATUS_STYLES: Record<TaskRunStatus, string> = {
  running: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  succeeded: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  failed: 'bg-red-500/15 text-red-300 border-red-500/30',
  cancelled: 'bg-white/10 text-[var(--muted)] border-[var(--border)]',
  needs_you: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  dry_run: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
};

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function TaskCard({
  task,
  targetName,
  onToggleEnabled,
  onChangeDeliveryRule,
  onEdit,
  onDelete,
  onRunTest,
  onResolve,
  runsEndpoint,
}: TaskCardProps) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const [runs, setRuns] = useState<TaskRun[]>([]);
  const [loadingRuns, setLoadingRuns] = useState(false);
  const [runsError, setRunsError] = useState<string | null>(null);

  const [testing, setTesting] = useState(false);
  const [testPreview, setTestPreview] = useState<string | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  const [showAnswerInput, setShowAnswerInput] = useState(false);
  const [answerText, setAnswerText] = useState('');
  const [resolving, setResolving] = useState(false);

  const loadRuns = useCallback(async () => {
    setLoadingRuns(true);
    setRunsError(null);
    try {
      const url = runsEndpoint ?? `/api/scheduled-tasks/${encodeURIComponent(task.id)}/runs`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Failed to load run history (${res.status})`);
      const data = (await res.json()) as TaskRun[] | { runs?: TaskRun[] };
      setRuns(Array.isArray(data) ? data : (data.runs ?? []));
    } catch (err) {
      setRunsError(err instanceof Error ? err.message : 'Failed to load runs');
    } finally {
      setLoadingRuns(false);
    }
  }, [runsEndpoint, task.id]);

  function handleToggleHistory() {
    const next = !historyOpen;
    setHistoryOpen(next);
    if (next) {
      void loadRuns();
    }
  }

  async function handleRunTestNow() {
    setTesting(true);
    setTestError(null);
    try {
      if (onRunTest) {
        const result = await onRunTest(task);
        const preview = result?.preview ?? result?.outputSummary ?? 'Dry run completed (no notifications sent).';
        setTestPreview(preview);
      } else {
        const res = await fetch(`/api/scheduled-tasks/${encodeURIComponent(task.id)}/run-now`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dryRun: true }),
        });
        if (!res.ok) throw new Error(`Dry run failed (${res.status})`);
        const data = (await res.json()) as {
          preview?: string;
          outputSummary?: string | null;
          run?: { outputSummary?: string | null };
        };
        setTestPreview(
          data.preview ??
            data.outputSummary ??
            data.run?.outputSummary ??
            'Dry run completed (no notifications sent).',
        );
      }
      if (historyOpen) {
        void loadRuns();
      }
    } catch (err) {
      setTestError(err instanceof Error ? err.message : 'Test run failed');
    } finally {
      setTesting(false);
    }
  }

  async function handleResolve(action: BlockerActionType) {
    if (!onResolve) return;
    setResolving(true);
    try {
      await onResolve(task.id, action, action === 'answer' ? answerText.trim() : undefined);
      setShowAnswerInput(false);
      setAnswerText('');
    } finally {
      setResolving(false);
    }
  }

  const [menuOpen, setMenuOpen] = useState(false);

  const statusDot =
    task.state === 'needs_you'
      ? 'bg-amber-400'
      : !task.enabled || task.state === 'paused'
        ? 'bg-[var(--muted)]'
        : 'bg-emerald-400';

  const statusLabel =
    task.state === 'needs_you'
      ? 'needs you'
      : !task.enabled || task.state === 'paused'
        ? 'paused'
        : task.state.replaceAll('_', ' ');

  const displayTarget =
    targetName ?? `${task.targetType === 'bot' ? 'Bot' : 'Agent'}: ${task.targetId.slice(0, 8)}`;

  void onChangeDeliveryRule;
  void onResolve;
  void showAnswerInput;
  void answerText;
  void resolving;
  void handleResolve;

  return (
    <div className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--card)] p-3.5 text-xs">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-medium text-[var(--text)]">{task.title}</div>
          {task.instructions && (
            <p className="mt-0.5 text-[11px] text-[var(--muted)]">{task.instructions}</p>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={testing}
            onClick={() => void handleRunTestNow()}
            aria-label="Run task now"
            title="Run now"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] hover:border-[var(--accent)] disabled:opacity-45"
          >
            <Play size={12} />
          </button>
          <button
            type="button"
            onClick={() => void onToggleEnabled(task)}
            aria-label={task.enabled ? 'Disable task' : 'Enable task'}
            title={task.enabled ? 'Disable task' : 'Enable task'}
            className={`inline-flex h-7 w-7 items-center justify-center rounded-md border transition-colors ${
              task.enabled
                ? 'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--text)]'
                : 'border-[var(--accent)]/60 bg-[var(--accent)]/10 text-[var(--accent)]'
            }`}
          >
            {task.enabled ? <Pause size={12} /> : <CirclePlay size={12} />}
          </button>
          <div className="relative">
            <button
              type="button"
              aria-label="Task options"
              aria-expanded={menuOpen}
              title="More options"
              onClick={() => setMenuOpen((v) => !v)}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--text)]"
            >
              <MoreHorizontal size={13} />
            </button>
            {menuOpen && (
              <div className="absolute right-0 top-full z-20 mt-1 w-36 overflow-hidden rounded-md border border-[var(--border)] bg-[var(--side)] p-1 shadow-lg">
                {onEdit && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onEdit(task);
                    }}
                    className="flex w-full items-center rounded px-2 py-1.5 text-left text-[11px] text-[var(--text)] hover:bg-[var(--card)]"
                  >
                    Edit task…
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    void onDelete(task);
                  }}
                  className="flex w-full items-center rounded px-2 py-1.5 text-left text-[11px] text-red-400 hover:bg-[var(--card)]"
                >
                  Delete task
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[10px] text-[var(--muted)]">
        <span>
          {task.scheduleKind}: {task.scheduleExpr}
        </span>
        <span>next: {task.enabled ? formatDateTime(task.nextRunAt) : 'paused'}</span>
        <span>target: {displayTarget}</span>
        <span>notify: {task.deliveryRule}</span>
      </div>

      {(testPreview || testError) && (
        <div
          className={`rounded border px-2.5 py-1.5 font-mono text-[11px] ${
            testError
              ? 'border-red-500/30 bg-red-500/10 text-red-300'
              : 'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)]'
          }`}
        >
          {testError ?? testPreview}
        </div>
      )}

      <div className="space-y-1 pt-0.5">
        <div>
          <a
            href={task.reusedSessionId ? `#session-${task.reusedSessionId}` : '#latest-run'}
            onClick={(e) => {
              if (!task.reusedSessionId) e.preventDefault();
            }}
            className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text)] underline decoration-[var(--border)] underline-offset-2 hover:decoration-[var(--accent)]"
          >
            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusDot}`} />
            <span>Latest run</span>
            <span className="text-[var(--muted)]">
              · {statusLabel}
              {task.lastRunAt ? ` · ${formatDateTime(task.lastRunAt)}` : ''}
            </span>
            <ArrowUpRight size={11} className="text-[var(--muted)]" />
          </a>
        </div>

        <div>
          <button
            type="button"
            onClick={handleToggleHistory}
            className="inline-flex items-center gap-1 text-[11px] text-[var(--muted)] hover:text-[var(--text)]"
          >
            {historyOpen ? <Minus size={11} /> : <Plus size={11} />}
            <span>{historyOpen ? 'Hide runs' : 'More runs'}</span>
          </button>
        </div>

        {historyOpen && (
          <div className="max-h-20 space-y-1 overflow-y-auto pr-1 pt-0.5">
            {loadingRuns && <div className="text-[11px] text-[var(--muted)]">Loading runs…</div>}
            {runsError && <div className="text-[11px] text-red-300">{runsError}</div>}
            {!loadingRuns && !runsError && runs.length === 0 && (
              <div className="text-[11px] text-[var(--muted)]">No runs recorded yet.</div>
            )}
            {runs.map((run) => {
              const dot =
                run.status === 'failed'
                  ? 'bg-red-400'
                  : run.status === 'needs_you'
                    ? 'bg-amber-400'
                    : 'bg-emerald-400';
              return (
                <a
                  key={run.id}
                  href={run.sessionId ? `#session-${run.sessionId}` : '#run'}
                  onClick={(e) => {
                    if (!run.sessionId) e.preventDefault();
                  }}
                  className="flex items-center gap-1.5 text-[11px] text-[var(--muted)] hover:text-[var(--text)]"
                >
                  <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dot}`} />
                  <span className="shrink-0 text-[var(--text)] underline decoration-[var(--border)] underline-offset-2">
                    {formatDateTime(run.startedAt)}
                  </span>
                  <span className="min-w-0 truncate">
                    · {run.errorMessage ? `Error: ${run.errorMessage}` : (run.outputSummary ?? run.status)}
                  </span>
                  <ArrowUpRight size={10} className="shrink-0 opacity-70" />
                </a>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

interface TaskFormState {
  title: string;
  targetType: ScheduleTargetType;
  targetId: string;
  scheduleKind: ScheduleKind;
  scheduleExpr: string;
  timezone: string;
  instructions: string;
  goalLabel: string;
  sessionMode: SessionMode;
  deliveryRule: DeliveryRule;
}

const DEFAULT_FORM: TaskFormState = {
  title: '',
  targetType: 'agent',
  targetId: '',
  scheduleKind: 'cron',
  scheduleExpr: '0 9 * * *',
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  instructions: '',
  goalLabel: '',
  sessionMode: 'fresh',
  deliveryRule: 'on_change',
};

export interface ScheduledTasksViewProps {
  bots?: Array<{ id: string; name: string }>;
  agents?: Array<{ id: string; name: string }>;
}

export function ScheduledTasksView({ bots = [], agents = [] }: ScheduledTasksViewProps) {
  const [tasks, setTasks] = useState<ScheduledTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [targetFilter, setTargetFilter] = useState<'all' | ScheduleTargetType>('all');
  const [stateFilter, setStateFilter] = useState<'all' | ScheduledTaskState>('all');
  const [goalFilter, setGoalFilter] = useState<string>('all');

  const [showForm, setShowForm] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [form, setForm] = useState<TaskFormState>(DEFAULT_FORM);
  const [saving, setSaving] = useState(false);

  const targetNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of bots) map.set(`bot:${b.id}`, b.name);
    for (const a of agents) map.set(`agent:${a.id}`, a.name);
    return map;
  }, [bots, agents]);

  const loadTasks = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/scheduled-tasks');
      if (!res.ok) throw new Error(`Failed to load scheduled tasks (${res.status})`);
      const data = (await res.json()) as ScheduledTask[] | { tasks?: ScheduledTask[] };
      setTasks(Array.isArray(data) ? data : (data.tasks ?? []));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load scheduled tasks');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTasks();
  }, [loadTasks]);

  const goalLabels = useMemo(() => {
    const set = new Set<string>();
    for (const t of tasks) {
      if (t.goalLabel) set.add(t.goalLabel);
    }
    return Array.from(set).sort();
  }, [tasks]);

  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (targetFilter !== 'all' && t.targetType !== targetFilter) return false;
      if (stateFilter !== 'all' && t.state !== stateFilter) return false;
      if (goalFilter !== 'all' && t.goalLabel !== goalFilter) return false;
      return true;
    });
  }, [tasks, targetFilter, stateFilter, goalFilter]);

  function openNewForm() {
    const defaultTargetType: ScheduleTargetType = bots.length > 0 ? 'bot' : 'agent';
    const defaultTargetId =
      defaultTargetType === 'bot' ? (bots[0]?.id ?? '') : (agents[0]?.id ?? '');
    setEditingTaskId(null);
    setForm({
      ...DEFAULT_FORM,
      targetType: defaultTargetType,
      targetId: defaultTargetId,
    });
    setShowForm(true);
  }

  function openEditForm(task: ScheduledTask) {
    setEditingTaskId(task.id);
    setForm({
      title: task.title,
      targetType: task.targetType,
      targetId: task.targetId,
      scheduleKind: task.scheduleKind,
      scheduleExpr: task.scheduleExpr,
      timezone: task.timezone,
      instructions: task.instructions,
      goalLabel: task.goalLabel ?? '',
      sessionMode: task.sessionMode,
      deliveryRule: task.deliveryRule,
    });
    setShowForm(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.title.trim() || !form.targetId.trim() || !form.scheduleExpr.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const payload = {
        title: form.title.trim(),
        targetType: form.targetType,
        targetId: form.targetId.trim(),
        scheduleKind: form.scheduleKind,
        scheduleExpr: form.scheduleExpr.trim(),
        timezone: form.timezone.trim() || 'UTC',
        instructions: form.instructions.trim(),
        goalLabel: form.goalLabel.trim() || null,
        sessionMode: form.sessionMode,
        deliveryRule: form.deliveryRule,
      };
      const url = editingTaskId
        ? `/api/scheduled-tasks/${encodeURIComponent(editingTaskId)}`
        : '/api/scheduled-tasks';
      const method = editingTaskId ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error(`Failed to save task (${res.status})`);
      setShowForm(false);
      setEditingTaskId(null);
      await loadTasks();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save task');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleEnabled(task: ScheduledTask) {
    const res = await fetch(`/api/scheduled-tasks/${encodeURIComponent(task.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: !task.enabled }),
    });
    if (res.ok) await loadTasks();
  }

  async function handleChangeDeliveryRule(task: ScheduledTask, deliveryRule: DeliveryRule) {
    const res = await fetch(`/api/scheduled-tasks/${encodeURIComponent(task.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deliveryRule }),
    });
    if (res.ok) await loadTasks();
  }

  async function handleDelete(task: ScheduledTask) {
    const res = await fetch(`/api/scheduled-tasks/${encodeURIComponent(task.id)}`, {
      method: 'DELETE',
    });
    if (res.ok) await loadTasks();
  }

  async function handleResolve(taskId: string, action: BlockerActionType, answerText?: string) {
    const task = tasks.find((t) => t.id === taskId);
    const url =
      task?.targetType === 'bot'
        ? `/api/bots/${encodeURIComponent(task.targetId)}/tasks/${encodeURIComponent(taskId)}/resolve`
        : `/api/scheduled-tasks/${encodeURIComponent(taskId)}/resolve`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, answer: answerText }),
    });
    if (res.ok) await loadTasks();
  }

  const targetOptions = form.targetType === 'bot' ? bots : agents;

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--bg)] text-[var(--text)]">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-6 py-4">
        <div className="flex items-center gap-2.5">
          <CalendarClock size={20} className="text-[var(--accent)]" />
          <div>
            <h1 className="text-[16px] font-semibold">Scheduled Tasks</h1>
            <p className="text-[12px] text-[var(--muted)]">
              Automated schedules for Bots and Agent Profiles
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadTasks()}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-[12px] text-[var(--muted)] hover:text-[var(--text)]"
          >
            <RefreshCw size={13} />
            Refresh
          </button>
          <button
            type="button"
            onClick={openNewForm}
            className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-3 py-1.5 text-[12px] font-medium text-white hover:brightness-110"
          >
            <Plus size={14} />
            New Scheduled Task
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-3 border-b border-[var(--border)] bg-[var(--side)]/50 px-6 py-2.5">
        <div className="inline-flex rounded-md border border-[var(--border)] bg-[var(--bg)] p-0.5 text-[12px]">
          {(['all', 'bot', 'agent'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTargetFilter(t)}
              className={`rounded px-2.5 py-1 capitalize ${
                targetFilter === t
                  ? 'bg-[var(--card)] font-medium text-[var(--text)]'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              {t === 'all' ? 'All' : t === 'bot' ? 'Bots' : 'Agents'}
            </button>
          ))}
        </div>

        <select
          aria-label="Filter by state"
          value={stateFilter}
          onChange={(e) => setStateFilter(e.target.value as 'all' | ScheduledTaskState)}
          className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-[12px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
        >
          <option value="all">All states</option>
          <option value="needs_you">Needs you</option>
          <option value="in_progress">In progress</option>
          <option value="upcoming">Upcoming</option>
          <option value="paused">Paused</option>
          <option value="done">Done</option>
        </select>

        {goalLabels.length > 0 && (
          <select
            aria-label="Filter by goal label"
            value={goalFilter}
            onChange={(e) => setGoalFilter(e.target.value)}
            className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-[12px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
          >
            <option value="all">All goals</option>
            {goalLabels.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-6 py-4">
        {error && (
          <div className="mb-4 rounded-md border border-red-500/35 bg-red-500/10 px-3 py-2 text-[12px] text-red-200">
            {error}
          </div>
        )}

        {/* Inline Create / Edit Form */}
        {showForm && (
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="mb-5 rounded-lg border border-[var(--border)] bg-[var(--card)] p-4 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-[14px] font-medium">
                {editingTaskId ? 'Edit Scheduled Task' : 'New Scheduled Task'}
              </h2>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="text-[var(--muted)] hover:text-[var(--text)]"
                aria-label="Close form"
              >
                <X size={15} />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-[12px] text-[var(--muted)]">
                Title
                <input
                  required
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="Daily inbox triage"
                  className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[13px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-1 text-[12px] text-[var(--muted)]">
                Goal label (optional)
                <input
                  value={form.goalLabel}
                  onChange={(e) => setForm({ ...form, goalLabel: e.target.value })}
                  placeholder="e.g. monitoring, digest"
                  className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[13px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-1 text-[12px] text-[var(--muted)]">
                Target type
                <select
                  value={form.targetType}
                  onChange={(e) => {
                    const nextType = e.target.value as ScheduleTargetType;
                    const nextList = nextType === 'bot' ? bots : agents;
                    setForm({
                      ...form,
                      targetType: nextType,
                      targetId: nextList[0]?.id ?? '',
                    });
                  }}
                  className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[13px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
                >
                  <option value="bot">Bot</option>
                  <option value="agent">Agent Profile</option>
                </select>
              </label>

              <label className="flex flex-col gap-1 text-[12px] text-[var(--muted)]">
                Target
                {targetOptions.length > 0 ? (
                  <select
                    required
                    value={form.targetId}
                    onChange={(e) => setForm({ ...form, targetId: e.target.value })}
                    className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[13px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
                  >
                    {targetOptions.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    required
                    value={form.targetId}
                    onChange={(e) => setForm({ ...form, targetId: e.target.value })}
                    placeholder="Target ID"
                    className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[13px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
                  />
                )}
              </label>

              <label className="flex flex-col gap-1 text-[12px] text-[var(--muted)]">
                Schedule kind
                <select
                  value={form.scheduleKind}
                  onChange={(e) => setForm({ ...form, scheduleKind: e.target.value as ScheduleKind })}
                  className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[13px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
                >
                  <option value="cron">Cron</option>
                  <option value="interval">Interval</option>
                  <option value="once">Once</option>
                </select>
              </label>

              <label className="flex flex-col gap-1 text-[12px] text-[var(--muted)]">
                Schedule expression
                <input
                  required
                  value={form.scheduleExpr}
                  onChange={(e) => setForm({ ...form, scheduleExpr: e.target.value })}
                  placeholder={
                    form.scheduleKind === 'cron'
                      ? '0 9 * * *'
                      : form.scheduleKind === 'interval'
                        ? '30m'
                        : '2026-12-31T09:00:00Z'
                  }
                  className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 font-mono text-[12px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-1 text-[12px] text-[var(--muted)]">
                Timezone
                <input
                  value={form.timezone}
                  onChange={(e) => setForm({ ...form, timezone: e.target.value })}
                  placeholder="UTC"
                  className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[13px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
                />
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1 text-[12px] text-[var(--muted)]">
                  Session mode
                  <select
                    value={form.sessionMode}
                    onChange={(e) => setForm({ ...form, sessionMode: e.target.value as SessionMode })}
                    className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[13px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
                  >
                    <option value="fresh">Fresh</option>
                    <option value="reused">Reused</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1 text-[12px] text-[var(--muted)]">
                  Delivery rule
                  <select
                    value={form.deliveryRule}
                    onChange={(e) => setForm({ ...form, deliveryRule: e.target.value as DeliveryRule })}
                    className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[13px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
                  >
                    <option value="always">Always notify</option>
                    <option value="on_change">Only on change</option>
                    <option value="only_needs_you">Only when you need me</option>
                  </select>
                </label>
              </div>
            </div>

            <label className="flex flex-col gap-1 text-[12px] text-[var(--muted)]">
              Instructions
              <textarea
                rows={3}
                value={form.instructions}
                onChange={(e) => setForm({ ...form, instructions: e.target.value })}
                placeholder="What should be done on each run?"
                className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[13px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
              />
            </label>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="rounded-md border border-[var(--border)] px-3 py-1.5 text-[12px] text-[var(--muted)] hover:text-[var(--text)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-md bg-[var(--accent)] px-3 py-1.5 text-[12px] font-medium text-white hover:brightness-110 disabled:opacity-50"
              >
                {saving ? 'Saving…' : editingTaskId ? 'Save changes' : 'Create task'}
              </button>
            </div>
          </form>
        )}

        {/* Task list */}
        {loading ? (
          <div className="py-12 text-center text-[13px] text-[var(--muted)]">
            Loading scheduled tasks…
          </div>
        ) : filteredTasks.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[var(--border)] py-14 text-center">
            <CheckCircle2 size={24} className="mb-2 text-[var(--muted)]" />
            <p className="text-[13px] text-[var(--text)]">No scheduled tasks match these filters</p>
            <p className="mt-1 text-[12px] text-[var(--muted)]">
              Create a scheduled task to automate recurring or one-off runs.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredTasks.map((task) => (
              <TaskCard
                key={task.id}
                task={task}
                targetName={targetNameMap.get(`${task.targetType}:${task.targetId}`)}
                onToggleEnabled={handleToggleEnabled}
                onChangeDeliveryRule={handleChangeDeliveryRule}
                onEdit={openEditForm}
                onDelete={handleDelete}
                onResolve={handleResolve}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default ScheduledTasksView;
