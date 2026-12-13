import type { ToolDefinition } from './plugins';

export const BOT_META_TOOL_NAMES = [
  'bot_list_subthreads',
  'bot_spawn_subthread',
  'bot_message_subthread',
  'bot_stop_subthread',
  'bot_manage_task',
] as const;

export type BotMetaToolName = (typeof BOT_META_TOOL_NAMES)[number];

const BOT_META_TOOL_SET = new Set<string>(BOT_META_TOOL_NAMES);

export function isBotMetaTool(name: string): name is BotMetaToolName {
  return BOT_META_TOOL_SET.has(name);
}

export const BOT_META_TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    name: 'bot_list_subthreads',
    description:
      'List active and recent subthreads owned by this Bot (id, title, status, summary, updatedAt).',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'bot_spawn_subthread',
    description:
      'Spawn a new child subthread for this Bot with a title, prompt, and optional allowedTools subset (strictly intersected with the parent Bot allowedTools).',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Short descriptive title for the subthread.' },
        prompt: { type: 'string', description: 'Initial instruction for the subthread.' },
        allowedTools: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Optional subset of tools to grant the subthread (strictly intersected with parent Bot allowedTools).',
        },
      },
      required: ['title'],
    },
  },
  {
    name: 'bot_message_subthread',
    description:
      'Send a follow-up instruction to an existing subthread, reusing its session without spawning a duplicate worker.',
    inputSchema: {
      type: 'object',
      properties: {
        subthreadId: { type: 'string', description: 'ID of the existing subthread.' },
        content: { type: 'string', description: 'Follow-up instruction to send.' },
        status: {
          type: 'string',
          enum: ['running', 'waiting', 'completed', 'stopped', 'failed'],
          description: 'Optional status transition for the subthread.',
        },
        summary: { type: 'string', description: 'Optional concise summary of progress or outcome.' },
        postSummary: {
          type: 'boolean',
          description: 'When true, posts a linked summary back to the Bot main thread.',
        },
      },
      required: ['subthreadId', 'content'],
    },
  },
  {
    name: 'bot_stop_subthread',
    description: 'Stop a running subthread without stopping the parent Bot.',
    inputSchema: {
      type: 'object',
      properties: {
        subthreadId: { type: 'string', description: 'ID of the subthread to stop.' },
      },
      required: ['subthreadId'],
    },
  },
  {
    name: 'bot_manage_task',
    description:
      'Create, pause, resume, or complete a Bot-owned scheduled task (no privilege escalation beyond this Bot).',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['create', 'pause', 'resume', 'complete'],
          description: 'Action to perform on a Bot-owned scheduled task.',
        },
        taskId: { type: 'string', description: 'Required for pause, resume, and complete.' },
        title: { type: 'string', description: 'Required for create.' },
        scheduleKind: { type: 'string', enum: ['once', 'interval', 'cron'] },
        scheduleExpr: { type: 'string' },
        timezone: { type: 'string' },
        instructions: { type: 'string' },
        goalLabel: { type: 'string' },
        sessionMode: { type: 'string', enum: ['fresh', 'reuse'] },
        deliveryRule: { type: 'string', enum: ['always', 'on_change', 'on_blocker'] },
      },
      required: ['action'],
    },
  },
];

export interface BotMetaToolProvider {
  /**
   * Returns the owning botId if `sessionId` is a Bot's `mainSessionId`,
   * or `null` for subthreads and plain Agent Sessions.
   */
  resolveBotForMainSession(sessionId: string): Promise<string | null> | string | null;
  listSubthreads(botId: string): Promise<unknown>;
  spawnSubthread(
    botId: string,
    args: { title: string; prompt?: string; allowedTools?: string[] },
  ): Promise<unknown>;
  messageSubthread(
    botId: string,
    args: {
      subthreadId: string;
      content: string;
      status?: string;
      summary?: string;
      postSummary?: boolean;
    },
  ): Promise<unknown>;
  stopSubthread(botId: string, args: { subthreadId: string }): Promise<unknown>;
  manageTask(
    botId: string,
    args: {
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
  ): Promise<unknown>;
}

export async function dispatchBotMetaTool(
  provider: BotMetaToolProvider,
  botId: string,
  name: BotMetaToolName,
  args: Record<string, unknown>,
): Promise<unknown> {
  switch (name) {
    case 'bot_list_subthreads':
      return provider.listSubthreads(botId);
    case 'bot_spawn_subthread': {
      const title = typeof args.title === 'string' ? args.title.trim() : '';
      if (!title) throw new Error('bot_spawn_subthread requires a non-empty title');
      const prompt = typeof args.prompt === 'string' ? args.prompt : undefined;
      const allowedTools = Array.isArray(args.allowedTools)
        ? args.allowedTools.filter((t): t is string => typeof t === 'string')
        : undefined;
      return provider.spawnSubthread(botId, { title, prompt, allowedTools });
    }
    case 'bot_message_subthread': {
      const subthreadId = typeof args.subthreadId === 'string' ? args.subthreadId.trim() : '';
      const content = typeof args.content === 'string' ? args.content.trim() : '';
      if (!subthreadId || !content) {
        throw new Error('bot_message_subthread requires subthreadId and content');
      }
      return provider.messageSubthread(botId, {
        subthreadId,
        content,
        status: typeof args.status === 'string' ? args.status : undefined,
        summary: typeof args.summary === 'string' ? args.summary : undefined,
        postSummary: typeof args.postSummary === 'boolean' ? args.postSummary : undefined,
      });
    }
    case 'bot_stop_subthread': {
      const subthreadId = typeof args.subthreadId === 'string' ? args.subthreadId.trim() : '';
      if (!subthreadId) throw new Error('bot_stop_subthread requires subthreadId');
      return provider.stopSubthread(botId, { subthreadId });
    }
    case 'bot_manage_task': {
      const action = args.action;
      if (action !== 'create' && action !== 'pause' && action !== 'resume' && action !== 'complete') {
        throw new Error('bot_manage_task requires action: create | pause | resume | complete');
      }
      return provider.manageTask(botId, {
        action,
        taskId: typeof args.taskId === 'string' ? args.taskId : undefined,
        title: typeof args.title === 'string' ? args.title : undefined,
        scheduleKind:
          args.scheduleKind === 'once' || args.scheduleKind === 'interval' || args.scheduleKind === 'cron'
            ? args.scheduleKind
            : undefined,
        scheduleExpr: typeof args.scheduleExpr === 'string' ? args.scheduleExpr : undefined,
        timezone: typeof args.timezone === 'string' ? args.timezone : undefined,
        instructions: typeof args.instructions === 'string' ? args.instructions : undefined,
        goalLabel: typeof args.goalLabel === 'string' ? args.goalLabel : undefined,
        sessionMode: args.sessionMode === 'fresh' || args.sessionMode === 'reuse' ? args.sessionMode : undefined,
        deliveryRule:
          args.deliveryRule === 'always' || args.deliveryRule === 'on_change' || args.deliveryRule === 'on_blocker'
            ? args.deliveryRule
            : undefined,
      });
    }
  }
}
