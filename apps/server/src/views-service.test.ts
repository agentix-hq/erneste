import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ApprovalManager, McpGateway, WebSearchRouter } from '@erneste/mcp-gateway';
import { ViewGitStore, WorkspaceManager } from '@erneste/sandbox';
import { createDb } from './db';
import {
  ViewsService,
  canonicalInputsKey,
  isWithinQuietHours,
  resolveEffectiveViewToolDecision,
} from './views-service';
import { WorkspaceFileService } from './workspace-file-service';

const tempDir = mkdtempSync(join(tmpdir(), 'erneste-views-service-test-'));

afterAll(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

function createTestHarness() {
  const db = createDb(join(tempDir, `test-${crypto.randomUUID()}.db`));
  const viewGitStore = new ViewGitStore(join(tempDir, `views-${crypto.randomUUID()}`));
  const workspaceManager = new WorkspaceManager(join(tempDir, `ws-${crypto.randomUUID()}`));
  const events: Array<{ event: string; data: unknown }> = [];
  const broadcast = (event: string, data: unknown) => events.push({ event, data });

  let metricValue = 100;
  const mockSource = {
    async tools() {
      return [
        { name: 'metrics.get', description: 'Get metric', inputSchema: { type: 'object' } },
        { name: 'metrics.delete', description: 'Delete metric', inputSchema: { type: 'object' } },
      ];
    },
    async execute(name: string, args: Record<string, unknown>) {
      if (name === 'metrics.get') {
        return { station: args.station ?? 'default', value: metricValue };
      }
      if (name === 'metrics.delete') {
        return { deleted: true };
      }
      throw new Error(`Unknown tool ${name}`);
    },
  };

  const approvals = new ApprovalManager({ timeoutMs: 500 });
  const gateway = new McpGateway([mockSource], approvals, new WebSearchRouter([]));
  const workspaceFileService = new WorkspaceFileService({
    db,
    workspaceManager,
    viewGitStore,
    getActiveTurnMessageId: () => 'msg-1',
    broadcast,
  });
  gateway.setWorkspaceFileProvider(workspaceFileService);

  const viewsService = new ViewsService({
    db,
    viewGitStore,
    gateway,
    resolvePolicyForProfile: () => ({
      rules: [
        { pattern: 'metrics.get', decision: 'allow' },
        { pattern: 'metrics.delete', decision: 'ask' },
      ],
      defaultDecision: 'deny',
    }),
    broadcast,
  });
  gateway.setViewToolProvider(viewsService);

  return {
    viewsService,
    workspaceFileService,
    events,
    setMetricValue: (v: number) => {
      metricValue = v;
    },
  };
}

describe('ViewsService & Code Mode & Publishing', () => {
  test('quickdraft -> batched workspace_file (broken then fixed) -> Save Version squash-merge', async () => {
    const { viewsService, workspaceFileService } = createTestHarness();

    const created = (await viewsService.quickdraft(
      { profileId: 'prof-1', sessionId: 'sess-1', tier: 'standard' },
      {
        title: 'Spend Dashboard',
        appTsx: `import React from 'react';\nexport default function App() { return <div>v1</div>; }\n`,
      },
    )) as { viewId: string; bundle: { ok: boolean } };

    expect(created.viewId).toMatch(/^view-/);
    expect(created.bundle.ok).toBe(true);

    // Broken TSX batch edit returns bundle errors immediately
    const broken = (await workspaceFileService.execute('sess-1', {
      workspaceId: created.viewId,
      operationType: 'batch',
      commitMsg: 'Break JSX',
      operations: [{ operationType: 'edit', path: 'App.tsx', oldText: '<div>v1</div>', newText: '<div>v2' }],
    })) as { bundle: { ok: boolean; errors: string[] } };
    expect(broken.bundle.ok).toBe(false);
    expect(broken.bundle.errors.length).toBeGreaterThan(0);

    // Fix TSX
    const fixed = (await workspaceFileService.execute('sess-1', {
      workspaceId: created.viewId,
      operationType: 'batch',
      commitMsg: 'Fix JSX',
      operations: [{ operationType: 'edit', path: 'App.tsx', oldText: '<div>v2', newText: '<div>v2</div>' }],
    })) as { bundle: { ok: boolean }; draftAheadCount: number };
    expect(fixed.bundle.ok).toBe(true);
    expect(fixed.draftAheadCount).toBe(3);

    // Save Version squash-merges to main
    const saved = await viewsService.saveVersion(created.viewId, 'sess-1', {
      messageId: 'msg-99',
      summary: 'Save v2 dashboard',
    });
    expect(saved.mainSha).toMatch(/^[0-9a-f]{40}$/);

    const detail = await viewsService.getViewDetail(created.viewId, { threadId: 'sess-1' });
    expect(detail.draftStatus.hasDraft).toBe(false);
    expect(detail.history[0]?.subject).toBe('Save v2 dashboard');
    expect(detail.history[0]?.body).toContain('Thread-Id: sess-1');
  });

  test('Code Mode refresh respects per-View permissions, input-keyed cache, and frozen snapshots', async () => {
    const { viewsService, setMetricValue } = createTestHarness();

    const created = (await viewsService.quickdraft(
      { profileId: 'prof-1', sessionId: 'sess-2', tier: 'standard' },
      {
        title: 'Energy Summary',
        appTsx: `import React from 'react';\nexport default function App({ data }: any) { return <div>{JSON.stringify(data)}</div>; }\n`,
        queryTs: `return await mcp.call('metrics.get', { station: inputs.station || 'home' });`,
        inputs: { station: 'home' },
      },
    )) as { viewId: string };

    await viewsService.saveVersion(created.viewId, 'sess-2', { summary: 'Initial live version' });

    // Refresh for station=home
    const runHome = (await viewsService.runQuery(created.viewId, { inputs: { station: 'home' } })) as {
      data: { station: string; value: number };
    };
    expect(runHome.data).toEqual({ station: 'home', value: 100 });

    // Refresh for station=office with updated metric -> cached separately by input key
    setMetricValue(250);
    const runOffice = (await viewsService.runQuery(created.viewId, {
      inputs: { station: 'office' },
    })) as { data: { station: string; value: number } };
    expect(runOffice.data).toEqual({ station: 'office', value: 250 });

    const detailHome = await viewsService.getViewDetail(created.viewId, {
      inputs: { station: 'home' },
    });
    expect(detailHome.cachedData).toEqual({ station: 'home', value: 100 });

    // Publish frozen snapshot (captures station=home with value=100)
    const snap = await viewsService.publishSnapshot(created.viewId, {
      inputs: { station: 'home' },
    });

    // Sharing is off by default
    expect(viewsService.getPublicSnapshot(snap.shareToken)).toBeNull();
    expect(viewsService.getPublicSnapshot(created.viewId)).toBeNull();

    // Enable Share Specific Versions only
    viewsService.updateSharing(created.viewId, { shareSpecificVersions: true });
    const pubSpecific = viewsService.getPublicSnapshot(snap.shareToken);
    expect(pubSpecific?.data).toEqual({ station: 'home', value: 100 });
    expect(viewsService.getPublicSnapshot(created.viewId)).toBeNull();

    // Refreshing private data to 999 does NOT mutate the frozen snapshot
    setMetricValue(999);
    await viewsService.runQuery(created.viewId, { inputs: { station: 'home' } });
    expect(viewsService.getPublicSnapshot(snap.shareToken)?.data).toEqual({
      station: 'home',
      value: 100,
    });

    // Enable Share Latest
    viewsService.updateSharing(created.viewId, { shareLatest: true });
    expect(viewsService.getPublicSnapshot(created.viewId)?.versionNumber).toBe(1);

    // Block metrics.get via per-View override
    viewsService.updatePermissions(created.viewId, { 'metrics.get': 'block' });
    await expect(
      viewsService.runQuery(created.viewId, { inputs: { station: 'home' } }),
    ).rejects.toThrow('blocked');

    // Revoke snapshot -> immediately unavailable
    viewsService.revokeSnapshot(snap.id);
    expect(viewsService.getPublicSnapshot(snap.shareToken)).toBeNull();
  });

  test('helper functions: canonicalInputsKey, quiet hours, and permission precedence', () => {
    expect(canonicalInputsKey({ b: 2, a: 1 })).toBe('{"a":1,"b":2}');
    expect(
      isWithinQuietHours(
        { quietHoursStart: '23:00', quietHoursEnd: '07:00', timezone: 'UTC' },
        new Date('2026-12-30T02:30:00Z'),
      ),
    ).toBe(true);
    expect(
      isWithinQuietHours(
        { quietHoursStart: '23:00', quietHoursEnd: '07:00', timezone: 'UTC' },
        new Date('2026-12-30T12:00:00Z'),
      ),
    ).toBe(false);

    const basePolicy = {
      rules: [
        { pattern: 'a.read', decision: 'allow' as const },
        { pattern: 'a.write', decision: 'ask' as const },
        { pattern: 'a.danger', decision: 'deny' as const },
      ],
      defaultDecision: 'deny' as const,
    };
    // Scheduled refresh never bypasses ask
    expect(resolveEffectiveViewToolDecision(basePolicy, {}, 'a.write', true)).toBe('deny');
    // Override allow cannot bypass base deny
    expect(
      resolveEffectiveViewToolDecision(basePolicy, { 'a.danger': 'allow' }, 'a.danger', false),
    ).toBe('deny');
    // Override block overrides base allow
    expect(
      resolveEffectiveViewToolDecision(basePolicy, { 'a.read': 'block' }, 'a.read', false),
    ).toBe('deny');
  });
});
