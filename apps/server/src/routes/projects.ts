import { and, desc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { MetaCapabilitySchema, ProjectAgentOverrideFieldsSchema, type MetaCapability } from '@erneste/shared';
import type { ErnesteDb } from '../db';
import * as schema from '../db/schema';
import { resolveProjectAgent, resolveProjectAgents } from '../project-agents';
import type { ErnesteRuntime } from '../runtime';

function parseMetaCapabilities(raw: string | null | undefined): MetaCapability[] {
  try {
    const parsed = JSON.parse(raw || '[]');
    const checked = MetaCapabilitySchema.array().safeParse(parsed);
    return checked.success ? checked.data : [];
  } catch {
    return [];
  }
}

function serializeAgent(row: typeof schema.agentProfiles.$inferSelect) {
  return { ...row, metaCapabilities: parseMetaCapabilities(row.metaCapabilitiesJson) };
}

export function createProjectRoutes(db: ErnesteDb, runtime: ErnesteRuntime) {
  const app = new Hono();

  app.get('/api/projects', (c) => {
    const rows = db
      .select()
      .from(schema.projects)
      .orderBy(desc(schema.projects.pinned), desc(schema.projects.updatedAt))
      .all();

    const allSessions = db
      .select({ id: schema.chatSessions.id, projectId: schema.chatSessions.projectId })
      .from(schema.chatSessions)
      .all();

    const sessionCountByProject = new Map<string, number>();
    for (const sess of allSessions) {
      if (sess.projectId) {
        sessionCountByProject.set(sess.projectId, (sessionCountByProject.get(sess.projectId) ?? 0) + 1);
      }
    }

    const projects = rows.map((project) => ({
      ...project,
      sessionCount: sessionCountByProject.get(project.id) ?? 0,
      fileCount: runtime.workspaceManager.listFiles('project', project.id).length,
    }));

    return c.json({ projects });
  });

  app.post('/api/projects', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    if (!name) {
      return c.json({ error: 'Project name is required' }, 400);
    }

    const now = new Date().toISOString();
    const id = `proj-${crypto.randomUUID().slice(0, 8)}`;
    const record = {
      id,
      name,
      description: typeof body.description === 'string' ? body.description : '',
      icon: typeof body.icon === 'string' && body.icon.trim() ? body.icon.trim() : null,
      color: typeof body.color === 'string' && body.color.trim() ? body.color.trim() : null,
      pinned: Boolean(body.pinned ?? false),
      archived: false,
      createdAt: now,
      updatedAt: now,
    };

    db.insert(schema.projects).values(record).run();
    runtime.workspaceManager.ensureWorkspace('project', id);

    return c.json(
      {
        project: {
          ...record,
          sessionCount: 0,
          fileCount: 0,
        },
      },
      201,
    );
  });

  app.get('/api/projects/:id', (c) => {
    const id = c.req.param('id');
    const project = db.select().from(schema.projects).where(eq(schema.projects.id, id)).get();
    if (!project) return c.json({ error: 'Project not found' }, 404);

    const globalAgents = db.select().from(schema.agentProfiles).all().map(serializeAgent);
    const overrides = db
      .select()
      .from(schema.projectAgentOverrides)
      .where(eq(schema.projectAgentOverrides.projectId, id))
      .all();

    const agents = resolveProjectAgents(globalAgents, overrides);
    const removedSet = new Set(overrides.filter((o) => o.removed).map((o) => o.agentProfileId));
    const removedAgentIds = [...removedSet];
    const removedAgents = globalAgents.filter((a) => removedSet.has(a.id));

    const sessions = db
      .select()
      .from(schema.chatSessions)
      .where(eq(schema.chatSessions.projectId, id))
      .orderBy(desc(schema.chatSessions.updatedAt))
      .all();

    return c.json({
      project: {
        ...project,
        sessionCount: sessions.length,
        fileCount: runtime.workspaceManager.listFiles('project', id).length,
      },
      agents,
      removedAgentIds,
      removedAgents,
      sessions,
    });
  });

  app.patch('/api/projects/:id', async (c) => {
    const id = c.req.param('id');
    const existing = db.select().from(schema.projects).where(eq(schema.projects.id, id)).get();
    if (!existing) return c.json({ error: 'Project not found' }, 404);

    const body = await c.req.json().catch(() => ({}));
    if (body.name !== undefined && (typeof body.name !== 'string' || !body.name.trim())) {
      return c.json({ error: 'Project name must be a non-empty string' }, 400);
    }

    const updated = {
      ...existing,
      ...(body.name !== undefined ? { name: body.name.trim() } : {}),
      ...(body.description !== undefined ? { description: String(body.description) } : {}),
      ...(body.icon !== undefined ? { icon: body.icon === null ? null : String(body.icon) } : {}),
      ...(body.color !== undefined ? { color: body.color === null ? null : String(body.color) } : {}),
      ...(body.pinned !== undefined ? { pinned: Boolean(body.pinned) } : {}),
      ...(body.archived !== undefined ? { archived: Boolean(body.archived) } : {}),
      updatedAt: new Date().toISOString(),
    };

    db.update(schema.projects).set(updated).where(eq(schema.projects.id, id)).run();
    return c.json({ project: updated });
  });

  app.delete('/api/projects/:id', (c) => {
    const id = c.req.param('id');
    const existing = db.select().from(schema.projects).where(eq(schema.projects.id, id)).get();
    if (!existing) return c.json({ error: 'Project not found' }, 404);

    const now = new Date().toISOString();
    db.transaction((tx) => {
      tx.update(schema.chatSessions)
        .set({ archived: true, updatedAt: now })
        .where(eq(schema.chatSessions.projectId, id))
        .run();
      tx.delete(schema.projectAgentOverrides)
        .where(eq(schema.projectAgentOverrides.projectId, id))
        .run();
      tx.delete(schema.projects).where(eq(schema.projects.id, id)).run();
    });

    runtime.workspaceManager.removeWorkspace('project', id);
    return c.json({ deleted: true, id });
  });

  app.get('/api/projects/:id/agents', (c) => {
    const id = c.req.param('id');
    const project = db.select().from(schema.projects).where(eq(schema.projects.id, id)).get();
    if (!project) return c.json({ error: 'Project not found' }, 404);

    const globalAgents = db.select().from(schema.agentProfiles).all().map(serializeAgent);
    const overrides = db
      .select()
      .from(schema.projectAgentOverrides)
      .where(eq(schema.projectAgentOverrides.projectId, id))
      .all();

    const agents = resolveProjectAgents(globalAgents, overrides);
    const removedSet = new Set(overrides.filter((o) => o.removed).map((o) => o.agentProfileId));
    const removedAgentIds = [...removedSet];
    const removedAgents = globalAgents.filter((a) => removedSet.has(a.id));

    return c.json({ agents, removedAgentIds, removedAgents });
  });

  app.put('/api/projects/:id/agents/:agentId', async (c) => {
    const projectId = c.req.param('id');
    const agentProfileId = c.req.param('agentId');

    const project = db.select().from(schema.projects).where(eq(schema.projects.id, projectId)).get();
    if (!project) return c.json({ error: 'Project not found' }, 404);

    const globalAgent = db
      .select()
      .from(schema.agentProfiles)
      .where(eq(schema.agentProfiles.id, agentProfileId))
      .get();
    if (!globalAgent) return c.json({ error: 'Agent profile not found' }, 404);

    const body = await c.req.json().catch(() => ({}));
    const removed = body.removed !== undefined ? Boolean(body.removed) : false;

    let overridesJson: string | null = null;
    if (body.overrides !== undefined && body.overrides !== null) {
      const parsed = ProjectAgentOverrideFieldsSchema.safeParse(body.overrides);
      if (!parsed.success) {
        return c.json({ error: 'Invalid overrides payload', details: parsed.error.flatten() }, 400);
      }
      overridesJson = JSON.stringify(parsed.data);
    }

    const now = new Date().toISOString();
    const existing = db
      .select()
      .from(schema.projectAgentOverrides)
      .where(
        and(
          eq(schema.projectAgentOverrides.projectId, projectId),
          eq(schema.projectAgentOverrides.agentProfileId, agentProfileId),
        ),
      )
      .get();

    let savedOverride: typeof schema.projectAgentOverrides.$inferSelect;
    if (existing) {
      savedOverride = {
        ...existing,
        removed,
        overridesJson: body.overrides !== undefined ? overridesJson : existing.overridesJson,
        updatedAt: now,
      };
      db.update(schema.projectAgentOverrides)
        .set(savedOverride)
        .where(eq(schema.projectAgentOverrides.id, existing.id))
        .run();
    } else {
      savedOverride = {
        id: `pao-${crypto.randomUUID().slice(0, 8)}`,
        projectId,
        agentProfileId,
        removed,
        overridesJson,
        createdAt: now,
        updatedAt: now,
      };
      db.insert(schema.projectAgentOverrides).values(savedOverride).run();
    }

    const resolved = resolveProjectAgent(serializeAgent(globalAgent), savedOverride);
    return c.json({
      override: {
        ...savedOverride,
        overrides: savedOverride.overridesJson ? JSON.parse(savedOverride.overridesJson) : null,
      },
      agent: resolved,
    });
  });

  app.delete('/api/projects/:id/agents/:agentId', (c) => {
    const projectId = c.req.param('id');
    const agentProfileId = c.req.param('agentId');

    const project = db.select().from(schema.projects).where(eq(schema.projects.id, projectId)).get();
    if (!project) return c.json({ error: 'Project not found' }, 404);

    db.delete(schema.projectAgentOverrides)
      .where(
        and(
          eq(schema.projectAgentOverrides.projectId, projectId),
          eq(schema.projectAgentOverrides.agentProfileId, agentProfileId),
        ),
      )
      .run();

    return c.json({ deleted: true, reset: true });
  });

  return app;
}
