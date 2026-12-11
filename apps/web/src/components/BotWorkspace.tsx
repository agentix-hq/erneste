import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bot as BotIcon,
  CalendarClock,
  GitBranch,
  MessageSquare,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  RefreshCw,
  Send,
  Settings2,
  Square,
  X,
} from 'lucide-react';
import { HatIcon } from './HatIcon';
import { MarkdownRenderer } from './MarkdownRenderer';
import { ConfirmDialog } from './ui/confirm-dialog';
import type { Project } from '../lib/api';
import {
  TaskCard,
  type BlockerActionType,
  type DeliveryRule,
  type ScheduleKind,
  type ScheduledTask,
  type SessionMode,
} from './ScheduledTasksView';

export type HarnessType = 'opencode' | 'antigravity' | 'codex' | 'fx' | 'pi' | 'claude';
export type ContextTier = 'compact' | 'standard' | 'full';
export type BotSubagentStatus = 'running' | 'waiting' | 'completed' | 'stopped' | 'failed';

export interface Bot {
  id: string;
  name: string;
  description: string;
  hatColor: string;
  hatGlyph: string;
  projectId: string | null;
  agentProfileId: string | null;
  defaultHarness: HarnessType;
  defaultModel: string;
  contextTier: ContextTier;
  instructions: string;
  allowedTools: string[];
  mainSessionId: string;
  maxConcurrentSubagents: number;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BotSubagentThread {
  id: string;
  botId: string;
  sessionId: string;
  title: string;
  status: BotSubagentStatus;
  allowedTools: string[];
  summary: string | null;
  createdAt: string;
  updatedAt: string;
}

interface SessionMessage {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  createdAt: string;
}

export interface BotWorkspaceProps {
  bot: Bot;
  projects?: Project[];
  onEditBot: () => void;
  onRefreshBots: () => void;
}

const SUBAGENT_STATUS_STYLES: Record<BotSubagentStatus, string> = {
  running: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  waiting: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  completed: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  stopped: 'bg-white/10 text-[var(--muted)] border-[var(--border)]',
  failed: 'bg-red-500/15 text-red-300 border-red-500/30',
};

export function BotWorkspace({ bot, projects = [], onEditBot, onRefreshBots }: BotWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<'session' | 'tasks'>('session');
  const [deleteTaskTarget, setDeleteTaskTarget] = useState<ScheduledTask | null>(null);
  const linkedProject = bot.projectId ? projects.find((p) => p.id === bot.projectId) : undefined;

  // Session tab state
  const [messages, setMessages] = useState<SessionMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [composerText, setComposerText] = useState('');
  const [sendingMessage, setSendingMessage] = useState(false);

  // Subagents right panel state
  const [panelOpen, setPanelOpen] = useState(true);
  const [subagents, setSubagents] = useState<BotSubagentThread[]>([]);
  const [loadingSubagents, setLoadingSubagents] = useState(false);
  const [selectedSubagentId, setSelectedSubagentId] = useState<string | null>(null);
  const [subagentMessages, setSubagentMessages] = useState<SessionMessage[]>([]);
  const [loadingSubagentMessages, setLoadingSubagentMessages] = useState(false);
  const [steerText, setSteerText] = useState('');
  const [steering, setSteering] = useState(false);
  const [showSpawnForm, setShowSpawnForm] = useState(false);
  const [spawnTitle, setSpawnTitle] = useState('');
  const [spawnPrompt, setSpawnPrompt] = useState('');
  const [spawning, setSpawning] = useState(false);

  // Tasks tab state
  const [tasks, setTasks] = useState<ScheduledTask[]>([]);
  const [loadingTasks, setLoadingTasks] = useState(false);
  const [goalFilter, setGoalFilter] = useState<string>('all');
  const [showNewTask, setShowNewTask] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskScheduleKind, setNewTaskScheduleKind] = useState<ScheduleKind>('cron');
  const [newTaskScheduleExpr, setNewTaskScheduleExpr] = useState('0 9 * * *');
  const [newTaskTimezone, setNewTaskTimezone] = useState(
    Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  );
  const [newTaskGoalLabel, setNewTaskGoalLabel] = useState('');
  const [newTaskSessionMode, setNewTaskSessionMode] = useState<SessionMode>('fresh');
  const [newTaskDeliveryRule, setNewTaskDeliveryRule] = useState<DeliveryRule>('on_change');
  const [newTaskInstructions, setNewTaskInstructions] = useState('');
  const [creatingTask, setCreatingTask] = useState(false);

