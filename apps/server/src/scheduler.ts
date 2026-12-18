import { createHash, randomUUID } from 'node:crypto';
import { and, eq, isNull, lte, ne } from 'drizzle-orm';
import type { BlockerActionType, CompactionStatus, ScheduleKind } from '@erneste/shared';
import type { ErnesteDb } from './db';
import {
  agentProfiles,
  bots,
  chatSessions,
  messages,
  notifications,
  scheduledTasks,
  taskRuns,
} from './db/schema';
import { computeMissedOccurrences, computeNextRunAt } from './schedule-calc';

export interface Clock {
  now(): Date;
}

export const systemClock: Clock = {
  now: () => new Date(),
};

export type ScheduledTaskRow = typeof scheduledTasks.$inferSelect;
export type TaskRunRow = typeof taskRuns.$inferSelect;

export interface TaskExecutionContext {
  task: ScheduledTaskRow;
  sessionId: string | null;
  dryRun: boolean;
  missedCount: number;
}

export interface TaskExecutionResult {
  status: 'succeeded' | 'failed' | 'needs_you';
  outputSummary?: string;
  errorMessage?: string;
  blockerKind?: BlockerActionType;
  blockerMessage?: string;
  supportsCompaction?: boolean;
  compactSession?: (sessionId: string) => Promise<boolean>;
}

export type TaskExecutor = (ctx: TaskExecutionContext) => Promise<TaskExecutionResult>;

export interface TaskSchedulerOptions {
  db: ErnesteDb;
  broadcast: (event: string, data: unknown) => void;
  clock?: Clock;
  executor?: TaskExecutor;
}

