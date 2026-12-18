import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import {
  DeliveryRuleSchema,
  ScheduleKindSchema,
  ScheduledTaskStateSchema,
  ScheduleTargetTypeSchema,
  SessionModeSchema,
} from '@erneste/shared';
import type { ErnesteDb } from '../db';
import { bots, scheduledTasks, taskRuns } from '../db/schema';
import { computeNextRunAt, validateSchedule } from '../schedule-calc';
import type { TaskScheduler } from '../scheduler';

const CreateScheduledTaskBodySchema = z.object({
  title: z.string().min(1),
  targetType: ScheduleTargetTypeSchema,
  targetId: z.string().min(1),
  projectId: z.string().nullable().optional(),
  scheduleKind: ScheduleKindSchema,
  scheduleExpr: z.string().min(1),
  timezone: z.string().min(1).default('UTC'),
  instructions: z.string().default(''),
  goalLabel: z.string().nullable().optional(),
  sessionMode: SessionModeSchema.default('fresh'),
  deliveryRule: DeliveryRuleSchema.default('on_change'),
  enabled: z.boolean().default(true),
  createdBy: z.enum(['user', 'bot']).default('user'),
});

const UpdateScheduledTaskBodySchema = z.object({
  title: z.string().min(1).optional(),
  scheduleKind: ScheduleKindSchema.optional(),
  scheduleExpr: z.string().min(1).optional(),
  timezone: z.string().min(1).optional(),
  instructions: z.string().optional(),
  goalLabel: z.string().nullable().optional(),
  sessionMode: SessionModeSchema.optional(),
  deliveryRule: DeliveryRuleSchema.optional(),
  enabled: z.boolean().optional(),
  state: ScheduledTaskStateSchema.optional(),
});

const RunNowBodySchema = z.object({
  dryRun: z.boolean().optional(),
});

