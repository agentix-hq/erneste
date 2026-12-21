import { and, asc, eq } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import {
  FilterPresetScopeSchema,
  SessionFilterCriteriaSchema,
  type FilterPresetScope,
  type SessionFilterCriteria,
} from '@erneste/shared';
import type { ErnesteDb } from '../db';
import * as schema from '../db/schema';
import type { createAuth } from '../auth';

type ErnesteAuth = ReturnType<typeof createAuth>;

function parseScope(raw: unknown): FilterPresetScope {
  const checked = FilterPresetScopeSchema.safeParse(raw);
  return checked.success ? checked.data : 'sessions';
}

function parseCriteria(raw: string | null | undefined): SessionFilterCriteria {
  try {
    const parsed = JSON.parse(raw || '{}');
    const checked = SessionFilterCriteriaSchema.safeParse(parsed);
    return checked.success ? checked.data : {};
  } catch {
    return {};
  }
}

function serializePreset(row: typeof schema.sessionFilterPresets.$inferSelect) {
  return {
    id: row.id,
    userId: row.userId,
    scope: parseScope(row.scope),
    name: row.name,
    criteria: parseCriteria(row.criteriaJson),
    isDefault: row.isDefault,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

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

export function createSessionFilterRoutes(db: ErnesteDb, auth: ErnesteAuth) {
  const app = new Hono();

  app.get('/api/session-filters', async (c) => {
    const userId = await resolveCurrentUserId(c, db, auth);
    const scopeParam = c.req.query('scope');
    if (scopeParam !== undefined) {
      const scopeChecked = FilterPresetScopeSchema.safeParse(scopeParam);
      if (!scopeChecked.success) {
        return c.json({ error: 'Invalid scope' }, 400);
      }
      const rows = db
        .select()
        .from(schema.sessionFilterPresets)
        .where(
          and(
            eq(schema.sessionFilterPresets.userId, userId),
            eq(schema.sessionFilterPresets.scope, scopeChecked.data),
          ),
        )
        .orderBy(asc(schema.sessionFilterPresets.sortOrder), asc(schema.sessionFilterPresets.createdAt))
        .all();
      return c.json({ presets: rows.map(serializePreset) });
    }
    const rows = db
      .select()
      .from(schema.sessionFilterPresets)
      .where(eq(schema.sessionFilterPresets.userId, userId))
      .orderBy(asc(schema.sessionFilterPresets.sortOrder), asc(schema.sessionFilterPresets.createdAt))
      .all();
    return c.json({ presets: rows.map(serializePreset) });
  });

  app.post('/api/session-filters', async (c) => {
    const userId = await resolveCurrentUserId(c, db, auth);
    const body = await c.req.json().catch(() => ({}));
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    if (!name) {
      return c.json({ error: 'Preset name is required' }, 400);
    }

    let scope: FilterPresetScope = 'sessions';
    if (body.scope !== undefined) {
      const scopeChecked = FilterPresetScopeSchema.safeParse(body.scope);
      if (!scopeChecked.success) {
        return c.json({ error: 'Invalid scope' }, 400);
      }
      scope = scopeChecked.data;
    }

    const criteriaParsed = SessionFilterCriteriaSchema.safeParse(body.criteria ?? {});
    if (!criteriaParsed.success) {
      return c.json({ error: 'Invalid filter criteria', details: criteriaParsed.error.flatten() }, 400);
    }

    const isDefault = Boolean(body.isDefault ?? false);
    const sortOrder = typeof body.sortOrder === 'number' && Number.isInteger(body.sortOrder) ? body.sortOrder : 0;
    const now = new Date().toISOString();
    const record = {
      id: `filter-${crypto.randomUUID().slice(0, 8)}`,
      userId,
      scope,
      name,
      criteriaJson: JSON.stringify(criteriaParsed.data),
      isDefault,
      sortOrder,
      createdAt: now,
      updatedAt: now,
    };

    db.transaction((tx) => {
      if (isDefault) {
        tx.update(schema.sessionFilterPresets)
          .set({ isDefault: false, updatedAt: now })
          .where(
            and(
              eq(schema.sessionFilterPresets.userId, userId),
              eq(schema.sessionFilterPresets.scope, scope),
            ),
          )
          .run();
      }
      tx.insert(schema.sessionFilterPresets).values(record).run();
    });

    return c.json({ preset: serializePreset(record) }, 201);
  });

  app.patch('/api/session-filters/:id', async (c) => {
    const userId = await resolveCurrentUserId(c, db, auth);
    const id = c.req.param('id');
    const existing = db
      .select()
      .from(schema.sessionFilterPresets)
      .where(and(eq(schema.sessionFilterPresets.id, id), eq(schema.sessionFilterPresets.userId, userId)))
      .get();
    if (!existing) {
      return c.json({ error: 'Session filter preset not found' }, 404);
    }

    const body = await c.req.json().catch(() => ({}));
    if (body.name !== undefined && (typeof body.name !== 'string' || !body.name.trim())) {
      return c.json({ error: 'Preset name must be a non-empty string' }, 400);
    }

    let nextScope = parseScope(existing.scope);
    if (body.scope !== undefined) {
      const scopeChecked = FilterPresetScopeSchema.safeParse(body.scope);
      if (!scopeChecked.success) {
        return c.json({ error: 'Invalid scope' }, 400);
      }
      nextScope = scopeChecked.data;
    }

    let nextCriteriaJson = existing.criteriaJson;
    if (body.criteria !== undefined) {
      const criteriaParsed = SessionFilterCriteriaSchema.safeParse(body.criteria);
      if (!criteriaParsed.success) {
        return c.json({ error: 'Invalid filter criteria', details: criteriaParsed.error.flatten() }, 400);
      }
      nextCriteriaJson = JSON.stringify(criteriaParsed.data);
    }

    const now = new Date().toISOString();
    const nextIsDefault = body.isDefault !== undefined ? Boolean(body.isDefault) : existing.isDefault;
    const updated = {
      ...existing,
      scope: nextScope,
      ...(body.name !== undefined ? { name: body.name.trim() } : {}),
      criteriaJson: nextCriteriaJson,
      isDefault: nextIsDefault,
      ...(typeof body.sortOrder === 'number' && Number.isInteger(body.sortOrder) ? { sortOrder: body.sortOrder } : {}),
      updatedAt: now,
    };

    db.transaction((tx) => {
      if (body.isDefault === true) {
        tx.update(schema.sessionFilterPresets)
          .set({ isDefault: false, updatedAt: now })
          .where(
            and(
              eq(schema.sessionFilterPresets.userId, userId),
              eq(schema.sessionFilterPresets.scope, nextScope),
            ),
          )
          .run();
      }
      tx.update(schema.sessionFilterPresets)
        .set(updated)
        .where(and(eq(schema.sessionFilterPresets.id, id), eq(schema.sessionFilterPresets.userId, userId)))
        .run();
    });

    return c.json({ preset: serializePreset(updated) });
  });

  app.delete('/api/session-filters/:id', async (c) => {
    const userId = await resolveCurrentUserId(c, db, auth);
    const id = c.req.param('id');
    const deleted = db
      .delete(schema.sessionFilterPresets)
      .where(and(eq(schema.sessionFilterPresets.id, id), eq(schema.sessionFilterPresets.userId, userId)))
      .returning({ id: schema.sessionFilterPresets.id })
      .get();

    if (!deleted) {
      return c.json({ error: 'Session filter preset not found' }, 404);
    }
    return c.json({ deleted: true });
  });

  return app;
}
