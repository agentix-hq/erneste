import { Hono } from 'hono';
import type { BrowserManager } from '../browser-manager';

export function createBrowserRoutes(deps: { browserManager: BrowserManager }) {
  const app = new Hono();

  app.get('/tabs', (c) => {
    const sessionId = c.req.query('sessionId') || undefined;
    return c.json({ tabs: deps.browserManager.listTabs(sessionId) });
  });

  app.post('/tabs', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      sessionId?: string;
      url?: string;
      profileId?: string | null;
      reuseExistingTab?: boolean;
    };
    if (!body.sessionId || !body.url) {
      return c.json({ error: 'sessionId and url are required' }, 400);
    }
    try {
      const tab = await deps.browserManager.openTab({
        sessionId: body.sessionId,
        url: body.url,
        profileId: body.profileId ?? null,
        reuseExistingTab: body.reuseExistingTab ?? false,
        owner: 'user',
      });
      return c.json({ tab }, 201);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
    }
  });

  app.post('/tabs/:tabId/navigate', async (c) => {
    const tabId = c.req.param('tabId');
    const body = (await c.req.json().catch(() => ({}))) as {
      sessionId?: string;
      action?: 'goto' | 'back' | 'forward' | 'reload';
      url?: string;
    };
    const existing = deps.browserManager.getTab(tabId);
    if (!existing) return c.json({ error: 'Tab not found' }, 404);
    try {
      const tab = await deps.browserManager.navigateTab(
        body.sessionId ?? existing.sessionId,
        tabId,
        {
          action: body.action ?? 'goto',
          url: body.url,
          byUser: true,
        },
      );
      return c.json({ tab });
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
    }
  });

  app.post('/tabs/:tabId/take-over', (c) => {
    const tabId = c.req.param('tabId');
    try {
      const tab = deps.browserManager.takeOver(tabId);
      return c.json({ tab });
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 404);
    }
  });

  app.post('/tabs/:tabId/hand-back', (c) => {
    const tabId = c.req.param('tabId');
    try {
      const tab = deps.browserManager.handBack(tabId);
      return c.json({ tab });
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 404);
    }
  });

  app.post('/tabs/:tabId/viewer-mode', async (c) => {
    const tabId = c.req.param('tabId');
    const body = (await c.req.json().catch(() => ({}))) as { mode?: 'cdp' | 'novnc' };
    if (body.mode !== 'cdp' && body.mode !== 'novnc') {
      return c.json({ error: 'mode must be "cdp" or "novnc"' }, 400);
    }
    try {
      const tab = deps.browserManager.setViewerMode(tabId, body.mode);
      return c.json({ tab });
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 404);
    }
  });

  app.delete('/tabs/:tabId', async (c) => {
    const tabId = c.req.param('tabId');
    const result = await deps.browserManager.closeTab(tabId);
    return c.json(result);
  });

  return app;
}