  const selectedSubagent = useMemo(
    () => subagents.find((s) => s.id === selectedSubagentId) ?? null,
    [subagents, selectedSubagentId],
  );

  const loadMainSession = useCallback(async () => {
    setLoadingMessages(true);
    try {
      const res = await fetch(`/api/sessions/${encodeURIComponent(bot.mainSessionId)}`);
      if (!res.ok) return;
      const data = (await res.json()) as { messages?: SessionMessage[] } | SessionMessage[];
      setMessages(Array.isArray(data) ? data : (data.messages ?? []));
    } finally {
      setLoadingMessages(false);
    }
  }, [bot.mainSessionId]);

  const loadSubagents = useCallback(async () => {
    setLoadingSubagents(true);
    try {
      const res = await fetch(`/api/bots/${encodeURIComponent(bot.id)}/subagents`);
      if (!res.ok) return;
      const data = (await res.json()) as BotSubagentThread[] | { subagents?: BotSubagentThread[] };
      setSubagents(Array.isArray(data) ? data : (data.subagents ?? []));
    } finally {
      setLoadingSubagents(false);
    }
  }, [bot.id]);

  const loadSubagentMessages = useCallback(
    async (subagentId: string) => {
      setLoadingSubagentMessages(true);
      try {
        const res = await fetch(
          `/api/bots/${encodeURIComponent(bot.id)}/subagents/${encodeURIComponent(subagentId)}/messages`,
        );
        if (!res.ok) return;
        const data = (await res.json()) as SessionMessage[] | { messages?: SessionMessage[] };
        setSubagentMessages(Array.isArray(data) ? data : (data.messages ?? []));
      } finally {
        setLoadingSubagentMessages(false);
      }
    },
    [bot.id],
  );

  const loadBotTasks = useCallback(async () => {
    setLoadingTasks(true);
    try {
      const res = await fetch(`/api/bots/${encodeURIComponent(bot.id)}/tasks`);
      if (!res.ok) return;
      const data = (await res.json()) as ScheduledTask[] | { tasks?: ScheduledTask[] };
      setTasks(Array.isArray(data) ? data : (data.tasks ?? []));
    } finally {
      setLoadingTasks(false);
    }
  }, [bot.id]);

  useEffect(() => {
    setSelectedSubagentId(null);
    setSubagentMessages([]);
    void loadMainSession();
    void loadSubagents();
    void loadBotTasks();
  }, [bot.id, loadMainSession, loadSubagents, loadBotTasks]);

  useEffect(() => {
    if (selectedSubagentId) {
      void loadSubagentMessages(selectedSubagentId);
    }
  }, [selectedSubagentId, loadSubagentMessages]);

