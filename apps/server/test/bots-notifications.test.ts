import { describe, expect, test } from 'bun:test';
import { Hono } from 'hono';
import { createDb } from '../src/db';
import { messages, notifications, scheduledTasks, taskRuns } from '../src/db/schema';
import { createBotsRoutes, intersectAllowedTools } from '../src/routes/bots';
import { createNotificationsRoutes, emitNotification } from '../src/routes/notifications';
import { eq } from 'drizzle-orm';

function createTestHarness(opts?: { runTask?: (taskId: string, opts?: { dryRun?: boolean }) => Promise<unknown> }) {
  const db = createDb(':memory:');
  const events: Array<{ event: string; data: unknown }> = [];
  const broadcast = (event: string, data: unknown) => {
    events.push({ event, data });
  };

  const app = new Hono();
  app.route(
    '/api/bots',
    createBotsRoutes({
      db,
      broadcast,
      runTask: opts?.runTask,
      executeTurn: async ({ prompt }) => `Harness response to: ${prompt}`,
    }),
  );
  app.route('/api/notifications', createNotificationsRoutes({ db, broadcast }));

  return { db, app, events, broadcast };
}

describe('intersectAllowedTools (strict subsetting)', () => {
  test('returns copy of parent tools when requestedTools is omitted', () => {
    const parent = ['web_search', 'read_file'];
    const result = intersectAllowedTools(parent);
    expect(result).toEqual(['web_search', 'read_file']);
    expect(result).not.toBe(parent);
  });

  test('never escalates beyond parent allowed tools', () => {
    const parent = ['web_search', 'read_file'];
    const requested = ['read_file', 'shell_exec', 'delete_file', 'web_search'];
    expect(intersectAllowedTools(parent, requested)).toEqual(['read_file', 'web_search']);
  });

  test('returns empty array when parent has no allowed tools', () => {
    expect(intersectAllowedTools([], ['web_search', 'shell_exec'])).toEqual([]);
    expect(intersectAllowedTools([])).toEqual([]);
  });
});

