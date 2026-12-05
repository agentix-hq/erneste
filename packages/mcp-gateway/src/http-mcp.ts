import type { GatewayContext, McpGateway } from './gateway';
export async function handleMcpHttpRequest(request: Request, gateway: McpGateway, validate: (token: string) => Promise<GatewayContext | null>): Promise<Response> {
  const match = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? ''); const ctx = match && await validate(match[1]!); if (!ctx) return new Response('Unauthorized', { status: 401 });
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  let body: any; try { body = await request.json(); } catch { return Response.json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, { status: 400 }); }
  if (!body || typeof body !== 'object' || Array.isArray(body) || body.jsonrpc !== '2.0' || typeof body.method !== 'string') return Response.json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } }, { status: 400 });
  const reply = (result: unknown) => Response.json({ jsonrpc: '2.0', id: body.id ?? null, result });
  try {
    if (body.method === 'initialize') return reply({ protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'erneste', version: '0.0.0' } });
    if (body.id === undefined) return new Response(null, { status: 202 });
    if (body.method === 'tools/list') return reply({ tools: [ { name: 'search_tools', inputSchema: { type: 'object', properties: { query: { type: 'string' } } } }, { name: 'execute', inputSchema: { type: 'object', properties: { name: { type: 'string' }, arguments: { type: 'object' } }, required: ['name'] } }, { name: 'web_search', inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } } ] });
    if (body.method === 'tools/call') { const args = body.params?.arguments ?? {}; const name = body.params?.name; const result = name === 'search_tools' ? await gateway.search_tools(ctx, args.query) : name === 'execute' ? await gateway.execute(ctx, args.name, args.arguments ?? {}) : name === 'web_search' ? await gateway.web_search(ctx, args.query) : (() => { throw new Error('Unknown tool'); })(); return reply({ content: [{ type: 'text', text: JSON.stringify(result) }] }); }
    return Response.json({ jsonrpc: '2.0', id: body.id, error: { code: -32601, message: 'Method not found' } });
  } catch (error) { return Response.json({ jsonrpc: '2.0', id: body.id ?? null, error: { code: -32603, message: error instanceof Error ? error.message : 'Internal error' } }); }
}
