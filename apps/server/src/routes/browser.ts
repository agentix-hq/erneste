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
      background?: boolean;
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
        background: body.background ?? false,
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
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 409);
    }
  });

  app.post('/tabs/:tabId/resize', async (c) => {
    const tabId = c.req.param('tabId');
    const existing = deps.browserManager.getTab(tabId);
    if (!existing) return c.json({ error: 'Tab not found' }, 404);
    const body = (await c.req.json().catch(() => ({}))) as {
      width?: number;
      height?: number;
      mode?: 'fill' | 'freeform';
      preset?: 'desktop' | 'tablet' | 'mobile';
    };
    try {
      const tab = await deps.browserManager.resizeTab(existing.sessionId, tabId, body);
      return c.json({ tab });
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
    }
  });

  // Opt-in Better Auth-gated noVNC proxy endpoint
  app.get('/novnc/:tabId', async (c) => {
    const tabId = c.req.param('tabId');
    const targetUrl = deps.browserManager.getNovncTargetUrl(tabId);
    if (!targetUrl) {
      return c.json(
        { error: 'noVNC viewer is unavailable or locked by another tab.' },
        409,
      );
    }
    return c.json({ tabId, targetUrl, proxied: true });
  });

  app.delete('/tabs/:tabId', async (c) => {
    const tabId = c.req.param('tabId');
    const result = await deps.browserManager.closeTab(tabId);
    return c.json(result);
  });

  // --- Persistent Browser Profiles CRUD ---

  app.get('/profiles', (c) => {
    const userId = c.req.query('userId') || 'default';
    return c.json({ profiles: deps.browserManager.listProfiles(userId) });
  });

  app.post('/profiles', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      profileId?: string;
      name?: string;
      userId?: string;
      scope?: 'personal' | 'bot' | 'project' | 'session';
      boundTargetId?: string | null;
    };
    if (!body.name?.trim()) {
      return c.json({ error: 'Profile name is required' }, 400);
    }
    try {
      const profile = deps.browserManager.createProfile({
        profileId: body.profileId,
        name: body.name,
        userId: body.userId,
        scope: body.scope,
        boundTargetId: body.boundTargetId ?? null,
      });
      return c.json({ profile }, 201);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
    }
  });

  app.patch('/profiles/:profileId', async (c) => {
    const profileId = c.req.param('profileId');
    const body = (await c.req.json().catch(() => ({}))) as {
      name?: string;
      scope?: 'personal' | 'bot' | 'project' | 'session';
      boundTargetId?: string | null;
    };
    try {
      const profile = deps.browserManager.renameProfile(profileId, body);
      return c.json({ profile });
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 404);
    }
  });

  app.post('/profiles/:profileId/clear', async (c) => {
    const profileId = c.req.param('profileId');
    try {
      const result = await deps.browserManager.clearProfileData(profileId);
      return c.json(result);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
    }
  });

  app.delete('/profiles/:profileId', async (c) => {
    const profileId = c.req.param('profileId');
    try {
      const result = await deps.browserManager.deleteProfile(profileId);
      return c.json(result);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
    }
  });

  // --- SSRF Egress Hostname Allowlist ---

  app.get('/allowlist', (c) => {
    return c.json({ hosts: deps.browserManager.getAllowlistedHosts() });
  });

  app.put('/allowlist', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { hosts?: string[] };
    if (!Array.isArray(body.hosts)) {
      return c.json({ error: 'hosts array is required' }, 400);
    }
    const hosts = deps.browserManager.setAllowlistedHosts(body.hosts);
    return c.json({ hosts });
  });

  return app;
}
