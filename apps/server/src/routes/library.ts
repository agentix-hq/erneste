import { eq, isNull } from 'drizzle-orm';
import { Hono } from 'hono';
import type { WorkspaceScope } from '@erneste/sandbox';
import type { ErnesteDb } from '../db';
import * as schema from '../db/schema';
import type { ErnesteRuntime } from '../runtime';

function isValidScope(value: unknown): value is WorkspaceScope {
  return value === 'project' || value === 'session';
}

function isPathSecurityError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const msg = err.message;
  return (
    msg.includes('escapes workspace root') ||
    msg.includes('Absolute paths are not allowed') ||
    msg.includes('null byte') ||
    msg.includes('Invalid workspace') ||
    msg.includes('Relative path must be a non-empty string') ||
    msg.includes('broken symlink') ||
    msg.includes('Cannot delete a directory')
  );
}

function verifyOwnerExists(db: ErnesteDb, scope: WorkspaceScope, ownerId: string): boolean {
  if (scope === 'project') {
    return Boolean(db.select({ id: schema.projects.id }).from(schema.projects).where(eq(schema.projects.id, ownerId)).get());
  }
  return Boolean(db.select({ id: schema.chatSessions.id }).from(schema.chatSessions).where(eq(schema.chatSessions.id, ownerId)).get());
}

