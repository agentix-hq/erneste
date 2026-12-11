import { describe, expect, test } from 'bun:test';
import {
  canInstallPreview,
  resolveSelectedCatalogItem,
  selectCatalogPlugin,
  UNSIGNED_HOST_PROCESS_WARNING,
} from '../src/lib/plugin-install';
import type { PluginCatalogGroup, PluginInstallPreview } from '../src/lib/api';

describe('PluginInstallDialog state and trust gating', () => {
  const groups: PluginCatalogGroup[] = [
    {
      registryId: 'reg-official',
      registryName: 'Official Registry',
      registrySource: 'https://official.example/catalog.json',
      plugins: [
        {
          registryId: 'reg-official',
          registryName: 'Official Registry',
          registrySource: 'https://official.example/catalog.json',
          pluginId: 'obsidian',
          name: 'Obsidian (Official)',
          version: '1.2.0',
          signed: true,
        },
      ],
    },
    {
      registryId: 'reg-community',
      registryName: 'Community Registry',
      registrySource: 'https://community.example/catalog.json',
      plugins: [
        {
          registryId: 'reg-community',
          registryName: 'Community Registry',
          registrySource: 'https://community.example/catalog.json',
          pluginId: 'obsidian',
          name: 'Obsidian (Community Fork)',
          version: '2.0.0-rc1',
          signed: false,
        },
      ],
    },
  ];

  test('Browse -> Configure preselection preserves exact (registryId, pluginId) when two registries expose the same pluginId', () => {
    const communityItem = groups[1].plugins[0];
    const selection = selectCatalogPlugin(communityItem);

    expect(selection).toEqual({
      tab: 'configure',
      registryId: 'reg-community',
      pluginId: 'obsidian',
    });

    const resolved = resolveSelectedCatalogItem(
      groups,
      selection.registryId,
      selection.pluginId,
    );
    expect(resolved?.name).toBe('Obsidian (Community Fork)');
    expect(resolved?.version).toBe('2.0.0-rc1');
    expect(resolved?.registryId).toBe('reg-community');

    const officialResolved = resolveSelectedCatalogItem(groups, 'reg-official', 'obsidian');
    expect(officialResolved?.name).toBe('Obsidian (Official)');
    expect(officialResolved?.version).toBe('1.2.0');
  });

  test('verified preview allows installation without manual unsigned approval', () => {
    const preview: PluginInstallPreview = {
      registryId: 'reg-official',
      registrySource: 'https://official.example/catalog.json',
      pluginId: 'obsidian',
      version: '1.2.0',
      trustState: 'verified',
      sha256: 'abc123',
      publisherName: 'Official Erneste',
      keyId: 'erneste-2026',
    };

    expect(canInstallPreview(preview, false)).toBe(true);
  });

  test('unsigned_requires_approval requires explicit approval unless alreadyApproved', () => {
    const preview: PluginInstallPreview = {
      registryId: 'reg-community',
      registrySource: 'https://community.example/catalog.json',
      pluginId: 'obsidian',
      version: '2.0.0-rc1',
      trustState: 'unsigned_requires_approval',
      sha256: 'def456',
      alreadyApproved: false,
    };

    expect(canInstallPreview(preview, false)).toBe(false);
    expect(canInstallPreview(preview, true)).toBe(true);
    expect(canInstallPreview({ ...preview, alreadyApproved: true }, false)).toBe(true);
    expect(UNSIGNED_HOST_PROCESS_WARNING).toContain("Erneste's host process");
  });

  test('blocked_hash_mismatch and blocked_invalid_signature always disable installation', () => {
    const hashMismatch: PluginInstallPreview = {
      registryId: 'reg-official',
      registrySource: 'https://official.example/catalog.json',
      pluginId: 'obsidian',
      version: '1.2.0',
      trustState: 'blocked_hash_mismatch',
      sha256: 'computed-hash',
      expectedSha256: 'expected-hash',
      reason: 'Artifact SHA-256 does not match catalog',
    };
    const invalidSignature: PluginInstallPreview = {
      ...hashMismatch,
      trustState: 'blocked_invalid_signature',
      reason: 'Ed25519 signature verification failed',
    };

    expect(canInstallPreview(null, true)).toBe(false);
    expect(canInstallPreview(hashMismatch, false)).toBe(false);
    expect(canInstallPreview(hashMismatch, true)).toBe(false);
    expect(canInstallPreview(invalidSignature, false)).toBe(false);
    expect(canInstallPreview(invalidSignature, true)).toBe(false);
  });
});
