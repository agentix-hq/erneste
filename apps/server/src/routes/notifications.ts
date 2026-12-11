import crypto from 'node:crypto';
import { desc, eq, isNull } from 'drizzle-orm';
import { Hono } from 'hono';
import type { BlockerActionType, NotificationKind } from '@erneste/shared';
import type { ErnesteDb } from '../db';
import { notifications } from '../db/schema';

export interface EmitNotificationInput {
  userId?: string | null;
  botId?: string | null;
  taskId?: string | null;
  runId?: string | null;
  kind?: NotificationKind;
  title: string;
  body?: string;
  actionType?: BlockerActionType | null;
}

export type NotificationRow = typeof notifications.$inferSelect;

export function countUnreadNotifications(db: ErnesteDb): number {
  const unread = db.select({ id: notifications.id }).from(notifications).where(isNull(notifications.readAt)).all();
  return unread.length;
}

export function emitNotification(
  db: ErnesteDb,
  broadcast: (event: string, data: unknown) => void,
  input: EmitNotificationInput,
): { notification: NotificationRow; unreadCount: number } {
  const now = new Date().toISOString();
  const id = `notif-${crypto.randomUUID()}`;
  const row: NotificationRow = {
    id,
    userId: input.userId ?? null,
    botId: input.botId ?? null,
    taskId: input.taskId ?? null,
    runId: input.runId ?? null,
    kind: input.kind ?? 'info',
    title: input.title,
    body: input.body ?? '',
    actionType: input.actionType ?? null,
    readAt: null,
    createdAt: now,
  };

  db.insert(notifications).values(row).run();
  const unreadCount = countUnreadNotifications(db);

  broadcast('notification:created', { notification: row, unreadCount });
  broadcast('notification:unread_count', { unreadCount });

  return { notification: row, unreadCount };
}

export function createNotificationsRoutes(deps: {
  db: ErnesteDb;
  broadcast: (event: string, data: unknown) => void;
}): Hono {
  const { db, broadcast } = deps;
  const app = new Hono();

  app.get('/', (c) => {
    const unreadOnly = c.req.query('unreadOnly') === 'true';
    const limitParam = c.req.query('limit');
    const parsedLimit = limitParam ? Number.parseInt(limitParam, 10) : NaN;
    const limit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : undefined;

    const baseQuery = unreadOnly
      ? db.select().from(notifications).where(isNull(notifications.readAt)).orderBy(desc(notifications.createdAt))
      : db.select().from(notifications).orderBy(desc(notifications.createdAt));

    const items = limit ? baseQuery.limit(limit).all() : baseQuery.all();
    const unreadCount = countUnreadNotifications(db);

    return c.json({ notifications: items, unreadCount });
  });

  app.post('/read-all', (c) => {
    const now = new Date().toISOString();
    db.update(notifications).set({ readAt: now }).where(isNull(notifications.readAt)).run();
    broadcast('notification:unread_count', { unreadCount: 0 });
    return c.json({ unreadCount: 0 });
  });

  app.post('/:id/read', (c) => {
    const id = c.req.param('id');
    const existing = db.select().from(notifications).where(eq(notifications.id, id)).get();
    if (!existing) {
      return c.json({ error: 'Notification not found' }, 404);
    }

    const readAt = existing.readAt ?? new Date().toISOString();
    if (!existing.readAt) {
      db.update(notifications).set({ readAt }).where(eq(notifications.id, id)).run();
    }

    const updated: NotificationRow = { ...existing, readAt };
    const unreadCount = countUnreadNotifications(db);
    broadcast('notification:unread_count', { unreadCount });

    return c.json({ notification: updated, unreadCount });
  });

  return app;
}
