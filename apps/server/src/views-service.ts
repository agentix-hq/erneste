import { and, desc, eq, max } from 'drizzle-orm';
import {
  evaluatePolicy,
  runCodeMode,
  type McpGateway,
  type ProfilePolicy,
  type ViewToolContext,
  type ViewToolProvider,
} from '@erneste/mcp-gateway';
import {
  bundleViewFromTree,
  type ViewBatchOperation,
  type ViewGitStore,
} from '@erneste/sandbox';
import type { ErnesteDb } from './db';
import * as schema from './db/schema';

export type ViewToolPermissionOverride = 'inherit' | 'allow' | 'ask' | 'block';

export interface ViewScheduleConfig {
  enabled?: boolean;
  intervalMinutes?: number;
  timezone?: string;
  quietHoursStart?: string; // "HH:MM"
  quietHoursEnd?: string; // "HH:MM"
}

export interface ViewsServiceDeps {
  db: ErnesteDb;
  viewGitStore: ViewGitStore;
  gateway: McpGateway;
  resolvePolicyForProfile: (profileId: string | null) => ProfilePolicy;
  broadcast: (event: string, data: unknown) => void;
}

export function canonicalInputsKey(inputs: Record<string, unknown> | undefined): string {
  if (!inputs || typeof inputs !== 'object') return '{}';
  const sorted = Object.keys(inputs)
    .sort()
    .reduce<Record<string, unknown>>((acc, key) => {
      acc[key] = inputs[key];
      return acc;
    }, {});
  return JSON.stringify(sorted);
}

export function isWithinQuietHours(
  schedule: ViewScheduleConfig,
  now: Date = new Date(),
): boolean {
  if (!schedule.quietHoursStart || !schedule.quietHoursEnd) return false;
  const parseHm = (hm: string): number | null => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(hm.trim());
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h < 0 || h > 23 || min < 0 || min > 59) return null;
    return h * 60 + min;
  };
  const start = parseHm(schedule.quietHoursStart);
  const end = parseHm(schedule.quietHoursEnd);
  if (start === null || end === null || start === end) return false;

  let currentMinutes: number;
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: schedule.timezone || 'UTC',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now);
    const h = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
    const m = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
    currentMinutes = h * 60 + m;
  } catch {
    currentMinutes = now.getUTCHours() * 60 + now.getUTCMinutes();
  }

  if (start < end) {
    return currentMinutes >= start && currentMinutes < end;
  }
  // Overnight quiet hours (e.g. 23:00–07:00)
  return currentMinutes >= start || currentMinutes < end;
}

export function resolveEffectiveViewToolDecision(
  basePolicy: ProfilePolicy,
  overrides: Record<string, ViewToolPermissionOverride>,
  toolName: string,
  isScheduled: boolean,
): 'allow' | 'ask' | 'deny' {
  const override = overrides[toolName];
  let decision: 'allow' | 'ask' | 'deny';
  if (override === 'block') {
    decision = 'deny';
  } else if (override === 'ask') {
    decision = 'ask';
  } else if (override === 'allow') {
    // Bounded by workspace/base policy: never allow if base policy explicitly denies
    const base = evaluatePolicy(basePolicy, toolName);
    decision = base === 'deny' ? 'deny' : 'allow';
  } else {
    decision = evaluatePolicy(basePolicy, toolName);
  }
  // Automatic/scheduled refreshes are read-only in v1 and never bypass Ask
  if (isScheduled && decision === 'ask') {
    return 'deny';
  }
  return decision;
}

export class ViewsService implements ViewToolProvider {
  private readonly publicRateBuckets = new Map<string, { count: number; resetAt: number }>();

  constructor(private deps: ViewsServiceDeps) {}

