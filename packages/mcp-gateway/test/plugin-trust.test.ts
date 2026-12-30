import { describe, expect, test } from 'bun:test';
import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  computeSha256Hex,
  HOST_PROCESS_WARNING,
  verifyPluginArtifact,
  type TrustedPublisherKey,
} from '../src/plugin-trust';
import { PluginHost } from '../src/plugins';

const secretKey = new Uint8Array(32).fill(9);

function makeEd25519KeyPair() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return {
    publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    privateKey,
  };
}

describe('verifyPluginArtifact', () => {
  test('exports host-process trust warning constant', () => {
    expect(HOST_PROCESS_WARNING).toContain("Erneste's host process");
    expect(HOST_PROCESS_WARNING).toContain('not a sandbox');
  });

  test('returns verified for valid Ed25519 signed artifact', () => {
    const { publicKeyPem, privateKey } = makeEd25519KeyPair();
    const bytes = Buffer.from('export default function createPlugin() {}', 'utf8');
    const expectedSha256 = computeSha256Hex(bytes);
    const signature = sign(null, bytes, privateKey).toString('base64');

    const trustedKeys: TrustedPublisherKey[] = [
      {
        id: 'key-1',
        publisherName: 'Subpolar Official',
        keyId: 'subpolar-2026',
        algorithm: 'ed25519',
        publicKeyPem,
        enabled: true,
      },
    ];

    const result = verifyPluginArtifact({
      bytes,
      expectedSha256: `sha256:${expectedSha256.toUpperCase()}`,
      signature,
      publisherKeyId: 'subpolar-2026',
      trustedKeys,
    });

    expect(result.status).toBe('verified');
    expect(result.computedSha256).toBe(expectedSha256);
    expect(result.matchedKeyId).toBe('subpolar-2026');
    expect(result.matchedPublisherName).toBe('Subpolar Official');
  });

  test('returns unsigned_requires_approval for unsigned artifact with matching SHA-256', () => {
    const bytes = Buffer.from('console.log("unsigned plugin");', 'utf8');
    const expectedSha256 = computeSha256Hex(bytes);

    const result = verifyPluginArtifact({
      bytes,
      expectedSha256,
      signature: null,
      trustedKeys: [],
    });

    expect(result.status).toBe('unsigned_requires_approval');
    expect(result.computedSha256).toBe(expectedSha256);
  });

  test('returns blocked_hash_mismatch when artifact bytes are tampered', () => {
    const original = Buffer.from('export default 1;', 'utf8');
    const tampered = Buffer.from('export default 2;', 'utf8');
    const expectedSha256 = computeSha256Hex(original);

    const result = verifyPluginArtifact({
      bytes: tampered,
      expectedSha256,
      trustedKeys: [],
    });

    expect(result.status).toBe('blocked_hash_mismatch');
    expect(result.computedSha256).toBe(computeSha256Hex(tampered));
    expect(result.expectedSha256).toBe(expectedSha256);
  });

  test('returns blocked_invalid_signature and NEVER downgrades to unsigned on tampered signature, wrong key, disabled key, or bad base64', () => {
    const keyA = makeEd25519KeyPair();
    const keyB = makeEd25519KeyPair();
    const bytes = Buffer.from('export default function plugin() {}', 'utf8');
    const expectedSha256 = computeSha256Hex(bytes);
    const validSigA = sign(null, bytes, keyA.privateKey).toString('base64');

    const trustedKeyA: TrustedPublisherKey = {
      id: 'k-a',
      publisherName: 'Publisher A',
      keyId: 'pub-a',
      algorithm: 'ed25519',
      publicKeyPem: keyA.publicKeyPem,
      enabled: true,
    };

    // 1. Tampered signature
    const tamperedSigBuf = Buffer.from(validSigA, 'base64');
    tamperedSigBuf[0] ^= 0xff;
    const tamperedResult = verifyPluginArtifact({
      bytes,
      expectedSha256,
      signature: tamperedSigBuf.toString('base64'),
      publisherKeyId: 'pub-a',
      trustedKeys: [trustedKeyA],
    });
    expect(tamperedResult.status).toBe('blocked_invalid_signature');
    expect(tamperedResult.status).not.toBe('unsigned_requires_approval');

    // 2. Wrong key (signed with keyB, verified against keyA)
    const sigByB = sign(null, bytes, keyB.privateKey).toString('base64');
    const wrongKeyResult = verifyPluginArtifact({
      bytes,
      expectedSha256,
      signature: sigByB,
      publisherKeyId: 'pub-a',
      trustedKeys: [trustedKeyA],
    });
    expect(wrongKeyResult.status).toBe('blocked_invalid_signature');
    expect(wrongKeyResult.status).not.toBe('unsigned_requires_approval');

    // 3. Revoked (disabled) key
    const disabledKeyResult = verifyPluginArtifact({
      bytes,
      expectedSha256,
      signature: validSigA,
      publisherKeyId: 'pub-a',
      trustedKeys: [{ ...trustedKeyA, enabled: false }],
    });
    expect(disabledKeyResult.status).toBe('blocked_invalid_signature');
    expect(disabledKeyResult.status).not.toBe('unsigned_requires_approval');

    // 4. Corrupted base64
    const badBase64Result = verifyPluginArtifact({
      bytes,
      expectedSha256,
      signature: 'not-valid-base64!!!',
      publisherKeyId: 'pub-a',
      trustedKeys: [trustedKeyA],
    });
    expect(badBase64Result.status).toBe('blocked_invalid_signature');
    expect(badBase64Result.status).not.toBe('unsigned_requires_approval');
  });
});

