import { describe, expect, test } from 'bun:test';
import { Hono } from 'hono';
import { eq } from 'drizzle-orm';
import { createDb } from '../src/db';
import { bots, chatSessions, notifications, scheduledTasks, taskRuns } from '../src/db/schema';
import {
  computeMissedOccurrences,
  computeNextRunAt,
  isValidTimezone,
  validateSchedule,
} from '../src/schedule-calc';
import { TaskScheduler, type Clock } from '../src/scheduler';
import { createScheduledTasksRoutes } from '../src/routes/scheduled-tasks';

function createFakeClock(initialIso: string): Clock & { set(iso: string): void; advanceMs(ms: number): void } {
  let current = new Date(initialIso);
  return {
    now: () => new Date(current.getTime()),
    set: (iso: string) => {
      current = new Date(iso);
    },
    advanceMs: (ms: number) => {
      current = new Date(current.getTime() + ms);
    },
  };
}

describe('schedule-calc', () => {
  test('validates IANA timezones and schedules', () => {
    expect(isValidTimezone('UTC')).toBe(true);
    expect(isValidTimezone('Europe/Berlin')).toBe(true);
    expect(isValidTimezone('America/New_York')).toBe(true);
    expect(isValidTimezone('Mars/Olympus_Mons')).toBe(false);

    expect(validateSchedule('once', '2026-06-01T10:00:00Z', 'UTC').valid).toBe(true);
    expect(validateSchedule('once', 'not-a-date', 'UTC').valid).toBe(false);

    expect(validateSchedule('interval', '60000', 'UTC').valid).toBe(true);
    expect(validateSchedule('interval', '500', 'UTC').valid).toBe(false);

    expect(validateSchedule('cron', '*/15 9-17 * * 1-5', 'Europe/Berlin').valid).toBe(true);
    expect(validateSchedule('cron', '0 9 * *', 'Europe/Berlin').valid).toBe(false);
    expect(validateSchedule('cron', '0 9 * * *', 'Invalid/Zone').valid).toBe(false);
  });

  test('computes nextRunAt for once and interval', () => {
    const base = new Date('2026-06-01T10:00:00.000Z');
    expect(computeNextRunAt('once', '2026-06-01T12:00:00.000Z', 'UTC', base)?.toISOString()).toBe(
      '2026-06-01T12:00:00.000Z',
    );
    expect(computeNextRunAt('once', '2026-06-01T09:00:00.000Z', 'UTC', base)).toBeNull();

    expect(computeNextRunAt('interval', '300000', 'UTC', base)?.toISOString()).toBe(
      '2026-06-01T10:05:00.000Z',
    );
  });

  test('computes cron nextRunAt accurately across Europe/Berlin and America/New_York timezones', () => {
    // 2026-07-01 is summer (CEST = UTC+2 in Berlin, EDT = UTC-4 in New York)
    const afterBerlin = new Date('2026-07-01T06:30:00.000Z'); // 08:30 Berlin
    const nextBerlin = computeNextRunAt('cron', '0 9 * * *', 'Europe/Berlin', afterBerlin);
    // 09:00 Berlin CEST = 07:00 UTC
    expect(nextBerlin?.toISOString()).toBe('2026-07-01T07:00:00.000Z');

    // 2026-01-15 is winter (EST = UTC-5 in New York)
    const afterNyWinter = new Date('2026-01-15T13:30:00.000Z'); // 08:30 EST
    const nextNyWinter = computeNextRunAt('cron', '0 9 * * *', 'America/New_York', afterNyWinter);
    // 09:00 EST = 14:00 UTC
    expect(nextNyWinter?.toISOString()).toBe('2026-01-15T14:00:00.000Z');

    // 2026-07-15 is summer (EDT = UTC-4 in New York)
    const afterNySummer = new Date('2026-07-15T12:30:00.000Z'); // 08:30 EDT
    const nextNySummer = computeNextRunAt('cron', '0 9 * * *', 'America/New_York', afterNySummer);
    // 09:00 EDT = 13:00 UTC
    expect(nextNySummer?.toISOString()).toBe('2026-07-15T13:00:00.000Z');
  });

  test('computeMissedOccurrences counts missed runs accurately', () => {
    const scheduledAt = new Date('2026-06-01T10:00:00.000Z');
    const now = new Date('2026-06-01T14:30:00.000Z');
    // Hourly interval: 10:00, 11:00, 12:00, 13:00, 14:00 -> 5 missed; next is 15:00
    const res = computeMissedOccurrences('interval', '3600000', 'UTC', scheduledAt, now);
    expect(res.missedCount).toBe(5);
    expect(res.nextFutureRunAt?.toISOString()).toBe('2026-06-01T15:00:00.000Z');
  });
});

