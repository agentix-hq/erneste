import { describe, expect, test } from 'bun:test';
import { createApp } from '../src/app';
import { createDb } from '../src/db';

describe('apps/server integration', () => {
  test('rejects unauthenticated requests when requireAuth is enabled', async () => {
    const db = createDb(':memory:');
    const app = createApp(db, { requireAuth: true });
    const unauthRes = await app.request('/api/agents');
    expect(unauthRes.status).toBe(401);
    const healthRes = await app.request('/api/health');
    expect(healthRes.status).toBe(200);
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
    expect(mcpJson.result.tools.map((t) => t.name)).toEqual(['search_tools', 'execute', 'web_search']);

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
});
