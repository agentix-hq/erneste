import { Hono } from 'hono';
import type { ViewsService, ViewScheduleConfig, ViewToolPermissionOverride } from '../views-service';

export function registerViewRoutes(app: Hono, viewsService: ViewsService) {
  app.get('/api/views', (c) => {
    const projectId = c.req.query('projectId') || undefined;
    return c.json({ views: viewsService.listViews(projectId) });
  });

  app.get('/api/views/:id', async (c) => {
    const id = c.req.param('id');
    const threadId = c.req.query('threadId') || undefined;
    const modeParam = c.req.query('mode');
    const mode = modeParam === 'draft' || modeParam === 'live' ? modeParam : undefined;
    try {
      const detail = await viewsService.getViewDetail(id, { threadId, mode });
      return c.json(detail);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 404);
    }
  });

  app.post('/api/views/:id/save-version', async (c) => {
    const id = c.req.param('id');
    const body = (await c.req.json().catch(() => ({}))) as {
      threadId?: string;
      messageId?: string;
      summary?: string;
    };
    if (!body.threadId) {
      return c.json({ error: 'threadId is required' }, 400);
    }
    try {
      const result = await viewsService.saveVersion(id, body.threadId, {
        messageId: body.messageId,
        summary: body.summary,
      });
      return c.json(result);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
    }
  });

  app.post('/api/views/:id/discard-draft', async (c) => {
    const id = c.req.param('id');
    const body = (await c.req.json().catch(() => ({}))) as { threadId?: string };
    if (!body.threadId) {
      return c.json({ error: 'threadId is required' }, 400);
    }
    const result = await viewsService.discardDraft(id, body.threadId);
    return c.json(result);
  });

  app.post('/api/views/:id/refresh', async (c) => {
    const id = c.req.param('id');
    const body = (await c.req.json().catch(() => ({}))) as {
      inputs?: Record<string, unknown>;
      threadId?: string;
    };
    try {
      const result = await viewsService.runQuery(id, {
        inputs: body.inputs,
        threadId: body.threadId,
        isScheduled: false,
      });
      return c.json(result);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
    }
  });

  app.patch('/api/views/:id/permissions', async (c) => {
    const id = c.req.param('id');
    const body = (await c.req.json().catch(() => ({}))) as {
      toolPermissions?: Record<string, ViewToolPermissionOverride>;
    };
    return c.json(viewsService.updatePermissions(id, body.toolPermissions ?? {}));
  });

  app.patch('/api/views/:id/schedule', async (c) => {
    const id = c.req.param('id');
    const body = (await c.req.json().catch(() => ({}))) as {
      schedule?: ViewScheduleConfig;
    };
    return c.json(viewsService.updateSchedule(id, body.schedule ?? {}));
  });

  app.post('/api/views/:id/publish', async (c) => {
    const id = c.req.param('id');
    const body = (await c.req.json().catch(() => ({}))) as {
      inputs?: Record<string, unknown>;
    };
    try {
      const snap = await viewsService.publishSnapshot(id, { inputs: body.inputs });
      return c.json(snap, 201);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
    }
  });

  app.patch('/api/views/:id/sharing', async (c) => {
    const id = c.req.param('id');
    const body = (await c.req.json().catch(() => ({}))) as {
      shareLatest?: boolean;
      shareSpecificVersions?: boolean;
    };
    try {
      return c.json(viewsService.updateSharing(id, body));
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 404);
    }
  });

  app.post('/api/views/snapshots/:snapshotId/revoke', (c) => {
    const snapshotId = c.req.param('snapshotId');
    return c.json(viewsService.revokeSnapshot(snapshotId));
  });

  app.get('/api/public/views/:tokenOrSlug', (c) => {
    const tokenOrSlug = c.req.param('tokenOrSlug');
    const clientIp =
      c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ||
      c.req.header('x-real-ip') ||
      'anon';
    try {
      const snap = viewsService.getPublicSnapshot(tokenOrSlug, clientIp);
      if (!snap) return c.json({ error: 'Published view not found or sharing disabled' }, 404);
      return c.json(snap);
    } catch (err) {
      const status = (err as { status?: number }).status === 429 ? 429 : 500;
      return c.json({ error: err instanceof Error ? err.message : String(err) }, status);
    }
  });
}
