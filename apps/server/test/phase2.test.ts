import { describe, expect, test } from 'bun:test';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/app';
import { createDb } from '../src/db';
import { generatePkce } from '../../../packages/mcp-gateway/src/mcp-oauth';

describe('Phase 2 server routes', () => {
  test('Open WebUI import, plugin registry sync, fork/export/attachments, and Inbound OAuth 2.1', async () => {
    const db = createDb(':memory:');
    const app = createApp(db, { requireAuth: false });

    // 1. Open WebUI Importer (merges homie + homie-local, grants Omni metaCapabilities)
    const impRes = await app.request('/api/agents/import/openwebui', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        models: [
          { id: 'omni', name: 'Omni', base_model_id: 'gpt-6-luna', meta: { description: 'Manager' } },
          { id: 'homie', name: 'Homie', base_model_id: 'gpt-6-luna', meta: { toolIds: ['server:mcp:homeassistant'] } },
          { id: 'homie-local', name: 'Homie Local', base_model_id: 'gemma-4' },
        ],
      }),
    });
    expect(impRes.status).toBe(201);
    const impJson = (await impRes.json()) as any;
    expect(impJson.imported.map((a: any) => a.id)).toEqual(['agent-omni', 'agent-homie']);
    expect(impJson.skipped).toEqual(['homie-local']);
    expect(impJson.imported[0].metaCapabilities).toContain('profiles.write');

    // 2. Plugin Registry CRUD + sync
    const dir = await mkdtemp(join(tmpdir(), 'erneste-reg-srv-'));
    const catalogPath = join(dir, 'catalog.json');
    await writeFile(
      catalogPath,
      JSON.stringify({ version: 1, plugins: [{ id: 'imap', name: 'IMAP', tools: [] }] }),
    );
    const regRes = await app.request('/api/tools/registries', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Homelab', source: catalogPath }),
    });
    expect(regRes.status).toBe(201);
    const { registry } = (await regRes.json()) as any;
    const syncRes = await app.request(`/api/tools/registries/${registry.id}/sync`, { method: 'POST' });
    expect(syncRes.status).toBe(200);
    const syncJson = (await syncRes.json()) as any;
    expect(syncJson.registry.pluginCount).toBe(1);

    // 3. Session fork, Markdown export, and attachment upload
    const forkRes = await app.request('/api/sessions/session-firecrawl-exa/fork', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(forkRes.status).toBe(201);
    const forkJson = (await forkRes.json()) as any;
    expect(forkJson.session.title).toContain('(Fork)');
    expect(forkJson.messages.length).toBeGreaterThan(0);

    const exportRes = await app.request('/api/sessions/session-firecrawl-exa/export.md');
    expect(exportRes.status).toBe(200);
    expect(await exportRes.text()).toContain('# Compare Firecrawl vs Exa MCP');

    const attRes = await app.request('/api/sessions/session-firecrawl-exa/attachments', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'notes.txt',
        mimeType: 'text/plain',
        contentBase64: Buffer.from('hello erneste').toString('base64'),
      }),
    });
    expect(attRes.status).toBe(201);
    const attJson = (await attRes.json()) as any;
    expect(attJson.attachment.size).toBe(13);

    // 4. Inbound OAuth 2.1 Server (discovery -> DCR -> PKCE authorize -> token)
    const prmRes = await app.request('/.well-known/oauth-protected-resource');
    expect(prmRes.status).toBe(200);
    const asRes = await app.request('/.well-known/oauth-authorization-server');
    expect(asRes.status).toBe(200);
    const dcrRes = await app.request('/oauth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        client_name: 'Claude Desktop',
        redirect_uris: ['https://client.local/cb'],
      }),
    });
    expect(dcrRes.status).toBe(201);
    const { client_id } = (await dcrRes.json()) as any;
    const pkce = generatePkce();
    const authRes = await app.request(
      `/oauth/authorize?client_id=${encodeURIComponent(client_id)}&redirect_uri=${encodeURIComponent('https://client.local/cb')}&code_challenge=${encodeURIComponent(pkce.challenge)}&state=xyz&agent_profile_id=agent-research`,
    );
    expect(authRes.status).toBe(302);
    const loc = new URL(authRes.headers.get('location')!);
    const code = loc.searchParams.get('code')!;
    expect(loc.searchParams.get('state')).toBe('xyz');

    const tokRes = await app.request('/oauth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        client_id,
        redirect_uri: 'https://client.local/cb',
        code_verifier: pkce.verifier,
      }).toString(),
    });
    expect(tokRes.status).toBe(200);
    const tokJson = (await tokRes.json()) as any;
    expect(tokJson.access_token).toMatch(/^ern_oauth_/);
    expect(tokJson.refresh_token).toMatch(/^ern_ref_/);
  });
});
