import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';
import { createApp } from '../src/app';
import { createDb } from '../src/db';
import { createRuntime } from '../src/runtime';

async function withTestApp(fn: (ctx: {
  app: ReturnType<typeof createApp>;
  db: ReturnType<typeof createDb>;
  runtime: ReturnType<typeof createRuntime>;
  dataDir: string;
}) => Promise<void>) {
  const dataDir = await mkdtemp(join(tmpdir(), 'erneste-proj-lib-'));
  try {
    const db = createDb(':memory:');
    const runtime = createRuntime(db, { dataDir });
    const app = createApp(db, { requireAuth: false, runtime, dataDir });
    await fn({ app, db, runtime, dataDir });
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
}

describe('Projects, Project Agent Overrides, and Library API', () => {
  test('Projects CRUD, workspace creation, and deletion archiving sessions + removing workspace', async () => {
    await withTestApp(async ({ app, runtime }) => {
      // Create project
      const createRes = await app.request('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Project Alpha',
          description: 'Alpha workspace',
          icon: 'folder',
          color: '#3b82f6',
          pinned: true,
        }),
      });
      expect(createRes.status).toBe(201);
      const { project } = (await createRes.json()) as { project: { id: string; name: string; pinned: boolean } };
      expect(project.name).toBe('Project Alpha');
      expect(project.pinned).toBe(true);

      const wsPath = runtime.workspaceManager.getWorkspacePath('project', project.id);
      expect(existsSync(wsPath)).toBe(true);

      // Attach a session to the project
      const sessRes = await app.request('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Alpha Chat', projectId: project.id }),
      });
      expect(sessRes.status).toBe(201);
      const { session } = (await sessRes.json()) as { session: { id: string; projectId: string } };
      expect(session.projectId).toBe(project.id);

      // Upload a file to the project workspace
      const uploadRes = await app.request('/api/library/files/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scope: 'project',
          ownerId: project.id,
          path: 'notes/readme.md',
          content: '# Alpha Notes',
        }),
      });
      expect(uploadRes.status).toBe(201);

      // List projects includes sessionCount and fileCount
      const listRes = await app.request('/api/projects');
      expect(listRes.status).toBe(200);
      const { projects } = (await listRes.json()) as {
        projects: Array<{ id: string; sessionCount: number; fileCount: number }>;
      };
      const found = projects.find((p) => p.id === project.id);
      expect(found?.sessionCount).toBe(1);
      expect(found?.fileCount).toBe(1);

      // Patch project
      const patchRes = await app.request(`/api/projects/${project.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Project Alpha Renamed', pinned: false }),
      });
      expect(patchRes.status).toBe(200);
      const patched = (await patchRes.json()) as { project: { name: string; pinned: boolean } };
      expect(patched.project.name).toBe('Project Alpha Renamed');
      expect(patched.project.pinned).toBe(false);

      // Delete project -> removes workspace and archives attached sessions
      const delRes = await app.request(`/api/projects/${project.id}`, { method: 'DELETE' });
      expect(delRes.status).toBe(200);
      expect(existsSync(wsPath)).toBe(false);

      // Session still exists but is archived and rejects new messages
      const getSess = await app.request(`/api/sessions/${session.id}`);
      expect(getSess.status).toBe(200);
      const { session: archivedSess } = (await getSess.json()) as { session: { archived: boolean } };
      expect(archivedSess.archived).toBe(true);

      const msgRes = await app.request(`/api/sessions/${session.id}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: 'Hello?' }),
      });
      expect(msgRes.status).toBe(403);
    });
  });

  test('Project Agent Overrides preserve global immutability, live-propagate un-overridden fields, and support remove/restore', async () => {
    await withTestApp(async ({ app }) => {
      const createRes = await app.request('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Override Project' }),
      });
      const { project } = (await createRes.json()) as { project: { id: string } };

      // Override only name & defaultModel on agent-research
      const putRes = await app.request(`/api/projects/${project.id}/agents/agent-research`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          overrides: {
            name: 'Local Researcher',
            defaultModel: 'custom-model-v2',
          },
        }),
      });
      expect(putRes.status).toBe(200);
      const putData = (await putRes.json()) as {
        agent: { name: string; defaultModel: string; isOverridden: boolean; overriddenFields: string[] };
      };
      expect(putData.agent.name).toBe('Local Researcher');
      expect(putData.agent.defaultModel).toBe('custom-model-v2');
      expect(putData.agent.isOverridden).toBe(true);
      expect(putData.agent.overriddenFields).toEqual(['name', 'defaultModel']);

      // Global agent profile must remain untouched
      const globalAgentsRes = await app.request('/api/agents');
      const { agents: globalAgents } = (await globalAgentsRes.json()) as {
        agents: Array<{ id: string; name: string; defaultModel: string }>;
      };
      const globalResearch = globalAgents.find((a) => a.id === 'agent-research');
      expect(globalResearch?.name).not.toBe('Local Researcher');
      expect(globalResearch?.defaultModel).not.toBe('custom-model-v2');

      // Update global instructions (un-overridden field) -> live propagates to project agent
      const patchGlobalRes = await app.request('/api/agents/agent-research', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ instructions: 'Live propagated instructions!' }),
      });
      expect(patchGlobalRes.status).toBe(200);

      const projAgentsRes = await app.request(`/api/projects/${project.id}/agents`);
      const { agents: projAgents } = (await projAgentsRes.json()) as {
        agents: Array<{ id: string; name: string; instructions: string }>;
      };
      const localResearch = projAgents.find((a) => a.id === 'agent-research');
      expect(localResearch?.name).toBe('Local Researcher');
      expect(localResearch?.instructions).toBe('Live propagated instructions!');

      // Remove agent from project
      const removeRes = await app.request(`/api/projects/${project.id}/agents/agent-research`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ removed: true }),
      });
      expect(removeRes.status).toBe(200);

      const afterRemoveRes = await app.request(`/api/projects/${project.id}/agents`);
      const afterRemove = (await afterRemoveRes.json()) as {
        agents: Array<{ id: string }>;
        removedAgentIds: string[];
      };
      expect(afterRemove.agents.some((a) => a.id === 'agent-research')).toBe(false);
      expect(afterRemove.removedAgentIds).toContain('agent-research');

      // Restore / reset via DELETE
      const resetRes = await app.request(`/api/projects/${project.id}/agents/agent-research`, {
        method: 'DELETE',
      });
      expect(resetRes.status).toBe(200);

      const afterResetRes = await app.request(`/api/projects/${project.id}/agents`);
      const afterReset = (await afterResetRes.json()) as {
        agents: Array<{ id: string; isOverridden: boolean }>;
        removedAgentIds: string[];
      };
      const restored = afterReset.agents.find((a) => a.id === 'agent-research');
      expect(restored).toBeDefined();
      expect(restored?.isOverridden).toBe(false);
      expect(afterReset.removedAgentIds).not.toContain('agent-research');
    });
  });

  test('Library file upload/list/filter/read/delete, cross-project & standalone isolation, and path traversal rejection', async () => {
    await withTestApp(async ({ app }) => {
      // Create two projects and one standalone session
      const p1 = ((await (await app.request('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Project One' }),
      })).json()) as { project: { id: string } }).project;

      const p2 = ((await (await app.request('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Project Two' }),
      })).json()) as { project: { id: string } }).project;

      const standalone = ((await (await app.request('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Standalone Scratch' }),
      })).json()) as { session: { id: string } }).session;

      // Upload files to each
      expect((await app.request('/api/library/files/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope: 'project', ownerId: p1.id, path: 'docs/alpha.txt', content: 'alpha content' }),
      })).status).toBe(201);

      expect((await app.request('/api/library/files/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope: 'project', ownerId: p2.id, path: 'docs/beta.md', content: '# beta' }),
      })).status).toBe(201);

      expect((await app.request('/api/library/files/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope: 'session', ownerId: standalone.id, path: 'scratch.json', content: '{"ok":true}' }),
      })).status).toBe(201);

      // List all
      const allRes = await app.request('/api/library/files?projectId=all');
      const { files: allFiles } = (await allRes.json()) as { files: Array<{ path: string; ownerId: string; scope: string }> };
      expect(allFiles).toHaveLength(3);

      // Filter by specific project
      const p1Res = await app.request(`/api/library/files?projectId=${p1.id}`);
      const { files: p1Files } = (await p1Res.json()) as { files: Array<{ path: string; ownerId: string }> };
      expect(p1Files).toHaveLength(1);
      expect(p1Files[0]?.path).toBe('docs/alpha.txt');

      // Filter by standalone
      const standaloneRes = await app.request('/api/library/files?projectId=standalone');
      const { files: standaloneFiles } = (await standaloneRes.json()) as { files: Array<{ path: string; scope: string }> };
      expect(standaloneFiles).toHaveLength(1);
      expect(standaloneFiles[0]?.scope).toBe('session');
      expect(standaloneFiles[0]?.path).toBe('scratch.json');

      // Search by q
      const searchRes = await app.request('/api/library/files?q=BETA');
      const { files: searchFiles } = (await searchRes.json()) as { files: Array<{ path: string }> };
      expect(searchFiles).toHaveLength(1);
      expect(searchFiles[0]?.path).toBe('docs/beta.md');

      // Read file content
      const readRes = await app.request(
        `/api/library/files/content?scope=project&ownerId=${p1.id}&path=${encodeURIComponent('docs/alpha.txt')}`,
      );
      expect(readRes.status).toBe(200);
      expect(readRes.headers.get('content-type')).toContain('text/plain');
      expect(await readRes.text()).toBe('alpha content');

      // Path traversal rejection on read & upload & delete
      const traversalRead = await app.request(
        `/api/library/files/content?scope=project&ownerId=${p1.id}&path=${encodeURIComponent('../' + p2.id + '/docs/beta.md')}`,
      );
      expect(traversalRead.status).toBe(400);

      const traversalUpload = await app.request('/api/library/files/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope: 'project', ownerId: p1.id, path: '../../evil.txt', content: 'nope' }),
      });
      expect(traversalUpload.status).toBe(400);

      // Reject deleting a directory
      const delDirRes = await app.request(
        `/api/library/files?scope=project&ownerId=${p1.id}&path=${encodeURIComponent('docs')}`,
        { method: 'DELETE' },
      );
      expect(delDirRes.status).toBe(400);

      // Delete file
      const delRes = await app.request(
        `/api/library/files?scope=project&ownerId=${p1.id}&path=${encodeURIComponent('docs/alpha.txt')}`,
        { method: 'DELETE' },
      );
      expect(delRes.status).toBe(200);
      expect(await delRes.json()).toEqual({ ok: true });

      const readAfterDel = await app.request(
        `/api/library/files/content?scope=project&ownerId=${p1.id}&path=${encodeURIComponent('docs/alpha.txt')}`,
      );
      expect(readAfterDel.status).toBe(404);
    });
  });

  test('Project sessions apply project_agent_overrides, reject removed agents, and sandbox start validates projectId', async () => {
    await withTestApp(async ({ app }) => {

      const createRes = await app.request('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Override Proj' }),
      });
      const { project } = (await createRes.json()) as { project: { id: string } };

      const agentsRes = await app.request('/api/agents');
      const { agents } = (await agentsRes.json()) as { agents: Array<{ id: string }> };
      const agentId = agents[0]!.id;

      // Apply local override for defaultHarness, defaultModel, contextTier
      await app.request(`/api/projects/${project.id}/agents/${agentId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          overrides: {
            defaultHarness: 'codex',
            defaultModel: 'o3-mini',
            contextTier: 'compact',
          },
        }),
      });

      const sessRes = await app.request('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agentProfileId: agentId, projectId: project.id, title: 'Overridden Session' }),
      });
      expect(sessRes.status).toBe(201);
      const { session } = (await sessRes.json()) as {
        session: { harness: string; model: string; contextTier: string };
      };
      expect(session.harness).toBe('codex');
      expect(session.model).toBe('o3-mini');
      expect(session.contextTier).toBe('compact');

      // Remove agent from project and verify session creation is rejected with 403
      await app.request(`/api/projects/${project.id}/agents/${agentId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ removed: true }),
      });
      const removedSessRes = await app.request('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agentProfileId: agentId, projectId: project.id }),
      });
      expect(removedSessRes.status).toBe(403);

      // Sandbox start with nonexistent projectId returns 404
      const sandboxRes = await app.request('/api/sandboxes/opencode/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: 'proj-does-not-exist' }),
      });
      expect(sandboxRes.status).toBe(404);
    });
  });
});