  async quickdraft(ctx: ViewToolContext, args: Record<string, unknown>): Promise<unknown> {
    const title = typeof args.title === 'string' && args.title.trim() ? args.title.trim() : '';
    if (!title) throw new Error('title is required');
    const appTsx = typeof args.appTsx === 'string' && args.appTsx.trim() ? args.appTsx : '';
    if (!appTsx) throw new Error('appTsx is required');

    const description = typeof args.description === 'string' ? args.description.trim() : '';
    const queryTs = typeof args.queryTs === 'string' && args.queryTs.trim() ? args.queryTs : null;
    const defaultInputs =
      args.inputs && typeof args.inputs === 'object' && !Array.isArray(args.inputs)
        ? (args.inputs as Record<string, unknown>)
        : {};
    const viewId =
      typeof args.viewId === 'string' && args.viewId.trim()
        ? args.viewId.trim()
        : `view-${crypto.randomUUID().slice(0, 12)}`;

    const sessionRow = ctx.sessionId
      ? this.deps.db
          .select()
          .from(schema.chatSessions)
          .where(eq(schema.chatSessions.id, ctx.sessionId))
          .get()
      : undefined;

    const now = new Date().toISOString();
    const existing = this.deps.db
      .select()
      .from(schema.views)
      .where(eq(schema.views.id, viewId))
      .get();

    const viewMeta = {
      id: viewId,
      title,
      description,
      hasQuery: Boolean(queryTs),
      defaultInputs,
    };

    const ops: ViewBatchOperation[] = [
      {
        operationType: existing ? 'edit' : 'new',
        path: 'App.tsx',
        ...(existing ? { oldText: (await this.deps.viewGitStore.readFile(viewId, await this.deps.viewGitStore.getEffectiveRef(viewId, ctx.sessionId), 'App.tsx')) ?? '', newText: appTsx } : { content: appTsx }),
      },
      {
        operationType: 'new',
        path: 'view.json',
        content: JSON.stringify(viewMeta, null, 2) + '\n',
      },
    ];
    if (existing) {
      // For existing viewId, overwrite via delete+new if view.json exists
      ops[1] = {
        operationType: 'edit',
        path: 'view.json',
        oldText:
          (await this.deps.viewGitStore.readFile(
            viewId,
            await this.deps.viewGitStore.getEffectiveRef(viewId, ctx.sessionId),
            'view.json',
          )) ?? '',
        newText: JSON.stringify(viewMeta, null, 2) + '\n',
      };
    }
    if (queryTs) {
      ops.push({
        operationType: 'new',
        path: 'query.ts',
        content: queryTs,
      });
    }

    const commit = await this.deps.viewGitStore.commitBatch(viewId, {
      threadId: ctx.sessionId || undefined,
      operations: ops,
      commitMsg: `Quickdraft view: ${title}`,
    });
    const bundle = await bundleViewFromTree(commit.treeFiles);

    if (!existing) {
      this.deps.db
        .insert(schema.views)
        .values({
          id: viewId,
          title,
          description,
          creatorProfileId: ctx.profileId || null,
          projectId: sessionRow?.projectId ?? null,
          sessionId: ctx.sessionId || null,
          hasQuery: Boolean(queryTs),
          defaultInputsJson: JSON.stringify(defaultInputs),
          toolPermissionsJson: '{}',
          scheduleJson: '{}',
          shareLatest: false,
          shareSpecificVersions: false,
          publicSlug: viewId,
          lastRefreshedAt: null,
          createdAt: now,
          updatedAt: now,
        })
        .run();
    } else {
      this.deps.db
        .update(schema.views)
        .set({
          title,
          description,
          hasQuery: Boolean(queryTs),
          defaultInputsJson: JSON.stringify(defaultInputs),
          updatedAt: now,
        })
        .where(eq(schema.views.id, viewId))
        .run();
    }

    this.deps.broadcast('view_created', {
      viewId,
      title,
      sessionId: ctx.sessionId,
      ref: commit.ref,
      commitSha: commit.commitSha,
      bundleOk: bundle.ok,
    });

    return {
      viewId,
      workspaceId: viewId,
      title,
      ref: commit.ref,
      commitSha: commit.commitSha,
      filesChanged: commit.filesChanged,
      bundle: {
        ok: bundle.ok,
        errors: bundle.errors,
        warnings: bundle.warnings,
      },
    };
  }

