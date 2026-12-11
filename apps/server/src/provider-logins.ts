import { and, desc, eq } from 'drizzle-orm';
import type { Hono } from 'hono';
import { decryptSecret, encryptSecret } from '../../../packages/mcp-gateway/src/index';
import type { HarnessAuth } from '../../../packages/sandbox/src/harness-auth';
import type { ErnesteDb } from './db';
import * as schema from './db/schema';
import { getOAuthSecretKey } from './oauth-store';

export type SupportedProviderLoginHarness = 'fx' | 'pi' | 'opencode';
export type ProviderLoginAuthKind = 'oauth_native' | 'api_key';
export type ProviderLoginStatus = 'connected' | 'disconnected' | 'expired' | 'error';

export interface ProviderLoginItem {
  id: string;
  harness: SupportedProviderLoginHarness;
  provider: string;
  label: string;
  authKind: ProviderLoginAuthKind;
  hasSecret: boolean;
  status: ProviderLoginStatus;
  lastCheckedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProviderLoginDependent {
  id: string;
  name: string;
  kind: 'agent' | 'bot';
  harness: string;
}

export interface ProviderLoginAuthFlow {
  started: boolean;
  message: string;
  url?: string;
}

const SUPPORTED_HARNESSES = new Set<string>(['fx', 'pi', 'opencode']);
const VALID_AUTH_KINDS = new Set<string>(['oauth_native', 'api_key']);

function isSupportedHarness(value: unknown): value is SupportedProviderLoginHarness {
  return typeof value === 'string' && SUPPORTED_HARNESSES.has(value);
}

function isValidAuthKind(value: unknown): value is ProviderLoginAuthKind {
  return typeof value === 'string' && VALID_AUTH_KINDS.has(value);
}

function matchesHarnessRef(value: string | null | undefined, harness: SupportedProviderLoginHarness): boolean {
  if (!value) return false;
  return value === harness || value.startsWith(`${harness}:`) || value.startsWith(`${harness}-`);
}

export function serializeProviderLogin(row: typeof schema.harnessProviderLogins.$inferSelect): ProviderLoginItem {
  return {
    id: row.id,
    harness: row.harness as SupportedProviderLoginHarness,
    provider: row.provider,
    label: row.label,
    authKind: row.authKind as ProviderLoginAuthKind,
    hasSecret: Boolean(row.encryptedSecret),
    status: row.status as ProviderLoginStatus,
    lastCheckedAt: row.lastCheckedAt ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function findProviderLoginDependents(
  db: ErnesteDb,
  harness: SupportedProviderLoginHarness,
): ProviderLoginDependent[] {
  const agents = db
    .select({
      id: schema.agentProfiles.id,
      name: schema.agentProfiles.name,
      defaultHarness: schema.agentProfiles.defaultHarness,
    })
    .from(schema.agentProfiles)
    .all()
    .filter((a) => matchesHarnessRef(a.defaultHarness, harness))
    .map<ProviderLoginDependent>((a) => ({
      id: a.id,
      name: a.name,
      kind: 'agent',
      harness: a.defaultHarness,
    }));

  const bots = db
    .select({
      id: schema.routers.id,
      name: schema.routers.name,
      harness: schema.routers.harness,
    })
    .from(schema.routers)
    .all()
    .filter((r) => matchesHarnessRef(r.harness, harness))
    .map<ProviderLoginDependent>((r) => ({
      id: r.id,
      name: r.name,
      kind: 'bot',
      harness: r.harness,
    }));

  return [...agents, ...bots];
}

export type ProviderLoginHarnessAuth = Pick<HarnessAuth, 'checkProviderLoginStatus' | 'connectProviderLogin'>;

export function registerProviderLoginRoutes(
  app: Hono,
  deps: { db: ErnesteDb; harnessAuth?: ProviderLoginHarnessAuth },
) {
  const { db, harnessAuth } = deps;

  app.get('/api/harnesses/:harness/provider-logins', async (c) => {
    const harness = c.req.param('harness');
    if (!isSupportedHarness(harness)) {
      return c.json({ error: `Unsupported harness for provider logins: ${harness}` }, 400);
    }
    const rows = db
      .select()
      .from(schema.harnessProviderLogins)
      .where(eq(schema.harnessProviderLogins.harness, harness))
      .orderBy(desc(schema.harnessProviderLogins.createdAt))
      .all();

    if (!harnessAuth) {
      return c.json({ logins: rows.map(serializeProviderLogin) });
    }

    const now = new Date().toISOString();
    const logins = await Promise.all(
      rows.map(async (row) => {
        try {
          const check = await harnessAuth.checkProviderLoginStatus(harness, {
            provider: row.provider,
            authKind: row.authKind as ProviderLoginAuthKind,
            hasSecret: Boolean(row.encryptedSecret),
          });
          if (check.status !== row.status || !row.lastCheckedAt) {
            db.update(schema.harnessProviderLogins)
              .set({ status: check.status, lastCheckedAt: now, updatedAt: now })
              .where(eq(schema.harnessProviderLogins.id, row.id))
              .run();
          }
          return serializeProviderLogin({
            ...row,
            status: check.status,
            lastCheckedAt: now,
          });
        } catch {
          return serializeProviderLogin({
            ...row,
            status: 'error',
            lastCheckedAt: now,
          });
        }
      }),
    );

    return c.json({ logins });
  });

  app.post('/api/harnesses/:harness/provider-logins', async (c) => {
    const harness = c.req.param('harness');
    if (!isSupportedHarness(harness)) {
      return c.json({ error: `Unsupported harness for provider logins: ${harness}` }, 400);
    }

    const body = (await c.req.json().catch(() => ({}))) as {
      provider?: unknown;
      label?: unknown;
      authKind?: unknown;
      secret?: unknown;
    };

    const provider = typeof body.provider === 'string' ? body.provider.trim() : '';
    const label = typeof body.label === 'string' ? body.label.trim() : '';
    if (!provider) {
      return c.json({ error: 'provider is required' }, 400);
    }
    if (!label) {
      return c.json({ error: 'label is required' }, 400);
    }
    if (!isValidAuthKind(body.authKind)) {
      return c.json({ error: 'authKind must be "oauth_native" or "api_key"' }, 400);
    }

    const rawSecret = typeof body.secret === 'string' ? body.secret.trim() : '';
    const encryptedSecret = rawSecret ? encryptSecret(rawSecret, getOAuthSecretKey()) : null;
    const now = new Date().toISOString();
    let status: ProviderLoginStatus = encryptedSecret ? 'connected' : 'disconnected';
    let lastCheckedAt: string | null = encryptedSecret ? now : null;
    let authFlow: ProviderLoginAuthFlow | undefined;

    if (harnessAuth) {
      try {
        const flow = await harnessAuth.connectProviderLogin(harness, {
          provider,
          authKind: body.authKind,
          apiKey: rawSecret || undefined,
        });
        status = flow.status;
        lastCheckedAt = now;
        authFlow = {
          started: flow.started,
          message: flow.message,
          ...(flow.url ? { url: flow.url } : {}),
        };
      } catch (err) {
        status = 'error';
        lastCheckedAt = now;
        authFlow = {
          started: false,
          message: err instanceof Error ? err.message : 'Failed to connect provider login',
        };
      }
    } else if (body.authKind === 'oauth_native') {
      authFlow = {
        started: true,
        message: `Native OAuth flow initialized for ${provider} on ${harness}.`,
      };
    }

    const record: typeof schema.harnessProviderLogins.$inferInsert = {
      id: `pl-${crypto.randomUUID()}`,
      harness,
      provider,
      label,
      authKind: body.authKind,
      encryptedSecret,
      status,
      lastCheckedAt,
      createdAt: now,
      updatedAt: now,
    };

    db.insert(schema.harnessProviderLogins).values(record).run();

    const created = db
      .select()
      .from(schema.harnessProviderLogins)
      .where(eq(schema.harnessProviderLogins.id, record.id))
      .get()!;

    return c.json(
      {
        login: serializeProviderLogin(created),
        ...(authFlow ? { authFlow } : {}),
      },
      201,
    );
  });

  app.patch('/api/harnesses/:harness/provider-logins/:id', async (c) => {
    const harness = c.req.param('harness');
    if (!isSupportedHarness(harness)) {
      return c.json({ error: `Unsupported harness for provider logins: ${harness}` }, 400);
    }

    const id = c.req.param('id');
    const existing = db
      .select()
      .from(schema.harnessProviderLogins)
      .where(and(eq(schema.harnessProviderLogins.id, id), eq(schema.harnessProviderLogins.harness, harness)))
      .get();

    if (!existing) {
      return c.json({ error: 'Provider login not found' }, 404);
    }

    const body = (await c.req.json().catch(() => ({}))) as {
      label?: unknown;
      provider?: unknown;
      authKind?: unknown;
      secret?: unknown;
      reconnect?: unknown;
    };

    const nextLabel = typeof body.label === 'string' && body.label.trim() ? body.label.trim() : existing.label;
    const nextProvider =
      typeof body.provider === 'string' && body.provider.trim() ? body.provider.trim() : existing.provider;

    let nextAuthKind = existing.authKind as ProviderLoginAuthKind;
    if (body.authKind !== undefined) {
      if (!isValidAuthKind(body.authKind)) {
        return c.json({ error: 'authKind must be "oauth_native" or "api_key"' }, 400);
      }
      nextAuthKind = body.authKind;
    }

    let nextEncryptedSecret = existing.encryptedSecret;
    let secretUpdated = false;
    if (typeof body.secret === 'string' && body.secret.trim().length > 0) {
      nextEncryptedSecret = encryptSecret(body.secret.trim(), getOAuthSecretKey());
      secretUpdated = true;
    }

    const now = new Date().toISOString();
    const reconnect = body.reconnect === true;
    let nextStatus = existing.status as ProviderLoginStatus;
    let nextLastCheckedAt = existing.lastCheckedAt;
    let authFlow: ProviderLoginAuthFlow | undefined;

    if (harnessAuth && (reconnect || secretUpdated)) {
      nextLastCheckedAt = now;
      const decryptedKey =
        nextAuthKind === 'api_key' && nextEncryptedSecret
          ? decryptSecret(nextEncryptedSecret, getOAuthSecretKey())
          : undefined;
      try {
        const flow = await harnessAuth.connectProviderLogin(harness, {
          provider: nextProvider,
          authKind: nextAuthKind,
          apiKey: decryptedKey,
        });
        nextStatus = flow.status;
        authFlow = {
          started: flow.started,
          message: flow.message,
          ...(flow.url ? { url: flow.url } : {}),
        };
      } catch (err) {
        nextStatus = 'error';
        authFlow = {
          started: false,
          message: err instanceof Error ? err.message : 'Failed to reconnect provider login',
        };
      }
    } else {
      if (secretUpdated) {
        nextStatus = 'connected';
        nextLastCheckedAt = now;
      }

      if (reconnect) {
        nextLastCheckedAt = now;
        if (nextAuthKind === 'oauth_native') {
          nextStatus = 'connected';
          authFlow = {
            started: true,
            message: `Reconnect OAuth flow initiated for ${nextProvider} on ${harness}.`,
          };
        } else {
          nextStatus = nextEncryptedSecret ? 'connected' : 'disconnected';
          authFlow = {
            started: true,
            message: nextEncryptedSecret
              ? `Verified API key for ${nextProvider} on ${harness}.`
              : `No API key configured for ${nextProvider} on ${harness}.`,
          };
        }
      }
    }

    db.update(schema.harnessProviderLogins)
      .set({
        label: nextLabel,
        provider: nextProvider,
        authKind: nextAuthKind,
        encryptedSecret: nextEncryptedSecret,
        status: nextStatus,
        lastCheckedAt: nextLastCheckedAt,
        updatedAt: now,
      })
      .where(and(eq(schema.harnessProviderLogins.id, id), eq(schema.harnessProviderLogins.harness, harness)))
      .run();

    const updated = db
      .select()
      .from(schema.harnessProviderLogins)
      .where(and(eq(schema.harnessProviderLogins.id, id), eq(schema.harnessProviderLogins.harness, harness)))
      .get()!;

    return c.json({
      login: serializeProviderLogin(updated),
      ...(authFlow ? { authFlow } : {}),
    });
  });

  app.get('/api/harnesses/:harness/provider-logins/:id/dependents', (c) => {
    const harness = c.req.param('harness');
    if (!isSupportedHarness(harness)) {
      return c.json({ error: `Unsupported harness for provider logins: ${harness}` }, 400);
    }

    const id = c.req.param('id');
    const existing = db
      .select()
      .from(schema.harnessProviderLogins)
      .where(and(eq(schema.harnessProviderLogins.id, id), eq(schema.harnessProviderLogins.harness, harness)))
      .get();

    if (!existing) {
      return c.json({ error: 'Provider login not found' }, 404);
    }

    const dependents = findProviderLoginDependents(db, harness);
    return c.json({ dependents });
  });

  app.delete('/api/harnesses/:harness/provider-logins/:id', (c) => {
    const harness = c.req.param('harness');
    if (!isSupportedHarness(harness)) {
      return c.json({ error: `Unsupported harness for provider logins: ${harness}` }, 400);
    }

    const id = c.req.param('id');
    const existing = db
      .select()
      .from(schema.harnessProviderLogins)
      .where(and(eq(schema.harnessProviderLogins.id, id), eq(schema.harnessProviderLogins.harness, harness)))
      .get();

    if (!existing) {
      return c.json({ error: 'Provider login not found' }, 404);
    }

    const dependents = findProviderLoginDependents(db, harness);
    const force = c.req.query('force') === 'true';
    if (dependents.length > 0 && !force) {
      return c.json(
        {
          error: 'Provider login is used by dependent agents or bots',
          requiresConfirmation: true,
          dependents,
        },
        409,
      );
    }

    db.delete(schema.harnessProviderLogins)
      .where(and(eq(schema.harnessProviderLogins.id, id), eq(schema.harnessProviderLogins.harness, harness)))
      .run();

    return c.json({ ok: true, id });
  });
}
