import { afterEach, describe, expect, test } from 'bun:test';
import { createApp } from '../src/app';
import { createDb } from '../src/db';
import { createRuntime } from '../src/runtime';
import { createInsecureAwareFetch } from '../src/oauth-store';

const serversToStop: Array<{ stop: () => void }> = [];

afterEach(() => {
  while (serversToStop.length > 0) {
    serversToStop.pop()?.stop();
  }
});

describe('Remote MCP auth modes & Open WebUI credential import', () => {
  test('supports none, bearer, headers, and oauth modes with secret redaction and preservation', async () => {
    const db = createDb(':memory:');
    const app = createApp(db, { requireAuth: false });

    // 1. Create bearer MCP
    const createBearer = await app.request('/api/tools/remote-mcps', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Bearer MCP',
        url: 'https://mcp.example.com/bearer',
        authMode: 'bearer',
        bearerToken: 'super-secret-bearer',
      }),
    });
    expect(createBearer.status).toBe(201);
    const createdBearer = (await createBearer.json()) as {
      remoteMcp: {
        id: string;
        authMode: string;
        hasAuthSecret: boolean;
        headerNames: string[];
      };
    };
    expect(createdBearer.remoteMcp.authMode).toBe('bearer');
    expect(createdBearer.remoteMcp.hasAuthSecret).toBe(true);
    expect(JSON.stringify(createdBearer)).not.toContain('super-secret-bearer');

    // 2. Patch name without bearerToken -> preserves existing secret
    const patchName = await app.request(`/api/tools/remote-mcps/${createdBearer.remoteMcp.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Bearer MCP Renamed' }),
    });
    expect(patchName.status).toBe(200);
    const patched = (await patchName.json()) as {
      remoteMcp: { name: string; authMode: string; hasAuthSecret: boolean };
    };
    expect(patched.remoteMcp.name).toBe('Bearer MCP Renamed');
    expect(patched.remoteMcp.authMode).toBe('bearer');
    expect(patched.remoteMcp.hasAuthSecret).toBe(true);

    // 3. Switch to headers mode
    const patchHeaders = await app.request(`/api/tools/remote-mcps/${createdBearer.remoteMcp.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        authMode: 'headers',
        headers: { 'X-API-Key': 'secret-api-key', 'X-Tenant': 'acme' },
      }),
    });
    expect(patchHeaders.status).toBe(200);
    const headersData = (await patchHeaders.json()) as {
      remoteMcp: { authMode: string; hasAuthSecret: boolean; headerNames: string[] };
    };
    expect(headersData.remoteMcp.authMode).toBe('headers');
    expect(headersData.remoteMcp.hasAuthSecret).toBe(true);
    expect(headersData.remoteMcp.headerNames).toEqual(['X-API-Key', 'X-Tenant']);
    expect(JSON.stringify(headersData)).not.toContain('secret-api-key');

    // 4. Switch to none clears secrets
    const patchNone = await app.request(`/api/tools/remote-mcps/${createdBearer.remoteMcp.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ authMode: 'none' }),
    });
    expect(patchNone.status).toBe(200);
    const noneData = (await patchNone.json()) as {
      remoteMcp: { authMode: string; hasAuthSecret: boolean; headerNames: string[] };
    };
    expect(noneData.remoteMcp.authMode).toBe('none');
    expect(noneData.remoteMcp.hasAuthSecret).toBe(false);
    expect(noneData.remoteMcp.headerNames).toEqual([]);
  });

  test('injects bearer token and custom headers into live RemoteMcpClient requests', async () => {
    const receivedAuthHeaders: Array<Record<string, string>> = [];
    const mockMcp = Bun.serve({
      port: 0,
      async fetch(req) {
        const body = (await req.json().catch(() => ({}))) as { id?: number; method?: string };
        receivedAuthHeaders.push({
          authorization: req.headers.get('authorization') ?? '',
          'x-api-key': req.headers.get('x-api-key') ?? '',
        });
        if (body.method === 'initialize') {
          return Response.json({
            jsonrpc: '2.0',
            id: body.id,
            result: { protocolVersion: '2025-03-26', capabilities: {}, serverInfo: { name: 'mock', version: '1.0' } },
          });
        }
        if (body.method === 'notifications/initialized') {
          return new Response('', { status: 202 });
        }
        if (body.method === 'tools/list') {
          return Response.json({
            jsonrpc: '2.0',
            id: body.id,
            result: { tools: [{ name: 'ping_tool', description: 'ping', inputSchema: { type: 'object', properties: {} } }] },
          });
        }
        return Response.json({ jsonrpc: '2.0', id: body.id, result: {} });
      },
    });
    serversToStop.push(mockMcp);
    const mcpUrl = `http://127.0.0.1:${mockMcp.port}/mcp`;

    const db = createDb(':memory:');
    const runtime = createRuntime(db);
    const app = createApp(db, { requireAuth: false, runtime });

    // Create bearer remote MCP
    const res1 = await app.request('/api/tools/remote-mcps', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Mock Bearer',
        url: mcpUrl,
        authMode: 'bearer',
        bearerToken: 'tok-bearer-123',
      }),
    });
    const mcp1 = ((await res1.json()) as { remoteMcp: { id: string } }).remoteMcp;
    const tools1 = await runtime.remoteMcpRegistry.servers.get(mcp1.id)!.tools();
    expect(tools1.map((t) => t.name)).toContain('Mock Bearer.ping_tool');
    expect(receivedAuthHeaders.some((h) => h.authorization === 'Bearer tok-bearer-123')).toBe(true);

    // Create headers remote MCP
    receivedAuthHeaders.length = 0;
    const res2 = await app.request('/api/tools/remote-mcps', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Mock Headers',
        url: mcpUrl,
        authMode: 'headers',
        headers: { 'X-API-Key': 'hdr-key-456' },
      }),
    });
    const mcp2 = ((await res2.json()) as { remoteMcp: { id: string } }).remoteMcp;
    const tools2 = await runtime.remoteMcpRegistry.servers.get(mcp2.id)!.tools();
    expect(tools2.map((t) => t.name)).toContain('Mock Headers.ping_tool');
    expect(receivedAuthHeaders.some((h) => h['x-api-key'] === 'hdr-key-456')).toBe(true);
  });

  test('Open WebUI discover and apply preserves bearer, headers, oauth, and none auth modes', async () => {
    const mockOpenWebUi = Bun.serve({
      port: 0,
      fetch(req) {
        const url = new URL(req.url);
        if (url.pathname === '/api/v1/models') {
          return Response.json({ data: [] });
        }
        if (url.pathname === '/api/v1/configs/tool_servers') {
          return Response.json({
            TOOL_SERVER_CONNECTIONS: [
              {
                id: 's1',
                name: 'Bearer Server',
                url: 'https://mcp.example.com/1',
                auth_type: 'bearer',
                key: 'owui-bearer-key',
              },
              {
                id: 's2',
                name: 'Headers Server',
                url: 'https://mcp.example.com/2',
                auth_type: 'headers',
                headers: { 'X-Custom-Auth': 'custom-val' },
              },
              {
                id: 's3',
                name: 'OAuth Server',
                url: 'https://mcp.example.com/3',
                auth_type: 'oauth_2.1',
                oauth: {
                  access_token: 'owui-oauth-access',
                  refresh_token: 'owui-oauth-refresh',
                  token_endpoint: 'https://auth.example.com/token',
                  client_id: 'cid-1',
                },
              },
              {
                id: 's4',
                name: 'Open Server',
                url: 'https://mcp.example.com/4',
                auth_type: 'none',
              },
            ],
          });
        }
        return new Response('Not Found', { status: 404 });
      },
    });
    serversToStop.push(mockOpenWebUi);

    const db = createDb(':memory:');
    const app = createApp(db, { requireAuth: false });

    const discoverRes = await app.request('/api/import/open-webui/discover', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        baseUrl: `http://127.0.0.1:${mockOpenWebUi.port}`,
        apiKey: 'admin-key',
      }),
    });
    expect(discoverRes.status).toBe(200);
    const discovered = (await discoverRes.json()) as {
      mcpServers: Array<{
        id: string;
        name: string;
        url: string;
        authMode: string;
        hasAuth: boolean;
        bearerToken?: string;
        headers?: Record<string, string>;
        oauth?: { accessToken?: string };
      }>;
    };
    expect(discovered.mcpServers.map((m) => [m.name, m.authMode, m.hasAuth])).toEqual([
      ['Bearer Server', 'bearer', true],
      ['Headers Server', 'headers', true],
      ['OAuth Server', 'oauth', true],
      ['Open Server', 'none', false],
    ]);

    const applyRes = await app.request('/api/import/open-webui/apply', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        mcpServers: discovered.mcpServers,
        copyTokens: true,
      }),
    });
    expect(applyRes.status).toBe(200);
    const applied = (await applyRes.json()) as { importedMcps: number };
    expect(applied.importedMcps).toBe(4);

    const listRes = await app.request('/api/tools/remote-mcps');
    const listed = (await listRes.json()) as {
      remoteMcps: Array<{
        name: string;
        authMode: string;
        hasAuthSecret: boolean;
        headerNames: string[];
        oauthStatus: string;
      }>;
    };
    expect(listed.remoteMcps.find((m) => m.name === 'Bearer Server')).toMatchObject({
      authMode: 'bearer',
      hasAuthSecret: true,
    });
    expect(listed.remoteMcps.find((m) => m.name === 'Headers Server')).toMatchObject({
      authMode: 'headers',
      hasAuthSecret: true,
      headerNames: ['X-Custom-Auth'],
    });
    expect(listed.remoteMcps.find((m) => m.name === 'OAuth Server')).toMatchObject({
      authMode: 'oauth',
      hasAuthSecret: true,
      oauthStatus: 'connected',
    });
    expect(listed.remoteMcps.find((m) => m.name === 'Open Server')).toMatchObject({
      authMode: 'none',
      hasAuthSecret: false,
    });
  });

  test('persists allowInsecureCerts on remote MCPs and applies tls.rejectUnauthorized=false', async () => {
    const db = createDb(':memory:');
    const app = createApp(db, { requireAuth: false });

    const createRes = await app.request('/api/tools/remote-mcps', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Self-signed MCP',
        url: 'https://piggybudget.home.lab/mcp',
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      remoteMcp: { id: string; allowInsecureCerts: boolean };
    };
    expect(created.remoteMcp.allowInsecureCerts).toBe(false);

    const patchRes = await app.request(`/api/tools/remote-mcps/${created.remoteMcp.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ allowInsecureCerts: true }),
    });
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as {
      remoteMcp: { allowInsecureCerts: boolean };
    };
    expect(patched.remoteMcp.allowInsecureCerts).toBe(true);

    const listRes = await app.request('/api/tools/remote-mcps');
    const listed = (await listRes.json()) as {
      remoteMcps: Array<{ id: string; allowInsecureCerts: boolean }>;
    };
    expect(listed.remoteMcps.find((m) => m.id === created.remoteMcp.id)?.allowInsecureCerts).toBe(true);

    let capturedInit: Record<string, unknown> | undefined;
    const mockFetch = (async (_input: unknown, init?: RequestInit) => {
      capturedInit = init as Record<string, unknown> | undefined;
      return new Response('ok');
    }) as typeof fetch;

    await createInsecureAwareFetch(false, mockFetch)('https://piggybudget.home.lab/mcp');
    expect(capturedInit).toBeUndefined();

    await createInsecureAwareFetch(true, mockFetch)('https://piggybudget.home.lab/mcp', {
      method: 'POST',
    });
    expect(capturedInit).toMatchObject({
      method: 'POST',
      tls: { rejectUnauthorized: false },
    });
  });
});
