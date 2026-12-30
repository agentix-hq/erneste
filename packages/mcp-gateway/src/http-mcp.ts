import type { GatewayContext, McpGateway } from './gateway';
import { WORKSPACE_FILE_TOOL_SCHEMA } from './workspace-file-tools';
import { GET_SKILL_TOOL_SCHEMA } from './skill-tools';
import { VIEW_QUICKDRAFT_TOOL_SCHEMA } from './view-tools';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

const sessions = new Map<
  string,
  {
    profileId: string;
    sessionId: string;
    expiresAt: number;
    timer: ReturnType<typeof setTimeout>;
  }
>();

export async function handleMcpHttpRequest(
  request: Request,
  gateway: McpGateway,
  validate: (token: string) => Promise<GatewayContext | null>,
  options: { sessionTtlMs?: number } = {},
): Promise<Response> {
  const match = /^Bearer\s+(\S+)$/i.exec(
    request.headers.get('authorization') ?? '',
  );
  const ctx = match && (await validate(match[1]!));
  if (!ctx) return new Response('Unauthorized', { status: 401 });
  if (request.method !== 'POST' && request.method !== 'DELETE')
    return new Response('Method not allowed', { status: 405 });
  const sessionId = request.headers.get('mcp-session-id');
  const error = (id: unknown, code: number, message: string, status = 200) =>
    Response.json({ jsonrpc: '2.0', id, error: { code, message } }, { status });
  if (sessionId || request.method === 'DELETE') {
    const session = sessionId ? sessions.get(sessionId) : undefined;
    if (session && session.expiresAt <= Date.now()) {
      clearTimeout(session.timer);
      sessions.delete(sessionId!);
    }
    if (
      !session ||
      session.expiresAt <= Date.now() ||
      session.profileId !== ctx.profileId ||
      session.sessionId !== ctx.sessionId
    )
      return error(null, -32001, 'Session not found', 404);
    if (request.method === 'DELETE') {
      clearTimeout(session.timer);
      sessions.delete(sessionId!);
      return new Response(null, { status: 204 });
    }
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return error(null, -32700, 'Parse error', 400);
  }
  if (
    !isRecord(body) ||
    body.jsonrpc !== '2.0' ||
    typeof body.method !== 'string' ||
    (body.id !== undefined &&
      body.id !== null &&
      typeof body.id !== 'string' &&
      typeof body.id !== 'number') ||
    (body.params !== undefined && !isRecord(body.params))
  )
    return error(null, -32600, 'Invalid Request', 400);
  const requestId = body.id;
  const reply = (result: unknown, headers?: HeadersInit) =>
    Response.json({ jsonrpc: '2.0', id: requestId ?? null, result }, { headers });
  if (body.id === undefined) return new Response(null, { status: 202 });
  try {
    if (body.method === 'initialize') {
      const id = crypto.randomUUID();
      const ttl = options.sessionTtlMs ?? 30 * 60 * 1000;
      const timer = setTimeout(() => sessions.delete(id), ttl);
      timer.unref?.();
      sessions.set(id, {
        profileId: ctx.profileId,
        sessionId: ctx.sessionId,
        expiresAt: Date.now() + ttl,
        timer,
      });
      return reply(
        {
          protocolVersion: '2025-03-26',
          capabilities: { tools: {} },
          serverInfo: { name: 'erneste', version: '0.0.0' },
        },
        { 'Mcp-Session-Id': id },
      );
    }
    if (body.method === 'tools/list')
      return reply({
        tools: [
          {
            name: 'search_tools',
            description:
              'Inspect tool schemas. Pass `names` (array of tool names) to inspect multiple tools in one call, or `query` to search by keyword/provider prefix.',
            inputSchema: {
              type: 'object',
              properties: {
                query: { type: 'string' },
                names: {
                  type: 'array',
                  items: { type: 'string' },
                  description: 'Exact tool names to inspect in a single batch call.',
                },
              },
            },
          },
          {
            name: 'execute',
            inputSchema: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                arguments: { type: 'object' },
              },
              required: ['name'],
            },
          },
          {
            name: 'web_search',
            inputSchema: {
              type: 'object',
              properties: { query: { type: 'string' } },
              required: ['query'],
            },
          },
          WORKSPACE_FILE_TOOL_SCHEMA,
          VIEW_QUICKDRAFT_TOOL_SCHEMA,
          GET_SKILL_TOOL_SCHEMA,
        ],
      });
    if (body.method === 'tools/call') {
      const name = body.params?.name;
      const args = body.params?.arguments ?? {};
      if (typeof name !== 'string' || !isRecord(args)) {
        return error(body.id, -32602, 'Invalid params');
      }

      let result: unknown;
      switch (name) {
        case 'search_tools': {
          if (args.query !== undefined && typeof args.query !== 'string') {
            return error(body.id, -32602, 'Invalid params');
          }
          if (
            args.names !== undefined &&
            (!Array.isArray(args.names) ||
              !args.names.every((n) => typeof n === 'string'))
          ) {
            return error(body.id, -32602, 'Invalid params');
          }
          result = await gateway.search_tools(
            ctx,
            args.query,
            args.names as string[] | undefined,
          );
          break;
        }
        case 'execute':
          if (
            typeof args.name !== 'string' ||
            (args.arguments !== undefined && !isRecord(args.arguments))
          ) {
            return error(body.id, -32602, 'Invalid params');
          }
          result = await gateway.execute(ctx, args.name, args.arguments ?? {});
          break;
        case 'web_search':
          if (typeof args.query !== 'string') {
            return error(body.id, -32602, 'Invalid params');
          }
          result = await gateway.web_search(ctx, args.query);
          break;
        case 'workspace_file':
          result = await gateway.workspace_file(ctx, args);
          break;
        case 'view_quickdraft':
          result = await gateway.view_quickdraft(ctx, args);
          break;
        case 'get_skill':
          if (typeof args.slug !== 'string') {
            return error(body.id, -32602, 'Invalid params');
          }
          result = await gateway.get_skill(ctx, args.slug);
          break;
        default:
          return error(body.id, -32602, 'Unknown tool');
      }
      return reply({
        content: [{ type: 'text', text: JSON.stringify(result) }],
      });
    }
    return error(body.id, -32601, 'Method not found');
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[mcp-gateway] tool call error:', message);
    return error(body.id, -32603, message || 'Internal error');
  }
}
