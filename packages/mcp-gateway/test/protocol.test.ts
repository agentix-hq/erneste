import { expect, test } from 'bun:test';
import {
  ApprovalManager,
  handleMcpHttpRequest,
  McpGateway,
  PluginHost,
  WebSearchRouter,
  decryptSecret,
} from '../src';

const context = {
  profileId: 'p',
  sessionId: 's',
  tier: 'full' as const,
  policy: { rules: [] },
};
const gateway = new McpGateway([], new ApprovalManager(), {
  search: async () => [],
});
const request = (body: string, session?: string) =>
  handleMcpHttpRequest(
    new Request('http://localhost', {
      method: 'POST',
      headers: {
        authorization: 'Bearer token',
        ...(session ? { 'Mcp-Session-Id': session } : {}),
      },
      body,
    }),
    gateway,
    async () => context,
  );

test('sessions, notifications and JSON-RPC errors', async () => {
  const init = await request(
    JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
  );
  const session = init.headers.get('mcp-session-id')!;
  expect(session).toBeTruthy();
  expect(
    (
      await request(
        JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
        session,
      )
    ).status,
  ).toBe(202);
  expect((await request('{}', 'invalid')).status).toBe(404);
  for (const [body, code] of [
    ['{', -32700],
    ['{}', -32600],
    [JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'missing' }), -32601],
    [
      JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {},
      }),
      -32602,
    ],
  ] as const)
    expect((await (await request(body, session)).json()).error.code).toBe(code);
});

test('catalog config creates plugins and encrypts secrets', async () => {
  const host = new PluginHost();
  const key = crypto.getRandomValues(new Uint8Array(32));
  await host.configure('obsidian', { vaultPath: '/some/vault' }, key);
  await host.configure(
    'home-assistant',
    { endpoint: 'https://example.com', token: 'secret' },
    key,
  );
  expect(host.tools().map((tool) => tool.name)).toContain('obsidian.read_note');
  expect(host.tools().map((tool) => tool.name)).toContain(
    'home-assistant.list_entities',
  );
  expect(
    decryptSecret(host.configurations.get('home-assistant')!.secrets.token!, key),
  ).toBe('secret');
  await expect(
    host.configure('obsidian', { vaultPath: '', bad: 'x' }, key),
  ).rejects.toThrow();
});

test('search falls back after provider failure', async () => {
  const router = new WebSearchRouter([
    {
      search: async () => {
        throw new Error('offline');
      },
    },
    { search: async (query) => [query] },
  ]);
  expect(await router.search('hello')).toEqual(['hello']);
});

test('expired sessions return a JSON-RPC 404', async () => {
  const init = await handleMcpHttpRequest(
    new Request('http://localhost', {
      method: 'POST',
      headers: { authorization: 'Bearer token' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
    }),
    gateway,
    async () => context,
    { sessionTtlMs: 0 },
  );
  const response = await request('{}', init.headers.get('mcp-session-id')!);
  expect(response.status).toBe(404);
  expect((await response.json()).error.message).toBe('Session not found');
});

test('DELETE terminates a session', async () => {
  const init = await request(
    JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
  );
  const session = init.headers.get('mcp-session-id')!;
  const remove = () =>
    handleMcpHttpRequest(
      new Request('http://localhost', {
        method: 'DELETE',
        headers: { authorization: 'Bearer token', 'Mcp-Session-Id': session },
      }),
      gateway,
      async () => context,
    );
  expect((await remove()).status).toBe(204);
  expect((await remove()).status).toBe(404);
  expect((await request('{}', session)).status).toBe(404);
});

test('remote client resolves a matching event while the SSE stream remains open', async () => {
  const originalFetch = globalThis.fetch;
  let cancelled = false;
  globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
    const body = JSON.parse(init!.body as string);
    if (body.id === undefined) return new Response(null, { status: 202 });
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const event = JSON.stringify({
          jsonrpc: '2.0',
          id: body.id,
          result: body.method === 'initialize' ? {} : { tools: [] },
        });
        const bytes = new TextEncoder().encode(`data: ${event}\n\n`);
        controller.enqueue(bytes.slice(0, 7));
        controller.enqueue(bytes.slice(7));
      },
      cancel() {
        cancelled = true;
      },
    });
    return new Response(stream, {
      headers: { 'content-type': 'text/event-stream' },
    });
  }) as typeof fetch;
  try {
    const { RemoteMcpClient } = await import('../src/remote-mcp');
    const result = await Promise.race([
      new RemoteMcpClient('http://localhost').tools(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('SSE response timed out')), 500),
      ),
    ]);
    expect(result).toEqual([]);
    expect(cancelled).toBe(true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
