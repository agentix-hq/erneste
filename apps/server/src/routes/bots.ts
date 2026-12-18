import crypto from 'node:crypto';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { Hono } from 'hono';
import { BlockerActionTypeSchema } from '@erneste/shared';
import type { ErnesteDb } from '../db';
import {
  bots,
  botSubagentThreads,
  botTriggerDeliveries,
  botTriggers,
  chatSessions,
  messages,
  scheduledTasks,
  taskRuns,
} from '../db/schema';
import {
  encryptTriggerSecret,
  generateTriggerSecret,
  hashTriggerSecret,
  serializeTrigger,
} from '../bot-triggers';

export function intersectAllowedTools(parentTools: string[], requestedTools?: string[]): string[] {
  if (parentTools.length === 0) return [];
  const parentSet = new Set(parentTools);
  if (requestedTools === undefined) {
    return [...parentSet];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const tool of requestedTools) {
    if (parentSet.has(tool) && !seen.has(tool)) {
      seen.add(tool);
      result.push(tool);
    }
  }
  return result;
}

function parseJsonStringArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

function serializeBot(row: typeof bots.$inferSelect) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    hatColor: row.hatColor,
    hatGlyph: row.hatGlyph,
    projectId: row.projectId,
    agentProfileId: row.agentProfileId,
    defaultHarness: row.defaultHarness,
    defaultModel: row.defaultModel,
    contextTier: row.contextTier,
    instructions: row.instructions,
    allowedTools: parseJsonStringArray(row.allowedToolsJson),
    mainSessionId: row.mainSessionId,
    maxConcurrentSubagents: row.maxConcurrentSubagents,
    pinned: row.pinned,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function serializeSubagent(row: typeof botSubagentThreads.$inferSelect) {
  return {
    id: row.id,
    botId: row.botId,
    sessionId: row.sessionId,
    title: row.title,
    status: row.status,
    allowedTools: parseJsonStringArray(row.allowedToolsJson),
    summary: row.summary,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function createBotsRoutes(deps: {
  db: ErnesteDb;
  broadcast: (event: string, data: unknown) => void;
  runTask?: (taskId: string, opts?: { dryRun?: boolean }) => Promise<unknown>;
  executeTurn?: (opts: {
    harness: string;
    model: string;
    sessionId: string;
    prompt: string;
  }) => Promise<string>;
}): Hono {
  const { db, broadcast, runTask, executeTurn } = deps;
  const app = new Hono();

  // List bots
  app.get('/', (c) => {
    const rows = db.select().from(bots).orderBy(desc(bots.pinned), desc(bots.updatedAt)).all();
    return c.json({ bots: rows.map(serializeBot) });
  });

  // Create bot + dedicated main chat session
  app.post('/', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name) {
      return c.json({ error: 'Bot name is required' }, 400);
    }

    const now = new Date().toISOString();
    const botId = `bot-${crypto.randomUUID()}`;
    const mainSessionId = `session-bot-${crypto.randomUUID()}`;
    const defaultHarness = typeof body.defaultHarness === 'string' && body.defaultHarness ? body.defaultHarness : 'antigravity';
    const defaultModel = typeof body.defaultModel === 'string' && body.defaultModel ? body.defaultModel : 'gemini-4-neon';
    const contextTier = typeof body.contextTier === 'string' && body.contextTier ? body.contextTier : 'full';
    const agentProfileId = typeof body.agentProfileId === 'string' && body.agentProfileId ? body.agentProfileId : null;
    const projectId = typeof body.projectId === 'string' && body.projectId ? body.projectId : null;
    const allowedTools = Array.isArray(body.allowedTools)
      ? body.allowedTools.filter((t): t is string => typeof t === 'string')
      : [];
    const maxConcurrentSubagents =
      typeof body.maxConcurrentSubagents === 'number' && Number.isInteger(body.maxConcurrentSubagents) && body.maxConcurrentSubagents >= 1
        ? body.maxConcurrentSubagents
        : 4;

    db.insert(chatSessions)
      .values({
        id: mainSessionId,
        agentProfileId: agentProfileId ?? botId,
        projectId,
        title: name,
        harness: defaultHarness,
        model: defaultModel,
        thinkingLevel: 'Low',
        contextTier,
        guardianReview: true,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const row: typeof bots.$inferInsert = {
      id: botId,
      name,
      description: typeof body.description === 'string' ? body.description : '',
      hatColor: typeof body.hatColor === 'string' && body.hatColor ? body.hatColor : '#d9622b',
      hatGlyph: typeof body.hatGlyph === 'string' && body.hatGlyph ? body.hatGlyph : 'bot',
      projectId,
      agentProfileId,
      defaultHarness,
      defaultModel,
      contextTier,
      instructions: typeof body.instructions === 'string' ? body.instructions : '',
      allowedToolsJson: JSON.stringify(allowedTools),
      mainSessionId,
      maxConcurrentSubagents,
      pinned: Boolean(body.pinned),
      createdAt: now,
      updatedAt: now,
    };

    db.insert(bots).values(row).run();
    const created = db.select().from(bots).where(eq(bots.id, botId)).get()!;
    return c.json({ bot: serializeBot(created) }, 201);
  });

  // Get bot detail
  app.get('/:id', (c) => {
    const id = c.req.param('id');
    const row = db.select().from(bots).where(eq(bots.id, id)).get();
    if (!row) {
      return c.json({ error: 'Bot not found' }, 404);
    }

    const subagents = db
      .select()
      .from(botSubagentThreads)
      .where(eq(botSubagentThreads.botId, id))
      .orderBy(desc(botSubagentThreads.updatedAt))
      .all()
      .map(serializeSubagent);

    const mainSession = db.select().from(chatSessions).where(eq(chatSessions.id, row.mainSessionId)).get() ?? null;

    return c.json({ bot: serializeBot(row), subagents, mainSession });
  });

  // Update bot
  app.patch('/:id', async (c) => {
    const id = c.req.param('id');
    const existing = db.select().from(bots).where(eq(bots.id, id)).get();
    if (!existing) {
      return c.json({ error: 'Bot not found' }, 404);
    }

    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const now = new Date().toISOString();

    const updates: Partial<typeof bots.$inferInsert> = { updatedAt: now };
    if (typeof body.name === 'string' && body.name.trim()) updates.name = body.name.trim();
    if (typeof body.description === 'string') updates.description = body.description;
    if (typeof body.hatColor === 'string') updates.hatColor = body.hatColor;
    if (typeof body.hatGlyph === 'string') updates.hatGlyph = body.hatGlyph;
    if (body.projectId === null || typeof body.projectId === 'string') updates.projectId = body.projectId;
    if (body.agentProfileId === null || typeof body.agentProfileId === 'string') updates.agentProfileId = body.agentProfileId;
    if (typeof body.defaultHarness === 'string') updates.defaultHarness = body.defaultHarness;
    if (typeof body.defaultModel === 'string') updates.defaultModel = body.defaultModel;
    if (typeof body.contextTier === 'string') updates.contextTier = body.contextTier;
    if (typeof body.instructions === 'string') updates.instructions = body.instructions;
    if (Array.isArray(body.allowedTools)) {
      const cleaned = body.allowedTools.filter((t): t is string => typeof t === 'string');
      updates.allowedToolsJson = JSON.stringify(cleaned);
    }
    if (typeof body.maxConcurrentSubagents === 'number' && Number.isInteger(body.maxConcurrentSubagents) && body.maxConcurrentSubagents >= 1) {
      updates.maxConcurrentSubagents = body.maxConcurrentSubagents;
    }
    if (typeof body.pinned === 'boolean') updates.pinned = body.pinned;

    db.update(bots).set(updates).where(eq(bots.id, id)).run();
    const updated = db.select().from(bots).where(eq(bots.id, id)).get()!;
    return c.json({ bot: serializeBot(updated) });
  });

  // Delete bot, its subagent threads, and its scheduled tasks
  app.delete('/:id', (c) => {
    const id = c.req.param('id');
    const existing = db.select().from(bots).where(eq(bots.id, id)).get();
    if (!existing) {
      return c.json({ error: 'Bot not found' }, 404);
    }

    db.delete(botSubagentThreads).where(eq(botSubagentThreads.botId, id)).run();
    db.delete(botTriggerDeliveries).where(eq(botTriggerDeliveries.botId, id)).run();
    db.delete(botTriggers).where(eq(botTriggers.botId, id)).run();

    const botTasks = db
      .select({ id: scheduledTasks.id })
      .from(scheduledTasks)
      .where(and(eq(scheduledTasks.targetType, 'bot'), eq(scheduledTasks.targetId, id)))
      .all();

    if (botTasks.length > 0) {
      const taskIds = botTasks.map((t) => t.id);
      db.delete(taskRuns).where(inArray(taskRuns.taskId, taskIds)).run();
      db.delete(scheduledTasks).where(inArray(scheduledTasks.id, taskIds)).run();
    }

    db.delete(bots).where(eq(bots.id, id)).run();
    return c.json({ ok: true, id });
  });

  // List subagent threads for a bot
  app.get('/:id/subagents', (c) => {
    const id = c.req.param('id');
    const bot = db.select().from(bots).where(eq(bots.id, id)).get();
    if (!bot) {
      return c.json({ error: 'Bot not found' }, 404);
    }

    const rows = db
      .select()
      .from(botSubagentThreads)
      .where(eq(botSubagentThreads.botId, id))
      .orderBy(desc(botSubagentThreads.updatedAt))
      .all();

    return c.json({ subagents: rows.map(serializeSubagent) });
  });

  // Spawn child subagent thread
  app.post('/:id/subagents', async (c) => {
    const botId = c.req.param('id');
    const bot = db.select().from(bots).where(eq(bots.id, botId)).get();
    if (!bot) {
      return c.json({ error: 'Bot not found' }, 404);
    }

    const activeThreads = db
      .select({ id: botSubagentThreads.id })
      .from(botSubagentThreads)
      .where(and(eq(botSubagentThreads.botId, botId), inArray(botSubagentThreads.status, ['running', 'waiting'])))
      .all();

    if (activeThreads.length >= bot.maxConcurrentSubagents) {
      return c.json(
        {
          error: `Max concurrent subagents (${bot.maxConcurrentSubagents}) reached`,
          activeCount: activeThreads.length,
          maxConcurrentSubagents: bot.maxConcurrentSubagents,
        },
        409,
      );
    }

    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim() : 'Subagent task';
    const parentTools = parseJsonStringArray(bot.allowedToolsJson);
    const requestedTools = Array.isArray(body.allowedTools)
      ? body.allowedTools.filter((t): t is string => typeof t === 'string')
      : undefined;
    const effectiveTools = intersectAllowedTools(parentTools, requestedTools);

    const now = new Date().toISOString();
    const subagentId = `subagent-${crypto.randomUUID()}`;
    const sessionId = `session-subagent-${crypto.randomUUID()}`;

    db.insert(chatSessions)
      .values({
        id: sessionId,
        agentProfileId: bot.agentProfileId ?? bot.id,
        projectId: bot.projectId,
        title,
        harness: bot.defaultHarness,
        model: bot.defaultModel,
        thinkingLevel: 'Low',
        contextTier: bot.contextTier,
        guardianReview: true,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    db.insert(botSubagentThreads)
      .values({
        id: subagentId,
        botId,
        sessionId,
        title,
        status: 'running',
        allowedToolsJson: JSON.stringify(effectiveTools),
        summary: typeof body.summary === 'string' ? body.summary : null,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const initialPrompt =
      typeof body.prompt === 'string' && body.prompt.trim()
        ? body.prompt.trim()
        : typeof body.initialPrompt === 'string' && body.initialPrompt.trim()
          ? body.initialPrompt.trim()
          : null;

    if (initialPrompt) {
      db.insert(messages)
        .values({
          id: `msg-${crypto.randomUUID()}`,
          sessionId,
          role: 'user',
          content: initialPrompt,
          createdAt: now,
        })
        .run();
    }

    const created = db.select().from(botSubagentThreads).where(eq(botSubagentThreads.id, subagentId)).get()!;
    const serialized = serializeSubagent(created);
    broadcast('bot:subagent_created', { botId, subagent: serialized });

    return c.json({ subagent: serialized }, 201);
  });

  // Get messages for a subagent thread
  app.get('/:id/subagents/:subagentId/messages', (c) => {
    const botId = c.req.param('id');
    const subagentId = c.req.param('subagentId');
    const subagent = db
      .select()
      .from(botSubagentThreads)
      .where(and(eq(botSubagentThreads.id, subagentId), eq(botSubagentThreads.botId, botId)))
      .get();

    if (!subagent) {
      return c.json({ error: 'Subagent thread not found' }, 404);
    }

    const threadMessages = db
      .select()
      .from(messages)
      .where(eq(messages.sessionId, subagent.sessionId))
      .orderBy(asc(messages.createdAt))
      .all();

    return c.json({ subagent: serializeSubagent(subagent), messages: threadMessages });
  });

  // Steer an existing subagent thread directly (never spawns a new worker)
  app.post('/:id/subagents/:subagentId/messages', async (c) => {
    const botId = c.req.param('id');
    const subagentId = c.req.param('subagentId');
    const bot = db.select().from(bots).where(eq(bots.id, botId)).get();
    if (!bot) {
      return c.json({ error: 'Bot not found' }, 404);
    }

    const subagent = db
      .select()
      .from(botSubagentThreads)
      .where(and(eq(botSubagentThreads.id, subagentId), eq(botSubagentThreads.botId, botId)))
      .get();

    if (!subagent) {
      return c.json({ error: 'Subagent thread not found' }, 404);
    }

    if (subagent.status === 'stopped') {
      return c.json({ error: 'Cannot steer a stopped subagent thread' }, 409);
    }

    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const content = typeof body.content === 'string' ? body.content.trim() : '';
    if (!content) {
      return c.json({ error: 'Message content is required' }, 400);
    }

    const now = new Date().toISOString();
    const userMessage = {
      id: `msg-${crypto.randomUUID()}`,
      sessionId: subagent.sessionId,
      role: 'user',
      content,
      toolCallsJson: null,
      createdAt: now,
    };
    db.insert(messages).values(userMessage).run();

    let assistantContent: string;
    if (executeTurn) {
      try {
        assistantContent = await executeTurn({
          harness: bot.defaultHarness,
          model: bot.defaultModel,
          sessionId: subagent.sessionId,
          prompt: content,
        });
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        db.update(botSubagentThreads)
          .set({ status: 'failed', summary: errMsg, updatedAt: new Date().toISOString() })
          .where(eq(botSubagentThreads.id, subagentId))
          .run();
        return c.json({ error: `Subagent execution failed: ${errMsg}` }, 502);
      }
    } else if (typeof body.assistantReply === 'string' && body.assistantReply.trim()) {
      assistantContent = body.assistantReply.trim();
    } else {
      return c.json({ error: 'No Harness executor configured for subagent steering' }, 503);
    }

    // Re-check status after async execution so a stopped subagent cannot post a late result
    const latest = db
      .select()
      .from(botSubagentThreads)
      .where(eq(botSubagentThreads.id, subagentId))
      .get();
    if (!latest || latest.status === 'stopped') {
      return c.json({ error: 'Subagent thread was stopped before reply completed' }, 409);
    }

    const replyNow = new Date(Date.now() + 1).toISOString();

    const assistantMessage = {
      id: `msg-${crypto.randomUUID()}`,
      sessionId: subagent.sessionId,
      role: 'assistant',
      content: assistantContent,
      toolCallsJson: null,
      createdAt: replyNow,
    };
    db.insert(messages).values(assistantMessage).run();

    const nextStatus =
      typeof body.status === 'string' && ['running', 'waiting', 'completed', 'stopped', 'failed'].includes(body.status)
        ? body.status
        : subagent.status;
    const nextSummary = typeof body.summary === 'string' ? body.summary : subagent.summary;

    db.update(botSubagentThreads)
      .set({
        status: nextStatus,
        summary: nextSummary,
        updatedAt: replyNow,
      })
      .where(eq(botSubagentThreads.id, subagentId))
      .run();

    const shouldPostSummary = body.postSummary === true || nextStatus === 'completed';
    if (shouldPostSummary) {
      const summaryText = nextSummary ?? assistantContent;
      db.insert(messages)
        .values({
          id: `msg-${crypto.randomUUID()}`,
          sessionId: bot.mainSessionId,
          role: 'assistant',
          content: `[Subagent: ${subagent.title}](#subagent:${subagent.id}) — ${summaryText}`,
          createdAt: replyNow,
        })
        .run();
    }

    const updated = db.select().from(botSubagentThreads).where(eq(botSubagentThreads.id, subagentId)).get()!;
    const serialized = serializeSubagent(updated);
    broadcast('bot:subagent_updated', { botId, subagent: serialized });

    return c.json({ subagent: serialized, userMessage, assistantMessage });
  });

  // Stop a subagent thread independently
  app.post('/:id/subagents/:subagentId/stop', (c) => {
    const botId = c.req.param('id');
    const subagentId = c.req.param('subagentId');
    const subagent = db
      .select()
      .from(botSubagentThreads)
      .where(and(eq(botSubagentThreads.id, subagentId), eq(botSubagentThreads.botId, botId)))
      .get();

    if (!subagent) {
      return c.json({ error: 'Subagent thread not found' }, 404);
    }

    const now = new Date().toISOString();
    db.update(botSubagentThreads)
      .set({ status: 'stopped', updatedAt: now })
      .where(eq(botSubagentThreads.id, subagentId))
      .run();

    const updated = db.select().from(botSubagentThreads).where(eq(botSubagentThreads.id, subagentId)).get()!;
    const serialized = serializeSubagent(updated);
    broadcast('bot:subagent_updated', { botId, subagent: serialized });

    return c.json({ subagent: serialized });
  });

  // Grouped Bot Tasks view
  app.get('/:id/tasks', (c) => {
    const botId = c.req.param('id');
    const bot = db.select().from(bots).where(eq(bots.id, botId)).get();
    if (!bot) {
      return c.json({ error: 'Bot not found' }, 404);
    }

    const goalLabel = c.req.query('goalLabel');
    const conditions = [eq(scheduledTasks.targetType, 'bot'), eq(scheduledTasks.targetId, botId)];
    if (goalLabel) {
      conditions.push(eq(scheduledTasks.goalLabel, goalLabel));
    }

    const tasks = db
      .select()
      .from(scheduledTasks)
      .where(and(...conditions))
      .orderBy(desc(scheduledTasks.updatedAt))
      .all();

    const grouped: Record<'needs_you' | 'upcoming' | 'in_progress' | 'done' | 'paused', Array<typeof scheduledTasks.$inferSelect & { runs: Array<typeof taskRuns.$inferSelect> }>> = {
      needs_you: [],
      upcoming: [],
      in_progress: [],
      done: [],
      paused: [],
    };

    for (const task of tasks) {
      const runs = db
        .select()
        .from(taskRuns)
        .where(eq(taskRuns.taskId, task.id))
        .orderBy(desc(taskRuns.startedAt))
        .limit(10)
        .all();

      const item = { ...task, runs };
      if (task.state === 'needs_you' || task.state === 'upcoming' || task.state === 'in_progress' || task.state === 'done' || task.state === 'paused') {
        grouped[task.state].push(item);
      } else {
        grouped.upcoming.push(item);
      }
    }

    return c.json(grouped);
  });

  // Dry-run preview for a Bot task (never emits notifications)
  app.post('/:id/tasks/:taskId/test-run', async (c) => {
    const botId = c.req.param('id');
    const taskId = c.req.param('taskId');
    const task = db
      .select()
      .from(scheduledTasks)
      .where(and(eq(scheduledTasks.id, taskId), eq(scheduledTasks.targetType, 'bot'), eq(scheduledTasks.targetId, botId)))
      .get();

    if (!task) {
      return c.json({ error: 'Bot task not found' }, 404);
    }

    if (runTask) {
      const run = await runTask(taskId, { dryRun: true });
      return c.json({ dryRun: true, run });
    }

    const now = new Date().toISOString();
    const runId = `run-${crypto.randomUUID()}`;
    const dryRunRow: typeof taskRuns.$inferSelect = {
      id: runId,
      taskId: task.id,
      sessionId: task.reusedSessionId ?? null,
      status: 'dry_run',
      missedCount: 0,
      notified: false,
      compacted: 'skipped',
      outputSummary: `Dry-run preview for "${task.title}" (no notifications sent, no external writes).`,
      errorMessage: null,
      startedAt: now,
      finishedAt: now,
    };

    db.insert(taskRuns).values(dryRunRow).run();
    return c.json({ dryRun: true, run: dryRunRow });
  });

  // Resolve a blocked Bot task
  app.post('/:id/tasks/:taskId/resolve', async (c) => {
    const botId = c.req.param('id');
    const taskId = c.req.param('taskId');
    const bot = db.select().from(bots).where(eq(bots.id, botId)).get();
    if (!bot) {
      return c.json({ error: 'Bot not found' }, 404);
    }

    const task = db
      .select()
      .from(scheduledTasks)
      .where(and(eq(scheduledTasks.id, taskId), eq(scheduledTasks.targetType, 'bot'), eq(scheduledTasks.targetId, botId)))
      .get();

    if (!task) {
      return c.json({ error: 'Bot task not found' }, 404);
    }

    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const parsedAction = BlockerActionTypeSchema.safeParse(body.action);
    if (!parsedAction.success) {
      return c.json({ error: 'Invalid resolve action; expected approve_once, answer, or reconnect' }, 400);
    }

    const action = parsedAction.data;
    const responseText = typeof body.response === 'string' ? body.response.trim() : '';
    const nextState = body.resumeNow === true ? 'in_progress' : 'upcoming';
    const now = new Date().toISOString();

    db.update(scheduledTasks)
      .set({
        blockerKind: null,
        blockerMessage: null,
        state: nextState,
        updatedAt: now,
      })
      .where(eq(scheduledTasks.id, taskId))
      .run();

    const noteContent = responseText
      ? `Resolved task "${task.title}" via ${action}: ${responseText}`
      : `Resolved task "${task.title}" via ${action}.`;

    db.insert(messages)
      .values({
        id: `msg-${crypto.randomUUID()}`,
        sessionId: bot.mainSessionId,
        role: 'system',
        content: noteContent,
        createdAt: now,
      })
      .run();

    const updated = db.select().from(scheduledTasks).where(eq(scheduledTasks.id, taskId)).get()!;
    broadcast('task:resolved', { botId, taskId, action, task: updated });

    if (body.resumeNow === true && runTask) {
      const run = await runTask(taskId);
      const afterRun = db.select().from(scheduledTasks).where(eq(scheduledTasks.id, taskId)).get() ?? updated;
      return c.json({ task: afterRun, run });
    }

    return c.json({ task: updated });
  });

  // List triggers for a bot
  app.get('/:id/triggers', (c) => {
    const botId = c.req.param('id');
    const bot = db.select().from(bots).where(eq(bots.id, botId)).get();
    if (!bot) {
      return c.json({ error: 'Bot not found' }, 404);
    }

    const rows = db
      .select()
      .from(botTriggers)
      .where(eq(botTriggers.botId, botId))
      .orderBy(desc(botTriggers.createdAt))
      .all();

    return c.json({ triggers: rows.map(serializeTrigger) });
  });

  // Create a bot trigger (returns raw secret once)
  app.post('/:id/triggers', async (c) => {
    const botId = c.req.param('id');
    const bot = db.select().from(bots).where(eq(bots.id, botId)).get();
    if (!bot) {
      return c.json({ error: 'Bot not found' }, 404);
    }

    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name) {
      return c.json({ error: 'Trigger name is required' }, 400);
    }

    const kind = body.kind === 'git_hook' ? 'git_hook' : 'webhook';
    const eventFilter =
      typeof body.eventFilter === 'string' && body.eventFilter.trim()
        ? body.eventFilter.trim()
        : null;
    const promptTemplate = typeof body.promptTemplate === 'string' ? body.promptTemplate : '';
    const enabled = typeof body.enabled === 'boolean' ? body.enabled : true;

    const rawSecret = generateTriggerSecret();
    const secretHash = hashTriggerSecret(rawSecret);
    const secretEnc = encryptTriggerSecret(rawSecret);
    const now = new Date().toISOString();
    const triggerId = `trig-${crypto.randomUUID()}`;

    db.insert(botTriggers)
      .values({
        id: triggerId,
        botId,
        name,
        kind,
        eventFilter,
        secretHash,
        secretEnc,
        promptTemplate,
        enabled,
        lastTriggeredAt: null,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const created = db.select().from(botTriggers).where(eq(botTriggers.id, triggerId)).get()!;
    const serialized = serializeTrigger(created);
    broadcast('bot:trigger_created', { botId, trigger: serialized });
    return c.json({ trigger: serialized, secret: rawSecret }, 201);
  });

  // Update a bot trigger (pause/resume, edit filter/template/name)
  app.patch('/:id/triggers/:triggerId', async (c) => {
    const botId = c.req.param('id');
    const triggerId = c.req.param('triggerId');
    const existing = db
      .select()
      .from(botTriggers)
      .where(and(eq(botTriggers.id, triggerId), eq(botTriggers.botId, botId)))
      .get();
    if (!existing) {
      return c.json({ error: 'Trigger not found' }, 404);
    }

    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const now = new Date().toISOString();
    const updates: Partial<typeof botTriggers.$inferInsert> = { updatedAt: now };

    if (typeof body.name === 'string' && body.name.trim()) updates.name = body.name.trim();
    if (body.kind === 'webhook' || body.kind === 'git_hook') updates.kind = body.kind;
    if (body.eventFilter === null) {
      updates.eventFilter = null;
    } else if (typeof body.eventFilter === 'string') {
      updates.eventFilter = body.eventFilter.trim() || null;
    }
    if (typeof body.promptTemplate === 'string') updates.promptTemplate = body.promptTemplate;
    if (typeof body.enabled === 'boolean') updates.enabled = body.enabled;

    db.update(botTriggers).set(updates).where(eq(botTriggers.id, triggerId)).run();
    const updated = db.select().from(botTriggers).where(eq(botTriggers.id, triggerId)).get()!;
    const serialized = serializeTrigger(updated);
    broadcast('bot:trigger_updated', { botId, trigger: serialized });
    return c.json({ trigger: serialized });
  });

  // Delete a bot trigger and its delivery history
  app.delete('/:id/triggers/:triggerId', (c) => {
    const botId = c.req.param('id');
    const triggerId = c.req.param('triggerId');
    const existing = db
      .select()
      .from(botTriggers)
      .where(and(eq(botTriggers.id, triggerId), eq(botTriggers.botId, botId)))
      .get();
    if (!existing) {
      return c.json({ error: 'Trigger not found' }, 404);
    }

    db.delete(botTriggerDeliveries).where(eq(botTriggerDeliveries.triggerId, triggerId)).run();
    db.delete(botTriggers).where(eq(botTriggers.id, triggerId)).run();
    broadcast('bot:trigger_deleted', { botId, triggerId });
    return c.json({ ok: true, id: triggerId });
  });

  // List recent trigger deliveries (event feed) for a bot
  app.get('/:id/triggers/deliveries', (c) => {
    const botId = c.req.param('id');
    const bot = db.select().from(bots).where(eq(bots.id, botId)).get();
    if (!bot) {
      return c.json({ error: 'Bot not found' }, 404);
    }

    const triggerId = c.req.query('triggerId');
    const conditions = [eq(botTriggerDeliveries.botId, botId)];
    if (triggerId) {
      conditions.push(eq(botTriggerDeliveries.triggerId, triggerId));
    }

    const deliveries = db
      .select()
      .from(botTriggerDeliveries)
      .where(and(...conditions))
      .orderBy(desc(botTriggerDeliveries.createdAt))
      .limit(50)
      .all();

    return c.json({ deliveries });
  });

  return app;
}
