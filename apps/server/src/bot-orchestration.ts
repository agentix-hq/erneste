import crypto from 'node:crypto';
import { and, desc, eq, inArray } from 'drizzle-orm';
import type { BotMetaToolProvider } from '@erneste/mcp-gateway';
import type { ErnesteDb } from './db';
import { bots, botSubagentThreads, chatSessions, messages, scheduledTasks } from './db/schema';
import { computeNextRunAt, validateSchedule } from './schedule-calc';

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

export function parseJsonStringArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

export function serializeSubagent(row: typeof botSubagentThreads.$inferSelect) {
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

export type SerializedSubagent = ReturnType<typeof serializeSubagent>;

export function listBotSubthreads(db: ErnesteDb, botId: string): SerializedSubagent[] {
  const rows = db
    .select()
    .from(botSubagentThreads)
    .where(eq(botSubagentThreads.botId, botId))
    .orderBy(desc(botSubagentThreads.updatedAt))
    .all();
  return rows.map(serializeSubagent);
}

export class BotOrchestrationError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'BotOrchestrationError';
  }
}

export function spawnBotSubthread(
  db: ErnesteDb,
  broadcast: (event: string, data: unknown) => void,
  botId: string,
  input: {
    title?: string;
    prompt?: string;
    allowedTools?: string[];
    summary?: string;
  },
): SerializedSubagent {
  const bot = db.select().from(bots).where(eq(bots.id, botId)).get();
  if (!bot) {
    throw new BotOrchestrationError('Bot not found', 404);
  }

  const activeThreads = db
    .select({ id: botSubagentThreads.id })
    .from(botSubagentThreads)
    .where(and(eq(botSubagentThreads.botId, botId), inArray(botSubagentThreads.status, ['running', 'waiting'])))
    .all();

  if (activeThreads.length >= bot.maxConcurrentSubagents) {
    throw new BotOrchestrationError(
      `Max concurrent subagents (${bot.maxConcurrentSubagents}) reached`,
      409,
      {
        activeCount: activeThreads.length,
        maxConcurrentSubagents: bot.maxConcurrentSubagents,
      },
    );
  }

  const title = input.title?.trim() || 'Subagent task';
  const parentTools = parseJsonStringArray(bot.allowedToolsJson);
  const effectiveTools = intersectAllowedTools(parentTools, input.allowedTools);

  const now = new Date().toISOString();
  const subagentId = `subagent-${crypto.randomUUID()}`;
  const sessionId = `session-subagent-${crypto.randomUUID()}`;

  db.insert(chatSessions)
    .values({
      id: sessionId,
      agentProfileId: bot.agentProfileId ?? bot.id,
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
      summary: typeof input.summary === 'string' ? input.summary : null,
      createdAt: now,
      updatedAt: now,
    })
    .run();

  const initialPrompt = input.prompt?.trim() || null;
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
  return serialized;
}

