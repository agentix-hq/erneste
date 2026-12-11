import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, test } from 'bun:test';
import { computeSha256Hex, HOST_PROCESS_WARNING } from '@erneste/mcp-gateway';
import { createApp } from '../src/app';
import { createDb } from '../src/db';
import * as schema from '../src/db/schema';
import { createRuntime } from '../src/runtime';

const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

function makePluginSource(label: string, version: string): string {
  return `export default {
  id: 'demo-plugin',
  version: '${version}',
  description: '${label}',
  tools: [
    {
      name: 'ping',
      description: 'Ping ${label}',
      inputSchema: { type: 'object', properties: {} },
      async execute() {
        return { source: '${label}', version: '${version}' };
      },
    },
  ],
};
`;
}

describe('plugin trust & registry disambiguation API', () => {
  test('disambiguates duplicate plugin IDs across two registries, verifies Ed25519 signatures, enforces exact-tuple unsigned approvals, rejects tampered artifacts, and fails closed on boot', async () => {
    const root = await makeTempDir('erneste-plugin-trust-');
    const dbPath = join(root, 'test.sqlite');
    const regADir = join(root, 'reg-a');
    const regBDir = join(root, 'reg-b');
    await mkdir(join(regADir, 'demo-plugin'), { recursive: true });
    await mkdir(join(regBDir, 'demo-plugin'), { recursive: true });

    // Generate Ed25519 keypair for Registry A (signed)
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();

    const signedCode = makePluginSource('registry-a-signed', '1.0.0');
    const signedPath = join(regADir, 'demo-plugin', 'index.js');
    await writeFile(signedPath, signedCode, 'utf8');
    const signedBytes = Buffer.from(signedCode, 'utf8');
    const signedSha256 = computeSha256Hex(signedBytes);
    const validSignature = sign(null, signedBytes, privateKey).toString('base64');

    const unsignedCodeV1 = makePluginSource('registry-b-unsigned', '1.0.0');
    const unsignedPath = join(regBDir, 'demo-plugin', 'index.js');
    await writeFile(unsignedPath, unsignedCodeV1, 'utf8');
    const unsignedSha256V1 = computeSha256Hex(Buffer.from(unsignedCodeV1, 'utf8'));

    const regACatalogPath = join(regADir, 'catalog.json');
    const regBCatalogPath = join(regBDir, 'catalog.json');

    await writeFile(
      regACatalogPath,
      JSON.stringify({
        version: 1,
        plugins: [
          {
            id: 'demo-plugin',
            name: 'Demo Plugin (Signed A)',
            description: 'Signed plugin from Registry A',
            version: '1.0.0',
            entrypoint: './demo-plugin/index.js',
            sha256: signedSha256,
            signature: validSignature,
            publisherKeyId: 'pub-key-1',
            requestedAccess: ['network:https'],
          },
        ],
      }),
      'utf8',
    );

    await writeFile(
      regBCatalogPath,
      JSON.stringify({
        version: 1,
        plugins: [
          {
            id: 'demo-plugin',
            name: 'Demo Plugin (Unsigned B)',
            description: 'Unsigned plugin from Registry B',
            version: '1.0.0',
            entrypoint: './demo-plugin/index.js',
            sha256: unsignedSha256V1,
            requestedAccess: ['filesystem:read'],
          },
        ],
      }),
      'utf8',
    );

    const db = createDb(dbPath);
    const runtime = createRuntime(db);
    const app = createApp(db, { runtime, requireAuth: false });

    // 1. Register and sync both registries
    const regARes = await app.request('/api/plugin-registries', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Registry A', source: regACatalogPath }),
    });
    expect(regARes.status).toBe(201);
    const { registry: regA } = (await regARes.json()) as { registry: { id: string; source: string } };

    const regBRes = await app.request('/api/plugin-registries', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Registry B', source: regBCatalogPath }),
    });
    expect(regBRes.status).toBe(201);
    const { registry: regB } = (await regBRes.json()) as { registry: { id: string; source: string } };

    const syncARes = await app.request(`/api/plugin-registries/${regA.id}/sync`, { method: 'POST' });
    expect(syncARes.status).toBe(200);
    const syncBRes = await app.request(`/api/plugin-registries/${regB.id}/sync`, { method: 'POST' });
    expect(syncBRes.status).toBe(200);

    // 2. Verify (registryId, pluginId) disambiguation in /api/plugin-catalog
    const catalogRes = await app.request('/api/plugin-catalog');
    expect(catalogRes.status).toBe(200);
    const { groups } = (await catalogRes.json()) as {
      groups: Array<{
        registryId: string;
        registryName: string;
        plugins: Array<{ registryId: string; pluginId: string; name: string; signed: boolean }>;
      }>;
    };
    const groupA = groups.find((g) => g.registryId === regA.id);
    const groupB = groups.find((g) => g.registryId === regB.id);
    expect(groupA?.plugins.find((p) => p.pluginId === 'demo-plugin')?.name).toBe('Demo Plugin (Signed A)');
    expect(groupA?.plugins.find((p) => p.pluginId === 'demo-plugin')?.signed).toBe(true);
    expect(groupB?.plugins.find((p) => p.pluginId === 'demo-plugin')?.name).toBe('Demo Plugin (Unsigned B)');
    expect(groupB?.plugins.find((p) => p.pluginId === 'demo-plugin')?.signed).toBe(false);

    // 3. Preview Registry A BEFORE trusting key -> blocked_invalid_signature, and install returns 403 even with approveUnsigned: true
    const untrustedPreviewRes = await app.request('/api/plugins/install/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ registryId: regA.id, pluginId: 'demo-plugin' }),
    });
    expect(untrustedPreviewRes.status).toBe(200);
    const untrustedPreview = (await untrustedPreviewRes.json()) as { status: string; warning: string };
    expect(untrustedPreview.status).toBe('blocked_invalid_signature');
    expect(untrustedPreview.warning).toBe(HOST_PROCESS_WARNING);

    const untrustedInstallRes = await app.request('/api/plugins/install', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ registryId: regA.id, pluginId: 'demo-plugin', approveUnsigned: true }),
    });
    expect(untrustedInstallRes.status).toBe(403);

    // 4. Add trusted Ed25519 publisher key, preview -> verified, install without approveUnsigned
    const keyRes = await app.request('/api/plugin-trust/keys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        publisherName: 'Trusted Publisher A',
        keyId: 'pub-key-1',
        algorithm: 'ed25519',
        publicKeyPem,
      }),
    });
    expect(keyRes.status).toBe(201);

    const verifiedPreviewRes = await app.request('/api/plugins/install/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ registryId: regA.id, pluginId: 'demo-plugin' }),
    });
    expect(verifiedPreviewRes.status).toBe(200);
    const verifiedPreview = (await verifiedPreviewRes.json()) as {
      status: string;
      matchedKeyId: string;
      matchedPublisherName: string;
      computedSha256: string;
    };
    expect(verifiedPreview.status).toBe('verified');
    expect(verifiedPreview.matchedKeyId).toBe('pub-key-1');
    expect(verifiedPreview.matchedPublisherName).toBe('Trusted Publisher A');
    expect(verifiedPreview.computedSha256).toBe(signedSha256);

    const verifiedInstallRes = await app.request('/api/plugins/install', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ registryId: regA.id, pluginId: 'demo-plugin' }),
    });
    expect(verifiedInstallRes.status).toBe(201);
    const verifiedInstall = (await verifiedInstallRes.json()) as {
      plugin: { trustState: string; sha256: string; registryId: string; publisherKeyId: string };
    };
    expect(verifiedInstall.plugin.trustState).toBe('verified');
    expect(verifiedInstall.plugin.sha256).toBe(signedSha256);
    expect(verifiedInstall.plugin.registryId).toBe(regA.id);
    expect(verifiedInstall.plugin.publisherKeyId).toBe('pub-key-1');

    // 5. Unsigned plugin in Registry B: preview -> unsigned_requires_approval, install blocked without approveUnsigned, succeeds with approveUnsigned: true
    const unsignedPreviewRes = await app.request('/api/plugins/install/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ registryId: regB.id, pluginId: 'demo-plugin' }),
    });
    expect(unsignedPreviewRes.status).toBe(200);
    const unsignedPreview = (await unsignedPreviewRes.json()) as {
      status: string;
      alreadyApproved: boolean;
      computedSha256: string;
    };
    expect(unsignedPreview.status).toBe('unsigned_requires_approval');
    expect(unsignedPreview.alreadyApproved).toBe(false);
    expect(unsignedPreview.computedSha256).toBe(unsignedSha256V1);

    const blockedUnsignedRes = await app.request('/api/plugins/install', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ registryId: regB.id, pluginId: 'demo-plugin' }),
    });
    expect(blockedUnsignedRes.status).toBe(403);

    const approvedUnsignedRes = await app.request('/api/plugins/install', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        registryId: regB.id,
        pluginId: 'demo-plugin',
        approveUnsigned: true,
        expectedSha256: unsignedSha256V1,
      }),
    });
    expect(approvedUnsignedRes.status).toBe(201);

    const approvalsRes = await app.request('/api/plugin-trust/approvals');
    expect(approvalsRes.status).toBe(200);
    const { approvals } = (await approvalsRes.json()) as {
      approvals: Array<{ registrySource: string; pluginId: string; version: string; sha256: string }>;
    };
    expect(approvals).toHaveLength(1);
    expect(approvals[0]).toMatchObject({
      registrySource: regB.source,
      pluginId: 'demo-plugin',
      version: '1.0.0',
      sha256: unsignedSha256V1,
    });

    // 6. Updating Registry B's unsigned plugin from 1.0.0 to 1.0.1 requires fresh approval
    const unsignedCodeV2 = makePluginSource('registry-b-unsigned', '1.0.1');
    await writeFile(unsignedPath, unsignedCodeV2, 'utf8');
    const unsignedSha256V2 = computeSha256Hex(Buffer.from(unsignedCodeV2, 'utf8'));
    await writeFile(
      regBCatalogPath,
      JSON.stringify({
        version: 1,
        plugins: [
          {
            id: 'demo-plugin',
            name: 'Demo Plugin (Unsigned B)',
            description: 'Unsigned plugin from Registry B v1.0.1',
            version: '1.0.1',
            entrypoint: './demo-plugin/index.js',
            sha256: unsignedSha256V2,
          },
        ],
      }),
      'utf8',
    );
    await app.request(`/api/plugin-registries/${regB.id}/sync`, { method: 'POST' });

    const v2PreviewRes = await app.request('/api/plugins/install/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ registryId: regB.id, pluginId: 'demo-plugin' }),
    });
    const v2Preview = (await v2PreviewRes.json()) as { status: string; alreadyApproved: boolean; version: string };
    expect(v2Preview.version).toBe('1.0.1');
    expect(v2Preview.status).toBe('unsigned_requires_approval');
    expect(v2Preview.alreadyApproved).toBe(false);

    const v2BlockedRes = await app.request('/api/plugins/install', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ registryId: regB.id, pluginId: 'demo-plugin' }),
    });
    expect(v2BlockedRes.status).toBe(403);

    // 7. Hash mismatch returns 403 even if approveUnsigned: true is passed
    await writeFile(unsignedPath, `${unsignedCodeV2}\n// tampered on disk\n`, 'utf8');
    const tamperedInstallRes = await app.request('/api/plugins/install', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ registryId: regB.id, pluginId: 'demo-plugin', approveUnsigned: true }),
    });
    expect(tamperedInstallRes.status).toBe(403);
    const tamperedBody = (await tamperedInstallRes.json()) as { status: string };
    expect(tamperedBody.status).toBe('blocked_hash_mismatch');

    // 8. Modifying an installed plugin's file bytes on disk causes runtime.syncPlugins() to fail closed and block activation
    // Currently DB has demo-plugin installed from Registry B v1.0.0 with sha256 = unsignedSha256V1,
    // and unsignedPath on disk has tampered bytes != unsignedSha256V1.
    await runtime.syncPlugins();
    const pluginRow = db
      .select()
      .from(schema.plugins)
      .where(eq(schema.plugins.name, 'demo-plugin'))
      .get();
    expect(pluginRow?.enabled).toBe(false);
    expect(pluginRow?.trustState).toBe('blocked_hash_mismatch');
  });
});
