import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';
import { buildUnifiedPatch, computeCompactDiff } from '@erneste/shared';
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
  const dataDir = await mkdtemp(join(tmpdir(), 'erneste-wf-test-'));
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
    result?: { content?: Array<{ text?: string }>; tools?: Array<{ name: string }> };
    error?: { code: number; message: string };
  };
}

function parseToolResult<T = unknown>(rpcRes: Awaited<ReturnType<typeof mcpRpc>>): T {
  expect(rpcRes.error).toBeUndefined();
  const text = rpcRes.result?.content?.[0]?.text ?? '{}';
  return JSON.parse(text) as T;
}

describe('computeCompactDiff & buildUnifiedPatch', () => {
  test('omits unchanged lines outside 3-line context window', () => {
    const before = Array.from({ length: 20 }, (_, i) => `line ${i + 1}`).join('\n');
    const after = Array.from({ length: 20 }, (_, i) =>
      i === 9 ? 'line 10 updated' : `line ${i + 1}`,
    ).join('\n');

    const { hunks, addedLines, removedLines } = computeCompactDiff(before, after, 3);
    expect(addedLines).toBe(1);
    expect(removedLines).toBe(1);
    expect(hunks).toHaveLength(1);
    // Lines 7..13 (3 before line 10, 1 changed pair, 3 after line 10)
    expect(hunks[0].lines).toHaveLength(8);
    expect(hunks[0].lines.some((l) => l.text === 'line 1')).toBe(false);
    expect(hunks[0].lines.some((l) => l.text === 'line 20')).toBe(false);
    expect(hunks[0].lines[0]).toMatchObject({ type: 'context', text: 'line 7' });
    expect(hunks[0].lines[hunks[0].lines.length - 1]).toMatchObject({
      type: 'context',
      text: 'line 13',
    });

    const patch = buildUnifiedPatch('docs/test.md', hunks, 'edit');
    expect(patch).toContain('--- a/docs/test.md');
    expect(patch).toContain('+++ b/docs/test.md');
    expect(patch).toContain('-line 10\n+line 10 updated');
  });
});

