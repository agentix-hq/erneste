import { createHash, randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { streamSSE } from 'hono/streaming';
import { compactSessionForHandoff, MODEL_CATALOGS } from '@erneste/acp-bridge';
import { ApprovalManager, handleMcpHttpRequest, McpGateway, PluginHost } from '@erneste/mcp-gateway';
import { createAuth } from './auth';
import { createDb, type ErnesteDb } from './db';
import * as schema from './db/schema';

function hashToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

export function createApp(db: ErnesteDb = createDb(), options: { requireAuth?: boolean } = {}) {
  const app = new Hono();
  const auth = createAuth(db);
  const requireAuth = options.requireAuth ?? process.env.ERNESTE_ALLOW_UNAUTH_DEV !== '1';
  const pluginHost = new PluginHost();
  const approvalManager = new ApprovalManager();
  const gateway = new McpGateway([pluginHost], approvalManager, { search: async () => [] });

  const sandboxStates: Record<string, { harness: string; status: 'running' | 'stopped'; authStatus: string }> = {
    antigravity: { harness: 'antigravity', status: 'running', authStatus: 'authenticated' },
    opencode: { harness: 'opencode', status: 'running', authStatus: 'authenticated' },
    codex: { harness: 'codex', status: 'stopped', authStatus: 'unauthenticated' },
    fx: { harness: 'fx', status: 'stopped', authStatus: 'ready' },
  };

  const sseListeners = new Set<(event: string, data: unknown) => void>();
  const broadcast = (event: string, data: unknown) => {
    for (const fn of sseListeners) fn(event, data);
  };

  app.use('*', cors());

  app.get('/api/health', (c) => c.json({ status: 'ok', service: 'erneste-server' }));

  // Better Auth
  app.on(['GET', 'POST'], '/api/auth/*', (c) => auth.handler(c.req.raw));

  // External MCP Gateway (Streamable HTTP authenticated by per-profile Bearer token)
  app.post('/api/mcp', async (c) => {
    return handleMcpHttpRequest(c.req.raw, gateway, async (token) => {
      const tokenHash = hashToken(token);
      const found = db.select().from(schema.bearerTokens).where(eq(schema.bearerTokens.tokenHash, tokenHash)).get();
      if (!found) return null;
      const rules = db
        .select()
        .from(schema.permissionRules)
        .where(eq(schema.permissionRules.agentProfileId, found.agentProfileId))
        .all();
      return {
        profileId: found.agentProfileId,
        sessionId: `external-${found.id}`,
        tier: 'standard',
        policy: {
          rules: rules.map((r) => ({ pattern: r.toolPattern, decision: r.action as 'allow' | 'ask' | 'deny' })),
        },
      };
    });
  });

  // Session auth middleware for all other /api/* routes
  app.use('/api/*', async (c, next) => {
    const path = c.req.path;
    if (path === '/api/health' || path.startsWith('/api/auth/') || path === '/api/mcp') {
      return next();
    }
    if (!requireAuth) return next();
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!session) return c.json({ error: 'Unauthorized' }, 401);
    return next();
  });

  // Cross-tab SSE event stream
  app.get('/api/events', (c) =>
    streamSSE(c, async (stream) => {
      const listener = (event: string, data: unknown) => {
        void stream.writeSSE({ event, data: JSON.stringify(data) });
      };
      sseListeners.add(listener);
      await stream.writeSSE({ event: 'connected', data: JSON.stringify({ ts: Date.now() }) });
      await new Promise<void>((resolve) => {
        c.req.raw.signal.addEventListener('abort', () => {
          sseListeners.delete(listener);
          resolve();
        });
      });
    }),
  );

  // Agent Profiles
  app.get('/api/agents', (c) => {
    const rows = db.select().from(schema.agentProfiles).all();
    return c.json({ agents: rows });
  });

  app.post('/api/agents', async (c) => {
    const body = await c.req.json();
    const now = new Date().toISOString();
    const id = `agent-${crypto.randomUUID().slice(0, 8)}`;
    const record = {
      id,
      name: String(body.name ?? 'New Agent'),
      hatColor: String(body.hatColor ?? '#d9622b'),
      hatGlyph: String(body.hatGlyph ?? 'search'),
      defaultHarness: String(body.defaultHarness ?? 'antigravity'),
      defaultModel: String(body.defaultModel ?? 'gemini-4-neon'),
      contextTier: String(body.contextTier ?? 'standard'),
      instructions: String(body.instructions ?? ''),
      pinned: Boolean(body.pinned ?? false),
      createdAt: now,
      updatedAt: now,
    };
    db.insert(schema.agentProfiles).values(record).run();
    return c.json({ agent: record }, 201);
  });

  app.patch('/api/agents/:id', async (c) => {
    const id = c.req.param('id');
    const body = await c.req.json();
    const existing = db.select().from(schema.agentProfiles).where(eq(schema.agentProfiles.id, id)).get();
    if (!existing) return c.json({ error: 'Agent profile not found' }, 404);
    const updated = {
      ...existing,
      ...(body.name !== undefined ? { name: String(body.name) } : {}),
      ...(body.hatColor !== undefined ? { hatColor: String(body.hatColor) } : {}),
      ...(body.hatGlyph !== undefined ? { hatGlyph: String(body.hatGlyph) } : {}),
      ...(body.defaultHarness !== undefined ? { defaultHarness: String(body.defaultHarness) } : {}),
      ...(body.defaultModel !== undefined ? { defaultModel: String(body.defaultModel) } : {}),
      ...(body.contextTier !== undefined ? { contextTier: String(body.contextTier) } : {}),
      ...(body.instructions !== undefined ? { instructions: String(body.instructions) } : {}),
      ...(body.pinned !== undefined ? { pinned: Boolean(body.pinned) } : {}),
      updatedAt: new Date().toISOString(),
    };
    db.update(schema.agentProfiles).set(updated).where(eq(schema.agentProfiles.id, id)).run();
    return c.json({ agent: updated });
  });

  app.delete('/api/agents/:id', (c) => {
    const id = c.req.param('id');
    db.delete(schema.agentProfiles).where(eq(schema.agentProfiles.id, id)).run();
    return c.json({ deleted: true });
  });

  app.get('/api/agents/:id/permissions', (c) => {
    const id = c.req.param('id');
    const rules = db.select().from(schema.permissionRules).where(eq(schema.permissionRules.agentProfileId, id)).all();
    return c.json({ rules });
  });

  app.post('/api/agents/:id/permissions', async (c) => {
    const id = c.req.param('id');
    const body = await c.req.json();
    const rule = {
      id: `rule-${crypto.randomUUID().slice(0, 8)}`,
      agentProfileId: id,
      toolPattern: String(body.toolPattern ?? '*'),
      action: String(body.action ?? 'ask'),
      createdAt: new Date().toISOString(),
    };
    db.insert(schema.permissionRules).values(rule).run();
    return c.json({ rule }, 201);
  });

  // Sessions & Handoff
  app.get('/api/sessions', (c) => {
    const sessions = db.select().from(schema.chatSessions).all();
    return c.json({ sessions });
  });

  app.post('/api/sessions', async (c) => {
    const body = await c.req.json();
    const now = new Date().toISOString();
    const session = {
      id: `session-${crypto.randomUUID().slice(0, 8)}`,
      agentProfileId: String(body.agentProfileId ?? 'agent-research'),
      title: String(body.title ?? 'New Session'),
      harness: String(body.harness ?? 'antigravity'),
      model: String(body.model ?? 'gemini-4-neon'),
      thinkingLevel: String(body.thinkingLevel ?? 'Low'),
      contextTier: String(body.contextTier ?? 'full'),
      createdAt: now,
      updatedAt: now,
    };
    db.insert(schema.chatSessions).values(session).run();
    return c.json({ session }, 201);
  });

  app.get('/api/sessions/:id', (c) => {
    const id = c.req.param('id');
    const session = db.select().from(schema.chatSessions).where(eq(schema.chatSessions.id, id)).get();
    if (!session) return c.json({ error: 'Session not found' }, 404);
    const sessionMessages = db.select().from(schema.messages).where(eq(schema.messages.sessionId, id)).all();
    const approvals = db.select().from(schema.approvalRequests).where(eq(schema.approvalRequests.sessionId, id)).all();
    return c.json({ session, messages: sessionMessages, approvals });
  });

  app.patch('/api/sessions/:id', async (c) => {
    const id = c.req.param('id');
    const body = await c.req.json();
    const existing = db.select().from(schema.chatSessions).where(eq(schema.chatSessions.id, id)).get();
    if (!existing) return c.json({ error: 'Session not found' }, 404);

    const nextHarness = body.harness !== undefined ? String(body.harness) : existing.harness;
    const nextTier = (body.contextTier !== undefined ? String(body.contextTier) : existing.contextTier) as
      | 'compact'
      | 'standard'
      | 'full';
    const updated = {
      ...existing,
      ...(body.title !== undefined ? { title: String(body.title) } : {}),
      harness: nextHarness,
      ...(body.model !== undefined ? { model: String(body.model) } : {}),
      ...(body.thinkingLevel !== undefined ? { thinkingLevel: String(body.thinkingLevel) } : {}),
      contextTier: nextTier,
      updatedAt: new Date().toISOString(),
    };
    db.update(schema.chatSessions).set(updated).where(eq(schema.chatSessions.id, id)).run();

    let handoffSummary: string | null = null;
    if (nextHarness !== existing.harness) {
      const history = db.select().from(schema.messages).where(eq(schema.messages.sessionId, id)).all();
      handoffSummary = compactSessionForHandoff(
        history.map((m) => ({ role: m.role as 'user' | 'assistant' | 'system', content: m.content })),
        nextTier,
      );
      const handoffMsg = {
        id: `msg-${crypto.randomUUID().slice(0, 8)}`,
        sessionId: id,
        role: 'system',
        content: `Handoff from ${existing.harness} -> ${nextHarness} (${nextTier} tier)`,
        createdAt: new Date().toISOString(),
      };
      db.insert(schema.messages).values(handoffMsg).run();
      broadcast('handoff', { sessionId: id, from: existing.harness, to: nextHarness, tier: nextTier });
    }

    return c.json({ session: updated, handoffSummary });
  });

  app.delete('/api/sessions/:id', (c) => {
    const id = c.req.param('id');
    db.delete(schema.messages).where(eq(schema.messages.sessionId, id)).run();
    db.delete(schema.chatSessions).where(eq(schema.chatSessions.id, id)).run();
    return c.json({ deleted: true });
  });

  app.post('/api/sessions/:id/messages', async (c) => {
    const id = c.req.param('id');
    const session = db.select().from(schema.chatSessions).where(eq(schema.chatSessions.id, id)).get();
    if (!session) return c.json({ error: 'Session not found' }, 404);
    const body = await c.req.json();
    const content = String(body.content ?? '').trim();
    if (!content) return c.json({ error: 'content is required' }, 400);

    const now = new Date().toISOString();
    const userMsg = {
      id: `msg-${crypto.randomUUID().slice(0, 8)}`,
      sessionId: id,
      role: 'user',
      content,
      createdAt: now,
    };
    db.insert(schema.messages).values(userMsg).run();

    const replyText = `[${session.harness} · ${session.model} · ${session.contextTier}] Processed: ${content}`;
    const assistantMsg = {
      id: `msg-${crypto.randomUUID().slice(0, 8)}`,
      sessionId: id,
      role: 'assistant',
      content: replyText,
      createdAt: new Date().toISOString(),
    };
    db.insert(schema.messages).values(assistantMsg).run();

    return streamSSE(c, async (stream) => {
      await stream.writeSSE({ event: 'text_delta', data: JSON.stringify({ delta: replyText }) });
      await stream.writeSSE({ event: 'done', data: JSON.stringify({ message: assistantMsg }) });
    });
  });

  // Approvals
  app.get('/api/approvals', (c) => {
    const approvals = db.select().from(schema.approvalRequests).all();
    return c.json({ approvals });
  });

  app.post('/api/approvals/:id/decide', async (c) => {
    const id = c.req.param('id');
    const body = await c.req.json();
    const decision = String(body.decision ?? 'denied');
    if (!['approved_once', 'approved_session', 'denied'].includes(decision)) {
      return c.json({ error: 'Invalid decision' }, 400);
    }
    const existing = db.select().from(schema.approvalRequests).where(eq(schema.approvalRequests.id, id)).get();
    if (!existing) return c.json({ error: 'Approval request not found' }, 404);

    db.update(schema.approvalRequests).set({ status: decision }).where(eq(schema.approvalRequests.id, id)).run();
    db.insert(schema.auditLogs)
      .values({
        id: `audit-${crypto.randomUUID().slice(0, 8)}`,
        agentProfileId: existing.agentProfileId,
        sessionId: existing.sessionId,
        toolName: existing.toolName,
        decision: `ask->${decision}`,
        latencyMs: 0,
        createdAt: new Date().toISOString(),
      })
      .run();

    broadcast('approval:resolved', { id, status: decision });
    return c.json({ approval: { ...existing, status: decision } });
  });

  // Tools (Remote MCPs, Plugins, Web Search, Audit Logs)
  app.get('/api/tools/remote-mcps', (c) => c.json({ remoteMcps: db.select().from(schema.remoteMcps).all() }));
  app.post('/api/tools/remote-mcps', async (c) => {
    const body = await c.req.json();
    const record = {
      id: `mcp-${crypto.randomUUID().slice(0, 8)}`,
      name: String(body.name ?? 'Remote MCP'),
      url: String(body.url ?? ''),
      enabled: Boolean(body.enabled ?? true),
      createdAt: new Date().toISOString(),
    };
    db.insert(schema.remoteMcps).values(record).run();
    return c.json({ remoteMcp: record }, 201);
  });
  app.delete('/api/tools/remote-mcps/:id', (c) => {
    db.delete(schema.remoteMcps).where(eq(schema.remoteMcps.id, c.req.param('id'))).run();
    return c.json({ deleted: true });
  });

  app.get('/api/tools/plugins', (c) => c.json({ plugins: db.select().from(schema.plugins).all() }));
  app.patch('/api/tools/plugins/:id', async (c) => {
    const id = c.req.param('id');
    const body = await c.req.json();
    const existing = db.select().from(schema.plugins).where(eq(schema.plugins.id, id)).get();
    if (!existing) return c.json({ error: 'Plugin not found' }, 404);
    const updated = {
      ...existing,
      ...(body.enabled !== undefined ? { enabled: Boolean(body.enabled) } : {}),
      ...(body.configJson !== undefined ? { configJson: String(body.configJson) } : {}),
    };
    db.update(schema.plugins).set(updated).where(eq(schema.plugins.id, id)).run();
    return c.json({ plugin: updated });
  });

  app.get('/api/tools/web-search', (c) =>
    c.json({ providers: db.select().from(schema.webSearchProviders).all() }),
  );
  app.patch('/api/tools/web-search/:id', async (c) => {
    const id = c.req.param('id');
    const body = await c.req.json();
    if (body.active) {
      db.update(schema.webSearchProviders).set({ active: false }).run();
    }
    db.update(schema.webSearchProviders)
      .set({
        ...(body.active !== undefined ? { active: Boolean(body.active) } : {}),
        ...(body.endpoint !== undefined ? { endpoint: String(body.endpoint) } : {}),
      })
      .where(eq(schema.webSearchProviders.id, id))
      .run();
    return c.json({ providers: db.select().from(schema.webSearchProviders).all() });
  });

  app.get('/api/audit-logs', (c) => c.json({ logs: db.select().from(schema.auditLogs).all() }));

  // Connectors
  app.get('/api/connectors', (c) => {
    const list = db.select().from(schema.connectors).all().map(({ tokenHash: _, ...rest }) => rest);
    return c.json({ connectors: list });
  });

  app.post('/api/connectors', async (c) => {
    const body = await c.req.json();
    const rawToken = `ern_conn_${randomBytes(18).toString('hex')}`;
    const record = {
      id: `conn-${crypto.randomUUID().slice(0, 8)}`,
      name: String(body.name ?? 'Personal Machine'),
      tokenHash: hashToken(rawToken),
      status: 'offline',
      exposedToolsJson: '[]',
      lastSeenAt: null,
      createdAt: new Date().toISOString(),
    };
    db.insert(schema.connectors).values(record).run();
    const { tokenHash: _, ...safeRecord } = record;
    return c.json({ connector: safeRecord, pairingToken: rawToken }, 201);
  });

  app.delete('/api/connectors/:id', (c) => {
    db.delete(schema.connectors).where(eq(schema.connectors.id, c.req.param('id'))).run();
    return c.json({ deleted: true });
  });

  // Sandboxes & Harness Login
  app.get('/api/sandboxes', (c) => {
    const harnesses = Object.values(sandboxStates).map((s) => ({
      ...s,
      models: MODEL_CATALOGS[s.harness as keyof typeof MODEL_CATALOGS] ?? [],
    }));
    return c.json({ sandboxes: harnesses });
  });

  app.post('/api/sandboxes/:harness/start', (c) => {
    const harness = c.req.param('harness');
    if (!sandboxStates[harness]) return c.json({ error: 'Unknown harness' }, 404);
    sandboxStates[harness].status = 'running';
    broadcast('sandbox:status', sandboxStates[harness]);
    return c.json({ sandbox: sandboxStates[harness] });
  });

  app.post('/api/sandboxes/:harness/stop', (c) => {
    const harness = c.req.param('harness');
    if (!sandboxStates[harness]) return c.json({ error: 'Unknown harness' }, 404);
    sandboxStates[harness].status = 'stopped';
    broadcast('sandbox:status', sandboxStates[harness]);
    return c.json({ sandbox: sandboxStates[harness] });
  });

  app.post('/api/sandboxes/:harness/login', (c) => {
    const harness = c.req.param('harness');
    if (!sandboxStates[harness]) return c.json({ error: 'Unknown harness' }, 404);
    const loginCommands: Record<string, string> = {
      antigravity: 'agy auth login --no-browser',
      codex: 'codex login',
      opencode: 'opencode auth login',
      fx: 'env FX_API_KEY=<key>',
    };
    sandboxStates[harness].authStatus = 'login_initiated';
    return c.json({
      harness,
      command: loginCommands[harness] ?? `${harness} login`,
      status: 'login_initiated',
    });
  });

  // External MCP Gateway Bearer Tokens
  app.get('/api/settings/tokens', (c) => {
    const tokens = db.select().from(schema.bearerTokens).all().map(({ tokenHash: _, ...rest }) => rest);
    return c.json({ tokens });
  });

  app.post('/api/settings/tokens', async (c) => {
    const body = await c.req.json();
    const rawToken = `ern_mcp_${randomBytes(20).toString('hex')}`;
    const record = {
      id: `tok-${crypto.randomUUID().slice(0, 8)}`,
      agentProfileId: String(body.agentProfileId ?? 'agent-research'),
      label: String(body.label ?? 'External Agent'),
      tokenPrefix: rawToken.slice(0, 14),
      tokenHash: hashToken(rawToken),
      createdAt: new Date().toISOString(),
    };
    db.insert(schema.bearerTokens).values(record).run();
    const { tokenHash: _, ...safeRecord } = record;
    return c.json({ token: safeRecord, secret: rawToken }, 201);
  });

  app.delete('/api/settings/tokens/:id', (c) => {
    db.delete(schema.bearerTokens).where(eq(schema.bearerTokens.id, c.req.param('id'))).run();
    return c.json({ deleted: true });
  });

  // Global Raycast-style Search (Cmd+K)
  app.get('/api/search', (c) => {
    const q = (c.req.query('q') ?? '').trim().toLowerCase();
    const agents = db
      .select()
      .from(schema.agentProfiles)
      .all()
      .filter((a) => !q || a.name.toLowerCase().includes(q));
    const sessions = db
      .select()
      .from(schema.chatSessions)
      .all()
      .filter((s) => !q || s.title.toLowerCase().includes(q));
    const pluginsList = db
      .select()
      .from(schema.plugins)
      .all()
      .filter((p) => !q || p.name.toLowerCase().includes(q));
    return c.json({ agents, sessions, tools: pluginsList });
  });

  return app;
}

export type AppType = ReturnType<typeof createApp>;
