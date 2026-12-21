import { and, asc, eq } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { LabelEntityTypeSchema, type LabelEntityType } from '@erneste/shared';
import type { ErnesteDb } from '../db';
import * as schema from '../db/schema';
import type { createAuth } from '../auth';

type ErnesteAuth = ReturnType<typeof createAuth>;

async function resolveCurrentUserId(c: Context, db: ErnesteDb, auth: ErnesteAuth): Promise<string> {
  try {
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    if (session?.user?.id) return session.user.id;
  } catch {
    // Fall back when auth is disabled in tests
  }
  const headerUser = c.req.header('x-user-id')?.trim();
  if (headerUser) return headerUser;
  const firstUser = db.select({ id: schema.user.id }).from(schema.user).get();
  return firstUser?.id ?? 'default-operator';
}

export function createLabelRoutes(db: ErnesteDb, auth: ErnesteAuth) {
  const app = new Hono();

  app.get('/api/labels', async (c) => {
    const userId = await resolveCurrentUserId(c, db, auth);
    const labels = db
      .select()
      .from(schema.sidebarLabels)
      .where(eq(schema.sidebarLabels.userId, userId))
      .orderBy(asc(schema.sidebarLabels.createdAt))
      .all();
    const assignments = db
      .select()
      .from(schema.sidebarLabelAssignments)
      .where(eq(schema.sidebarLabelAssignments.userId, userId))
      .all();
    return c.json({ labels, assignments });
  });

  app.post('/api/labels', async (c) => {
    const userId = await resolveCurrentUserId(c, db, auth);
    const body = await c.req.json().catch(() => ({}));
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    if (!name) {
      return c.json({ error: 'Label name is required' }, 400);
    }
    const color =
      typeof body?.color === 'string' && body.color.trim() ? body.color.trim() : '#e5993e';
    const now = new Date().toISOString();
    const label = {
      id: `label-${crypto.randomUUID().slice(0, 8)}`,
      userId,
      name,
      color,
      createdAt: now,
      updatedAt: now,
    };
    db.insert(schema.sidebarLabels).values(label).run();
    return c.json({ label }, 201);
  });

  app.patch('/api/labels/:id', async (c) => {
    const userId = await resolveCurrentUserId(c, db, auth);
    const id = c.req.param('id');
    const existing = db
      .select()
      .from(schema.sidebarLabels)
      .where(and(eq(schema.sidebarLabels.id, id), eq(schema.sidebarLabels.userId, userId)))
      .get();
    if (!existing) {
      return c.json({ error: 'Label not found' }, 404);
    }
    const body = await c.req.json().catch(() => ({}));
    if (body.name !== undefined && (typeof body.name !== 'string' || !body.name.trim())) {
      return c.json({ error: 'Label name must be a non-empty string' }, 400);
    }
    const updated = {
      ...existing,
      ...(body.name !== undefined ? { name: body.name.trim() } : {}),
      ...(body.color !== undefined && typeof body.color === 'string' && body.color.trim()
        ? { color: body.color.trim() }
        : {}),
      updatedAt: new Date().toISOString(),
    };
    db.update(schema.sidebarLabels)
      .set(updated)
      .where(and(eq(schema.sidebarLabels.id, id), eq(schema.sidebarLabels.userId, userId)))
      .run();
    return c.json({ label: updated });
  });

  app.delete('/api/labels/:id', async (c) => {
    const userId = await resolveCurrentUserId(c, db, auth);
    const id = c.req.param('id');
    const deleted = db
      .delete(schema.sidebarLabels)
      .where(and(eq(schema.sidebarLabels.id, id), eq(schema.sidebarLabels.userId, userId)))
      .returning({ id: schema.sidebarLabels.id })
      .get();
    if (!deleted) {
      return c.json({ error: 'Label not found' }, 404);
    }
    db.delete(schema.sidebarLabelAssignments)
      .where(
        and(
          eq(schema.sidebarLabelAssignments.labelId, id),
          eq(schema.sidebarLabelAssignments.userId, userId),
        ),
      )
      .run();
    return c.json({ deleted: true });
  });

  app.post('/api/labels/toggle', async (c) => {
    const userId = await resolveCurrentUserId(c, db, auth);
    const body = await c.req.json().catch(() => ({}));
    const labelId = typeof body?.labelId === 'string' ? body.labelId.trim() : '';
    const entityId = typeof body?.entityId === 'string' ? body.entityId.trim() : '';
    const entityTypeParsed = LabelEntityTypeSchema.safeParse(body?.entityType);
    if (!labelId || !entityId || !entityTypeParsed.success) {
      return c.json({ error: 'labelId, entityType, and entityId are required' }, 400);
    }
    const entityType: LabelEntityType = entityTypeParsed.data;
    const label = db
      .select({ id: schema.sidebarLabels.id })
      .from(schema.sidebarLabels)
      .where(and(eq(schema.sidebarLabels.id, labelId), eq(schema.sidebarLabels.userId, userId)))
      .get();
    if (!label) {
      return c.json({ error: 'Label not found' }, 404);
    }

    const existing = db
      .select()
      .from(schema.sidebarLabelAssignments)
      .where(
        and(
          eq(schema.sidebarLabelAssignments.userId, userId),
          eq(schema.sidebarLabelAssignments.labelId, labelId),
          eq(schema.sidebarLabelAssignments.entityType, entityType),
          eq(schema.sidebarLabelAssignments.entityId, entityId),
        ),
      )
      .get();

    let assigned = false;
    if (existing) {
      db.delete(schema.sidebarLabelAssignments)
        .where(eq(schema.sidebarLabelAssignments.id, existing.id))
        .run();
      assigned = false;
    } else {
      db.insert(schema.sidebarLabelAssignments)
        .values({
          id: `la-${crypto.randomUUID().slice(0, 8)}`,
          userId,
          labelId,
          entityType,
          entityId,
          createdAt: new Date().toISOString(),
        })
        .run();
      assigned = true;
    }

    const current = db
      .select({ labelId: schema.sidebarLabelAssignments.labelId })
      .from(schema.sidebarLabelAssignments)
      .where(
        and(
          eq(schema.sidebarLabelAssignments.userId, userId),
          eq(schema.sidebarLabelAssignments.entityType, entityType),
          eq(schema.sidebarLabelAssignments.entityId, entityId),
        ),
      )
      .all()
      .map((r) => r.labelId);

    return c.json({ assigned, labelIds: current });
  });

  return app;
}