export function messageBotSubthread(
  db: ErnesteDb,
  broadcast: (event: string, data: unknown) => void,
  botId: string,
  subagentId: string,
  input: {
    content: string;
    assistantReply?: string;
    status?: string;
    summary?: string;
    postSummary?: boolean;
  },
) {
  const bot = db.select().from(bots).where(eq(bots.id, botId)).get();
  if (!bot) {
    throw new BotOrchestrationError('Bot not found', 404);
  }

  const subagent = db
    .select()
    .from(botSubagentThreads)
    .where(and(eq(botSubagentThreads.id, subagentId), eq(botSubagentThreads.botId, botId)))
    .get();
  if (!subagent) {
    throw new BotOrchestrationError('Subagent thread not found', 404);
  }

  const content = input.content.trim();
  if (!content) {
    throw new BotOrchestrationError('Message content is required', 400);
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

  const replyNow = new Date(Date.now() + 1).toISOString();
  const assistantContent =
    typeof input.assistantReply === 'string' && input.assistantReply.trim()
      ? input.assistantReply.trim()
      : `Acknowledged steering instruction on "${subagent.title}".`;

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
    typeof input.status === 'string' &&
    ['running', 'waiting', 'completed', 'stopped', 'failed'].includes(input.status)
      ? input.status
      : subagent.status;
  const nextSummary = typeof input.summary === 'string' ? input.summary : subagent.summary;

  db.update(botSubagentThreads)
    .set({
      status: nextStatus,
      summary: nextSummary,
      updatedAt: replyNow,
    })
    .where(eq(botSubagentThreads.id, subagentId))
    .run();

  const shouldPostSummary =
    input.postSummary === true || nextStatus === 'completed' || nextStatus === 'failed';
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

  return { subagent: serialized, userMessage, assistantMessage };
}

export function stopBotSubthread(
  db: ErnesteDb,
  broadcast: (event: string, data: unknown) => void,
  botId: string,
  subagentId: string,
): SerializedSubagent {
  const subagent = db
    .select()
    .from(botSubagentThreads)
    .where(and(eq(botSubagentThreads.id, subagentId), eq(botSubagentThreads.botId, botId)))
    .get();
  if (!subagent) {
    throw new BotOrchestrationError('Subagent thread not found', 404);
  }

  const now = new Date().toISOString();
  db.update(botSubagentThreads)
    .set({ status: 'stopped', updatedAt: now })
    .where(eq(botSubagentThreads.id, subagentId))
    .run();

  const updated = db.select().from(botSubagentThreads).where(eq(botSubagentThreads.id, subagentId)).get()!;
  const serialized = serializeSubagent(updated);
  broadcast('bot:subagent_updated', { botId, subagent: serialized });
  return serialized;
}

export function manageBotTask(
  db: ErnesteDb,
  broadcast: (event: string, data: unknown) => void,
  botId: string,
  input: {
    action: 'create' | 'pause' | 'resume' | 'complete';
    taskId?: string;
    title?: string;
    scheduleKind?: 'once' | 'interval' | 'cron';
    scheduleExpr?: string;
    timezone?: string;
    instructions?: string;
    goalLabel?: string;
    sessionMode?: 'fresh' | 'reuse';
    deliveryRule?: 'always' | 'on_change' | 'on_blocker';
  },
) {
  const bot = db.select().from(bots).where(eq(bots.id, botId)).get();
  if (!bot) {
    throw new BotOrchestrationError('Bot not found', 404);
  }

  const now = new Date().toISOString();

  if (input.action === 'create') {
    const title = input.title?.trim();
    if (!title) {
      throw new BotOrchestrationError('title is required to create a task', 400);
    }
    const scheduleKind = input.scheduleKind ?? 'cron';
    const scheduleExpr = input.scheduleExpr?.trim() || '0 9 * * *';
    const timezone = input.timezone?.trim() || 'UTC';
    const validation = validateSchedule(scheduleKind, scheduleExpr, timezone);
    if (!validation.valid) {
      throw new BotOrchestrationError(validation.error ?? 'Invalid schedule', 400);
    }
    const nextRunAt = computeNextRunAt(scheduleKind, scheduleExpr, timezone, new Date())?.toISOString() ?? null;
    const taskId = `task-${crypto.randomUUID()}`;
    const row: typeof scheduledTasks.$inferInsert = {
      id: taskId,
      title,
      targetType: 'bot',
      targetId: botId,
      projectId: bot.projectId,
      scheduleKind,
      scheduleExpr,
      timezone,
      instructions: input.instructions ?? '',
      goalLabel: input.goalLabel ?? null,
      sessionMode: input.sessionMode ?? 'fresh',
      reusedSessionId: input.sessionMode === 'reuse' ? bot.mainSessionId : null,
      deliveryRule: input.deliveryRule ?? 'on_change',
      enabled: true,
      state: 'upcoming',
      nextRunAt,
      createdBy: 'bot',
      createdAt: now,
      updatedAt: now,
    };
    db.insert(scheduledTasks).values(row).run();
    const created = db.select().from(scheduledTasks).where(eq(scheduledTasks.id, taskId)).get()!;
    broadcast('task:created', { botId, task: created });
    return { task: created };
  }

  const taskId = input.taskId?.trim();
  if (!taskId) {
    throw new BotOrchestrationError(`taskId is required for ${input.action}`, 400);
  }

  const existing = db
    .select()
    .from(scheduledTasks)
    .where(
      and(
        eq(scheduledTasks.id, taskId),
        eq(scheduledTasks.targetType, 'bot'),
        eq(scheduledTasks.targetId, botId),
      ),
    )
    .get();
  if (!existing) {
    throw new BotOrchestrationError('Bot-owned task not found', 404);
  }

  if (input.action === 'pause') {
    db.update(scheduledTasks)
      .set({ enabled: false, state: 'paused', updatedAt: now })
      .where(eq(scheduledTasks.id, taskId))
      .run();
  } else if (input.action === 'resume') {
    const nextRunAt =
      computeNextRunAt(
        existing.scheduleKind as 'once' | 'interval' | 'cron',
        existing.scheduleExpr,
        existing.timezone,
        new Date(),
      )?.toISOString() ?? null;
    db.update(scheduledTasks)
      .set({ enabled: true, state: 'upcoming', nextRunAt, updatedAt: now })
      .where(eq(scheduledTasks.id, taskId))
      .run();
  } else if (input.action === 'complete') {
    db.update(scheduledTasks)
      .set({ enabled: false, state: 'done', updatedAt: now })
      .where(eq(scheduledTasks.id, taskId))
      .run();
  }

  const updated = db.select().from(scheduledTasks).where(eq(scheduledTasks.id, taskId)).get()!;
  broadcast('task:updated', { botId, task: updated });
  return { task: updated };
}

export function createBotMetaToolProvider(
  db: ErnesteDb,
  broadcast: (event: string, data: unknown) => void,
): BotMetaToolProvider {
  return {
    resolveBotForMainSession(sessionId: string): string | null {
      const bot = db
        .select({ id: bots.id })
        .from(bots)
        .where(eq(bots.mainSessionId, sessionId))
        .get();
      return bot?.id ?? null;
    },
    async listSubthreads(botId: string) {
      return {
        subthreads: listBotSubthreads(db, botId).map((s) => ({
          id: s.id,
          title: s.title,
          status: s.status,
          summary: s.summary,
          allowedTools: s.allowedTools,
          updatedAt: s.updatedAt,
        })),
      };
    },
    async spawnSubthread(botId, args) {
      const subthread = spawnBotSubthread(db, broadcast, botId, args);
      return { subthread };
    },
    async messageSubthread(botId, args) {
      return messageBotSubthread(db, broadcast, botId, args.subthreadId, {
        content: args.content,
        status: args.status,
        summary: args.summary,
        postSummary: args.postSummary,
      });
    },
    async stopSubthread(botId, args) {
      const subthread = stopBotSubthread(db, broadcast, botId, args.subthreadId);
      return { subthread };
    },
    async manageTask(botId, args) {
      return manageBotTask(db, broadcast, botId, args);
    },
  };
}