describe('Bots CRUD & Workspace Binding', () => {
  test('creates bot with dedicated mainSessionId and projectId binding, updates, and deletes cleanly', async () => {
    const { app, db } = createTestHarness();

    const createRes = await app.request('/api/bots', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Release Watcher',
        description: 'Monitors RC builds',
        projectId: 'proj-dashwise',
        allowedTools: ['web_search', 'github.get_pr'],
        maxConcurrentSubagents: 2,
      }),
    });
    expect(createRes.status).toBe(201);
    const { bot } = (await createRes.json()) as any;
    expect(bot.name).toBe('Release Watcher');
    expect(bot.projectId).toBe('proj-dashwise');
    expect(bot.allowedTools).toEqual(['web_search', 'github.get_pr']);
    expect(bot.mainSessionId).toBeTruthy();

    // Detail includes mainSession
    const detailRes = await app.request(`/api/bots/${bot.id}`);
    expect(detailRes.status).toBe(200);
    const detail = (await detailRes.json()) as any;
    expect(detail.mainSession).toBeTruthy();
    expect(detail.mainSession.id).toBe(bot.mainSessionId);
    expect(detail.subagents).toEqual([]);

    // Update bot
    const patchRes = await app.request(`/api/bots/${bot.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Release Watcher v2',
        pinned: true,
        allowedTools: ['web_search'],
      }),
    });
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as any;
    expect(patched.bot.name).toBe('Release Watcher v2');
    expect(patched.bot.pinned).toBe(true);
    expect(patched.bot.allowedTools).toEqual(['web_search']);

    // List bots
    const listRes = await app.request('/api/bots');
    expect(listRes.status).toBe(200);
    const listed = (await listRes.json()) as any;
    expect(listed.bots).toHaveLength(1);
    expect(listed.bots[0].allowedTools).toEqual(['web_search']);

    // Attach a scheduled task and delete bot -> cascades
    const now = new Date().toISOString();
    db.insert(scheduledTasks)
      .values({
        id: 'task-cascade-1',
        title: 'Check RC',
        targetType: 'bot',
        targetId: bot.id,
        scheduleKind: 'interval',
        scheduleExpr: '15m',
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const delRes = await app.request(`/api/bots/${bot.id}`, { method: 'DELETE' });
    expect(delRes.status).toBe(200);
    expect(db.select().from(scheduledTasks).where(eq(scheduledTasks.id, 'task-cascade-1')).get()).toBeUndefined();
  });
});

describe('Subagent Threads: Spawn, Cap, Steering, and Independent Stop', () => {
  test('enforces maxConcurrentSubagents cap, strict tool subsetting, direct steering, and independent stop', async () => {
    const { app, db, events } = createTestHarness();

    const botRes = await app.request('/api/bots', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Research Bot',
        allowedTools: ['web_search', 'read_file'],
        maxConcurrentSubagents: 2,
      }),
    });
    const { bot } = (await botRes.json()) as any;

    // Spawn subagent 1 with attempted escalation
    const sub1Res = await app.request(`/api/bots/${bot.id}/subagents`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        title: 'Check PR #42',
        allowedTools: ['read_file', 'shell_exec'],
        prompt: 'Inspect diff for regressions',
      }),
    });
    expect(sub1Res.status).toBe(201);
    const { subagent: sub1 } = (await sub1Res.json()) as any;
    expect(sub1.allowedTools).toEqual(['read_file']); // shell_exec stripped
    expect(sub1.status).toBe('running');

    // Spawn subagent 2
    const sub2Res = await app.request(`/api/bots/${bot.id}/subagents`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Check CI logs' }),
    });
    expect(sub2Res.status).toBe(201);
    const { subagent: sub2 } = (await sub2Res.json()) as any;
    expect(sub2.allowedTools).toEqual(['web_search', 'read_file']);

    // Spawn subagent 3 -> 409 cap exceeded
    const sub3Res = await app.request(`/api/bots/${bot.id}/subagents`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Third worker' }),
    });
    expect(sub3Res.status).toBe(409);

    // Steer subagent 1 directly (must NOT spawn a new subagent)
    const steerRes = await app.request(`/api/bots/${bot.id}/subagents/${sub1.id}/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        content: 'Focus only on auth middleware',
        postSummary: true,
        summary: 'Checked auth middleware: no regressions.',
      }),
    });
    expect(steerRes.status).toBe(200);
    const steered = (await steerRes.json()) as any;
    expect(steered.subagent.id).toBe(sub1.id);

    // Still only 2 subagents total
    const listSubRes = await app.request(`/api/bots/${bot.id}/subagents`);
    const { subagents } = (await listSubRes.json()) as any;
    expect(subagents).toHaveLength(2);

    // Messages on subagent 1 include initial prompt + steered user message + assistant reply
    const msgsRes = await app.request(`/api/bots/${bot.id}/subagents/${sub1.id}/messages`);
    const { messages: sub1Msgs } = (await msgsRes.json()) as any;
    expect(sub1Msgs).toHaveLength(3);
    expect(sub1Msgs[0].content).toBe('Inspect diff for regressions');
    expect(sub1Msgs[1].content).toBe('Focus only on auth middleware');

    // Parent bot mainSession received summary link
    const parentMsgs = db.select().from(messages).where(eq(messages.sessionId, bot.mainSessionId)).all();
    expect(parentMsgs.some((m) => m.content.includes(`#subagent:${sub1.id}`))).toBe(true);

    // Stop subagent 1 independently -> subagent 2 stays running, slot frees up
    const stopRes = await app.request(`/api/bots/${bot.id}/subagents/${sub1.id}/stop`, { method: 'POST' });
    expect(stopRes.status).toBe(200);
    const stopped = (await stopRes.json()) as any;
    expect(stopped.subagent.status).toBe('stopped');

    const afterStopList = (await (await app.request(`/api/bots/${bot.id}/subagents`)).json()) as any;
    const sub2After = afterStopList.subagents.find((s: any) => s.id === sub2.id);
    expect(sub2After.status).toBe('running');

    // Now spawning a new subagent succeeds because active count is 1 < 2
    const sub4Res = await app.request(`/api/bots/${bot.id}/subagents`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Replacement worker' }),
    });
    expect(sub4Res.status).toBe(201);

    expect(events.some((e) => e.event === 'bot:subagent_created')).toBe(true);
    expect(events.some((e) => e.event === 'bot:subagent_updated')).toBe(true);
  });
});

