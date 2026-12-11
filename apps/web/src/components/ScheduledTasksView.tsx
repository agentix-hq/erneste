import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  Bot as BotIcon,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  FlaskConical,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { ConfirmDialog } from './ui/confirm-dialog';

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

  const stateMeta = STATE_STYLES[task.state] ?? STATE_STYLES.upcoming;

  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-4 transition-colors hover:border-white/15">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[14px] font-medium text-[var(--text)]">{task.title}</h3>
            <span
              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${stateMeta.className}`}
            >
              {stateMeta.label}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--bg)] px-2 py-0.5 text-[11px] text-[var(--muted)]">
              {task.targetType === 'bot' ? <BotIcon size={11} /> : <User size={11} />}
              {targetName ?? `${task.targetType === 'bot' ? 'Bot' : 'Agent'}: ${task.targetId.slice(0, 8)}`}
            </span>
            {task.goalLabel && (
              <span className="inline-flex items-center rounded-full border border-[var(--accent)]/30 bg-[var(--accent)]/10 px-2 py-0.5 text-[11px] text-[var(--accent)]">
                {task.goalLabel}
              </span>
            )}
            <span className="inline-flex items-center rounded-full border border-[var(--border)] bg-[var(--bg)] px-2 py-0.5 text-[11px] text-[var(--muted)]">
              session: {task.sessionMode}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[12px] text-[var(--muted)]">
            <span className="inline-flex items-center gap-1 font-mono text-[11px]">
              <Clock size={12} />
              {task.scheduleKind}: {task.scheduleExpr} ({task.timezone})
            </span>
            {task.nextRunAt && <span>Next: {formatDateTime(task.nextRunAt)}</span>}
            {task.lastRunAt && <span>Last: {formatDateTime(task.lastRunAt)}</span>}
          </div>

          {task.instructions && (
            <p className="line-clamp-2 text-[12px] text-[var(--muted)]">{task.instructions}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <select
            aria-label="Delivery rule"
            value={task.deliveryRule}
            onChange={(e) => void onChangeDeliveryRule(task, e.target.value as DeliveryRule)}
            className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-[11px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
          >
            {(Object.keys(DELIVERY_LABELS) as DeliveryRule[]).map((rule) => (
              <option key={rule} value={rule}>
                {DELIVERY_LABELS[rule]}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => void handleRunTestNow()}
            disabled={testing}
            title="Run test now (dry run, no notifications)"
            className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-[11px] text-[var(--text)] hover:bg-white/5 disabled:opacity-50"
          >
            <FlaskConical size={12} />
            {testing ? 'Testing…' : 'Run test now'}
          </button>

          <button
            type="button"
            onClick={() => void onToggleEnabled(task)}
            title={task.enabled ? 'Pause task' : 'Resume task'}
            className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-[11px] text-[var(--text)] hover:bg-white/5"
          >
            {task.enabled ? <Pause size={12} /> : <Play size={12} />}
            {task.enabled ? 'Pause' : 'Resume'}
          </button>

          {onEdit && (
            <button
              type="button"
              onClick={() => onEdit(task)}
              title="Edit task"
              className="inline-flex items-center justify-center rounded-md border border-[var(--border)] bg-[var(--bg)] p-1.5 text-[var(--muted)] hover:bg-white/5 hover:text-[var(--text)]"
            >
              <Pencil size={12} />
            </button>
          )}

          <button
            type="button"
            onClick={() => void onDelete(task)}
            title="Delete task"
            className="inline-flex items-center justify-center rounded-md border border-[var(--border)] bg-[var(--bg)] p-1.5 text-[var(--muted)] hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-300"
          >
            <Trash2 size={12} />
          </button>
        </div>
      </div>

      {/* Blocker banner when needs_you */}
      {task.state === 'needs_you' && (
        <div className="mt-3 rounded-md border border-amber-500/35 bg-amber-500/10 p-3">
          <div className="flex items-start gap-2">
            <AlertTriangle size={15} className="mt-0.5 shrink-0 text-amber-300" />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="text-[12px] font-medium text-amber-200">
                Action required{task.blockerKind ? ` (${task.blockerKind.replace('_', ' ')})` : ''}
              </div>
              <p className="text-[12px] text-amber-100/90">
                {task.blockerMessage || 'This task is paused waiting for your input or approval.'}
              </p>

              {onResolve && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={resolving}
                    onClick={() => void handleResolve('approve_once')}
                    className="rounded-md bg-[var(--accent)] px-2.5 py-1 text-[11px] font-medium text-white hover:brightness-110 disabled:opacity-50"
                  >
                    Approve once
                  </button>
                  <button
                    type="button"
                    disabled={resolving}
                    onClick={() => setShowAnswerInput((v) => !v)}
                    className="rounded-md border border-amber-400/40 bg-amber-500/15 px-2.5 py-1 text-[11px] font-medium text-amber-100 hover:bg-amber-500/25 disabled:opacity-50"
                  >
                    Answer
                  </button>
                  <button
                    type="button"
                    disabled={resolving}
                    onClick={() => void handleResolve('reconnect')}
                    className="rounded-md border border-amber-400/40 bg-transparent px-2.5 py-1 text-[11px] font-medium text-amber-100 hover:bg-amber-500/15 disabled:opacity-50"
                  >
                    Reconnect
                  </button>
                </div>
              )}

              {showAnswerInput && onResolve && (
                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="text"
                    value={answerText}
                    onChange={(e) => setAnswerText(e.target.value)}
                    placeholder="Type your answer to unblock this task…"
                    className="flex-1 rounded-md border border-amber-400/35 bg-[var(--bg)] px-2.5 py-1.5 text-[12px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={resolving || !answerText.trim()}
                    onClick={() => void handleResolve('answer')}
                    className="rounded-md bg-[var(--accent)] px-3 py-1.5 text-[11px] font-medium text-white disabled:opacity-50"
                  >
                    Send
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Inline dry-run preview */}
      {(testPreview || testError) && (
        <div
          className={`mt-3 rounded-md border p-2.5 text-[12px] ${
            testError
              ? 'border-red-500/35 bg-red-500/10 text-red-200'
              : 'border-purple-500/30 bg-purple-500/10 text-purple-100'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium">
              {testError ? 'Dry run error' : 'Dry run preview (no notification sent)'}
            </span>
            <button
              type="button"
              onClick={() => {
                setTestPreview(null);
                setTestError(null);
              }}
              className="text-[var(--muted)] hover:text-[var(--text)]"
              aria-label="Dismiss preview"
            >
              <X size={13} />
            </button>
          </div>
          <p className="mt-1 whitespace-pre-wrap font-mono text-[11px] opacity-90">
            {testError ?? testPreview}
          </p>
        </div>
      )}

      {/* Expandable Run History */}
      <div className="mt-3 border-t border-[var(--border)] pt-2">
        <button
          type="button"
          onClick={handleToggleHistory}
          className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--muted)] hover:text-[var(--text)]"
        >
          {historyOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          Run history
          {runs.length > 0 && <span className="text-[10px] opacity-75">({runs.length})</span>}
        </button>

        {historyOpen && (
          <div className="mt-2 space-y-1.5">
            {loadingRuns && <div className="text-[11px] text-[var(--muted)]">Loading runs…</div>}
            {runsError && <div className="text-[11px] text-red-300">{runsError}</div>}
            {!loadingRuns && !runsError && runs.length === 0 && (
              <div className="text-[11px] text-[var(--muted)]">No runs recorded yet.</div>
            )}
            {runs.map((run) => (
              <div
                key={run.id}
                className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[11px]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                        RUN_STATUS_STYLES[run.status] ?? RUN_STATUS_STYLES.succeeded
                      }`}
                    >
                      {run.status}
                    </span>
                    {run.missedCount > 0 && (
                      <span className="inline-flex items-center rounded-full border border-amber-500/35 bg-amber-500/15 px-2 py-0.5 text-[10px] text-amber-200">
                        missed: {run.missedCount}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] px-2 py-0.5 text-[10px] text-[var(--muted)]">
                      {run.notified ? <Bell size={10} /> : <BellOff size={10} />}
                      {run.notified ? 'notified' : 'silent'}
                    </span>
                    <span className="inline-flex items-center rounded-full border border-[var(--border)] px-2 py-0.5 text-[10px] text-[var(--muted)]">
                      compacted: {run.compacted}
                    </span>
                  </div>
                  <span className="text-[10px] text-[var(--muted)]">
                    {formatDateTime(run.startedAt)}
                  </span>
                </div>
                {(run.outputSummary || run.errorMessage) && (
                  <p className="mt-1.5 whitespace-pre-wrap text-[11px] text-[var(--muted)]">
                    {run.errorMessage ? `Error: ${run.errorMessage}` : run.outputSummary}
                  </p>
                )}
              </div>
            ))}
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
  const [deleteTarget, setDeleteTarget] = useState<ScheduledTask | null>(null);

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

  function handleDelete(task: ScheduledTask) {
    setDeleteTarget(task);
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    const res = await fetch(`/api/scheduled-tasks/${encodeURIComponent(deleteTarget.id)}`, {
      method: 'DELETE',
    });
    setDeleteTarget(null);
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
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-6 py-5 sm:px-8">
        <div>
          <h1 className="font-['Instrument_Serif',Georgia,serif] text-3xl font-normal tracking-tight text-[var(--text)]">
            Scheduled Tasks
          </h1>
          <p className="mt-0.5 text-xs text-[var(--muted)]">
            Automated schedules for Bots and Agent Profiles
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadTasks()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-xs font-medium text-[var(--muted)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
          >
            <RefreshCw size={13} />
            Refresh
          </button>
          <button
            type="button"
            onClick={openNewForm}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-white transition-opacity hover:opacity-90"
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
          <div role="alert" className="mb-4 rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-500 dark:text-red-200">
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

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={`Delete task "${deleteTarget?.title ?? ''}"?`}
        description="This permanently removes the scheduled task and stops future runs."
        confirmLabel="Delete task"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}

export default ScheduledTasksView;