export function createLibraryRoutes(db: ErnesteDb, runtime: ErnesteRuntime) {
  const app = new Hono();

  app.get('/api/library/files', (c) => {
    const projectIdFilter = c.req.query('projectId')?.trim() || 'all';
    const q = c.req.query('q')?.trim().toLowerCase() || '';

    const files: Array<{
      path: string;
      name: string;
      size: number;
      mimeType: string;
      updatedAt: string;
      scope: WorkspaceScope;
      ownerId: string;
      projectId: string | null;
      sessionId: string | null;
      ownerName: string;
    }> = [];

    if (projectIdFilter === 'all') {
      const allProjects = db.select().from(schema.projects).all();
      for (const project of allProjects) {
        const entries = runtime.workspaceManager.listFiles('project', project.id);
        for (const entry of entries) {
          files.push({
            ...entry,
            projectId: project.id,
            sessionId: null,
            ownerName: project.name,
          });
        }
      }
      const standaloneSessions = db
        .select()
        .from(schema.chatSessions)
        .where(isNull(schema.chatSessions.projectId))
        .all();
      for (const session of standaloneSessions) {
        const entries = runtime.workspaceManager.listFiles('session', session.id);
        for (const entry of entries) {
          files.push({
            ...entry,
            projectId: null,
            sessionId: session.id,
            ownerName: session.title,
          });
        }
      }
    } else if (projectIdFilter === 'standalone') {
      const standaloneSessions = db
        .select()
        .from(schema.chatSessions)
        .where(isNull(schema.chatSessions.projectId))
        .all();
      for (const session of standaloneSessions) {
        const entries = runtime.workspaceManager.listFiles('session', session.id);
        for (const entry of entries) {
          files.push({
            ...entry,
            projectId: null,
            sessionId: session.id,
            ownerName: session.title,
          });
        }
      }
    } else {
      const project = db.select().from(schema.projects).where(eq(schema.projects.id, projectIdFilter)).get();
      if (project) {
        const entries = runtime.workspaceManager.listFiles('project', project.id);
        for (const entry of entries) {
          files.push({
            ...entry,
            projectId: project.id,
            sessionId: null,
            ownerName: project.name,
          });
        }
      }
    }

    const filtered = q
      ? files.filter((f) => f.path.toLowerCase().includes(q) || f.name.toLowerCase().includes(q))
      : files;

    filtered.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.path.localeCompare(b.path));
    return c.json({ files: filtered });
  });

  app.get('/api/library/files/content', (c) => {
    const scope = c.req.query('scope');
    const ownerId = c.req.query('ownerId') ?? '';
    const relPath = c.req.query('path') ?? '';
    const download = c.req.query('download') === '1' || c.req.query('download') === 'true';

    if (!isValidScope(scope) || !ownerId || !relPath) {
      return c.json({ error: 'scope, ownerId, and path are required' }, 400);
    }

    if (!verifyOwnerExists(db, scope, ownerId)) {
      return c.json({ error: `${scope === 'project' ? 'Project' : 'Session'} not found` }, 404);
    }

    try {
      const result = runtime.workspaceManager.readFile(scope, ownerId, relPath);
      const safeName = result.name.replace(/["\\\r\n]/g, '_');
      return new Response(new Uint8Array(result.buffer), {
        status: 200,
        headers: {
          'Content-Type': result.mimeType,
          'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${safeName}"`,
          'Content-Length': String(result.size),
          'Content-Security-Policy': 'sandbox',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    } catch (err) {
      if (isPathSecurityError(err)) {
        return c.json({ error: (err as Error).message }, 400);
      }
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
        return c.json({ error: 'File not found' }, 404);
      }
      return c.json({ error: err instanceof Error ? err.message : 'Failed to read file' }, 500);
    }
  });

  app.post('/api/library/files/upload', async (c) => {
    const contentType = c.req.header('content-type') ?? '';
    let scope: unknown;
    let ownerId = '';
    let relPath = '';
    let data: Buffer | Uint8Array | string;

    if (contentType.includes('multipart/form-data')) {
      const form = await c.req.formData();
      scope = form.get('scope');
      ownerId = String(form.get('ownerId') ?? '');
      const file = form.get('file');
      if (!(file instanceof File)) {
        return c.json({ error: 'Missing file in form data' }, 400);
      }
      const explicitPath = form.get('path');
      relPath = typeof explicitPath === 'string' && explicitPath.trim() ? explicitPath.trim() : file.name;
      data = new Uint8Array(await file.arrayBuffer());
    } else {
      const body = await c.req.json().catch(() => ({}));
      scope = body.scope;
      ownerId = String(body.ownerId ?? '');
      relPath = String(body.path ?? '');
      if (typeof body.contentBase64 === 'string') {
        data = Buffer.from(body.contentBase64, 'base64');
      } else if (typeof body.content === 'string') {
        data = body.content;
      } else {
        return c.json({ error: 'content or contentBase64 is required' }, 400);
      }
    }

    if (!isValidScope(scope) || !ownerId || !relPath) {
      return c.json({ error: 'scope, ownerId, and path are required' }, 400);
    }

    if (!verifyOwnerExists(db, scope, ownerId)) {
      return c.json({ error: `${scope === 'project' ? 'Project' : 'Session'} not found` }, 404);
    }

    try {
      const entry = runtime.workspaceManager.writeFile(scope, ownerId, relPath, data);
      return c.json(
        {
          file: {
            ...entry,
            projectId: scope === 'project' ? ownerId : null,
            sessionId: scope === 'session' ? ownerId : null,
          },
        },
        201,
      );
    } catch (err) {
      if (isPathSecurityError(err)) {
        return c.json({ error: (err as Error).message }, 400);
      }
      return c.json({ error: err instanceof Error ? err.message : 'Failed to write file' }, 500);
    }
  });

  app.delete('/api/library/files', async (c) => {
    let scope: unknown = c.req.query('scope');
    let ownerId = c.req.query('ownerId') ?? '';
    let relPath = c.req.query('path') ?? '';

    if (!scope || !ownerId || !relPath) {
      const body = await c.req.json().catch(() => ({}));
      scope = scope ?? body.scope;
      ownerId = ownerId || String(body.ownerId ?? '');
      relPath = relPath || String(body.path ?? '');
    }

    if (!isValidScope(scope) || !ownerId || !relPath) {
      return c.json({ error: 'scope, ownerId, and path are required' }, 400);
    }

    if (!verifyOwnerExists(db, scope, ownerId)) {
      return c.json({ error: `${scope === 'project' ? 'Project' : 'Session'} not found` }, 404);
    }

    try {
      const deleted = runtime.workspaceManager.deleteFile(scope, ownerId, relPath);
      if (!deleted) {
        return c.json({ error: 'File not found' }, 404);
      }
      return c.json({ ok: true });
    } catch (err) {
      if (isPathSecurityError(err)) {
        return c.json({ error: (err as Error).message }, 400);
      }
      return c.json({ error: err instanceof Error ? err.message : 'Failed to delete file' }, 500);
    }
  });

  return app;
}
