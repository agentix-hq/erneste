import { describe, expect, test } from 'bun:test';
import { PluginHost } from '../src/plugins';
import { ernesteMetaPlugin } from '../src/starter-plugins/erneste-meta';

describe('ernesteMetaPlugin', () => {
  test('enforces per-Agent-Profile metaCapabilities', async () => {
    const plugin = ernesteMetaPlugin({
      getAllowedCapabilities: () => ['profiles.read', 'connectors.read'],
      listProfiles: async () => [{ id: 'omni', name: 'Omni' }],
      upsertProfile: async (p) => p,
      listTools: async () => [],
      listConnectors: async () => [{ id: 'mbp', online: true }],
    });
    const host = new PluginHost();
    host.register(plugin);

    expect(await host.execute('erneste-meta.list_profiles', {})).toEqual([
      { id: 'omni', name: 'Omni' },
    ]);
    await expect(
      host.execute('erneste-meta.upsert_profile', { name: 'New' }),
    ).rejects.toThrow('profiles.write');
  });
});
