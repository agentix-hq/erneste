import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { describe, expect, test } from 'bun:test';
import { createApp } from '../src/app';
import { createDb } from '../src/db';
import { createRuntime } from '../src/runtime';
import * as schema from '../src/db/schema';

describe('apps/server integration', () => {
  test('rejects unauthenticated requests when requireAuth is enabled', async () => {
    const db = createDb(':memory:');
    const app = createApp(db, { requireAuth: true });
    const unauthRes = await app.request('/api/agents');
    expect(unauthRes.status).toBe(401);
    const healthRes = await app.request('/api/health');
    expect(healthRes.status).toBe(200);
  });

  test('creates only one operator when signup requests overlap', async () => {
    const previous = process.env.ERNESTE_ALLOW_MULTI_USER;
    delete process.env.ERNESTE_ALLOW_MULTI_USER;
    try {
      const db = createDb(':memory:');
      const app = createApp(db);
      const signUp = (email: string) => app.request('/api/auth/sign-up/email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, name: 'Operator', password: 'test-password-123' }),
      });
      const responses = await Promise.all([
        signUp('first@example.com'),
        signUp('second@example.com'),
      ]);
      expect(responses.map((response) => response.status)).toEqual([200, 403]);
      expect(await responses[1]!.json()).toEqual({
        error: 'Single-operator deployment: sign-up is closed once an operator account exists',
      });
      expect(db.select().from(schema.user).all()).toHaveLength(1);
    } finally {
      if (previous === undefined) delete process.env.ERNESTE_ALLOW_MULTI_USER;
      else process.env.ERNESTE_ALLOW_MULTI_USER = previous;
    }
  });

  test('deletes a saved permission rule', async () => {
    const app = createApp(createDb(':memory:'), { requireAuth: false });
    const created = await app.request('/api/agents/agent-research/permissions', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ toolPattern: 'example.*', action: 'allow' }),
    });
    expect(created.status).toBe(201);
    const { rule } = await created.json() as { rule: { id: string } };
    const wrongProfile = await app.request(`/api/agents/agent-smart-home/permissions/${rule.id}`, { method: 'DELETE' });
    expect(wrongProfile.status).toBe(404);
    const removed = await app.request(`/api/agents/agent-research/permissions/${rule.id}`, { method: 'DELETE' });
    expect(removed.status).toBe(200);
    expect(await removed.json()).toEqual({ deleted: true });
    const list = await app.request('/api/agents/agent-research/permissions');
    const { rules } = await list.json() as { rules: Array<{ id: string }> };
    expect(rules.some(r => r.id === rule.id)).toBe(false);
  });

  test('toggles a Remote MCP server in SQLite and the live registry', async () => {
    const db = createDb(':memory:');
    const runtime = createRuntime(db);
    const app = createApp(db, { requireAuth: false, runtime });
    const created = await app.request('/api/tools/remote-mcps', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Test', url: 'https://example.com/mcp', enabled: true }),
    });
    expect(created.status).toBe(201);
    const { remoteMcp } = await created.json() as { remoteMcp: { id: string } };
    expect(runtime.remoteMcpRegistry.servers.has(remoteMcp.id)).toBe(true);
    for (const enabled of [false, true]) {
      const response = await app.request(`/api/tools/remote-mcps/${remoteMcp.id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled }),
      });
      expect(response.status).toBe(200);
      expect(runtime.remoteMcpRegistry.servers.has(remoteMcp.id)).toBe(enabled);
      expect((await response.json() as { remoteMcp: { enabled: boolean } }).remoteMcp.enabled).toBe(enabled);
      const list = await app.request('/api/tools/remote-mcps');
      expect((await list.json() as { remoteMcps: Array<{ id: string; enabled: boolean }> }).remoteMcps.find(m => m.id === remoteMcp.id)?.enabled).toBe(enabled);
    }
  });

  test('terminates an authenticated MCP session', async () => {
    const db = createDb(':memory:');
    const setup = createApp(db, { requireAuth: false });
    const tokenResponse = await setup.request('/api/settings/tokens', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ agentProfileId: 'agent-research' }),
    });
    const { secret } = await tokenResponse.json() as { secret: string };
    const app = createApp(db, { requireAuth: true });
    const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${secret}` };
    const initialize = await app.request('/api/mcp', {
      method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
    });
    expect(initialize.status).toBe(200);
    const sessionId = initialize.headers.get('Mcp-Session-Id');
    expect(sessionId).toBeTruthy();
    const sessionHeaders = { ...headers, 'Mcp-Session-Id': sessionId! };
    const terminate = await app.request('/api/mcp', { method: 'DELETE', headers: sessionHeaders });
    expect(terminate.status).toBe(204);
    const reuse = await app.request('/api/mcp', {
      method: 'POST', headers: sessionHeaders, body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
    });
    expect(reuse.status).toBe(404);
  });

  test('streams message responses as SSE', async () => {
    const db = createDb(':memory:');
    const workspace = await mkdtemp(join(import.meta.dir, '.workspace-test-'));
    try {
      const runtime = createRuntime(db, { workspace });
      let createdSessionId = '';
      runtime.adapters.register({
        id: 'test', harness: 'antigravity', async startSession(directory) {
          expect(directory).toBe(runtime.workspaceManager.getWorkspacePath('session', createdSessionId));
          expect(await Bun.file(join(workspace, 'agents', 'agent-research', 'AGENTS.md')).exists()).toBe(true);
          expect(await Bun.file(join(directory, 'AGENTS.md')).exists()).toBe(false);
          return 'harness-session';
        },
        async *sendPrompt() { yield { type: 'text_delta', text: 'Hello' }; yield { type: 'done' }; },
        async cancel() {}, async healthCheck() { return true; }, async listModels() { return []; },
      });
      const app = createApp(db, { requireAuth: false, runtime });
      const created = await app.request('/api/sessions', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ agentProfileId: 'agent-research' }),
      });
      const { session } = await created.json() as { session: { id: string } };
      createdSessionId = session.id;
      const response = await app.request(`/api/sessions/${session.id}/messages`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: 'Hi' }),
      });
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toContain('text/event-stream');
      const stream = await response.text();
      expect(stream).toContain('event: text_delta');
      expect(stream).toContain('"delta":"Hello"');
      expect(stream).toContain('event: done');
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  });

  test.each([
    ['denied', '2999-01-01T00:00:00.000Z'],
    ['pending', '2000-01-01T00:00:00.000Z'],
  ])('rejects a stale approval with status %s and expiry %s', async (status, expiresAt) => {
    const db = createDb(':memory:');
    const approval = eq(schema.approvalRequests.id, 'appr-1');
    db.update(schema.approvalRequests).set({ status, expiresAt }).where(approval).run();
    const app = createApp(db, { requireAuth: false });
    const response = await app.request('/api/approvals/appr-1/decide', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'approved_once' }),
    });
    expect(response.status).toBe(409);
    expect(db.select().from(schema.approvalRequests).where(approval).get()?.status).toBe(status);
    expect(db.select().from(schema.auditLogs).all()).toHaveLength(0);
  });

  test('rejects invalid harnesses, context tiers, and permission actions', async () => {
    const app = createApp(createDb(':memory:'), { requireAuth: false });
    for (const { path, method, field } of [
      { path: '/api/agents', method: 'POST', field: 'defaultHarness' },
      { path: '/api/agents/agent-research', method: 'PATCH', field: 'contextTier' },
      { path: '/api/sessions', method: 'POST', field: 'contextTier' },
      { path: '/api/sessions/session-firecrawl-exa', method: 'PATCH', field: 'harness' },
      { path: '/api/agents/agent-research/permissions', method: 'POST', field: 'action' },
    ]) {
      const response = await app.request(path, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [field]: 'invalid' }),
      });
      expect(response.status).toBe(400);
    }
  });

  test('inherits profile defaults and sorts sessions by updated time', async () => {
    const db = createDb(':memory:');
    const app = createApp(db, { requireAuth: false });
    const createSession = (agentProfileId: string) => app.request('/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agentProfileId }),
    });
    expect((await createSession('missing')).status).toBe(404);
    const created = await createSession('agent-research');
    expect(created.status).toBe(201);
    const { session } = await created.json();
    const profile = db.select().from(schema.agentProfiles)
      .where(eq(schema.agentProfiles.id, 'agent-research')).get()!;
    expect(session).toMatchObject({
      harness: profile.defaultHarness,
      model: profile.defaultModel,
      contextTier: profile.contextTier,
    });

    db.update(schema.chatSessions).set({ updatedAt: '2000-01-01T00:00:00.000Z' })
      .where(eq(schema.chatSessions.id, 'session-firecrawl-exa')).run();
    const response = await app.request('/api/sessions');
    expect(response.status).toBe(200);
    const { sessions } = await response.json() as { sessions: { id: string }[] };
    expect(sessions.map(({ id }) => id)).toEqual([session.id, 'session-firecrawl-exa']);
  });

  test('seeds default Agent Profiles, serves health, CRUD, Handoff, approvals, tokens, connectors, and search', async () => {
    const db = createDb(':memory:');
    const app = createApp(db, { requireAuth: false });

    // Health
    const healthRes = await app.request('/api/health');
    expect(healthRes.status).toBe(200);
    expect((await healthRes.json()).status).toBe('ok');

    // Seeded agents
    const agentsRes = await app.request('/api/agents');
    const agentsBody = (await agentsRes.json()) as { agents: Array<{ id: string; name: string }> };
    expect(agentsBody.agents.length).toBe(3);

    // Create session & trigger Handoff on harness switch
    const createSessRes = await app.request('/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agentProfileId: 'agent-research', title: 'Test Handoff', harness: 'antigravity' }),
    });
    expect(createSessRes.status).toBe(201);
    const { session } = (await createSessRes.json()) as { session: { id: string } };

    const patchRes = await app.request(`/api/sessions/${session.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ harness: 'codex', contextTier: 'compact' }),
    });
    expect(patchRes.status).toBe(200);
    const patchBody = (await patchRes.json()) as { session: { harness: string }; handoffSummary: string };
    expect(patchBody.session.harness).toBe('codex');
    expect(patchBody.handoffSummary).toContain('<session-handoff');

    // Approval decision + audit log
    const decideRes = await app.request('/api/approvals/appr-1/decide', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'approved_once' }),
    });
    expect(decideRes.status).toBe(200);
    expect(((await decideRes.json()) as { approval: { status: string } }).approval.status).toBe('approved_once');

    // External Bearer token
    const tokRes = await app.request('/api/settings/tokens', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agentProfileId: 'agent-research', label: 'Claude Desktop' }),
    });
    expect(tokRes.status).toBe(201);
    const tokBody = (await tokRes.json()) as { secret: string };
    expect(tokBody.secret.startsWith('ern_mcp_')).toBe(true);

    // Connector pairing token
    const connRes = await app.request('/api/connectors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'MacBook Pro' }),
    });
    expect(connRes.status).toBe(201);
    expect(((await connRes.json()) as { pairingToken: string }).pairingToken.startsWith('ern_conn_')).toBe(true);

    // Global Search
    const searchRes = await app.request('/api/search?q=firecrawl');
    expect(searchRes.status).toBe(200);
    const searchBody = (await searchRes.json()) as { sessions: Array<{ title: string }> };
    expect(searchBody.sessions.length).toBe(1);

    // External MCP Gateway (/api/mcp) with invalid vs valid Bearer token
    const badMcpRes = await app.request('/api/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer invalid_token' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
    });
    expect(badMcpRes.status).toBe(401);

    const goodMcpRes = await app.request('/api/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokBody.secret}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
    });
    expect(goodMcpRes.status).toBe(200);
    const mcpJson = (await goodMcpRes.json()) as { result: { tools: Array<{ name: string }> } };
    expect(mcpJson.result.tools.map((t) => t.name)).toEqual(['search_tools', 'execute', 'web_search', 'workspace_file']);

    // Tools & Sandboxes & Audit logs
    const pluginsRes = await app.request('/api/tools/plugins');
    expect(pluginsRes.status).toBe(200);
    const sandboxesRes = await app.request('/api/sandboxes');
    expect(sandboxesRes.status).toBe(200);
    const auditRes = await app.request('/api/audit-logs');
    expect(auditRes.status).toBe(200);
    const auditBody = (await auditRes.json()) as { logs: Array<{ decision: string }> };
    expect(auditBody.logs.length).toBeGreaterThanOrEqual(1);
  });

  test('export.md includes tool calls in the transcript', async () => {
    const db = createDb(':memory:');
    const app = createApp(db, { requireAuth: false });
    const createSess = await app.request('/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agentProfileId: 'agent-research', title: 'Tool Export Test' }),
    });
    const { session } = (await createSess.json()) as { session: { id: string } };
    db.insert(schema.messages).values([
      {
        id: 'm1',
        sessionId: session.id,
        role: 'user',
        content: 'Search for erneste',
        toolCallsJson: null,
        createdAt: new Date().toISOString(),
      },
      {
        id: 'm2',
        sessionId: session.id,
        role: 'assistant',
        content: 'Found it.',
        toolCallsJson: JSON.stringify([
          { kind: 'thought', toolCallId: 'thought-1', text: 'internal thinking' },
          {
            toolCallId: 'call-1',
            title: 'erneste_search_tools',
            status: 'completed',
            rawInput: { query: 'erneste' },
            rawOutput: { output: '["ok"]' },
          },
        ]),
        createdAt: new Date().toISOString(),
      },
    ]).run();

    const exportRes = await app.request(`/api/sessions/${session.id}/export.md`);
    expect(exportRes.status).toBe(200);
    const md = await exportRes.text();
    expect(md).toContain('## User');
    expect(md).toContain('Search for erneste');
    expect(md).toContain('### Tool Call: `erneste_search_tools` (completed)');
    expect(md).toContain('"query": "erneste"');
    expect(md).toContain('"output": "[\\"ok\\"]"');
    expect(md).toContain('Found it.');
    expect(md).not.toContain('internal thinking');
  });

  test('POST /api/sessions/:id/regenerate deletes target turn and returns preceding user prompt', async () => {
    const db = createDb(':memory:');
    const app = createApp(db, { requireAuth: false });
    const createSess = await app.request('/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agentProfileId: 'agent-research', title: 'Regenerate Test' }),
    });
    const { session } = (await createSess.json()) as { session: { id: string } };
    const now = new Date().toISOString();
    db.insert(schema.messages).values([
      { id: 'u1', sessionId: session.id, role: 'user', content: 'First question', toolCallsJson: null, createdAt: now },
      { id: 'a1', sessionId: session.id, role: 'assistant', content: 'First answer', toolCallsJson: null, createdAt: now },
      { id: 'u2', sessionId: session.id, role: 'user', content: 'Second question', toolCallsJson: null, createdAt: now },
      { id: 'a2', sessionId: session.id, role: 'assistant', content: 'Second answer', toolCallsJson: null, createdAt: now },
    ]).run();

    const regenRes = await app.request(`/api/sessions/${session.id}/regenerate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messageId: 'a2' }),
    });
    expect(regenRes.status).toBe(200);
    const body = (await regenRes.json()) as { prompt: string; deletedCount: number };
    expect(body.prompt).toBe('Second question');
    expect(body.deletedCount).toBe(2);

    const detailRes = await app.request(`/api/sessions/${session.id}`);
    const detail = (await detailRes.json()) as { messages: Array<{ id: string }> };
    expect(detail.messages.map((m) => m.id)).toEqual(['u1', 'a1']);
  });
});
