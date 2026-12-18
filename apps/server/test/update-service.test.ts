import { describe, expect, test } from 'bun:test';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  UpdateService,
  backupSqliteDatabase,
  compareSemver,
  isPrerelease,
} from '../src/update-service';

describe('update-service', () => {
  test('compareSemver orders stable and prerelease versions accurately', () => {
    expect(compareSemver('0.2.0', '0.1.0')).toBeGreaterThan(0);
    expect(compareSemver('0.2.0-dev', '0.1.0')).toBeGreaterThan(0);
    expect(compareSemver('0.2.0', '0.2.0-dev')).toBeGreaterThan(0);
    expect(compareSemver('0.2.0-dev.2', '0.2.0-dev.1')).toBeGreaterThan(0);
    expect(compareSemver('v0.2.0-dev', '0.2.0-dev')).toBe(0);
    expect(isPrerelease('0.2.0-dev')).toBe(true);
    expect(isPrerelease('0.2.0')).toBe(false);
  });

  test('respects stable vs dev channel when checking GitHub releases', async () => {
    const mockFetch = (async () =>
      new Response(
        JSON.stringify([
          {
            tag_name: 'v0.2.0-dev',
            prerelease: true,
            body: '## What changed\n- Per-agent Tool Policies',
            html_url: 'https://github.com/agentix-hq/erneste/releases/tag/v0.2.0-dev',
            published_at: '2026-12-18T12:00:00Z',
          },
          {
            tag_name: 'v0.1.0',
            prerelease: false,
            body: 'Initial release',
            html_url: 'https://github.com/agentix-hq/erneste/releases/tag/v0.1.0',
            published_at: '2026-12-01T12:00:00Z',
          },
        ]),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )) as unknown as typeof fetch;

    const svc = new UpdateService({
      currentVersion: '0.1.0',
      gitSha: 'abc1234',
      fetcher: mockFetch,
    });

    const stableInfo = await svc.getVersionInfo(true);
    expect(stableInfo.latestVersion).toBe('0.1.0');
    expect(stableInfo.updateAvailable).toBe(false);

    svc.setChannel('dev');
    const devInfo = await svc.getVersionInfo(true);
    expect(devInfo.latestVersion).toBe('0.2.0-dev');
    expect(devInfo.updateAvailable).toBe(true);
    expect(devInfo.releaseNotes).toContain('Per-agent Tool Policies');
  });

  test('backupSqliteDatabase creates backup and prunes old backups beyond maxBackups', () => {
    const dir = mkdtempSync(join(tmpdir(), 'erneste-backup-test-'));
    try {
      const dbPath = join(dir, 'erneste.sqlite');
      writeFileSync(dbPath, 'sqlite-bytes');
      const b1 = backupSqliteDatabase(dbPath, '0.1.0', 2);
      const b2 = backupSqliteDatabase(dbPath, '0.1.1', 2);
      const b3 = backupSqliteDatabase(dbPath, '0.2.0-dev', 2);
      expect(b1).toBeTruthy();
      expect(b2).toBeTruthy();
      expect(b3).toBeTruthy();
      const remaining = readdirSync(dir).filter((f) => f.startsWith('erneste.sqlite.bak-'));
      expect(remaining.length).toBe(2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