describe('Bot Tasks: Grouped View, Dry-Run Guard, and Blocker Resolution', () => {
  test('groups tasks by state with goalLabel filter, dry-run emits no notifications, and resolve clears blockers', async () => {
    const { app, db, events } = createTestHarness();

    const botRes = await app.request('/api/bots', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Ops Bot' }),
    });
    const { bot } = (await botRes.json()) as any;

    const now = new Date().toISOString();
    db.insert(scheduledTasks)
      .values([
        {
          id: 'task-blocked',
          title: 'Deploy RC',
          targetType: 'bot',
          targetId: bot.id,
          scheduleKind: 'once',
          scheduleExpr: now,
          goalLabel: 'Dashwise RC',
          state: 'needs_you',
          blockerKind: 'approve_once',
          blockerMessage: 'Needs approval to run deploy script',
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'task-upcoming',
          title: 'Poll build status',
          targetType: 'bot',
          targetId: bot.id,
          scheduleKind: 'interval',
          scheduleExpr: '10m',
          goalLabel: 'Dashwise RC',
          state: 'upcoming',
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'task-done',
          title: 'Archive old logs',
          targetType: 'bot',
          targetId: bot.id,
          scheduleKind: 'once',
          scheduleExpr: now,
          goalLabel: 'Maintenance',
          state: 'done',
          createdAt: now,
          updatedAt: now,
        },
      ])
      .run();

    db.insert(taskRuns)
      .values({
        id: 'run-1',
        taskId: 'task-upcoming',
        status: 'succeeded',
        notified: false,
        outputSummary: 'No changes detected',
        startedAt: now,
        finishedAt: now,
      })
      .run();

    // Grouped view without filter
    const groupedRes = await app.request(`/api/bots/${bot.id}/tasks`);
    expect(groupedRes.status).toBe(200);
    const grouped = (await groupedRes.json()) as any;
    expect(grouped.needs_you).toHaveLength(1);
    expect(grouped.upcoming).toHaveLength(1);
    expect(grouped.upcoming[0].runs).toHaveLength(1);
    expect(grouped.done).toHaveLength(1);

    // Filtered by goalLabel
    const filteredRes = await app.request(`/api/bots/${bot.id}/tasks?goalLabel=Dashwise%20RC`);
    const filtered = (await filteredRes.json()) as any;
    expect(filtered.needs_you).toHaveLength(1);
    expect(filtered.upcoming).toHaveLength(1);
    expect(filtered.done).toHaveLength(0);

    // Dry-run test-run creates dry_run row with notified=false and NO notifications
    const dryRunRes = await app.request(`/api/bots/${bot.id}/tasks/task-upcoming/test-run`, { method: 'POST' });
    expect(dryRunRes.status).toBe(200);
    const dryRunBody = (await dryRunRes.json()) as any;
    expect(dryRunBody.dryRun).toBe(true);
    expect(dryRunBody.run.status).toBe('dry_run');
    expect(dryRunBody.run.notified).toBe(false);
    expect(db.select().from(notifications).all()).toHaveLength(0);

    // Resolve blocked task with approve_once
    const resolveRes = await app.request(`/api/bots/${bot.id}/tasks/task-blocked/resolve`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'approve_once', response: 'Approved for staging' }),
    });
    expect(resolveRes.status).toBe(200);
    const resolved = (await resolveRes.json()) as any;
    expect(resolved.task.blockerKind).toBeNull();
    expect(resolved.task.blockerMessage).toBeNull();
    expect(resolved.task.state).toBe('upcoming');
    expect(events.some((e) => e.event === 'task:resolved')).toBe(true);
  });
});