describe('PluginHost multi-registry disambiguation and pre-activation hash guard', () => {
  test('disambiguates duplicate plugin IDs across two registries by (registryId, pluginId)', async () => {
    const dirA = await mkdtemp(join(tmpdir(), 'erneste-reg-a-'));
    const dirB = await mkdtemp(join(tmpdir(), 'erneste-reg-b-'));
    const catA = join(dirA, 'catalog.json');
    const catB = join(dirB, 'catalog.json');

    await writeFile(
      catA,
      JSON.stringify({
        version: 1,
        plugins: [{ id: 'shared-plugin', name: 'Shared from A', version: '1.0.0' }],
      }),
    );
    await writeFile(
      catB,
      JSON.stringify({
        version: 1,
        plugins: [{ id: 'shared-plugin', name: 'Shared from B', version: '2.0.0' }],
      }),
    );

    const host = new PluginHost();
    await host.loadRegistryForId('reg-a', 'Registry A', catA);
    await host.loadRegistryForId('reg-b', 'Registry B', catB);

    const entryA = host.getCatalogEntry('reg-a', 'shared-plugin');
    const entryB = host.getCatalogEntry('reg-b', 'shared-plugin');

    expect(entryA?.manifest.name).toBe('Shared from A');
    expect(entryA?.manifest.version).toBe('1.0.0');
    expect(entryB?.manifest.name).toBe('Shared from B');
    expect(entryB?.manifest.version).toBe('2.0.0');
    expect(host.listCatalogEntries()).toHaveLength(2);

    host.removeRegistry('reg-a');
    expect(host.getCatalogEntry('reg-a', 'shared-plugin')).toBeUndefined();
    expect(host.getCatalogEntry('reg-b', 'shared-plugin')?.manifest.version).toBe('2.0.0');
    expect(host.listCatalogEntries()).toHaveLength(1);
  });

  test('fails closed during configure() when on-disk plugin file bytes are modified after install', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'erneste-tamper-'));
    const pluginPath = join(dir, 'tampered.mjs');
    const originalSource = `export default function createPlugin() {
      return {
        manifest: { id: 'tampered-plug', tools: [{ name: 'ok', inputSchema: { type: 'object' } }] },
        async execute() { return { ok: true }; },
      };
    }\n`;
    await writeFile(pluginPath, originalSource);
    const expectedSha256 = computeSha256Hex(Buffer.from(originalSource, 'utf8'));

    const catalogPath = join(dir, 'catalog.json');
    await writeFile(
      catalogPath,
      JSON.stringify({
        version: 1,
        plugins: [
          {
            id: 'tampered-plug',
            name: 'Tampered Plugin',
            entrypoint: './tampered.mjs',
            sha256: expectedSha256,
          },
        ],
      }),
    );

    const host = new PluginHost();
    await host.loadRegistry(catalogPath);

    // Tamper with the file on disk before activation
    await writeFile(pluginPath, `${originalSource}// tampered\n`);

    await expect(
      host.configure('tampered-plug', {}, secretKey, catalogPath, fetch, expectedSha256),
    ).rejects.toThrow(/Plugin integrity check failed/);
  });

  test('starter-plugins/catalog.json includes imap, caldav, and opencode-browse and configures them', async () => {
    const host = new PluginHost();
    const catalogUrl = new URL('../src/starter-plugins/catalog.json', import.meta.url);
    const manifests = await host.loadRegistry(catalogUrl);
    const ids = manifests.map((m) => m.id);

    expect(ids).toContain('obsidian');
    expect(ids).toContain('home-assistant');
    expect(ids).toContain('imap');
    expect(ids).toContain('caldav');
    expect(ids).toContain('opencode-browse');

    for (const manifest of manifests) {
      expect(manifest.sha256).toBeTruthy();
      expect(Array.isArray(manifest.requestedAccess)).toBe(true);
      expect(Array.isArray(manifest.configFields)).toBe(true);
      expect(Array.isArray(manifest.secretFields)).toBe(true);
      const { bytes } = await host.resolveArtifactBytes({ manifest });
      expect(computeSha256Hex(bytes)).toBe(manifest.sha256!);
    }

    await host.configure(
      'imap',
      { host: 'imap.example.com', username: 'alice', password: 'secret' },
      secretKey,
    );
    const imapRes = await host.execute('imap.list_mailboxes', {});
    expect(imapRes).toMatchObject({ mailboxes: ['INBOX'] });

    await host.configure(
      'caldav',
      { url: 'https://cal.example.com/dav', username: 'alice', password: 'secret' },
      secretKey,
    );
    const calRes = await host.execute('caldav.list_calendars', {});
    expect(calRes).toMatchObject({ calendars: [] });

    await host.configure('opencode-browse', {}, secretKey);
    const browseRes = await host.execute('opencode-browse.open_url', {
      url: 'https://example.com',
    });
    expect(browseRes).toMatchObject({ status: 'opened', url: 'https://example.com/' });
  });
});