describe('workspace_file MCP tool & version history API', () => {
  test('advertises workspace_file in tools/list and supports CRUD + search + history', async () => {
    await withTestApp(async ({ app, db, runtime }) => {
      const sessRes = await app.request('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Workspace Tool Test' }),
      });
      const { session } = (await sessRes.json()) as {
        session: { id: string; agentProfileId: string };
      };

      const token = 'erneste_sandbox_test_session_tok';
      db.insert(schema.bearerTokens)
        .values({
          id: 'tok-sess-1',
          label: `sandbox-mcp:${session.id}`,
          tokenPrefix: token.slice(0, 12),
          tokenHash: sha256(token),
          agentProfileId: session.agentProfileId,
          sessionId: session.id,
          createdAt: new Date().toISOString(),
        })
        .run();

      const listRes = await mcpRpc(app, token, 'tools/list');
      const toolNames = (listRes.result?.tools ?? []).map((t) => t.name);
      expect(toolNames).toContain('workspace_file');

      runtime.setActiveTurnMessageId(session.id, 'msg-turn-1');

      // 1. Create file with operationType="new"
      const createOut = parseToolResult<{ operation: string; versionNumber: number }>(
        await mcpRpc(app, token, 'tools/call', {
          name: 'workspace_file',
          arguments: {
            operationType: 'new',
            path: 'notes/spec.md',
            content: 'line 1\nline 2\nline 3\nline 4\nline 5\nline 6\nline 7\nline 8\n',
          },
        }),
      );
      expect(createOut.operation).toBe('new');
      expect(createOut.versionNumber).toBe(1);

      // Creating same path again with "new" fails
      const dupRes = await mcpRpc(app, token, 'tools/call', {
        name: 'workspace_file',
        arguments: {
          operationType: 'new',
          path: 'notes/spec.md',
          content: 'overwrite attempt',
        },
      });
      expect(dupRes.error?.message).toContain('File already exists');

      // 2. Read file with line slice
      const readOut = parseToolResult<{ content: string; totalLines: number }>(
        await mcpRpc(app, token, 'tools/call', {
          name: 'workspace_file',
          arguments: {
            operationType: 'read',
            path: 'notes/spec.md',
            startLine: 2,
            endLine: 3,
          },
        }),
      );
      expect(readOut.content).toBe('line 2\nline 3');

      // 3. Edit file (v2)
      const editOut = parseToolResult<{ operation: string; versionNumber: number; addedLines: number; removedLines: number }>(
        await mcpRpc(app, token, 'tools/call', {
          name: 'workspace_file',
          arguments: {
            operationType: 'edit',
            path: 'notes/spec.md',
            oldText: 'line 5',
            newText: 'line 5 edited',
          },
        }),
      );
      expect(editOut.operation).toBe('edit');
      expect(editOut.versionNumber).toBe(2);
      expect(editOut.addedLines).toBe(1);
      expect(editOut.removedLines).toBe(1);

      // Edit missing text fails
      const missingEdit = await mcpRpc(app, token, 'tools/call', {
        name: 'workspace_file',
        arguments: {
          operationType: 'edit',
          path: 'notes/spec.md',
          oldText: 'does not exist',
          newText: 'x',
        },
      });
      expect(missingEdit.error?.message).toContain('oldText not found');

      // 4. Search filename and contents
      const fnSearch = parseToolResult<{ matches: Array<{ path: string }> }>(
        await mcpRpc(app, token, 'tools/call', {
          name: 'workspace_file',
          arguments: { operationType: 'searchFilename', query: '*.md' },
        }),
      );
      expect(fnSearch.matches.map((m) => m.path)).toEqual(['notes/spec.md']);

      const contentSearch = parseToolResult<{ matches: Array<{ path: string; line: number; text: string }> }>(
        await mcpRpc(app, token, 'tools/call', {
          name: 'workspace_file',
          arguments: { operationType: 'searchFileContents', query: 'edited' },
        }),
      );
      expect(contentSearch.matches).toEqual([
        { path: 'notes/spec.md', line: 5, text: 'line 5 edited' },
      ]);

      // 5. Path traversal is rejected
      const escapeRes = await mcpRpc(app, token, 'tools/call', {
        name: 'workspace_file',
        arguments: { operationType: 'read', path: '../../etc/passwd' },
      });
      expect(escapeRes.error?.message).toContain('escapes workspace root');

      // 6. Delete file (v3) in second turn
      runtime.setActiveTurnMessageId(session.id, 'msg-turn-2');
      const delOut = parseToolResult<{ operation: string; versionNumber: number; removedLines: number }>(
        await mcpRpc(app, token, 'tools/call', {
          name: 'workspace_file',
          arguments: { operationType: 'delete', path: 'notes/spec.md' },
        }),
      );
      expect(delOut.operation).toBe('delete');
      expect(delOut.versionNumber).toBe(3);
      expect(delOut.removedLines).toBe(8);
      runtime.setActiveTurnMessageId(session.id, null);

      // Check GET /api/sessions/:id editedFilesByMessage
      const sessionRes = await app.request(`/api/sessions/${session.id}`);
      expect(sessionRes.status).toBe(200);
      const sessionJson = (await sessionRes.json()) as {
        editedFilesByMessage: Record<string, Array<{ path: string; operation: string; versionNumber: number }>>;
      };
      expect(sessionJson.editedFilesByMessage['msg-turn-1'][0]).toMatchObject({
        path: 'notes/spec.md',
        operation: 'new',
        versionNumber: 2,
      });
      expect(sessionJson.editedFilesByMessage['msg-turn-2'][0]).toMatchObject({
        path: 'notes/spec.md',
        operation: 'delete',
        versionNumber: 3,
      });

      // Check GET /api/sessions/:id/file-history
      const histRes = await app.request(
        `/api/sessions/${session.id}/file-history?path=${encodeURIComponent('notes/spec.md')}`,
      );
      expect(histRes.status).toBe(200);
      const histJson = (await histRes.json()) as {
        exists: boolean;
        currentContent: string | null;
        versions: Array<{ versionNumber: number; operation: string; patch: string }>;
      };
      expect(histJson.exists).toBe(false);
      expect(histJson.currentContent).toBeNull();
      expect(histJson.versions.map((v) => v.versionNumber)).toEqual([3, 2, 1]);
      expect(histJson.versions[1].patch).toContain('-line 5\n+line 5 edited');
    });
  });

  test('rejects external non-session tokens and honors Permission Layer overrides', async () => {
    await withTestApp(async ({ app, db }) => {
      const extToken = 'erneste_external_tok';
      db.insert(schema.bearerTokens)
        .values({
          id: 'tok-ext-1',
          label: 'external',
          tokenPrefix: extToken.slice(0, 12),
          tokenHash: sha256(extToken),
          agentProfileId: 'agent-research',
          createdAt: new Date().toISOString(),
        })
        .run();

      const extRes = await mcpRpc(app, extToken, 'tools/call', {
        name: 'workspace_file',
        arguments: { operationType: 'searchFilename', query: '' },
      });
      expect(extRes.error?.message).toContain('active chat session');

      // Session token with workspace_file:delete denied
      const sessRes = await app.request('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Perm override' }),
      });
      const { session } = (await sessRes.json()) as {
        session: { id: string; agentProfileId: string };
      };
      db.insert(schema.permissionRules)
        .values({
          id: 'rule-deny-wf-del',
          agentProfileId: session.agentProfileId,
          toolPattern: 'workspace_file:delete',
          action: 'deny',
          createdAt: new Date().toISOString(),
        })
        .run();
      const sessTok = 'erneste_sandbox_perm_test';
      db.insert(schema.bearerTokens)
        .values({
          id: 'tok-perm-1',
          label: `sandbox-mcp:${session.id}`,
          tokenPrefix: sessTok.slice(0, 12),
          tokenHash: sha256(sessTok),
          agentProfileId: session.agentProfileId,
          sessionId: session.id,
          createdAt: new Date().toISOString(),
        })
        .run();

      const denyRes = await mcpRpc(app, sessTok, 'tools/call', {
        name: 'workspace_file',
        arguments: { operationType: 'delete', path: 'a.txt' },
      });
      expect(denyRes.error?.message).toContain('Permission denied');
    });
  });
});