describe('Notifications API & SSE Broadcasts', () => {
  test('emits notifications, filters unread, marks single and all read with SSE events', async () => {
    const { app, db, events, broadcast } = createTestHarness();

    const first = emitNotification(db, broadcast, {
      botId: 'bot-1',
      kind: 'needs_you',
      title: 'Approval needed',
      body: 'Approve once to continue',
      actionType: 'approve_once',
    });
    expect(first.unreadCount).toBe(1);

    const second = emitNotification(db, broadcast, {
      botId: 'bot-1',
      kind: 'change',
      title: 'RC build finished',
      body: 'All tests passed',
    });
    expect(second.unreadCount).toBe(2);

    // SSE events emitted
    const createdEvents = events.filter((e) => e.event === 'notification:created');
    expect(createdEvents).toHaveLength(2);

    // GET /api/notifications
    const listRes = await app.request('/api/notifications');
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as any;
    expect(listBody.notifications).toHaveLength(2);
    expect(listBody.unreadCount).toBe(2);

    // Mark first as read
    const readOneRes = await app.request(`/api/notifications/${first.notification.id}/read`, { method: 'POST' });
    expect(readOneRes.status).toBe(200);
    const readOneBody = (await readOneRes.json()) as any;
    expect(readOneBody.notification.readAt).toBeTruthy();
    expect(readOneBody.unreadCount).toBe(1);

    // unreadOnly=true returns only the second
    const unreadRes = await app.request('/api/notifications?unreadOnly=true');
    const unreadBody = (await unreadRes.json()) as any;
    expect(unreadBody.notifications).toHaveLength(1);
    expect(unreadBody.notifications[0].id).toBe(second.notification.id);

    // Mark all read
    const readAllRes = await app.request('/api/notifications/read-all', { method: 'POST' });
    expect(readAllRes.status).toBe(200);
    expect(await readAllRes.json()).toEqual({ unreadCount: 0 });

    const unreadCountEvents = events.filter((e) => e.event === 'notification:unread_count');
    expect(unreadCountEvents[unreadCountEvents.length - 1]?.data).toEqual({ unreadCount: 0 });
  });

  test('resolve with resumeNow: true invokes runTask and test-run returns normalized { dryRun, run }', async () => {
    const db = createDb(':memory:');
    const app = new Hono();
    const runCalls: Array<{ taskId: string; dryRun?: boolean }> = [];
    app.route(
      '/api/bots',
      createBotsRoutes({
        db,
        broadcast: () => {},
        runTask: async (taskId, opts) => {
          runCalls.push({ taskId, dryRun: opts?.dryRun });
          return {
            id: `run-${runCalls.length}`,
            taskId,
            sessionId: null,
            status: opts?.dryRun ? 'dry_run' : 'succeeded',
            missedCount: 0,
            notified: false,
            compacted: 'skipped',
            outputSummary: opts?.dryRun ? 'Dry-run result' : 'Resumed result',
            errorMessage: null,
            startedAt: new Date().toISOString(),
            finishedAt: new Date().toISOString(),
          };
        },
      }),
    );

    const createRes = await app.request('/api/bots', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Resume Bot' }),
    });
    const { bot } = (await createRes.json()) as any;
    const now = new Date().toISOString();

    db.insert(scheduledTasks)
      .values({
        id: 'task-resume-1',
        title: 'Blocked Task',
        targetType: 'bot',
        targetId: bot.id,
        scheduleKind: 'interval',
        scheduleExpr: '60000',
        timezone: 'UTC',
        instructions: 'Run after approval',
        sessionMode: 'fresh',
        deliveryRule: 'always',
        enabled: true,
        state: 'needs_you',
        blockerKind: 'approve_once',
        blockerMessage: 'Needs approval',
        createdBy: 'bot',
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const testRunRes = await app.request(`/api/bots/${bot.id}/tasks/task-resume-1/test-run`, { method: 'POST' });
    expect(testRunRes.status).toBe(200);
    const testRunBody = (await testRunRes.json()) as any;
    expect(testRunBody.dryRun).toBe(true);
    expect(testRunBody.run.status).toBe('dry_run');
    expect(runCalls[0]).toEqual({ taskId: 'task-resume-1', dryRun: true });

    const resolveRes = await app.request(`/api/bots/${bot.id}/tasks/task-resume-1/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'approve_once', resumeNow: true }),
    });
    expect(resolveRes.status).toBe(200);
    const resolveBody = (await resolveRes.json()) as any;
    expect(resolveBody.run.status).toBe('succeeded');
    expect(runCalls[1]).toEqual({ taskId: 'task-resume-1', dryRun: undefined });
  });
});