describe('TaskScheduler', () => {
  test('downtime recovery: 5 missed runs -> 1 execution with missedCount = 5 and future nextRunAt', async () => {
    const db = createDb(':memory:');
    const clock = createFakeClock('2026-06-01T14:30:00.000Z');
    const broadcasts: Array<{ event: string; data: unknown }> = [];
    let execCount = 0;

    db.insert(scheduledTasks)
      .values({
        id: 'task-recover',
        title: 'Hourly Sync',
        targetType: 'agent',
        targetId: 'agent-1',
        scheduleKind: 'interval',
        scheduleExpr: '3600000',
        timezone: 'UTC',
        instructions: 'Sync metrics',
        sessionMode: 'fresh',
        deliveryRule: 'always',
        enabled: true,
        state: 'upcoming',
        nextRunAt: '2026-06-01T10:00:00.000Z',
        createdBy: 'user',
        createdAt: '2026-06-01T09:00:00.000Z',
        updatedAt: '2026-06-01T09:00:00.000Z',
      })
      .run();

    const scheduler = new TaskScheduler({
      db,
      clock,
      broadcast: (event, data) => broadcasts.push({ event, data }),
      executor: async () => {
        execCount++;
        return { status: 'succeeded', outputSummary: 'Synced ok' };
      },
    });

    const runs = await scheduler.recoverOnBoot();
    expect(execCount).toBe(1);
    expect(runs).toHaveLength(1);
    expect(runs[0].missedCount).toBe(5);
    expect(runs[0].status).toBe('succeeded');

    const updated = db.select().from(scheduledTasks).where(eq(scheduledTasks.id, 'task-recover')).get();
    expect(updated?.state).toBe('upcoming');
    expect(updated?.nextRunAt).toBe('2026-06-01T15:00:00.000Z');
  });

  test('fresh vs reused session isolation, honest compaction, delivery rules, and dryRun', async () => {
    const db = createDb(':memory:');
    const clock = createFakeClock('2026-06-01T10:00:00.000Z');
    const broadcasts: Array<{ event: string; data: unknown }> = [];

    db.insert(bots)
      .values({
        id: 'bot-1',
        name: 'Ops Bot',
        projectId: 'proj-alpha',
        mainSessionId: 'bot-main-session-1',
        createdAt: '2026-06-01T08:00:00.000Z',
        updatedAt: '2026-06-01T08:00:00.000Z',
      })
      .run();

    // 1. Fresh session task with on_change delivery
    db.insert(scheduledTasks)
      .values({
        id: 'task-fresh',
        title: 'Fresh Check',
        targetType: 'bot',
        targetId: 'bot-1',
        scheduleKind: 'interval',
        scheduleExpr: '60000',
        timezone: 'UTC',
        instructions: 'Check status',
        sessionMode: 'fresh',
        deliveryRule: 'on_change',
        enabled: true,
        state: 'upcoming',
        nextRunAt: '2026-06-01T10:00:00.000Z',
        createdBy: 'user',
        createdAt: '2026-06-01T09:00:00.000Z',
        updatedAt: '2026-06-01T09:00:00.000Z',
      })
      .run();

    // 2. Reused session task
    db.insert(scheduledTasks)
      .values({
        id: 'task-reused',
        title: 'Reused Check',
        targetType: 'bot',
        targetId: 'bot-1',
        scheduleKind: 'interval',
        scheduleExpr: '60000',
        timezone: 'UTC',
        instructions: 'Check status',
        sessionMode: 'reused',
        deliveryRule: 'only_needs_you',
        enabled: true,
        state: 'upcoming',
        nextRunAt: '2026-06-01T10:00:00.000Z',
        createdBy: 'user',
        createdAt: '2026-06-01T09:00:00.000Z',
        updatedAt: '2026-06-01T09:00:00.000Z',
      })
      .run();

    let supportsCompaction = false;
    let compactedCalls = 0;

    const scheduler = new TaskScheduler({
      db,
      clock,
      broadcast: (event, data) => broadcasts.push({ event, data }),
      executor: async () => ({
        status: 'succeeded',
        outputSummary: 'All systems nominal',
        supportsCompaction,
        compactSession: async () => {
          compactedCalls++;
          return true;
        },
      }),
    });

    // Fresh run 1: notifies because hash changed from null
    const freshRun1 = await scheduler.runTask('task-fresh');
    expect(freshRun1?.notified).toBe(true);
    expect(freshRun1?.compacted).toBe('skipped');
    expect(freshRun1?.sessionId).not.toBe('bot-main-session-1');

    // Fresh run 2: same output -> silent check (notified: false), different sessionId
    const freshRun2 = await scheduler.runTask('task-fresh');
    expect(freshRun2?.notified).toBe(false);
    expect(freshRun2?.sessionId).not.toBe(freshRun1?.sessionId);

    // Dry run: does not mutate state/lastOutputHash/nextRunAt or notify
    const beforeDry = db.select().from(scheduledTasks).where(eq(scheduledTasks.id, 'task-fresh')).get();
    const notifsBeforeDry = db.select().from(notifications).all().length;
    const dryRun = await scheduler.runTask('task-fresh', { dryRun: true });
    expect(dryRun?.status).toBe('dry_run');
    expect(dryRun?.notified).toBe(false);
    const afterDry = db.select().from(scheduledTasks).where(eq(scheduledTasks.id, 'task-fresh')).get();
    expect(afterDry?.lastOutputHash).toBe(beforeDry?.lastOutputHash);
    expect(afterDry?.nextRunAt).toBe(beforeDry?.nextRunAt);
    expect(db.select().from(notifications).all().length).toBe(notifsBeforeDry);

    // Reused run 1: unsupported compaction
    supportsCompaction = false;
    const reusedRun1 = await scheduler.runTask('task-reused');
    expect(reusedRun1?.compacted).toBe('unsupported');
    expect(reusedRun1?.notified).toBe(false);
    expect(reusedRun1?.sessionId).not.toBe('bot-main-session-1');

    const reusedTask = db.select().from(scheduledTasks).where(eq(scheduledTasks.id, 'task-reused')).get();
    expect(reusedTask?.reusedSessionId).toBe(reusedRun1?.sessionId ?? null);
    expect(reusedTask?.reusedSessionId).not.toBe('bot-main-session-1');

    // Reused run 2: supported compaction -> reuses same dedicated session & compacts
    supportsCompaction = true;
    const reusedRun2 = await scheduler.runTask('task-reused');
    expect(reusedRun2?.sessionId).toBe(reusedRun1?.sessionId);
    expect(reusedRun2?.compacted).toBe('yes');
    expect(compactedCalls).toBe(1);

    // Verify dedicated session exists in chat_sessions
    const sess = db
      .select()
      .from(chatSessions)
      .where(eq(chatSessions.id, reusedRun1!.sessionId!))
      .get();
    expect(sess).toBeDefined();
  });
});

