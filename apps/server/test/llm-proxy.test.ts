import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { encryptSecret } from '@erneste/mcp-gateway';
import { createDb } from '../src/db';
import * as schema from '../src/db/schema';
import {
  createLlmProxyRoutes,
  generateProxyToken,
  resolveSandboxProxyAuthDir,
  syncSandboxProxyConfigFiles,
} from '../src/llm-proxy';

const SECRET_KEY = new Uint8Array(32).fill(7);
const tempDirs: string[] = [];

function makeTmpDir() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'erneste-llm-proxy-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

describe('LLM Proxy & Sandbox Provider Proxy Profiles', () => {
  function seedProvider(
    db: ReturnType<typeof createDb>,
    opts: {
      id: string;
      name: string;
      baseUrl: string;
      apiKey: string;
      models: string[];
      enabled?: boolean;
    },
  ) {
    db.insert(schema.directApiProviders)
      .values({
        id: opts.id,
        kind: 'openai',
        name: opts.name,
        baseUrl: opts.baseUrl,
        apiKeyEnc: encryptSecret(opts.apiKey, SECRET_KEY),
        allowInsecureTls: false,
        modelsJson: JSON.stringify(opts.models),
        enabled: opts.enabled ?? true,
        createdAt: new Date().toISOString(),
      })
      .run();
  }

  test('enforces token auth, allowlist filtering, prefix stripping, key injection, and SSE passthrough', async () => {
    const db = createDb(':memory:');
    seedProvider(db, {
      id: 'prov-air',
      name: 'AIR Local',
      baseUrl: 'http://air.local:1235',
      apiKey: 'sk-REAL-UPSTREAM-SECRET',
      models: ['qwen3-8b', 'gemma-4b'],
    });
    seedProvider(db, {
      id: 'prov-secret',
      name: 'Secret Provider',
      baseUrl: 'http://secret.local:8080/v1',
      apiKey: 'sk-NEVER-EXPOSE',
      models: ['private-model'],
    });

    const tok = generateProxyToken();
    const now = new Date().toISOString();
    db.insert(schema.sandboxProxyProfiles)
      .values({
        connectionId: 'pi',
        enabled: true,
        tokenHash: tok.hash,
        tokenPrefix: tok.prefix,
        allowedProvidersJson: JSON.stringify({ 'prov-air': ['qwen3-8b'] }),
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const seenCalls: Array<{ url: string; auth: string | null; body: Record<string, unknown> }> = [];
    const proxy = createLlmProxyRoutes({
      db,
      getSecretKey: () => SECRET_KEY,
      fetcher: async (input, init) => {
        const url = String(input);
        const headers = new Headers(init?.headers);
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        seenCalls.push({ url, auth: headers.get('Authorization'), body });
        if (body.stream === true) {
          const stream = new ReadableStream({
            start(controller) {
              controller.enqueue(new TextEncoder().encode('data: {"ok":true}\n\ndata: [DONE]\n\n'));
              controller.close();
            },
          });
          return new Response(stream, { headers: { 'content-type': 'text/event-stream' } });
        }
        return new Response(JSON.stringify({ id: 'resp-1', model: body.model }), {
          headers: { 'content-type': 'application/json' },
        });
      },
    });

    // Missing / invalid token -> 401
    expect((await proxy.request('/v1/models')).status).toBe(401);
    expect(
      (await proxy.request('/v1/models', { headers: { Authorization: 'Bearer wrong' } })).status,
    ).toBe(401);

    // Allowed models list
    const modelsRes = await proxy.request('/v1/models', {
      headers: { Authorization: `Bearer ${tok.token}` },
    });
    expect(modelsRes.status).toBe(200);
    expect(await modelsRes.json()).toEqual({
      object: 'list',
      data: [{ id: 'air-local/qwen3-8b', object: 'model', owned_by: 'air-local' }],
    });

    // Disallowed model on allowed provider -> 403
    const blockedModel = await proxy.request('/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tok.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'air-local/gemma-4b', messages: [] }),
    });
    expect(blockedModel.status).toBe(403);

    // Disallowed provider -> 403
    const blockedProv = await proxy.request('/v1/responses', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tok.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'secret-provider/private-model', input: 'hi' }),
    });
    expect(blockedProv.status).toBe(403);

    // Chat completions streaming forwards stripped model & real upstream key
    const chatRes = await proxy.request('/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tok.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'air-local/qwen3-8b', stream: true, messages: [] }),
    });
    expect(chatRes.status).toBe(200);
    const chatText = await chatRes.text();
    expect(chatText).toContain('data: {"ok":true}');
    expect(chatText).not.toContain('sk-REAL-UPSTREAM-SECRET');
    expect(seenCalls[0]).toEqual({
      url: 'http://air.local:1235/v1/chat/completions',
      auth: 'Bearer sk-REAL-UPSTREAM-SECRET',
      body: { model: 'qwen3-8b', stream: true, messages: [] },
    });

    // Responses API works too
    const respRes = await proxy.request('/v1/responses', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tok.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'air-local/qwen3-8b', input: 'hello' }),
    });
    expect(respRes.status).toBe(200);
    expect(seenCalls[1]).toEqual({
      url: 'http://air.local:1235/v1/responses',
      auth: 'Bearer sk-REAL-UPSTREAM-SECRET',
      body: { model: 'qwen3-8b', input: 'hello' },
    });
  });

  test('syncSandboxProxyConfigFiles writes credential-less config for Pi, OpenCode, and fx', () => {
    const authRootDir = makeTmpDir();
    const scopedToken = 'ern_llm_scoped_only_token';

    // Pre-seed OpenCode config with an existing native provider
    mkdirSync(path.join(authRootDir, 'opencode', '.config', 'opencode'), { recursive: true });
    writeFileSync(
      path.join(authRootDir, 'opencode', '.config', 'opencode', 'opencode.json'),
      JSON.stringify({ provider: { existing: { name: 'Existing' } } }),
    );

    syncSandboxProxyConfigFiles({
      authRootDir,
      proxyBaseUrl: 'http://erneste:3001/api/llm-proxy/v1',
      connectionId: 'pi',
      kind: 'pi',
      enabled: true,
      token: scopedToken,
      models: ['air/qwen3-8b'],
    });
    const piCfg = JSON.parse(readFileSync(path.join(authRootDir, 'pi', '.pi', 'erneste-proxy.json'), 'utf8'));
    expect(piCfg).toEqual({
      enabled: true,
      baseUrl: 'http://erneste:3001/api/llm-proxy/v1',
      token: scopedToken,
      models: ['air/qwen3-8b'],
    });

    syncSandboxProxyConfigFiles({
      authRootDir,
      proxyBaseUrl: 'http://erneste:3001/api/llm-proxy/v1',
      connectionId: 'opencode',
      kind: 'opencode',
      enabled: true,
      token: scopedToken,
      models: ['air/qwen3-8b'],
    });
    const ocCfg = JSON.parse(
      readFileSync(path.join(authRootDir, 'opencode', '.config', 'opencode', 'opencode.json'), 'utf8'),
    );
    expect(ocCfg.provider.existing).toEqual({ name: 'Existing' });
    expect(ocCfg.provider['erneste-proxy'].options).toEqual({
      baseURL: 'http://erneste:3001/api/llm-proxy/v1',
      apiKey: scopedToken,
    });

    syncSandboxProxyConfigFiles({
      authRootDir,
      proxyBaseUrl: 'http://erneste:3001/api/llm-proxy/v1',
      connectionId: 'fx',
      kind: 'fx',
      enabled: true,
      token: scopedToken,
      models: ['air/qwen3-8b'],
    });
    const fxEnv = readFileSync(path.join(authRootDir, 'fx', '.config', 'fx', 'erneste-proxy.env'), 'utf8');
    expect(fxEnv).toContain('OPENAI_BASE_URL=http://erneste:3001/api/llm-proxy/v1');
    expect(fxEnv).toContain(`OPENAI_API_KEY=${scopedToken}`);

    // Revoking/disabling removes proxy config cleanly
    syncSandboxProxyConfigFiles({
      authRootDir,
      proxyBaseUrl: 'http://erneste:3001/api/llm-proxy/v1',
      connectionId: 'pi',
      kind: 'pi',
      enabled: false,
      token: null,
    });
    expect(existsSync(path.join(authRootDir, 'pi', '.pi', 'erneste-proxy.json'))).toBe(false);
  });

  test('syncSandboxProxyConfigFiles preserves existing token when updating models without a new token', () => {
    const authRootDir = makeTmpDir();
    const scopedToken = 'ern_llm_existing_token';

    syncSandboxProxyConfigFiles({
      authRootDir,
      proxyBaseUrl: 'http://erneste:3001/api/llm-proxy/v1',
      connectionId: 'pi',
      kind: 'pi',
      enabled: true,
      token: scopedToken,
      models: ['air/model-a'],
    });
    syncSandboxProxyConfigFiles({
      authRootDir,
      proxyBaseUrl: 'http://erneste:3001/api/llm-proxy/v1',
      connectionId: 'pi',
      kind: 'pi',
      enabled: true,
      models: ['air/model-a', 'air/model-b'],
    });
    const piCfg = JSON.parse(readFileSync(path.join(authRootDir, 'pi', '.pi', 'erneste-proxy.json'), 'utf8'));
    expect(piCfg).toEqual({
      enabled: true,
      baseUrl: 'http://erneste:3001/api/llm-proxy/v1',
      token: scopedToken,
      models: ['air/model-a', 'air/model-b'],
    });

    syncSandboxProxyConfigFiles({
      authRootDir,
      proxyBaseUrl: 'http://erneste:3001/api/llm-proxy/v1',
      connectionId: 'opencode',
      kind: 'opencode',
      enabled: true,
      token: scopedToken,
      models: ['air/model-a'],
    });
    syncSandboxProxyConfigFiles({
      authRootDir,
      proxyBaseUrl: 'http://erneste:3001/api/llm-proxy/v1',
      connectionId: 'opencode',
      kind: 'opencode',
      enabled: true,
      models: ['air/model-a', 'air/model-b'],
    });
    const ocCfg = JSON.parse(
      readFileSync(path.join(authRootDir, 'opencode', '.config', 'opencode', 'opencode.json'), 'utf8'),
    );
    expect(ocCfg.provider['erneste-proxy'].options.apiKey).toBe(scopedToken);
    expect(Object.keys(ocCfg.provider['erneste-proxy'].models)).toEqual(['air/model-a', 'air/model-b']);

    syncSandboxProxyConfigFiles({
      authRootDir,
      proxyBaseUrl: 'http://erneste:3001/api/llm-proxy/v1',
      connectionId: 'fx',
      kind: 'fx',
      enabled: true,
      token: scopedToken,
      models: ['air/model-a'],
    });
    syncSandboxProxyConfigFiles({
      authRootDir,
      proxyBaseUrl: 'http://erneste:3001/api/llm-proxy/v1',
      connectionId: 'fx',
      kind: 'fx',
      enabled: true,
      models: ['air/model-a', 'air/model-b'],
    });
    const fxCfg = JSON.parse(readFileSync(path.join(authRootDir, 'fx', '.config', 'fx', 'erneste-proxy.json'), 'utf8'));
    expect(fxCfg.token).toBe(scopedToken);
    expect(fxCfg.models).toEqual(['air/model-a', 'air/model-b']);
  });

  test('resolveSandboxProxyAuthDir maps host path to container mount root when in Docker', () => {
    const dataRoot = makeTmpDir();
    const localSandboxAuth = path.join(dataRoot, 'sandbox-auth');
    mkdirSync(localSandboxAuth, { recursive: true });

    // Explicit localAuthDir wins
    expect(
      resolveSandboxProxyAuthDir({
        configuredAuthDir: '/host/path/sandbox-auth',
        localAuthDir: '/override/sandbox-auth',
        dbPath: path.join(dataRoot, 'erneste.sqlite'),
        inContainer: true,
      }),
    ).toBe('/override/sandbox-auth');

    // Container mode resolves <dirname(dbPath)>/<basename(configuredAuthDir)>
    expect(
      resolveSandboxProxyAuthDir({
        configuredAuthDir: '/media/host/erneste/sandbox-auth',
        dbPath: path.join(dataRoot, 'erneste.sqlite'),
        inContainer: true,
      }),
    ).toBe(localSandboxAuth);

    // Non-container mode uses configuredAuthDir directly
    expect(
      resolveSandboxProxyAuthDir({
        configuredAuthDir: '/media/host/erneste/sandbox-auth',
        dbPath: path.join(dataRoot, 'erneste.sqlite'),
        inContainer: false,
      }),
    ).toBe('/media/host/erneste/sandbox-auth');
  });
});
