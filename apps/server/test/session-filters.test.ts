import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { describe, expect, test } from 'bun:test';
import { createApp } from '../src/app';
import { createDb } from '../src/db';
import * as schema from '../src/db/schema';
import { createRuntime } from '../src/runtime';

async function withTestApp(fn: (ctx: {
  app: ReturnType<typeof createApp>;
  db: ReturnType<typeof createDb>;
  runtime: ReturnType<typeof createRuntime>;
}) => Promise<void>) {
  const dataDir = await mkdtemp(join(tmpdir(), 'erneste-filters-'));
  try {
    const db = createDb(':memory:');
    const runtime = createRuntime(db, { dataDir });
    const app = createApp(db, { requireAuth: false, runtime, dataDir });
    await fn({ app, db, runtime });
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
}

describe('Session Filters & Presets API', () => {
  test('GET /api/sessions filters by projectId, agentProfileId, and status (including archived & waiting_approval)', async () => {
    await withTestApp(async ({ app, db, runtime }) => {
      db.delete(schema.chatSessions).run();
      // Create a project
      const { project } = (await (await app.request('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Filter Project' }),
      })).json()) as { project: { id: string } };

      // Create sessions:
      // 1. project + agent-research (active)
      const s1 = ((await (await app.request('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Active Proj', projectId: project.id, agentProfileId: 'agent-research' }),
      })).json()) as { session: { id: string } }).session;
      runtime.harnessSessions.set(s1.id, { harness: 'antigravity', id: 'hs-1' });

      // 2. standalone + agent-smart-home (waiting_approval)
      const s2 = ((await (await app.request('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Waiting Standalone', agentProfileId: 'agent-smart-home' }),
      })).json()) as { session: { id: string } }).session;
      const now = new Date().toISOString();
      db.insert(schema.approvalRequests).values({
        id: 'apr-1',
        sessionId: s2.id,
        agentProfileId: 'agent-smart-home',
        toolName: 'home.toggle',
        argsJson: '{}',
        status: 'pending',
        createdAt: now,
        expiresAt: now,
      }).run();

      // 3. project + agent-kb (idle)
      const s3 = ((await (await app.request('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Idle Proj', projectId: project.id, agentProfileId: 'agent-kb' }),
      })).json()) as { session: { id: string } }).session;

      // 4. standalone + agent-research (archived)
      const s4 = ((await (await app.request('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Archived Standalone', agentProfileId: 'agent-research' }),
      })).json()) as { session: { id: string } }).session;
      db.update(schema.chatSessions).set({ archived: true }).where(eq(schema.chatSessions.id, s4.id)).run();

      // Filter by projectId
      const byProj = (await (await app.request(`/api/sessions?projectId=${project.id}`)).json()) as {
        sessions: Array<{ id: string; status: string }>;
      };
      expect(byProj.sessions.map((s) => s.id).sort()).toEqual([s1.id, s3.id].sort());

      // Filter by standalone
      const byStandalone = (await (await app.request('/api/sessions?projectId=standalone')).json()) as {
        sessions: Array<{ id: string }>;
      };
      expect(byStandalone.sessions.map((s) => s.id).sort()).toEqual([s2.id, s4.id].sort());

      // Filter by agentProfileId
      const byAgent = (await (await app.request('/api/sessions?agentProfileId=agent-research')).json()) as {
        sessions: Array<{ id: string }>;
      };
      expect(byAgent.sessions.map((s) => s.id).sort()).toEqual([s1.id, s4.id].sort());

      // Filter by status=waiting_approval
      const byWaiting = (await (await app.request('/api/sessions?status=waiting_approval')).json()) as {
        sessions: Array<{ id: string; status: string }>;
      };
      expect(byWaiting.sessions).toHaveLength(1);
      expect(byWaiting.sessions[0]?.id).toBe(s2.id);
      expect(byWaiting.sessions[0]?.status).toBe('waiting_approval');

      // Filter by status=archived,active
      const byMultiStatus = (await (await app.request('/api/sessions?status=archived,active')).json()) as {
        sessions: Array<{ id: string; status: string }>;
      };
      expect(byMultiStatus.sessions.map((s) => s.id).sort()).toEqual([s1.id, s4.id].sort());
    });
  });

  test('Session Filter Presets CRUD and single-default-per-user invariant', async () => {
    await withTestApp(async ({ app }) => {
      // Create first preset as default
      const p1Res = await app.request('/api/session-filters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Needs Attention',
          criteria: { statuses: ['waiting_approval', 'active'] },
          isDefault: true,
          sortOrder: 1,
        }),
      });
      expect(p1Res.status).toBe(201);
      const { preset: p1 } = (await p1Res.json()) as { preset: { id: string; isDefault: boolean } };
      expect(p1.isDefault).toBe(true);

      // Create second preset as default -> must clear p1.isDefault
      const p2Res = await app.request('/api/session-filters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Research Only',
          criteria: { agentProfileIds: ['agent-research'] },
          isDefault: true,
          sortOrder: 2,
        }),
      });
      expect(p2Res.status).toBe(201);
      const { preset: p2 } = (await p2Res.json()) as { preset: { id: string; isDefault: boolean } };
      expect(p2.isDefault).toBe(true);

      const list1 = (await (await app.request('/api/session-filters')).json()) as {
        presets: Array<{ id: string; name: string; isDefault: boolean }>;
      };
      expect(list1.presets).toHaveLength(2);
      expect(list1.presets.find((p) => p.id === p1.id)?.isDefault).toBe(false);
      expect(list1.presets.find((p) => p.id === p2.id)?.isDefault).toBe(true);

      // Patch p1 back to default -> clears p2.isDefault
      const patchRes = await app.request(`/api/session-filters/${p1.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Urgent', isDefault: true }),
      });
      expect(patchRes.status).toBe(200);

      const list2 = (await (await app.request('/api/session-filters')).json()) as {
        presets: Array<{ id: string; name: string; isDefault: boolean }>;
      };
      expect(list2.presets.find((p) => p.id === p1.id)?.name).toBe('Urgent');
      expect(list2.presets.find((p) => p.id === p1.id)?.isDefault).toBe(true);
      expect(list2.presets.find((p) => p.id === p2.id)?.isDefault).toBe(false);

      // Delete p2
      const delRes = await app.request(`/api/session-filters/${p2.id}`, { method: 'DELETE' });
      expect(delRes.status).toBe(200);
      expect(await delRes.json()).toEqual({ deleted: true });

      const list3 = (await (await app.request('/api/session-filters')).json()) as {
        presets: Array<{ id: string }>;
      };
      expect(list3.presets).toHaveLength(1);
      expect(list3.presets[0]?.id).toBe(p1.id);
    });
  });
});