describe('/api/scheduled-tasks routes', () => {
  test('CRUD, projectId inheritance, /runs, and /run-now', async () => {
    const db = createDb(':memory:');
    const broadcasts: Array<{ event: string; data: unknown }> = [];

    db.insert(bots)
      .values({
        id: 'bot-proj',
        name: 'Project Bot',
        projectId: 'proj-42',
        mainSessionId: 'main-sess-42',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      })
      .run();

    const scheduler = new TaskScheduler({
      db,
      broadcast: (event, data) => broadcasts.push({ event, data }),
    });

    const app = new Hono();
    app.route(
      '/api/scheduled-tasks',
      createScheduledTasksRoutes({
        db,
        scheduler,
        broadcast: (event, data) => broadcasts.push({ event, data }),
      }),
    );

    // POST invalid timezone -> 400
    const badRes = await app.request('/api/scheduled-tasks', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        title: 'Bad TZ',
        targetType: 'bot',
        targetId: 'bot-proj',
        scheduleKind: 'cron',
        scheduleExpr: '0 9 * * *',
        timezone: 'Not/A_Zone',
      }),
    });
    expect(badRes.status).toBe(400);

    // POST valid -> 201 and inherits projectId from bot
    const createRes = await app.request('/api/scheduled-tasks', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        title: 'Daily Standup',
        targetType: 'bot',
        targetId: 'bot-proj',
        scheduleKind: 'cron',
        scheduleExpr: '0 9 * * *',
        timezone: 'Europe/Berlin',
        instructions: 'Summarize yesterday',
        goalLabel: 'standup',
      }),
    });
    expect(createRes.status).toBe(201);
    const { task } = (await createRes.json()) as { task: typeof scheduledTasks.$inferSelect };
    expect(task.projectId).toBe('proj-42');
    expect(task.nextRunAt).toBeTruthy();

    // GET filtered
    const listRes = await app.request('/api/scheduled-tasks?targetType=bot&goalLabel=standup');
    expect(listRes.status).toBe(200);
    const { tasks } = (await listRes.json()) as { tasks: Array<typeof scheduledTasks.$inferSelect> };
    expect(tasks).toHaveLength(1);
    expect(tasks[0].id).toBe(task.id);

    // PATCH pause
    const patchRes = await app.request(`/api/scheduled-tasks/${task.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ enabled: false }),
    });
    expect(patchRes.status).toBe(200);
    const { task: paused } = (await patchRes.json()) as { task: typeof scheduledTasks.$inferSelect };
    expect(paused.enabled).toBe(false);
    expect(paused.state).toBe('paused');
    expect(paused.nextRunAt).toBeNull();

    // POST /run-now with dryRun: true
    const runNowRes = await app.request(`/api/scheduled-tasks/${task.id}/run-now`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ dryRun: true }),
    });
    expect(runNowRes.status).toBe(200);
    const { run } = (await runNowRes.json()) as { run: typeof taskRuns.$inferSelect };
    expect(run.status).toBe('dry_run');

    // GET /runs
    const runsRes = await app.request(`/api/scheduled-tasks/${task.id}/runs?limit=10&offset=0`);
    expect(runsRes.status).toBe(200);
    const { runs } = (await runsRes.json()) as { runs: Array<typeof taskRuns.$inferSelect> };
    expect(runs).toHaveLength(1);
    expect(runs[0].id).toBe(run.id);

    // DELETE
    const delRes = await app.request(`/api/scheduled-tasks/${task.id}`, { method: 'DELETE' });
    expect(delRes.status).toBe(200);
    expect(db.select().from(taskRuns).where(eq(taskRuns.taskId, task.id)).all()).toHaveLength(0);
  });

  test('notification:created SSE payload is wrapped as { notification, unreadCount } and dryRun creates no chat_sessions row', async () => {
    const db = createDb(':memory:');
    const events: Array<{ event: string; data: any }> = [];
    const clock = { now: () => new Date('2026-06-01T10:00:00.000Z') };
    const scheduler = new TaskScheduler({
      db,
      clock,
      broadcast: (event, data) => events.push({ event, data }),
      executor: async (ctx) => ({
        status: 'succeeded',
        outputSummary: ctx.dryRun ? 'Dry-run preview' : 'Live output',
      }),
    });

    const nowIso = clock.now().toISOString();
    db.insert(scheduledTasks)
      .values({
        id: 'task-review-fixes',
        title: 'Review Fixes Task',
        targetType: 'agent',
        targetId: 'agent-1',
        scheduleKind: 'interval',
        scheduleExpr: '60000',
        timezone: 'UTC',
        instructions: 'Check status',
        sessionMode: 'fresh',
        deliveryRule: 'always',
        enabled: true,
        state: 'upcoming',
        nextRunAt: nowIso,
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .run();

    const sessionsBeforeDryRun = db.select().from(chatSessions).all().length;
    const dryRun = await scheduler.runTask('task-review-fixes', { dryRun: true });
    expect(dryRun?.status).toBe('dry_run');
    expect(dryRun?.sessionId).toBeNull();
    expect(db.select().from(chatSessions).all().length).toBe(sessionsBeforeDryRun);

    const liveRun = await scheduler.runTask('task-review-fixes');
    expect(liveRun?.status).toBe('succeeded');
    expect(liveRun?.notified).toBe(true);
    const notifEvent = events.find((e) => e.event === 'notification:created');
    expect(notifEvent).toBeDefined();
    expect(notifEvent?.data).toHaveProperty('notification');
    expect(notifEvent?.data.notification.taskId).toBe('task-review-fixes');
    expect(notifEvent?.data.unreadCount).toBe(1);
  });

  test('computes leap-day cron nextRunAt across multi-year gap and rejects past enabled one-time schedules', async () => {
    const nextLeap = computeNextRunAt('cron', '0 0 29 2 *', 'UTC', new Date('2026-01-01T00:00:00.000Z'));
    expect(nextLeap?.toISOString()).toBe('2028-02-29T00:00:00.000Z');

    const db = createDb(':memory:');
    const scheduler = new TaskScheduler({ db, broadcast: () => {} });
    const app = new Hono();
    app.route('/api/scheduled-tasks', createScheduledTasksRoutes({ db, scheduler, broadcast: () => {} }));
    const pastRes = await app.request('/api/scheduled-tasks', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        title: 'Past One-Time',
        targetType: 'agent',
        targetId: 'default-agent',
        scheduleKind: 'once',
        scheduleExpr: '2020-01-01T00:00:00.000Z',
        timezone: 'UTC',
        instructions: 'Should be rejected',
        enabled: true,
      }),
    });
    expect(pastRes.status).toBe(400);
  });
});
