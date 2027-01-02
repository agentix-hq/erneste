import { describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { BrowserManager, isBlockedByDnsOrHost, type BrowserDriver } from './browser-manager';

function createMockDriver(): BrowserDriver & { calls: string[] } {
  const pages = new Map<string, { url: string; title: string }>();
  const calls: string[] = [];
  return {
    calls,
    async openTab({ tabId, url }) {
      calls.push(`open:${url}`);
      pages.set(tabId, { url, title: `Title for ${url}` });
      return { url, title: `Title for ${url}` };
    },
    async navigate(tabId, { action, url }) {
      calls.push(`nav:${action}:${url ?? ''}`);
      const nextUrl = url ?? pages.get(tabId)?.url ?? 'https://example.com';
      pages.set(tabId, { url: nextUrl, title: `Title for ${nextUrl}` });
      return { url: nextUrl, title: `Title for ${nextUrl}` };
    },
    async snapshot(tabId) {
      const page = pages.get(tabId)!;
      return {
        url: page.url,
        title: page.title,
        nodes: [{ ref: 'e1', role: 'button', name: 'Submit' }],
        textPreview: 'Hello page',
      };
    },
    async act(tabId, input) {
      calls.push(`act:${input.action}:${input.ref ?? ''}`);
      const page = pages.get(tabId)!;
      return { ok: true, url: page.url, title: page.title };
    },
    async screenshot() {
      return { mimeType: 'image/jpeg', dataBase64: 'ZmFrZQ==' };
    },
    async closeTab(tabId) {
      calls.push(`close:${tabId}`);
      pages.delete(tabId);
    },
  };
}

describe('BrowserManager', () => {
  test('enforces ownership lock: agent blocked from acting on user-owned tab, but can still snapshot', async () => {
    const tmp = mkdtempSync(path.join(tmpdir(), 'erneste-browser-test-'));
    try {
      const driver = createMockDriver();
      const manager = new BrowserManager({ driver, profilesDir: tmp });
      const tab = await manager.openTab({ sessionId: 's1', url: 'https://example.com', profileId: 'bot-alpha' });
      expect(tab.owner).toBe('agent');
      expect(tab.profileId).toBe('bot-alpha');

      // Snapshot populates e1
      const snap1 = await manager.snapshotTab('s1', tab.tabId);
      expect(snap1.nodes[0]?.ref).toBe('e1');

      // User takes over
      const taken = manager.takeOver(tab.tabId);
      expect(taken.owner).toBe('user');

      // Agent cannot act while user owns tab
      await expect(
        manager.actOnTab('s1', tab.tabId, { action: 'click', ref: 'e1' }),
      ).rejects.toThrow(/controlled by the user/);

      // Agent CAN still snapshot
      const snapWhileUser = await manager.snapshotTab('s1', tab.tabId);
      expect(snapWhileUser.owner).toBe('user');

      // User hands back -> aria-refs invalidated on handoff
      const handed = manager.handBack(tab.tabId);
      expect(handed.owner).toBe('agent');
      await expect(
        manager.actOnTab('s1', tab.tabId, { action: 'click', ref: 'e1' }),
      ).rejects.toThrow(/Stale or unknown aria-ref/);

      // Fresh snapshot restores e1 and act succeeds
      await manager.snapshotTab('s1', tab.tabId);
      const acted = await manager.actOnTab('s1', tab.tabId, { action: 'click', ref: 'e1' });
      expect(acted.ok).toBe(true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('invalidates aria-refs on navigation and supports idle GC', async () => {
    const driver = createMockDriver();
    const manager = new BrowserManager({ driver, idleTimeoutMs: 1_000 });
    const tab = await manager.openTab({ sessionId: 's2', url: 'https://example.com' });
    await manager.snapshotTab('s2', tab.tabId);

    // Navigate invalidates e1
    await manager.navigateTab('s2', tab.tabId, { action: 'goto', url: 'https://example.org' });
    await expect(
      manager.actOnTab('s2', tab.tabId, { action: 'click', ref: 'e1' }),
    ).rejects.toThrow(/Stale or unknown aria-ref/);

    // Idle GC closes tab after timeout
    const closed = await manager.collectIdleTabs(Date.now() + 5_000);
    expect(closed).toEqual([tab.tabId]);
    expect(manager.listTabs('s2')).toHaveLength(0);
  });

  test('requestHandoff emits broadcast and clears ownership to unclaimed', async () => {
    const events: Array<{ event: string; data: unknown }> = [];
    const manager = new BrowserManager({
      driver: createMockDriver(),
      onBroadcast: (event, data) => events.push({ event, data }),
    });
    const tab = await manager.openTab({ sessionId: 's3', url: 'https://example.com' });
    const updated = manager.requestHandoff('s3', tab.tabId, 'Complete 2FA login');
    expect(updated.owner).toBe('unclaimed');
    expect(updated.handoffRequested?.reason).toBe('Complete 2FA login');
    expect(events.some((e) => e.event === 'browser_handoff_requested')).toBe(true);
  });

  test('isBlockedByDnsOrHost blocks DNS-rebinding and private IPv4/IPv6 addresses unless allowlisted', async () => {
    const privateRes = await isBlockedByDnsOrHost(
      'https://rebind.evil.test/',
      [],
      async () => [{ address: '169.254.169.254' }],
    );
    expect(privateRes.blocked).toBe(true);

    const v6Mapped = await isBlockedByDnsOrHost(
      'https://v6.evil.test/',
      [],
      async () => [{ address: '::ffff:127.0.0.1' }],
    );
    expect(v6Mapped.blocked).toBe(true);

    const allowed = await isBlockedByDnsOrHost(
      'http://homeassistant.local:8123/',
      ['*.local'],
      async () => [{ address: '192.168.1.50' }],
    );
    expect(allowed.blocked).toBe(false);
  });

  test('manages persistent Browser Profile CRUD, exclusive noVNC lock, and allowlist', async () => {
    const tmp = mkdtempSync(path.join(tmpdir(), 'erneste-browser-profiles-'));
    try {
      const driver = createMockDriver();
      const manager = new BrowserManager({
        driver,
        profilesDir: tmp,
        novncBaseUrl: 'http://browser-novnc:3000',
      });

      const created = manager.createProfile({
        name: 'Homelab Admin',
        scope: 'project',
        boundTargetId: 'proj-1',
      });
      expect(created.scope).toBe('project');
      expect(created.boundTargetId).toBe('proj-1');
      expect(manager.listProfiles()).toHaveLength(1);

      const renamed = manager.renameProfile(created.profileId, { name: 'Homelab Ops' });
      expect(renamed.name).toBe('Homelab Ops');

      const tab1 = await manager.openTab({ sessionId: 's1', url: 'https://example.com', profileId: created.profileId });
      const tab2 = await manager.openTab({ sessionId: 's2', url: 'https://example.org' });

      // Exclusive noVNC lock
      const switched = manager.setViewerMode(tab1.tabId, 'novnc');
      expect(switched.viewerMode).toBe('novnc');
      expect(() => manager.setViewerMode(tab2.tabId, 'novnc')).toThrow(/locked by another tab/);

      // Releasing lock lets tab2 acquire it
      manager.setViewerMode(tab1.tabId, 'cdp');
      expect(manager.setViewerMode(tab2.tabId, 'novnc').viewerMode).toBe('novnc');

      // Allowlist persistence
      expect(manager.setAllowlistedHosts(['HomeAssistant.local', 'homeassistant.local'])).toEqual([
        'homeassistant.local',
      ]);

      await manager.deleteProfile(created.profileId);
      expect(manager.listProfiles()).toHaveLength(0);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