export function createDefaultTaskExecutor(db: ErnesteDb, clock: Clock = systemClock): TaskExecutor {
  return async (ctx: TaskExecutionContext): Promise<TaskExecutionResult> => {
    const nowIso = clock.now().toISOString();
    const prompt = ctx.task.instructions.trim() || `Run scheduled task: ${ctx.task.title}`;
    const outputSummary = ctx.dryRun
      ? `[Dry Run] Completed "${ctx.task.title}"`
      : `Completed "${ctx.task.title}"${ctx.missedCount > 0 ? ` (recovered ${ctx.missedCount} missed)` : ''}`;

    if (!ctx.dryRun && ctx.sessionId) {
      db.insert(messages)
        .values([
          {
            id: randomUUID(),
            sessionId: ctx.sessionId,
            role: 'user',
            content: prompt,
            createdAt: nowIso,
          },
          {
            id: randomUUID(),
            sessionId: ctx.sessionId,
            role: 'assistant',
            content: outputSummary,
            createdAt: nowIso,
          },
        ])
        .run();
    }

    return {
      status: 'succeeded',
      outputSummary,
      supportsCompaction: false,
    };
  };
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

export class TaskScheduler {
  private readonly db: ErnesteDb;
  private readonly broadcast: (event: string, data: unknown) => void;
  private readonly clock: Clock;
  private readonly executor: TaskExecutor;
  private readonly inFlight = new Set<string>();
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(opts: TaskSchedulerOptions) {
    this.db = opts.db;
    this.broadcast = opts.broadcast;
    this.clock = opts.clock ?? systemClock;
    this.executor = opts.executor ?? createDefaultTaskExecutor(opts.db, this.clock);
  }

  start(intervalMs = 15_000): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, intervalMs);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async recoverOnBoot(): Promise<TaskRunRow[]> {
    const now = this.clock.now();
    const nowIso = now.toISOString();

    const overdue = this.db
      .select()
      .from(scheduledTasks)
      .where(
        and(
          eq(scheduledTasks.enabled, true),
          ne(scheduledTasks.state, 'paused'),
          ne(scheduledTasks.state, 'done'),
          ne(scheduledTasks.state, 'needs_you'),
          lte(scheduledTasks.nextRunAt, nowIso),
        ),
      )
      .all();

    const runs: TaskRunRow[] = [];
    for (const task of overdue) {
      if (!task.nextRunAt) continue;
      const scheduledAt = new Date(task.nextRunAt);
      const { missedCount, nextFutureRunAt } = computeMissedOccurrences(
        task.scheduleKind as ScheduleKind,
        task.scheduleExpr,
        task.timezone,
        scheduledAt,
        now,
      );
      if (missedCount >= 1) {
        const run = await this.runTask(task.id, {
          missedCount,
          nextFutureRunAtOverride: nextFutureRunAt,
        });
        if (run) runs.push(run);
      }
    }

    return runs;
  }

  async tick(): Promise<TaskRunRow[]> {
    const nowIso = this.clock.now().toISOString();

    const due = this.db
      .select()
      .from(scheduledTasks)
      .where(
        and(
          eq(scheduledTasks.enabled, true),
          ne(scheduledTasks.state, 'paused'),
          ne(scheduledTasks.state, 'done'),
          ne(scheduledTasks.state, 'needs_you'),
          lte(scheduledTasks.nextRunAt, nowIso),
        ),
      )
      .all();

    const runs: TaskRunRow[] = [];
    for (const task of due) {
      if (!task.nextRunAt) continue;
      const run = await this.runTask(task.id);
      if (run) runs.push(run);
    }

    return runs;
  }

  async runTask(
    taskId: string,
    opts?: { dryRun?: boolean; missedCount?: number; nextFutureRunAtOverride?: Date | null },
  ): Promise<TaskRunRow | null> {
    if (this.inFlight.has(taskId)) return null;
    this.inFlight.add(taskId);

    try {
      const task = this.db.select().from(scheduledTasks).where(eq(scheduledTasks.id, taskId)).get();
      if (!task) return null;

      const dryRun = opts?.dryRun ?? false;
      const missedCount = opts?.missedCount ?? 0;
      const startedAt = this.clock.now().toISOString();
      const runId = randomUUID();

      const { sessionId, createdReusedSessionId } = this.resolveSessionForRun(task, dryRun, startedAt);

      if (!dryRun) {
        this.db
          .update(scheduledTasks)
          .set({ state: 'in_progress', updatedAt: startedAt })
          .where(eq(scheduledTasks.id, task.id))
          .run();
      }

      let result: TaskExecutionResult;
      try {
        result = await this.executor({
          task,
          sessionId,
          dryRun,
          missedCount,
        });
      } catch (err) {
        result = {
          status: 'failed',
          errorMessage: err instanceof Error ? err.message : String(err),
          supportsCompaction: false,
        };
      }

      const finishedAt = this.clock.now().toISOString();
      const outputSummary = result.outputSummary ?? null;
      const errorMessage = result.errorMessage ?? null;

      if (dryRun) {
        const dryRunRow: typeof taskRuns.$inferInsert = {
          id: runId,
          taskId: task.id,
          sessionId,
          status: 'dry_run',
          missedCount,
          notified: false,
          compacted: 'skipped',
          outputSummary,
          errorMessage,
          startedAt,
          finishedAt,
        };
        this.db.insert(taskRuns).values(dryRunRow).run();
        return this.db.select().from(taskRuns).where(eq(taskRuns.id, runId)).get() ?? null;
      }

      // Compaction handling for reused sessions
      let compacted: CompactionStatus = 'skipped';
      if (task.sessionMode === 'reused') {
        if (result.supportsCompaction) {
          try {
            const ok = result.compactSession && sessionId ? await result.compactSession(sessionId) : true;
            compacted = ok ? 'yes' : 'failed';
          } catch {
            compacted = 'failed';
          }
        } else {
          compacted = 'unsupported';
        }
      }

      // Delivery rule evaluation
      const outputHash = sha256(outputSummary ?? '');
      const shouldNotify = this.evaluateDeliveryRule(
        task.deliveryRule,
        result.status,
        outputHash,
        task.lastOutputHash,
      );

      const runRow: typeof taskRuns.$inferInsert = {
        id: runId,
        taskId: task.id,
        sessionId,
        status: result.status,
        missedCount,
        notified: shouldNotify,
        compacted,
        outputSummary,
        errorMessage,
        startedAt,
        finishedAt,
      };
      this.db.insert(taskRuns).values(runRow).run();

      // Compute next state & nextRunAt
      const nowAfterRun = this.clock.now();
      let nextRunAtIso: string | null = null;
      if (opts && 'nextFutureRunAtOverride' in opts) {
        nextRunAtIso = opts.nextFutureRunAtOverride ? opts.nextFutureRunAtOverride.toISOString() : null;
      } else if (task.scheduleKind !== 'once') {
        const computed = computeNextRunAt(
          task.scheduleKind as ScheduleKind,
          task.scheduleExpr,
          task.timezone,
          nowAfterRun,
        );
        nextRunAtIso = computed ? computed.toISOString() : null;
      }

      let nextState: string;
      let nextEnabled = task.enabled;
      let blockerKind: string | null = null;
      let blockerMessage: string | null = null;

      if (result.status === 'needs_you') {
        nextState = 'needs_you';
        blockerKind = result.blockerKind ?? 'answer';
        blockerMessage = result.blockerMessage ?? outputSummary ?? 'Task requires your input';
      } else if (task.scheduleKind === 'once') {
        nextState = 'done';
        nextEnabled = false;
        nextRunAtIso = null;
      } else {
        nextState = 'upcoming';
      }

      this.db
        .update(scheduledTasks)
        .set({
          state: nextState,
          enabled: nextEnabled,
          nextRunAt: nextRunAtIso,
          lastRunAt: finishedAt,
          lastOutputHash: result.status === 'succeeded' ? outputHash : task.lastOutputHash,
          blockerKind,
          blockerMessage,
          reusedSessionId: createdReusedSessionId ?? task.reusedSessionId,
          updatedAt: finishedAt,
        })
        .where(eq(scheduledTasks.id, task.id))
        .run();

      if (shouldNotify) {
        const notifKind =
          result.status === 'needs_you'
            ? 'needs_you'
            : result.status === 'failed'
              ? 'error'
              : task.deliveryRule === 'on_change'
                ? 'change'
                : 'info';

        const notifBody =
          result.status === 'needs_you'
            ? (blockerMessage ?? outputSummary ?? '')
            : result.status === 'failed'
              ? (errorMessage ?? outputSummary ?? 'Scheduled task failed')
              : (outputSummary ?? '');

        const notifId = randomUUID();
        const notifRow = {
          id: notifId,
          userId: null,
          botId: task.targetType === 'bot' ? task.targetId : null,
          taskId: task.id,
          runId,
          kind: notifKind,
          title: task.title,
          body: notifBody,
          actionType: result.status === 'needs_you' ? blockerKind : null,
          readAt: null,
          createdAt: finishedAt,
        };
        this.db.insert(notifications).values(notifRow).run();

        const unread = this.db
          .select()
          .from(notifications)
          .where(isNull(notifications.readAt))
          .all().length;

        this.broadcast('notification:created', { notification: notifRow, unreadCount: unread });
        this.broadcast('notification:unread_count', { unreadCount: unread });
      }

      return this.db.select().from(taskRuns).where(eq(taskRuns.id, runId)).get() ?? null;
    } finally {
      this.inFlight.delete(taskId);
    }
  }

  private resolveSessionForRun(
    task: ScheduledTaskRow,
    dryRun: boolean,
    nowIso: string,
  ): { sessionId: string | null; createdReusedSessionId: string | null } {
    if (dryRun) {
      return { sessionId: null, createdReusedSessionId: null };
    }
    let agentProfileId = task.targetId;
    let harness = 'antigravity';
    let model = 'gemini-4-neon';
    let contextTier = 'full';
    let botMainSessionId: string | null = null;

    if (task.targetType === 'bot') {
      const bot = this.db.select().from(bots).where(eq(bots.id, task.targetId)).get();
      if (bot) {
        agentProfileId = bot.agentProfileId ?? bot.id;
        harness = bot.defaultHarness;
        model = bot.defaultModel;
        contextTier = bot.contextTier;
        botMainSessionId = bot.mainSessionId;
      }
    } else {
      const profile = this.db
        .select()
        .from(agentProfiles)
        .where(eq(agentProfiles.id, task.targetId))
        .get();
      if (profile) {
        agentProfileId = profile.id;
        harness = profile.defaultHarness;
        model = profile.defaultModel;
        contextTier = profile.contextTier;
      }
    }

    if (task.sessionMode === 'reused' && task.reusedSessionId && task.reusedSessionId !== botMainSessionId) {
      const existing = this.db
        .select()
        .from(chatSessions)
        .where(eq(chatSessions.id, task.reusedSessionId))
        .get();
      if (existing) {
        return { sessionId: existing.id, createdReusedSessionId: null };
      }
    }

    const newSessionId = `task-session-${randomUUID()}`;
    this.db
      .insert(chatSessions)
      .values({
        id: newSessionId,
        agentProfileId,
        projectId: task.projectId,
        title: `${task.title}${task.sessionMode === 'reused' ? ' (Reused)' : ''}`,
        harness,
        model,
        contextTier,
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .run();

    return {
      sessionId: newSessionId,
      createdReusedSessionId: task.sessionMode === 'reused' && !dryRun ? newSessionId : null,
    };
  }

  private evaluateDeliveryRule(
    deliveryRule: string,
    status: 'succeeded' | 'failed' | 'needs_you',
    outputHash: string,
    lastOutputHash: string | null,
  ): boolean {
    if (status === 'needs_you' || status === 'failed') {
      return true;
    }
    if (deliveryRule === 'always') {
      return true;
    }
    if (deliveryRule === 'on_change') {
      return outputHash !== lastOutputHash;
    }
    // only_needs_you
    return false;
  }
}
