import { describe, expect, it } from 'bun:test';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { createApp } from '../src/app';
import { createDb } from '../src/db';
import * as schema from '../src/db/schema';
import { registerProviderLoginRoutes } from '../src/provider-logins';
import { decryptSecret } from '../../../packages/mcp-gateway/src/index';
import { getOAuthSecretKey } from '../src/oauth-store';

function createTestHarness() {
  const db = createDb(':memory:');
  const app = createApp(db, { requireAuth: false });
  return { db, app };
}

describe('Harness Provider Logins API', () => {
  it('lists, creates (api_key and oauth_native), and strictly redacts secrets', async () => {
    const { db, app } = createTestHarness();
    const plaintextSecret = 'sk-super-secret-provider-key-12345';

    // Initially empty for fx
    const emptyRes = await app.request('/api/harnesses/fx/provider-logins');
    expect(emptyRes.status).toBe(200);
    expect(await emptyRes.json()).toEqual({ logins: [] });

    // Create api_key login
    const createApiRes = await app.request('/api/harnesses/fx/provider-logins', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        provider: 'anthropic',
        label: 'Anthropic Prod',
        authKind: 'api_key',
        secret: plaintextSecret,
      }),
    });
    expect(createApiRes.status).toBe(201);
    const createApiText = await createApiRes.text();
    expect(createApiText).not.toContain(plaintextSecret);
    expect(createApiText).not.toContain('encryptedSecret');
    const createApiJson = JSON.parse(createApiText) as { login: Record<string, unknown> };
    expect(createApiJson.login.harness).toBe('fx');
    expect(createApiJson.login.provider).toBe('anthropic');
    expect(createApiJson.login.label).toBe('Anthropic Prod');
    expect(createApiJson.login.authKind).toBe('api_key');
    expect(createApiJson.login.hasSecret).toBe(true);
    expect(createApiJson.login.status).toBe('connected');
    expect(typeof createApiJson.login.lastCheckedAt).toBe('string');

    // Verify encrypted at rest in DB
    const dbRow = db
      .select()
      .from(schema.harnessProviderLogins)
      .where(eq(schema.harnessProviderLogins.id, String(createApiJson.login.id)))
      .get();
    expect(dbRow).toBeTruthy();
    expect(dbRow!.encryptedSecret).toBeTruthy();
    expect(dbRow!.encryptedSecret).not.toBe(plaintextSecret);
    expect(decryptSecret(dbRow!.encryptedSecret!, getOAuthSecretKey())).toBe(plaintextSecret);

    // Create oauth_native login on pi
    const createOAuthRes = await app.request('/api/harnesses/pi/provider-logins', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        provider: 'github-copilot',
        label: 'GitHub Personal',
        authKind: 'oauth_native',
      }),
    });
    expect(createOAuthRes.status).toBe(201);
    const createOAuthJson = (await createOAuthRes.json()) as {
      login: Record<string, unknown>;
      authFlow?: { started: boolean; message: string };
    };
    expect(createOAuthJson.login.harness).toBe('pi');
    expect(createOAuthJson.login.authKind).toBe('oauth_native');
    expect(createOAuthJson.login.hasSecret).toBe(false);
    expect(typeof createOAuthJson.authFlow?.started).toBe('boolean');
    expect(typeof createOAuthJson.authFlow?.message).toBe('string');

    // GET list redacts secrets
    const listRes = await app.request('/api/harnesses/fx/provider-logins');
    expect(listRes.status).toBe(200);
    const listText = await listRes.text();
    expect(listText).not.toContain(plaintextSecret);
    expect(listText).not.toContain('encryptedSecret');
    const listJson = JSON.parse(listText) as { logins: Array<Record<string, unknown>> };
    expect(listJson.logins).toHaveLength(1);
    expect(listJson.logins[0].id).toBe(createApiJson.login.id);
    expect(listJson.logins[0].hasSecret).toBe(true);
  });

  it('edits label, preserves secret when omitted/blank, replaces secret when provided, and handles reconnect', async () => {
    const { db, app } = createTestHarness();
    const initialSecret = 'sk-initial-key-111';
    const rotatedSecret = 'sk-rotated-key-222';

    const createRes = await app.request('/api/harnesses/opencode/provider-logins', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        provider: 'openai',
        label: 'OpenAI Key',
        authKind: 'api_key',
        secret: initialSecret,
      }),
    });
    const { login } = (await createRes.json()) as { login: { id: string } };

    // Update label with blank secret -> preserves existing encryptedSecret
    const patchBlankRes = await app.request(`/api/harnesses/opencode/provider-logins/${login.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        label: 'OpenAI Primary',
        secret: '',
      }),
    });
    expect(patchBlankRes.status).toBe(200);
    const patchBlankText = await patchBlankRes.text();
    expect(patchBlankText).not.toContain(initialSecret);
    expect(patchBlankText).not.toContain('encryptedSecret');
    const patchBlankJson = JSON.parse(patchBlankText) as { login: Record<string, unknown> };
    expect(patchBlankJson.login.label).toBe('OpenAI Primary');
    expect(patchBlankJson.login.hasSecret).toBe(true);

    const afterBlankRow = db
      .select()
      .from(schema.harnessProviderLogins)
      .where(eq(schema.harnessProviderLogins.id, login.id))
      .get();
    expect(decryptSecret(afterBlankRow!.encryptedSecret!, getOAuthSecretKey())).toBe(initialSecret);

    // Replace secret with new value
    const patchRotateRes = await app.request(`/api/harnesses/opencode/provider-logins/${login.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        secret: rotatedSecret,
      }),
    });
    expect(patchRotateRes.status).toBe(200);
    const patchRotateText = await patchRotateRes.text();
    expect(patchRotateText).not.toContain(rotatedSecret);
    expect(patchRotateText).not.toContain('encryptedSecret');

    const afterRotateRow = db
      .select()
      .from(schema.harnessProviderLogins)
      .where(eq(schema.harnessProviderLogins.id, login.id))
      .get();
    expect(decryptSecret(afterRotateRow!.encryptedSecret!, getOAuthSecretKey())).toBe(rotatedSecret);

    // Reconnect triggers status/lastCheckedAt update and authFlow
    const reconnectRes = await app.request(`/api/harnesses/opencode/provider-logins/${login.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ reconnect: true }),
    });
    expect(reconnectRes.status).toBe(200);
    const reconnectJson = (await reconnectRes.json()) as {
      login: { status: string; lastCheckedAt: string | null };
      authFlow?: { started: boolean; message: string };
    };
    expect(reconnectJson.login.status).toBe('connected');
    expect(reconnectJson.login.lastCheckedAt).toBeTruthy();
    expect(reconnectJson.authFlow?.started).toBe(true);
  });

  it('finds dependent agent profiles and bots, blocks delete with 409 unless ?force=true', async () => {
    const { db, app } = createTestHarness();
    const now = new Date().toISOString();

    // Seed an agent profile and a bot (router) using fx
    db.insert(schema.agentProfiles)
      .values({
        id: 'agent-fx-1',
        name: 'FX Coder',
        defaultHarness: 'fx',
        defaultModel: 'claude-sonnet',
        createdAt: now,
        updatedAt: now,
      })
      .run();

    db.insert(schema.agentProfiles)
      .values({
        id: 'agent-fx-2',
        name: 'FX Variant',
        defaultHarness: 'fx:work',
        defaultModel: 'claude-sonnet',
        createdAt: now,
        updatedAt: now,
      })
      .run();

    db.insert(schema.routers)
      .values({
        id: 'bot-fx-1',
        name: 'FX Triage Bot',
        harness: 'fx-prod',
        createdAt: now,
        updatedAt: now,
      })
      .run();

    // Create login on fx
    const createRes = await app.request('/api/harnesses/fx/provider-logins', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        provider: 'anthropic',
        label: 'Anthropic FX',
        authKind: 'api_key',
        secret: 'sk-fx-123',
      }),
    });
    const { login } = (await createRes.json()) as { login: { id: string } };

    // GET dependents
    const depRes = await app.request(`/api/harnesses/fx/provider-logins/${login.id}/dependents`);
    expect(depRes.status).toBe(200);
    const depJson = (await depRes.json()) as {
      dependents: Array<{ id: string; name: string; kind: string; harness: string }>;
    };
    expect(depJson.dependents).toHaveLength(3);
    expect(depJson.dependents).toEqual(
      expect.arrayContaining([
        { id: 'agent-fx-1', name: 'FX Coder', kind: 'agent', harness: 'fx' },
        { id: 'agent-fx-2', name: 'FX Variant', kind: 'agent', harness: 'fx:work' },
        { id: 'bot-fx-1', name: 'FX Triage Bot', kind: 'bot', harness: 'fx-prod' },
      ]),
    );

    // DELETE without force -> 409
    const delBlockedRes = await app.request(`/api/harnesses/fx/provider-logins/${login.id}`, {
      method: 'DELETE',
    });
    expect(delBlockedRes.status).toBe(409);
    const delBlockedJson = (await delBlockedRes.json()) as {
      error: string;
      requiresConfirmation: boolean;
      dependents: Array<{ id: string }>;
    };
    expect(delBlockedJson.requiresConfirmation).toBe(true);
    expect(delBlockedJson.dependents).toHaveLength(3);

    // DELETE with ?force=true -> 200
    const delForceRes = await app.request(`/api/harnesses/fx/provider-logins/${login.id}?force=true`, {
      method: 'DELETE',
    });
    expect(delForceRes.status).toBe(200);
    expect(await delForceRes.json()).toEqual({ ok: true, id: login.id });

    // Confirm deleted
    const listAfter = await app.request('/api/harnesses/fx/provider-logins');
    expect(await listAfter.json()).toEqual({ logins: [] });
  });

  it('rejects unsupported harnesses with 400', async () => {
    const { app } = createTestHarness();

    for (const harness of ['codex', 'claude', 'antigravity', 'unknown']) {
      const getRes = await app.request(`/api/harnesses/${harness}/provider-logins`);
      expect(getRes.status).toBe(400);

      const postRes = await app.request(`/api/harnesses/${harness}/provider-logins`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ provider: 'openai', label: 'Test', authKind: 'api_key', secret: 'sk-1' }),
      });
      expect(postRes.status).toBe(400);

      const patchRes = await app.request(`/api/harnesses/${harness}/provider-logins/pl-1`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ label: 'Updated' }),
      });
      expect(patchRes.status).toBe(400);

      const depRes = await app.request(`/api/harnesses/${harness}/provider-logins/pl-1/dependents`);
      expect(depRes.status).toBe(400);

      const delRes = await app.request(`/api/harnesses/${harness}/provider-logins/pl-1`, {
        method: 'DELETE',
      });
      expect(delRes.status).toBe(400);
    }
  });

  it('wires HarnessAuth on create, reconnect, and live status check while redacting secrets', async () => {
    const db = createDb(':memory:');
    const app = new Hono();
    const connectCalls: Array<{ harness: string; provider: string; authKind: string; apiKey?: string }> = [];
    const statusCalls: Array<{ harness: string; provider: string; authKind: string; hasSecret: boolean }> = [];

    let nextStatus: 'connected' | 'disconnected' | 'expired' | 'error' = 'expired';
    let nextConnectStatus: 'connected' | 'disconnected' | 'expired' | 'error' = 'disconnected';

    registerProviderLoginRoutes(app, {
      db,
      harnessAuth: {
        async connectProviderLogin(harness, opts) {
          connectCalls.push({ harness, provider: opts.provider, authKind: opts.authKind, apiKey: opts.apiKey });
          return {
            status: nextConnectStatus,
            started: true,
            message: `Open browser to sign in to ${opts.provider} on ${harness}`,
            url: 'https://auth.example.com/device',
          };
        },
        async checkProviderLoginStatus(harness, opts) {
          statusCalls.push({ harness, provider: opts.provider, authKind: opts.authKind, hasSecret: opts.hasSecret });
          return {
            status: nextStatus,
            message: `Checked ${opts.provider}: ${nextStatus}`,
          };
        },
      },
    });

    // POST oauth_native calls connectProviderLogin and returns real status + authFlow.url
    const createRes = await app.request('/api/harnesses/opencode/provider-logins', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        provider: 'anthropic',
        label: 'OpenCode OAuth',
        authKind: 'oauth_native',
      }),
    });
    expect(createRes.status).toBe(201);
    const createJson = (await createRes.json()) as {
      login: { id: string; status: string; hasSecret: boolean };
      authFlow?: { started: boolean; message: string; url?: string };
    };
    expect(connectCalls).toHaveLength(1);
    expect(connectCalls[0]).toEqual({
      harness: 'opencode',
      provider: 'anthropic',
      authKind: 'oauth_native',
      apiKey: undefined,
    });
    expect(createJson.login.status).toBe('disconnected');
    expect(createJson.authFlow?.url).toBe('https://auth.example.com/device');

    // GET calls checkProviderLoginStatus and reports expired honestly
    const listRes = await app.request('/api/harnesses/opencode/provider-logins');
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as { logins: Array<{ id: string; status: string }> };
    expect(statusCalls).toHaveLength(1);
    expect(listJson.logins[0]?.status).toBe('expired');

    // PATCH reconnect calls connectProviderLogin and updates status
    nextConnectStatus = 'connected';
    const reconnectRes = await app.request(`/api/harnesses/opencode/provider-logins/${createJson.login.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ reconnect: true }),
    });
    expect(reconnectRes.status).toBe(200);
    const reconnectJson = (await reconnectRes.json()) as {
      login: { status: string };
      authFlow?: { started: boolean; url?: string };
    };
    expect(connectCalls).toHaveLength(2);
    expect(reconnectJson.login.status).toBe('connected');
    expect(reconnectJson.authFlow?.url).toBe('https://auth.example.com/device');

    // POST api_key passes secret to connectProviderLogin but never leaks it in response
    const rawKey = 'sk-super-secret-wire-check';
    const keyRes = await app.request('/api/harnesses/fx/provider-logins', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        provider: 'openai',
        label: 'FX Key',
        authKind: 'api_key',
        secret: rawKey,
      }),
    });
    expect(keyRes.status).toBe(201);
    const keyText = await keyRes.text();
    expect(keyText).not.toContain(rawKey);
    expect(connectCalls[2]?.apiKey).toBe(rawKey);
  });

  it('persists, validates, updates, clears, and forwards optional baseUrl', async () => {
    const db = createDb(':memory:');
    const app = new Hono();
    const connectCalls: Array<{
      harness: string;
      provider: string;
      authKind: string;
      apiKey?: string;
      baseUrl?: string;
    }> = [];

    const mockHarnessAuth = {
      async checkProviderLoginStatus() {
        return 'connected' as const;
      },
      async connectProviderLogin(
        harness: string,
        opts: { provider: string; authKind: string; apiKey?: string; baseUrl?: string },
      ) {
        connectCalls.push({ harness, ...opts });
        return { status: 'connected' as const, started: true, message: 'ok' };
      },
    };

    registerProviderLoginRoutes(app, { db, harnessAuth: mockHarnessAuth as never });

    // Invalid baseUrl rejected
    const badRes = await app.request('/api/harnesses/pi/provider-logins', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        provider: 'local-llm',
        label: 'Local LLM',
        authKind: 'api_key',
        secret: 'sk-test-123',
        baseUrl: 'ftp://bad.example.com/v1',
      }),
    });
    expect(badRes.status).toBe(400);

    // Valid baseUrl normalized (trailing slashes stripped) and forwarded to harnessAuth
    const createRes = await app.request('/api/harnesses/pi/provider-logins', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        provider: 'local-llm',
        label: 'Local LLM',
        authKind: 'api_key',
        secret: 'sk-test-123',
        baseUrl: 'http://192.168.1.50:1234/v1///',
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { login: { id: string; baseUrl: string | null } };
    expect(created.login.baseUrl).toBe('http://192.168.1.50:1234/v1');
    expect(connectCalls[0]).toEqual({
      harness: 'pi',
      provider: 'local-llm',
      authKind: 'api_key',
      apiKey: 'sk-test-123',
      baseUrl: 'http://192.168.1.50:1234/v1',
    });

    // PATCH updates baseUrl and triggers reconnect with new baseUrl
    const patchRes = await app.request(`/api/harnesses/pi/provider-logins/${created.login.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ baseUrl: 'https://proxy.example.com/v1/' }),
    });
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as { login: { baseUrl: string | null } };
    expect(patched.login.baseUrl).toBe('https://proxy.example.com/v1');
    expect(connectCalls[1]).toEqual({
      harness: 'pi',
      provider: 'local-llm',
      authKind: 'api_key',
      apiKey: 'sk-test-123',
      baseUrl: 'https://proxy.example.com/v1',
    });

    // PATCH clears baseUrl with empty string
    const clearRes = await app.request(`/api/harnesses/pi/provider-logins/${created.login.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ baseUrl: '' }),
    });
    expect(clearRes.status).toBe(200);
    const cleared = (await clearRes.json()) as { login: { baseUrl: string | null } };
    expect(cleared.login.baseUrl).toBeNull();
    expect(connectCalls[2]).toEqual({
      harness: 'pi',
      provider: 'local-llm',
      authKind: 'api_key',
      apiKey: 'sk-test-123',
      baseUrl: undefined,
    });
  });
});