export function createScheduledTasksRoutes(deps: {
  db: ErnesteDb;
  scheduler: TaskScheduler;
  broadcast: (event: string, data: unknown) => void;
}) {
  const { db, scheduler } = deps;
  const router = new Hono();

  router.get('/', (c) => {
    const targetType = c.req.query('targetType');
    const targetId = c.req.query('targetId');
    const state = c.req.query('state');
    const goalLabel = c.req.query('goalLabel');

    const conditions = [];
    if (targetType) conditions.push(eq(scheduledTasks.targetType, targetType));
    if (targetId) conditions.push(eq(scheduledTasks.targetId, targetId));
    if (state) conditions.push(eq(scheduledTasks.state, state));
    if (goalLabel) conditions.push(eq(scheduledTasks.goalLabel, goalLabel));

    const tasks =
      conditions.length > 0
        ? db
            .select()
            .from(scheduledTasks)
            .where(and(...conditions))
            .orderBy(desc(scheduledTasks.createdAt))
            .all()
        : db.select().from(scheduledTasks).orderBy(desc(scheduledTasks.createdAt)).all();

    return c.json({ tasks });
  });

  router.post('/', async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = CreateScheduledTaskBodySchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: 'Invalid request body', details: parsed.error.flatten() }, 400);
    }

    const data = parsed.data;
    const validation = validateSchedule(data.scheduleKind, data.scheduleExpr, data.timezone);
    if (!validation.valid) {
      return c.json({ error: validation.error ?? 'Invalid schedule' }, 400);
    }

    let projectId = data.projectId ?? null;
    if (!projectId && data.targetType === 'bot') {
      const bot = db.select().from(bots).where(eq(bots.id, data.targetId)).get();
      if (bot?.projectId) {
        projectId = bot.projectId;
      }
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const nextRun = data.enabled
      ? computeNextRunAt(data.scheduleKind, data.scheduleExpr, data.timezone, now)
      : null;

    if (data.enabled && !nextRun) {
      return c.json({ error: 'Schedule has no future occurrence' }, 400);
    }

    const id = randomUUID();
    const state = data.enabled ? 'upcoming' : 'paused';

    db.insert(scheduledTasks)
      .values({
        id,
        title: data.title,
        targetType: data.targetType,
        targetId: data.targetId,
        projectId,
        scheduleKind: data.scheduleKind,
        scheduleExpr: data.scheduleExpr,
        timezone: data.timezone,
        instructions: data.instructions,
        goalLabel: data.goalLabel ?? null,
        sessionMode: data.sessionMode,
        reusedSessionId: null,
        deliveryRule: data.deliveryRule,
        enabled: data.enabled,
        state,
        nextRunAt: nextRun ? nextRun.toISOString() : null,
        lastRunAt: null,
        lastOutputHash: null,
        blockerKind: null,
        blockerMessage: null,
        createdBy: data.createdBy,
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .run();

    const task = db.select().from(scheduledTasks).where(eq(scheduledTasks.id, id)).get();
    return c.json({ task }, 201);
  });

  router.patch('/:id', async (c) => {
    const id = c.req.param('id');
    const existing = db.select().from(scheduledTasks).where(eq(scheduledTasks.id, id)).get();
    if (!existing) {
      return c.json({ error: 'Scheduled task not found' }, 404);
    }

    const raw = await c.req.json().catch(() => null);
    const parsed = UpdateScheduledTaskBodySchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: 'Invalid request body', details: parsed.error.flatten() }, 400);
    }

    const patch = parsed.data;
    const nextScheduleKind = (patch.scheduleKind ?? existing.scheduleKind) as 'once' | 'interval' | 'cron';
    const nextScheduleExpr = patch.scheduleExpr ?? existing.scheduleExpr;
    const nextTimezone = patch.timezone ?? existing.timezone;

    const scheduleChanged =
      patch.scheduleKind !== undefined ||
      patch.scheduleExpr !== undefined ||
      patch.timezone !== undefined;

    if (scheduleChanged) {
      const validation = validateSchedule(nextScheduleKind, nextScheduleExpr, nextTimezone);
      if (!validation.valid) {
        return c.json({ error: validation.error ?? 'Invalid schedule' }, 400);
      }
    }

    const nextEnabled = patch.enabled ?? existing.enabled;
    let nextState = patch.state ?? existing.state;
    if (patch.enabled !== undefined && patch.state === undefined) {
      nextState = patch.enabled ? 'upcoming' : 'paused';
    }

    let nextRunAt = existing.nextRunAt;
    if (scheduleChanged || patch.enabled !== undefined || patch.state !== undefined) {
      if (nextEnabled && nextState !== 'paused' && nextState !== 'done') {
        const computed = computeNextRunAt(nextScheduleKind, nextScheduleExpr, nextTimezone, new Date());
        if (!computed) {
          return c.json({ error: 'Schedule has no future occurrence' }, 400);
        }
        nextRunAt = computed.toISOString();
      } else if (!nextEnabled || nextState === 'paused' || nextState === 'done') {
        nextRunAt = null;
      }
    }

    const updatedAt = new Date().toISOString();
    db.update(scheduledTasks)
      .set({
        title: patch.title ?? existing.title,
        scheduleKind: nextScheduleKind,
        scheduleExpr: nextScheduleExpr,
        timezone: nextTimezone,
        instructions: patch.instructions ?? existing.instructions,
        goalLabel: patch.goalLabel !== undefined ? patch.goalLabel : existing.goalLabel,
        sessionMode: patch.sessionMode ?? existing.sessionMode,
        deliveryRule: patch.deliveryRule ?? existing.deliveryRule,
        enabled: nextEnabled,
        state: nextState,
        nextRunAt,
        updatedAt,
      })
      .where(eq(scheduledTasks.id, id))
      .run();

    const task = db.select().from(scheduledTasks).where(eq(scheduledTasks.id, id)).get();
    return c.json({ task });
  });

  router.delete('/:id', (c) => {
    const id = c.req.param('id');
    const existing = db.select().from(scheduledTasks).where(eq(scheduledTasks.id, id)).get();
    if (!existing) {
      return c.json({ error: 'Scheduled task not found' }, 404);
    }

    db.delete(taskRuns).where(eq(taskRuns.taskId, id)).run();
    db.delete(scheduledTasks).where(eq(scheduledTasks.id, id)).run();
    return c.json({ deleted: true });
  });

  router.get('/:id/runs', (c) => {
    const id = c.req.param('id');
    const existing = db.select().from(scheduledTasks).where(eq(scheduledTasks.id, id)).get();
    if (!existing) {
      return c.json({ error: 'Scheduled task not found' }, 404);
    }

    const limitParam = Number(c.req.query('limit') ?? '50');
    const offsetParam = Number(c.req.query('offset') ?? '0');
    const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(200, Math.floor(limitParam)) : 50;
    const offset = Number.isFinite(offsetParam) && offsetParam >= 0 ? Math.floor(offsetParam) : 0;

    const runs = db
      .select()
      .from(taskRuns)
      .where(eq(taskRuns.taskId, id))
      .orderBy(desc(taskRuns.startedAt))
      .limit(limit)
      .offset(offset)
      .all();

    return c.json({ runs });
  });

  router.post('/:id/run-now', async (c) => {
    const id = c.req.param('id');
    const existing = db.select().from(scheduledTasks).where(eq(scheduledTasks.id, id)).get();
    if (!existing) {
      return c.json({ error: 'Scheduled task not found' }, 404);
    }

    const raw = await c.req.json().catch(() => ({}));
    const parsed = RunNowBodySchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: 'Invalid request body', details: parsed.error.flatten() }, 400);
    }

    const run = await scheduler.runTask(id, { dryRun: parsed.data.dryRun ?? false });
    return c.json({ run });
  });

  return router;
}