  async function handleSendMainMessage(e: React.FormEvent) {
    e.preventDefault();
    const content = composerText.trim();
    if (!content || sendingMessage) return;
    setSendingMessage(true);
    setComposerText('');
    try {
      const res = await fetch(`/api/sessions/${encodeURIComponent(bot.mainSessionId)}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content }),
      });
      if (res.ok) {
        await loadMainSession();
        await loadSubagents();
      } else {
        setComposerText(content);
      }
    } catch {
      setComposerText(content);
    } finally {
      setSendingMessage(false);
    }
  }

  async function handleSpawnSubagent(e: React.FormEvent) {
    e.preventDefault();
    if (!spawnTitle.trim() || spawning) return;
    setSpawning(true);
    try {
      const res = await fetch(`/api/bots/${encodeURIComponent(bot.id)}/subagents`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: spawnTitle.trim(),
          prompt: spawnPrompt.trim() || undefined,
        }),
      });
      if (res.ok) {
        const created = (await res.json()) as BotSubagentThread;
        setSpawnTitle('');
        setSpawnPrompt('');
        setShowSpawnForm(false);
        await loadSubagents();
        if (created?.id) {
          setSelectedSubagentId(created.id);
        }
      }
    } finally {
      setSpawning(false);
    }
  }

  async function handleSteerSubagent(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedSubagentId || !steerText.trim() || steering) return;
    setSteering(true);
    const content = steerText.trim();
    setSteerText('');
    try {
      const res = await fetch(
        `/api/bots/${encodeURIComponent(bot.id)}/subagents/${encodeURIComponent(selectedSubagentId)}/messages`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ content }),
        },
      );
      if (res.ok) {
        await loadSubagentMessages(selectedSubagentId);
        await loadSubagents();
      }
    } finally {
      setSteering(false);
    }
  }

  async function handleStopSubagent(subagentId: string) {
    const res = await fetch(
      `/api/bots/${encodeURIComponent(bot.id)}/subagents/${encodeURIComponent(subagentId)}/stop`,
      { method: 'POST' },
    );
    if (res.ok) {
      await loadSubagents();
    }
  }

  // Task actions
  const goalLabels = useMemo(() => {
    const set = new Set<string>();
    for (const t of tasks) {
      if (t.goalLabel) set.add(t.goalLabel);
    }
    return Array.from(set).sort();
  }, [tasks]);

  const filteredTasks = useMemo(() => {
    if (goalFilter === 'all') return tasks;
    return tasks.filter((t) => t.goalLabel === goalFilter);
  }, [tasks, goalFilter]);

  const groupedTasks = useMemo(() => {
    return {
      needs_you: filteredTasks.filter((t) => t.state === 'needs_you'),
      upcoming: filteredTasks.filter((t) => t.state === 'upcoming'),
      in_progress: filteredTasks.filter((t) => t.state === 'in_progress'),
      done: filteredTasks.filter((t) => t.state === 'done'),
      paused: filteredTasks.filter((t) => t.state === 'paused'),
    };
  }, [filteredTasks]);

  async function handleCreateBotTask(e: React.FormEvent) {
    e.preventDefault();
    if (!newTaskTitle.trim() || !newTaskScheduleExpr.trim() || creatingTask) return;
    setCreatingTask(true);
    try {
      const res = await fetch('/api/scheduled-tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: newTaskTitle.trim(),
          targetType: 'bot',
          targetId: bot.id,
          projectId: bot.projectId,
          scheduleKind: newTaskScheduleKind,
          scheduleExpr: newTaskScheduleExpr.trim(),
          timezone: newTaskTimezone.trim() || 'UTC',
          goalLabel: newTaskGoalLabel.trim() || null,
          sessionMode: newTaskSessionMode,
          deliveryRule: newTaskDeliveryRule,
          instructions: newTaskInstructions.trim(),
        }),
      });
      if (res.ok) {
        setNewTaskTitle('');
        setNewTaskGoalLabel('');
        setNewTaskInstructions('');
        setShowNewTask(false);
        await loadBotTasks();
      }
    } finally {
      setCreatingTask(false);
    }
  }

  async function handleToggleTask(task: ScheduledTask) {
    const res = await fetch(`/api/scheduled-tasks/${encodeURIComponent(task.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: !task.enabled }),
    });
    if (res.ok) await loadBotTasks();
  }