  listViews(projectId?: string) {
    const rows = projectId
      ? this.deps.db
          .select()
          .from(schema.views)
          .where(eq(schema.views.projectId, projectId))
          .orderBy(desc(schema.views.updatedAt))
          .all()
      : this.deps.db.select().from(schema.views).orderBy(desc(schema.views.updatedAt)).all();
    return rows.map((row) => this.serializeView(row));
  }

  private serializeView(row: typeof schema.views.$inferSelect) {
    return {
      id: row.id,
      title: row.title,
      description: row.description,
      creatorProfileId: row.creatorProfileId,
      projectId: row.projectId,
      sessionId: row.sessionId,
      hasQuery: row.hasQuery,
      defaultInputs: JSON.parse(row.defaultInputsJson || '{}') as Record<string, unknown>,
      toolPermissions: JSON.parse(row.toolPermissionsJson || '{}') as Record<
        string,
        ViewToolPermissionOverride
      >,
      schedule: JSON.parse(row.scheduleJson || '{}') as ViewScheduleConfig,
      shareLatest: row.shareLatest,
      shareSpecificVersions: row.shareSpecificVersions,
      publicSlug: row.publicSlug,
      lastRefreshedAt: row.lastRefreshedAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  async getViewDetail(
    viewId: string,
    opts?: { threadId?: string; mode?: 'draft' | 'live'; inputs?: Record<string, unknown> },
  ) {
    const row = this.deps.db.select().from(schema.views).where(eq(schema.views.id, viewId)).get();
    if (!row) throw new Error(`View not found: ${viewId}`);

    const draftStatus = opts?.threadId
      ? await this.deps.viewGitStore.getDraftStatus(viewId, opts.threadId)
      : { hasDraft: false, aheadCount: 0, draftSha: null, mainSha: await this.deps.viewGitStore.resolveRef(viewId, 'refs/heads/main') };

    const useDraft =
      opts?.mode === 'draft'
        ? Boolean(draftStatus.draftSha)
        : opts?.mode === 'live'
          ? false
          : Boolean(draftStatus.draftSha);

    const activeRef =
      useDraft && opts?.threadId
        ? this.deps.viewGitStore.draftRef(opts.threadId)
        : 'refs/heads/main';

    const files = await this.deps.viewGitStore.readTreeFiles(viewId, activeRef);
    const bundle = files.has('App.tsx')
      ? await bundleViewFromTree(files, 'App.tsx')
      : { ok: false, errors: ['No saved version on main yet'], warnings: [] };

    const defaultInputs = JSON.parse(row.defaultInputsJson || '{}') as Record<string, unknown>;
    const effectiveInputs = { ...defaultInputs, ...(opts?.inputs ?? {}) };
    const inputsKey = canonicalInputsKey(effectiveInputs);
    const cacheRow = this.deps.db
      .select()
      .from(schema.viewCacheEntries)
      .where(
        and(
          eq(schema.viewCacheEntries.viewId, viewId),
          eq(schema.viewCacheEntries.inputsKey, inputsKey),
        ),
      )
      .get();

    const history = await this.deps.viewGitStore.listHistory(viewId, 'refs/heads/main', 15);
    const snapshots = this.deps.db
      .select()
      .from(schema.viewSnapshots)
      .where(eq(schema.viewSnapshots.viewId, viewId))
      .orderBy(desc(schema.viewSnapshots.versionNumber))
      .all()
      .map((s) => ({
        id: s.id,
        versionNumber: s.versionNumber,
        commitSha: s.commitSha,
        shareToken: s.shareToken,
        revokedAt: s.revokedAt,
        createdAt: s.createdAt,
      }));

    return {
      view: this.serializeView(row),
      mode: useDraft ? ('draft' as const) : ('live' as const),
      activeRef,
      draftStatus,
      bundle,
      inputs: effectiveInputs,
      cachedData: cacheRow ? JSON.parse(cacheRow.dataJson) : null,
      cachedAt: cacheRow?.fetchedAt ?? null,
      history,
      snapshots,
    };
  }

  async saveVersion(
    viewId: string,
    threadId: string,
    opts?: { messageId?: string; summary?: string },
  ) {
    const row = this.deps.db.select().from(schema.views).where(eq(schema.views.id, viewId)).get();
    if (!row) throw new Error(`View not found: ${viewId}`);
    const merged = await this.deps.viewGitStore.squashMergeDraft(viewId, threadId, opts);
    const now = new Date().toISOString();
    this.deps.db
      .update(schema.views)
      .set({ updatedAt: now })
      .where(eq(schema.views.id, viewId))
      .run();
    this.deps.broadcast('view_saved', {
      viewId,
      threadId,
      commitSha: merged.commitSha,
    });
    return merged;
  }

  async discardDraft(viewId: string, threadId: string) {
    const discarded = await this.deps.viewGitStore.discardDraft(viewId, threadId);
    this.deps.broadcast('view_updated', { viewId, sessionId: threadId, discarded });
    return { discarded };
  }

  async runQuery(
    viewId: string,
    opts?: { inputs?: Record<string, unknown>; threadId?: string; isScheduled?: boolean },
  ) {
    const row = this.deps.db.select().from(schema.views).where(eq(schema.views.id, viewId)).get();
    if (!row) throw new Error(`View not found: ${viewId}`);

    const schedule = JSON.parse(row.scheduleJson || '{}') as ViewScheduleConfig;
    if (opts?.isScheduled && isWithinQuietHours(schedule)) {
      return { skipped: true, reason: 'quiet_hours' };
    }

    const ref = await this.deps.viewGitStore.getEffectiveRef(viewId, opts?.threadId);
    const queryTs = await this.deps.viewGitStore.readFile(viewId, ref, 'query.ts');
    if (!queryTs) {
      throw new Error(`View ${viewId} does not have a query.ts`);
    }

    const defaultInputs = JSON.parse(row.defaultInputsJson || '{}') as Record<string, unknown>;
    const effectiveInputs = { ...defaultInputs, ...(opts?.inputs ?? {}) };
    const overrides = JSON.parse(row.toolPermissionsJson || '{}') as Record<
      string,
      ViewToolPermissionOverride
    >;
    const basePolicy = this.deps.resolvePolicyForProfile(row.creatorProfileId);

    const invoke = async (toolName: string, toolArgs: Record<string, unknown>) => {
      const decision = resolveEffectiveViewToolDecision(
        basePolicy,
        overrides,
        toolName,
        Boolean(opts?.isScheduled),
      );
      if (decision === 'deny') {
        throw new Error(`Tool "${toolName}" is blocked for View ${viewId}`);
      }
      const effectivePolicy: ProfilePolicy = {
        rules: [{ pattern: toolName, decision }],
        defaultDecision: 'deny',
      };
      const gwCtx = {
        profileId: row.creatorProfileId ?? 'view-runner',
        sessionId: opts?.threadId ?? row.sessionId ?? `view-${viewId}`,
        policy: effectivePolicy,
        tier: 'standard' as const,
      };
      if (toolName === 'workspace_file') {
        return this.deps.gateway.workspace_file(gwCtx, toolArgs);
      }
      return this.deps.gateway.execute(gwCtx, toolName, toolArgs);
    };

    // Wrap user's query.ts with `mcp.call(name, args)` and `inputs`
    const wrappedCode = `
      const inputs = ${JSON.stringify(effectiveInputs)};
      const mcp = { call: (name, args = {}) => callTool(name, args) };
      ${queryTs}
    `;
    const data = await runCodeMode(wrappedCode, invoke, 10_000);
    const now = new Date().toISOString();
    const inputsKey = canonicalInputsKey(effectiveInputs);

    const existingCache = this.deps.db
      .select()
      .from(schema.viewCacheEntries)
      .where(
        and(
          eq(schema.viewCacheEntries.viewId, viewId),
          eq(schema.viewCacheEntries.inputsKey, inputsKey),
        ),
      )
      .get();

    if (existingCache) {
      this.deps.db
        .update(schema.viewCacheEntries)
        .set({ dataJson: JSON.stringify(data ?? null), fetchedAt: now })
        .where(eq(schema.viewCacheEntries.id, existingCache.id))
        .run();
    } else {
      this.deps.db
        .insert(schema.viewCacheEntries)
        .values({
          id: `vc-${crypto.randomUUID().slice(0, 12)}`,
          viewId,
          inputsKey,
          dataJson: JSON.stringify(data ?? null),
          fetchedAt: now,
        })
        .run();
    }

    this.deps.db
      .update(schema.views)
      .set({ lastRefreshedAt: now, updatedAt: now })
      .where(eq(schema.views.id, viewId))
      .run();

    return { viewId, inputs: effectiveInputs, data, fetchedAt: now };
  }

  updatePermissions(viewId: string, toolPermissions: Record<string, ViewToolPermissionOverride>) {
    const now = new Date().toISOString();
    this.deps.db
      .update(schema.views)
      .set({ toolPermissionsJson: JSON.stringify(toolPermissions), updatedAt: now })
      .where(eq(schema.views.id, viewId))
      .run();
    return { viewId, toolPermissions };
  }

  updateSchedule(viewId: string, schedule: ViewScheduleConfig) {
    const now = new Date().toISOString();
    this.deps.db
      .update(schema.views)
      .set({ scheduleJson: JSON.stringify(schedule), updatedAt: now })
      .where(eq(schema.views.id, viewId))
      .run();
    return { viewId, schedule };
  }

  async publishSnapshot(viewId: string, opts?: { inputs?: Record<string, unknown> }) {
    const row = this.deps.db.select().from(schema.views).where(eq(schema.views.id, viewId)).get();
    if (!row) throw new Error(`View not found: ${viewId}`);

    const mainSha = await this.deps.viewGitStore.resolveRef(viewId, 'refs/heads/main');
    if (!mainSha) {
      throw new Error('Save a version to main before publishing a frozen snapshot');
    }
    const files = await this.deps.viewGitStore.readTreeFiles(viewId, mainSha);
    const bundle = await bundleViewFromTree(files, 'App.tsx');
    if (!bundle.ok || !bundle.code) {
      throw new Error(`Cannot publish broken View bundle: ${bundle.errors.join('; ')}`);
    }

    const defaultInputs = JSON.parse(row.defaultInputsJson || '{}') as Record<string, unknown>;
    const effectiveInputs = { ...defaultInputs, ...(opts?.inputs ?? {}) };
    const inputsKey = canonicalInputsKey(effectiveInputs);
    const cacheRow = this.deps.db
      .select()
      .from(schema.viewCacheEntries)
      .where(
        and(
          eq(schema.viewCacheEntries.viewId, viewId),
          eq(schema.viewCacheEntries.inputsKey, inputsKey),
        ),
      )
      .get();

    const maxVerRow = this.deps.db
      .select({ maxVer: max(schema.viewSnapshots.versionNumber) })
      .from(schema.viewSnapshots)
      .where(eq(schema.viewSnapshots.viewId, viewId))
      .get();
    const versionNumber = Number(maxVerRow?.maxVer ?? 0) + 1;
    const id = `snap-${crypto.randomUUID().slice(0, 12)}`;
    const shareToken = crypto.randomUUID().replace(/-/g, '');
    const now = new Date().toISOString();

    this.deps.db
      .insert(schema.viewSnapshots)
      .values({
        id,
        viewId,
        versionNumber,
        commitSha: mainSha,
        bundleCode: bundle.code,
        frozenDataJson: cacheRow?.dataJson ?? 'null',
        frozenInputsJson: JSON.stringify(effectiveInputs),
        shareToken,
        revokedAt: null,
        createdAt: now,
      })
      .run();

    return {
      id,
      viewId,
      versionNumber,
      commitSha: mainSha,
      shareToken,
      createdAt: now,
    };
  }

  updateSharing(
    viewId: string,
    opts: { shareLatest?: boolean; shareSpecificVersions?: boolean },
  ) {
    const row = this.deps.db.select().from(schema.views).where(eq(schema.views.id, viewId)).get();
    if (!row) throw new Error(`View not found: ${viewId}`);
    const now = new Date().toISOString();
    this.deps.db
      .update(schema.views)
      .set({
        shareLatest: opts.shareLatest ?? row.shareLatest,
        shareSpecificVersions: opts.shareSpecificVersions ?? row.shareSpecificVersions,
        updatedAt: now,
      })
      .where(eq(schema.views.id, viewId))
      .run();
    return {
      viewId,
      shareLatest: opts.shareLatest ?? row.shareLatest,
      shareSpecificVersions: opts.shareSpecificVersions ?? row.shareSpecificVersions,
    };
  }

  revokeSnapshot(snapshotId: string) {
    const now = new Date().toISOString();
    this.deps.db
      .update(schema.viewSnapshots)
      .set({ revokedAt: now })
      .where(eq(schema.viewSnapshots.id, snapshotId))
      .run();
    return { id: snapshotId, revokedAt: now };
  }

  getPublicSnapshot(tokenOrSlug: string, clientKey = 'anon') {
    // Simple 60 req/min rate limiter per clientKey
    const nowMs = Date.now();
    const bucket = this.publicRateBuckets.get(clientKey);
    if (!bucket || bucket.resetAt <= nowMs) {
      this.publicRateBuckets.set(clientKey, { count: 1, resetAt: nowMs + 60_000 });
    } else {
      bucket.count += 1;
      if (bucket.count > 60) {
        const err = new Error('Rate limit exceeded');
        (err as { status?: number }).status = 429;
        throw err;
      }
    }

    // 1. Try specific version token
    const snap = this.deps.db
      .select()
      .from(schema.viewSnapshots)
      .where(eq(schema.viewSnapshots.shareToken, tokenOrSlug))
      .get();

    if (snap) {
      if (snap.revokedAt) return null;
      const view = this.deps.db
        .select()
        .from(schema.views)
        .where(eq(schema.views.id, snap.viewId))
        .get();
      if (!view || !view.shareSpecificVersions) return null;
      return {
        viewId: view.id,
        title: view.title,
        description: view.description,
        versionNumber: snap.versionNumber,
        bundleCode: snap.bundleCode,
        data: JSON.parse(snap.frozenDataJson || 'null'),
        inputs: JSON.parse(snap.frozenInputsJson || '{}'),
        publishedAt: snap.createdAt,
      };
    }

    // 2. Try Share Latest by publicSlug
    const view = this.deps.db
      .select()
      .from(schema.views)
      .where(eq(schema.views.publicSlug, tokenOrSlug))
      .get();
    if (!view || !view.shareLatest) return null;

    const latestSnap = this.deps.db
      .select()
      .from(schema.viewSnapshots)
      .where(eq(schema.viewSnapshots.viewId, view.id))
      .orderBy(desc(schema.viewSnapshots.versionNumber))
      .all()
      .find((s) => !s.revokedAt);

    if (!latestSnap) return null;
    return {
      viewId: view.id,
      title: view.title,
      description: view.description,
      versionNumber: latestSnap.versionNumber,
      bundleCode: latestSnap.bundleCode,
      data: JSON.parse(latestSnap.frozenDataJson || 'null'),
      inputs: JSON.parse(latestSnap.frozenInputsJson || '{}'),
      publishedAt: latestSnap.createdAt,
    };
  }
}
