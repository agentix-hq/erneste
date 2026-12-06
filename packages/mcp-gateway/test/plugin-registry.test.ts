import { describe, expect, test } from 'bun:test';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PluginHost } from '../src/plugins';

const key = new Uint8Array(32).fill(7);

describe('PluginHost subpolar-tools registry support', () => {
  test('loads a subpolar-tools catalog.json, applies defaults, encrypts secrets, and runs entrypoint plugin', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'erneste-registry-'));
    await writeFile(
      join(dir, 'echo-plugin.mjs'),
      `export default function createPlugin(config, secrets) {
        return {
          manifest: {
            id: 'echo-reg',
            name: 'Echo Registry Plugin',
            tools: [{ name: 'ping', inputSchema: { type: 'object', properties: {} } }],
          },
          async execute(name) {
            return { tool: name, host: config.host, port: config.port, hasSecret: Boolean(secrets.apiKey) };
          },
        };
      }\n`,
    );
    const catalogPath = join(dir, 'catalog.json');
    await writeFile(
      catalogPath,
      JSON.stringify({
        version: 1,
        plugins: [
          {
            id: 'echo-reg',
            name: 'Echo Registry Plugin',
            entrypoint: './echo-plugin.mjs',
            configFields: [
              { name: 'host', required: true },
              { name: 'port', required: false, default: '993' },
            ],
            secretFields: [{ name: 'apiKey', required: true }],
            tools: [
              { name: 'ping', inputSchema: { type: 'object', properties: {} } },
            ],
          },
        ],
      }),
    );

    const host = new PluginHost();
    const manifests = await host.loadRegistry(catalogPath);
    expect(manifests).toHaveLength(1);
    expect(host.listRegistry().map((m) => m.id)).toEqual(['echo-reg']);

    await host.configure(
      'echo-reg',
      { host: 'imap.home.lab', apiKey: 'super-secret' },
      key,
    );
    const saved = host.configurations.get('echo-reg')!;
    expect(saved.config).toEqual({ host: 'imap.home.lab', port: '993' });
    expect(saved.secrets.apiKey).toBeDefined();
    expect(saved.secrets.apiKey).not.toBe('super-secret');

    const result = await host.execute('echo-reg.ping', {});
    expect(result).toEqual({
      tool: 'ping',
      host: 'imap.home.lab',
      port: '993',
      hasSecret: true,
    });
  });

  test('loads a remote HTTP subpolar-tools registry catalog', async () => {
    const host = new PluginHost();
    const fakeFetch = (async () =>
      new Response(
        JSON.stringify({
          version: 1,
          plugins: [
            {
              id: 'remote-imap',
              name: 'Remote IMAP',
              configFields: [{ name: 'host', required: true }],
              secretFields: [{ name: 'password', required: true }],
              tools: [],
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )) as unknown as typeof fetch;

    const manifests = await host.loadRegistry(
      'https://registry.home.lab/catalog.json',
      fakeFetch,
    );
    expect(manifests.map((m) => m.id)).toEqual(['remote-imap']);
  });
});