  async function handleDeliveryRuleChange(task: ScheduledTask, deliveryRule: DeliveryRule) {
    const res = await fetch(`/api/scheduled-tasks/${encodeURIComponent(task.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deliveryRule }),
    });
    if (res.ok) await loadBotTasks();
  }

  async function handleDeleteTask(task: ScheduledTask) {
    setDeleteTaskTarget(task);
  }

  async function confirmDeleteTask() {
    if (!deleteTaskTarget) return;
    const res = await fetch(`/api/scheduled-tasks/${encodeURIComponent(deleteTaskTarget.id)}`, {
      method: 'DELETE',
    });
    setDeleteTaskTarget(null);
    if (res.ok) await loadBotTasks();
  }

  async function handleResolveBotTask(
    taskId: string,
    action: BlockerActionType,
    answerText?: string,
  ) {
    const res = await fetch(
      `/api/bots/${encodeURIComponent(bot.id)}/tasks/${encodeURIComponent(taskId)}/resolve`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, answer: answerText }),
      },
    );
    if (res.ok) await loadBotTasks();
  }

  async function handleTestRunBotTask(task: ScheduledTask) {
    const res = await fetch(
      `/api/bots/${encodeURIComponent(bot.id)}/tasks/${encodeURIComponent(task.id)}/test-run`,
      { method: 'POST' },
    );
    if (!res.ok) throw new Error(`Test run failed (${res.status})`);
    const data = (await res.json()) as {
      preview?: string;
      outputSummary?: string | null;
      run?: { outputSummary?: string | null };
    };
    return {
      preview: data.preview ?? data.outputSummary ?? data.run?.outputSummary ?? undefined,
    };
  }

  const needsYouCount = groupedTasks.needs_you.length;

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--bg)] text-[var(--text)]">
      {/* Top Bar: Bot identity + two-tab switcher (Session | Tasks) */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-5 py-3">
        <div className="flex items-center gap-3 min-w-0">
          <HatIcon color={bot.hatColor} glyph={bot.hatGlyph} size={28} />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="truncate font-['Instrument_Serif',Georgia,serif] text-2xl font-normal leading-tight">{bot.name}</h1>
              {bot.projectId && (
                <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 text-[11px] text-[var(--muted)]">
                  <span
                    className="size-2 rounded-full"
                    style={{ backgroundColor: linkedProject?.color || 'var(--accent)' }}
                  />
                  <span>{linkedProject?.name || bot.projectId}</span>
                </span>
              )}
            </div>
            {bot.description && (
              <p className="truncate text-[12px] text-[var(--muted)]">{bot.description}</p>
            )}
          </div>
        </div>

        {/* Strict two-tab top bar: Session | Tasks */}
        <div
          role="tablist"
          aria-label="Bot workspace tabs"
          className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--side)] p-0.5 text-[12px]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'session'}
            onClick={() => setActiveTab('session')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 font-medium transition-colors ${
              activeTab === 'session'
                ? 'bg-[var(--card)] text-[var(--text)]'
                : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            <MessageSquare size={13} />
            Session
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'tasks'}
            onClick={() => setActiveTab('tasks')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 font-medium transition-colors ${
              activeTab === 'tasks'
                ? 'bg-[var(--card)] text-[var(--text)]'
                : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            <CalendarClock size={13} />
            Tasks
            {needsYouCount > 0 && (
              <span className="ml-0.5 rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300">
                {needsYouCount}
              </span>
            )}
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {activeTab === 'session' && (
            <button
              type="button"
              onClick={() => setPanelOpen((v) => !v)}
              title={panelOpen ? 'Hide subagents panel' : 'Show subagents panel'}
              className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--card)] px-2.5 py-1.5 text-[12px] text-[var(--muted)] hover:text-[var(--text)]"
            >
              {panelOpen ? <PanelRightClose size={14} /> : <PanelRightOpen size={14} />}
              <span className="hidden sm:inline">Subagents ({subagents.length})</span>
            </button>
          )}
          <button
            type="button"
            onClick={onEditBot}
            title="Bot settings"
            className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--card)] px-2.5 py-1.5 text-[12px] text-[var(--muted)] hover:text-[var(--text)]"
          >
            <Settings2 size={14} />
            <span className="hidden sm:inline">Edit</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onRefreshBots();
              void loadMainSession();
              void loadSubagents();
              void loadBotTasks();
            }}
            title="Refresh"
            className="inline-flex items-center justify-center rounded-md border border-[var(--border)] bg-[var(--card)] p-1.5 text-[var(--muted)] hover:text-[var(--text)]"
          >
            <RefreshCw size={14} />
          </button>
        </div>
      </div>

      {/* TAB 1: SESSION */}
      {activeTab === 'session' && (
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* Main Conversation Area */}
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
              {loadingMessages && messages.length === 0 ? (
                <div className="py-12 text-center text-[13px] text-[var(--muted)]">
                  Loading conversation…
                </div>
              ) : messages.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 text-center">
                  <BotIcon size={28} className="mb-2 text-[var(--muted)]" />
                  <p className="text-[13px] text-[var(--text)]">Start working with {bot.name}</p>
                  <p className="mt-1 max-w-md text-[12px] text-[var(--muted)]">
                    Send a message to the Bot&apos;s main session or spawn a subagent thread in the
                    right panel.
                  </p>
                </div>
              ) : (
                messages.map((m) => (
                  <div
                    key={m.id}
                    className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[82%] rounded-lg border px-3.5 py-2.5 text-[13px] leading-relaxed ${
                        m.role === 'user'
                          ? 'border-[var(--accent)]/40 bg-[var(--accent)]/15 text-[var(--text)]'
                          : 'border-[var(--border)] bg-[var(--card)] text-[var(--text)]'
                      }`}
                    >
                      <div className="mb-1 text-[10.5px] font-medium uppercase tracking-wider text-[var(--muted)]">
                        {m.role === 'user' ? 'You' : bot.name}
                      </div>
                      {m.role === 'assistant' ? (
                        <MarkdownRenderer text={m.content} />
                      ) : (
                        <div className="whitespace-pre-wrap">{m.content}</div>
                      )}
                    </div>
                  </div>
                ))
              )}

              {/* Short subagent summary links in main conversation */}
              {subagents.length > 0 && (
                <div className="pt-2">
                  <div className="mb-1.5 text-[11px] font-medium text-[var(--muted)]">
                    Subagent threads
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {subagents.slice(0, 6).map((sub) => (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => {
                          setPanelOpen(true);
                          setSelectedSubagentId(sub.id);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] px-2.5 py-1.5 text-[11px] text-[var(--text)] hover:border-[var(--accent)]/50"
                      >
                        <GitBranch size={12} className="text-[var(--accent)]" />
                        <span className="max-w-[180px] truncate font-medium">{sub.title}</span>
                        <span
                          className={`rounded-full border px-1.5 py-0.2 text-[10px] ${
                            SUBAGENT_STATUS_STYLES[sub.status]
                          }`}
                        >
                          {sub.status}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Main Session Composer */}
            <form
              onSubmit={(e) => void handleSendMainMessage(e)}
              className="border-t border-[var(--border)] bg-[var(--side)]/50 p-3.5"
            >
              <div className="mx-auto flex max-w-3xl items-end gap-2 rounded-xl border border-[var(--border)] bg-[var(--card)] p-2 focus-within:border-[var(--accent-border)]">
                <textarea
                  rows={1}
                  value={composerText}
                  onChange={(e) => {
                    setComposerText(e.target.value);
                    e.currentTarget.style.height = 'auto';
                    e.currentTarget.style.height = `${Math.min(e.currentTarget.scrollHeight, 160)}px`;
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      void handleSendMainMessage(e);
                    }
                  }}
                  placeholder={`Message ${bot.name}…`}
                  className="max-h-40 flex-1 resize-none border-0 bg-transparent px-2 py-1.5 text-[13.5px] text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={sendingMessage || !composerText.trim()}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-40"
                >
                  <Send size={13} />
                  Send
                </button>
              </div>
            </form>
          </div>

          {/* Collapsible Right Panel: Subagent Threads */}
          {panelOpen && (
            <aside className="flex w-80 shrink-0 flex-col border-l border-[var(--border)] bg-[var(--side)]">
              <div className="flex items-center justify-between border-b border-[var(--border)] px-3.5 py-2.5">
                {selectedSubagent ? (
                  <button
                    type="button"
                    onClick={() => setSelectedSubagentId(null)}
                    className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--text)] hover:text-[var(--accent)]"
                  >
                    <ArrowLeft size={13} />
                    All subagents
                  </button>
                ) : (
                  <span className="text-[12px] font-semibold text-[var(--text)]">
                    Subagent Threads
                  </span>
                )}

                {!selectedSubagent && (
                  <button
                    type="button"
                    onClick={() => setShowSpawnForm((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-md bg-[var(--accent)] px-2 py-1 text-[11px] font-medium text-white hover:brightness-110"
                  >
                    <Plus size={12} />
                    Spawn subagent
                  </button>
                )}
              </div>

              {selectedSubagent ? (
                /* Focused Subagent Thread View */
                <div className="flex min-h-0 flex-1 flex-col">
                  <div className="border-b border-[var(--border)] px-3.5 py-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-[13px] font-medium">
                          {selectedSubagent.title}
                        </div>
                        <span
                          className={`mt-1 inline-flex rounded-full border px-2 py-0.5 text-[10px] ${
                            SUBAGENT_STATUS_STYLES[selectedSubagent.status]
                          }`}
                        >
                          {selectedSubagent.status}
                        </span>
                      </div>
                      {(selectedSubagent.status === 'running' ||
                        selectedSubagent.status === 'waiting') && (
                        <button
                          type="button"
                          onClick={() => void handleStopSubagent(selectedSubagent.id)}
                          title="Stop subagent independently"
                          className="inline-flex items-center gap-1 rounded-md border border-red-500/40 bg-red-500/10 px-2 py-1 text-[11px] text-red-300 hover:bg-red-500/20"
                        >
                          <Square size={10} />
                          Stop
                        </button>
                      )}
                    </div>
                    {selectedSubagent.summary && (
                      <p className="mt-1.5 text-[11px] text-[var(--muted)]">
                        {selectedSubagent.summary}
                      </p>
                    )}
                  </div>

                  <div className="flex-1 space-y-2.5 overflow-y-auto p-3">
                    {loadingSubagentMessages ? (
                      <div className="text-[12px] text-[var(--muted)]">Loading messages…</div>
                    ) : subagentMessages.length === 0 ? (
                      <div className="text-[12px] text-[var(--muted)]">
                        No messages in this subagent thread yet.
                      </div>
                    ) : (
                      subagentMessages.map((m) => (
                        <div
                          key={m.id}
                          className={`rounded-md border px-2.5 py-2 text-[12px] ${
                            m.role === 'user'
                              ? 'border-[var(--accent)]/35 bg-[var(--accent)]/10'
                              : 'border-[var(--border)] bg-[var(--card)]'
                          }`}
                        >
                          <div className="mb-0.5 text-[10px] uppercase text-[var(--muted)]">
                            {m.role}
                          </div>
                          <div className="whitespace-pre-wrap">{m.content}</div>
                        </div>
                      ))
                    )}
                  </div>

                  {/* Steer subagent directly */}
                  <form
                    onSubmit={(e) => void handleSteerSubagent(e)}
                    className="border-t border-[var(--border)] p-2.5"
                  >
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={steerText}
                        onChange={(e) => setSteerText(e.target.value)}
                        placeholder="Steer this subagent…"
                        className="flex-1 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[12px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={steering || !steerText.trim()}
                        className="rounded-md bg-[var(--accent)] p-1.5 text-white disabled:opacity-50"
                        aria-label="Send steering message"
                      >
                        <Send size={13} />
                      </button>
                    </div>
                  </form>
                </div>
              ) : (
                /* Subagent List + Spawn Form */
                <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
                  {showSpawnForm && (
                    <form
                      onSubmit={(e) => void handleSpawnSubagent(e)}
                      className="rounded-md border border-[var(--border)] bg-[var(--card)] p-2.5 space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-medium">Spawn subagent</span>
                        <button
                          type="button"
                          onClick={() => setShowSpawnForm(false)}
                          className="text-[var(--muted)] hover:text-[var(--text)]"
                        >
                          <X size={12} />
                        </button>
                      </div>
                      <input
                        required
                        value={spawnTitle}
                        onChange={(e) => setSpawnTitle(e.target.value)}
                        placeholder="Subagent title"
                        className="w-full rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-[12px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
                      />
                      <textarea
                        rows={2}
                        value={spawnPrompt}
                        onChange={(e) => setSpawnPrompt(e.target.value)}
                        placeholder="Initial instructions (optional)"
                        className="w-full rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-[12px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={spawning}
                        className="w-full rounded bg-[var(--accent)] py-1 text-[11px] font-medium text-white disabled:opacity-50"
                      >
                        {spawning ? 'Spawning…' : 'Launch'}
                      </button>
                    </form>
                  )}

                  {loadingSubagents && subagents.length === 0 ? (
                    <div className="text-[12px] text-[var(--muted)]">Loading subagents…</div>
                  ) : subagents.length === 0 ? (
                    <div className="rounded-md border border-dashed border-[var(--border)] p-4 text-center text-[12px] text-[var(--muted)]">
                      No subagent threads yet.
                    </div>
                  ) : (
                    subagents.map((sub) => (
                      <div
                        key={sub.id}
                        className="rounded-md border border-[var(--border)] bg-[var(--card)] p-2.5 transition-colors hover:border-white/20"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedSubagentId(sub.id)}
                            className="min-w-0 flex-1 text-left"
                          >
                            <div className="truncate text-[12px] font-medium text-[var(--text)]">
                              {sub.title}
                            </div>
                            {sub.summary && (
                              <p className="mt-0.5 line-clamp-2 text-[11px] text-[var(--muted)]">
                                {sub.summary}
                              </p>
                            )}
                          </button>
                          <span
                            className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] ${
                              SUBAGENT_STATUS_STYLES[sub.status]
                            }`}
                          >
                            {sub.status}
                          </span>
                        </div>
                        {(sub.status === 'running' || sub.status === 'waiting') && (
                          <div className="mt-2 flex justify-end">
                            <button
                              type="button"
                              onClick={() => void handleStopSubagent(sub.id)}
                              className="inline-flex items-center gap-1 rounded border border-red-500/35 px-2 py-0.5 text-[10px] text-red-300 hover:bg-red-500/10"
                            >
                              <Square size={9} />
                              Stop
                            </button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}
            </aside>
          )}
        </div>
      )}

      {/* TAB 2: TASKS */}
      {activeTab === 'tasks' && (
        <div className="flex-1 overflow-y-auto px-6 py-4">
          {/* Toolbar: Goal-label filter chips + New Task button */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setGoalFilter('all')}
                className={`rounded-full border px-3 py-1 text-[11px] font-medium ${
                  goalFilter === 'all'
                    ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--accent)]'
                    : 'border-[var(--border)] bg-[var(--card)] text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                All ({tasks.length})
              </button>
              {goalLabels.map((label) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => setGoalFilter(label)}
                  className={`rounded-full border px-3 py-1 text-[11px] font-medium ${
                    goalFilter === label
                      ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--accent)]'
                      : 'border-[var(--border)] bg-[var(--card)] text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setShowNewTask((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-3 py-1.5 text-[12px] font-medium text-white hover:brightness-110"
            >
              <Plus size={14} />
              New Task
            </button>
          </div>

          {/* Inline New Task Form targeting this Bot */}
          {showNewTask && (
            <form
              onSubmit={(e) => void handleCreateBotTask(e)}
              className="mb-5 rounded-lg border border-[var(--border)] bg-[var(--card)] p-4 space-y-3"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-[13px] font-semibold">New Task for {bot.name}</h2>
                <button
                  type="button"
                  onClick={() => setShowNewTask(false)}
                  className="text-[var(--muted)] hover:text-[var(--text)]"
                >
                  <X size={14} />
                </button>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-[12px] text-[var(--muted)]">
                  Title
                  <input
                    required
                    value={newTaskTitle}
                    onChange={(e) => setNewTaskTitle(e.target.value)}
                    placeholder="Check PR reviews"
                    className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[13px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </label>
                <label className="flex flex-col gap-1 text-[12px] text-[var(--muted)]">
                  Goal label (optional)
                  <input
                    value={newTaskGoalLabel}
                    onChange={(e) => setNewTaskGoalLabel(e.target.value)}
                    placeholder="e.g. code-review"
                    className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[13px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </label>
                <label className="flex flex-col gap-1 text-[12px] text-[var(--muted)]">
                  Schedule kind
                  <select
                    value={newTaskScheduleKind}
                    onChange={(e) => setNewTaskScheduleKind(e.target.value as ScheduleKind)}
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
                    value={newTaskScheduleExpr}
                    onChange={(e) => setNewTaskScheduleExpr(e.target.value)}
                    className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 font-mono text-[12px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </label>
                <label className="flex flex-col gap-1 text-[12px] text-[var(--muted)]">
                  Timezone
                  <input
                    value={newTaskTimezone}
                    onChange={(e) => setNewTaskTimezone(e.target.value)}
                    className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[13px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="flex flex-col gap-1 text-[12px] text-[var(--muted)]">
                    Session mode
                    <select
                      value={newTaskSessionMode}
                      onChange={(e) => setNewTaskSessionMode(e.target.value as SessionMode)}
                      className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[13px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
                    >
                      <option value="fresh">Fresh</option>
                      <option value="reused">Reused</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 text-[12px] text-[var(--muted)]">
                    Delivery rule
                    <select
                      value={newTaskDeliveryRule}
                      onChange={(e) => setNewTaskDeliveryRule(e.target.value as DeliveryRule)}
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
                  rows={2}
                  value={newTaskInstructions}
                  onChange={(e) => setNewTaskInstructions(e.target.value)}
                  placeholder="Describe what this Bot should do…"
                  className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[13px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
                />
              </label>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewTask(false)}
                  className="rounded-md border border-[var(--border)] px-3 py-1.5 text-[12px] text-[var(--muted)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingTask}
                  className="rounded-md bg-[var(--accent)] px-3 py-1.5 text-[12px] font-medium text-white disabled:opacity-50"
                >
                  {creatingTask ? 'Creating…' : 'Create Task'}
                </button>
              </div>
            </form>
          )}

          {loadingTasks ? (
            <div className="py-12 text-center text-[13px] text-[var(--muted)]">Loading tasks…</div>
          ) : (
            <div className="space-y-6">
              {(
                [
                  { key: 'needs_you', title: 'Needs you', items: groupedTasks.needs_you },
                  { key: 'upcoming', title: 'Upcoming', items: groupedTasks.upcoming },
                  { key: 'in_progress', title: 'In progress', items: groupedTasks.in_progress },
                  { key: 'done', title: 'Done', items: groupedTasks.done },
                  ...(groupedTasks.paused.length > 0
                    ? [{ key: 'paused', title: 'Paused', items: groupedTasks.paused }]
                    : []),
                ] as const
              ).map((section) => (
                <section key={section.key} className="space-y-2.5">
                  <div className="flex items-center gap-2">
                    <h2 className="text-[12px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                      {section.title}
                    </h2>
                    <span className="rounded-full bg-[var(--card)] px-2 py-0.5 text-[10px] text-[var(--muted)]">
                      {section.items.length}
                    </span>
                  </div>
                  {section.items.length === 0 ? (
                    <div className="rounded-md border border-dashed border-[var(--border)] px-4 py-3 text-[12px] text-[var(--muted)]">
                      No tasks in {section.title.toLowerCase()}.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {section.items.map((task) => (
                        <TaskCard
                          key={task.id}
                          task={task}
                          targetName={bot.name}
                          onToggleEnabled={handleToggleTask}
                          onChangeDeliveryRule={handleDeliveryRuleChange}
                          onDelete={handleDeleteTask}
                          onResolve={handleResolveBotTask}
                          onRunTest={handleTestRunBotTask}
                        />
                      ))}
                    </div>
                  )}
                </section>
              ))}
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTaskTarget)}
        title={`Delete task "${deleteTaskTarget?.title ?? ''}"?`}
        description="This permanently removes the scheduled task and stops future runs."
        confirmLabel="Delete task"
        destructive
        onCancel={() => setDeleteTaskTarget(null)}
        onConfirm={() => void confirmDeleteTask()}
      />
    </div>
  );
}

export default BotWorkspace;
