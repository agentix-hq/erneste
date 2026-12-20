import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';
import { createApp } from '../src/app';
import { createDb } from '../src/db';
import * as schema from '../src/db/schema';
import { createRuntime } from '../src/runtime';

function sha256(val: string) {
  return createHash('sha256').update(val).digest('hex');
}

async function withTestApp(
  fn: (ctx: {
    app: ReturnType<typeof createApp>;
    db: ReturnType<typeof createDb>;
    runtime: ReturnType<typeof createRuntime>;
  }) => Promise<void>,
) {
  const dataDir = await mkdtemp(join(tmpdir(), 'erneste-tp-mcp-'));
  try {
    const db = createDb(':memory:');
    const runtime = createRuntime(db, { dataDir });
    const app = createApp(db, { requireAuth: false, runtime, dataDir });
    await fn({ app, db, runtime });
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
}

async function mcpRpc(
  app: ReturnType<typeof createApp>,
  token: string,
  method: string,
  params: Record<string, unknown> = {},
  id = 1,
) {
  const res = await app.request('/api/mcp', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
  });
  expect(res.status).toBe(200);
  return (await res.json()) as {
    result?: { content?: Array<{ text?: string }>; isError?: boolean };
    error?: { code: number; message: string };
  };
}

describe('/api/mcp Tool Policy resolution', () => {
  test('allows plugin tools permitted by tool_policies when legacy permission_rules is empty', async () => {
    await withTestApp(async ({ app, db, runtime }) => {
      const now = new Date().toISOString();
      const agentId = 'agent-kleinanzeigen';
      const token = 'test-tok-kleinanzeigen';

      runtime.pluginHost.register({
        manifest: {
          id: 'kleinanzeigen',
          name: 'Kleinanzeigen',
          version: '1.0.0',
          tools: [
            {
              name: 'search_kleinanzeigen',
              description: 'Search listings',
              inputSchema: { type: 'object', properties: { query: { type: 'string' } } },
            },
          ],
        },
        async execute(name, args) {
          return { ok: true, tool: name, query: args.query ?? null };
        },
      });

      db.insert(schema.agentProfiles)
        .values({
          id: agentId,
          name: 'kleinanzeigen',
          hatColor: '#2563EB',
          hatGlyph: 'hat',
          defaultHarness: 'default',
          defaultModel: 'default',
          contextTier: 'standard',
          instructions: 'Use kleinanzeigen tools.',
          pinned: false,
          createdAt: now,
          updatedAt: now,
        })
        .run();

      db.insert(schema.toolPolicies)
        .values({
          id: 'policy-klz',
          agentProfileId: agentId,
          name: 'Kleinanzeigen',
          icon: null,
          parentPolicyId: null,
          fallbackAction: 'allow',
          isDefault: true,
          createdAt: now,
          updatedAt: now,
        })
        .run();

      db.insert(schema.toolPolicyRules)
        .values({
          id: 'tpr-klz',
          policyId: 'policy-klz',
          toolPattern: 'kleinanzeigen.*',
          actionOverride: null,
        })
        .run();

      db.insert(schema.bearerTokens)
        .values({
          id: 'tok-klz',
          label: 'Kleinanzeigen MCP token',
          tokenHash: sha256(token),
          tokenPrefix: token.slice(0, 8),
          agentProfileId: agentId,
          sessionId: null,
          createdAt: now,
        })
        .run();

      const searchRes = await mcpRpc(app, token, 'tools/call', {
        name: 'search_tools',
        arguments: { query: 'kleinanzeigen' },
      });
      expect(searchRes.error).toBeUndefined();
      const found = JSON.parse(searchRes.result?.content?.[0]?.text ?? '[]') as Array<{
        name: string;
      }>;
      expect(found.map((t) => t.name)).toEqual(['kleinanzeigen.search_kleinanzeigen']);

      const execRes = await mcpRpc(app, token, 'tools/call', {
        name: 'execute',
        arguments: {
          name: 'kleinanzeigen.search_kleinanzeigen',
          arguments: { query: 'gaming pc' },
        },
      });
      expect(execRes.error).toBeUndefined();
      expect(JSON.parse(execRes.result?.content?.[0]?.text ?? '{}')).toEqual({
        ok: true,
        tool: 'search_kleinanzeigen',
        query: 'gaming pc',
      });

      // Unmatched tools fail closed even when fallbackAction is allow
      const deniedSearch = await mcpRpc(app, token, 'tools/call', {
        name: 'search_tools',
        arguments: { query: 'obsidian' },
      });
      expect(JSON.parse(deniedSearch.result?.content?.[0]?.text ?? '[]')).toEqual([]);

      const deniedExec = await mcpRpc(app, token, 'tools/call', {
        name: 'execute',
        arguments: { name: 'obsidian.read_note', arguments: { path: 'a.md' } },
      });
      expect(deniedExec.result?.isError ?? Boolean(deniedExec.error)).toBe(true);
    });
  });

  test('falls back to legacy permission_rules when agent has no tool_policies rows', async () => {
    await withTestApp(async ({ app, db, runtime }) => {
      const now = new Date().toISOString();
      const agentId = 'agent-legacy-mcp';
      const token = 'test-tok-legacy';

      runtime.pluginHost.register({
        manifest: {
          id: 'sample-plugin',
          name: 'Sample',
          version: '1.0.0',
          tools: [
            {
              name: 'ping',
              description: 'Ping',
              inputSchema: { type: 'object', properties: {} },
            },
          ],
        },
        async execute() {
          return { pong: true };
        },
      });

      db.insert(schema.agentProfiles)
        .values({
          id: agentId,
          name: 'legacy',
          hatColor: '#2563EB',
          hatGlyph: 'hat',
          defaultHarness: 'default',
          defaultModel: 'default',
          contextTier: 'standard',
          instructions: 'Legacy rules.',
          pinned: false,
          createdAt: now,
          updatedAt: now,
        })
        .run();

      db.insert(schema.permissionRules)
        .values({
          id: 'pr-legacy-ping',
          agentProfileId: agentId,
          toolPattern: 'sample-plugin.*',
          action: 'allow',
          createdAt: now,
        })
        .run();

      db.insert(schema.bearerTokens)
        .values({
          id: 'tok-legacy',
          label: 'Legacy MCP token',
          tokenHash: sha256(token),
          tokenPrefix: token.slice(0, 8),
          agentProfileId: agentId,
          sessionId: null,
          createdAt: now,
        })
        .run();

      const searchRes = await mcpRpc(app, token, 'tools/call', {
        name: 'search_tools',
        arguments: { query: 'sample-plugin' },
      });
      const found = JSON.parse(searchRes.result?.content?.[0]?.text ?? '[]') as Array<{
        name: string;
      }>;
      expect(found.map((t) => t.name)).toEqual(['sample-plugin.ping']);
    });
  });
});
