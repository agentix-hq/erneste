import { existsSync } from 'node:fs';
import { and, asc, desc, eq, max } from 'drizzle-orm';
import type { WorkspaceFileProvider } from '@erneste/mcp-gateway';
import {
  bundleViewFromTree,
  type ViewBatchOperation,
  type ViewGitStore,
  type WorkspaceManager,
} from '@erneste/sandbox';
import {
  buildUnifiedPatch,
  computeCompactDiff,
  type DiffHunk,
  type EditedFileSummary,
  type WorkspaceFileVersionEntry,
  type WorkspaceMutationOperation,
} from '@erneste/shared';
import type { ErnesteDb } from './db';
import * as schema from './db/schema';

function normalizeRelPath(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new Error('path is required');
  }
  const normalized = raw.trim().replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
  if (!normalized) throw new Error('path is required');
  return normalized;
}

function normalizePrefix(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  return raw.trim().replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
}

function isBinaryBuffer(buf: Buffer): boolean {
  const sampleLen = Math.min(buf.length, 8192);
  for (let i = 0; i < sampleLen; i++) {
    if (buf[i] === 0) return true;
  }
  return false;
}

function globToRegex(pattern: string): RegExp | null {
  if (!/[*?]/.test(pattern)) return null;
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.');
  return new RegExp(escaped, 'i');
}

function countOccurrences(haystack: string, needle: string): number {
  let count = 0;
  let pos = 0;
  while ((pos = haystack.indexOf(needle, pos)) !== -1) {
    count++;
    pos += needle.length;
  }
  return count;
}

export interface WorkspaceFileServiceDeps {
  db: ErnesteDb;
  workspaceManager: WorkspaceManager;
  viewGitStore?: ViewGitStore;
  getActiveTurnMessageId: (sessionId: string) => string | null;
  broadcast: (event: string, data: unknown) => void;
}

export class WorkspaceFileService implements WorkspaceFileProvider {
  constructor(private deps: WorkspaceFileServiceDeps) {}

  private resolveSessionWorkspace(sessionId: string) {
    if (!sessionId || sessionId.startsWith('external-')) {
      throw new Error('workspace_file requires an active chat session');
    }
    const session = this.deps.db
      .select()
      .from(schema.chatSessions)
      .where(eq(schema.chatSessions.id, sessionId))
      .get();
    if (!session) {
      throw new Error('Chat session not found');
    }
    const scope = session.projectId ? ('project' as const) : ('session' as const);
    const ownerId = session.projectId ?? session.id;
    this.deps.workspaceManager.ensureWorkspace(scope, ownerId);
    return { session, scope, ownerId };
  }

  private recordVersion(params: {
    sessionId: string;
    messageId: string | null;
    path: string;
    operation: WorkspaceMutationOperation;
    beforeContent: string | null;
    afterContent: string | null;
  }): WorkspaceFileVersionEntry {
    const { hunks, addedLines, removedLines } = computeCompactDiff(
      params.beforeContent,
      params.afterContent,
      3,
    );
    const latestRow = this.deps.db
      .select({ maxVer: max(schema.workspaceFileVersions.versionNumber) })
      .from(schema.workspaceFileVersions)
      .where(
        and(
          eq(schema.workspaceFileVersions.sessionId, params.sessionId),
          eq(schema.workspaceFileVersions.path, params.path),
        ),
      )
      .get();
    const versionNumber = Number(latestRow?.maxVer ?? 0) + 1;
    const id = `wfv-${crypto.randomUUID()}`;
    const createdAt = new Date().toISOString();

    this.deps.db
      .insert(schema.workspaceFileVersions)
      .values({
        id,
        sessionId: params.sessionId,
        messageId: params.messageId,
        path: params.path,
        versionNumber,
        operation: params.operation,
        beforeContent: params.beforeContent,
        afterContent: params.afterContent,
        diffHunksJson: JSON.stringify(hunks),
        addedLines,
        removedLines,
        createdAt,
      })
      .run();

    this.deps.broadcast('workspace:file_edited', {
      sessionId: params.sessionId,
      messageId: params.messageId,
      path: params.path,
      operation: params.operation,
      addedLines,
      removedLines,
      versionNumber,
      createdAt,
    });

    return {
      id,
      sessionId: params.sessionId,
      messageId: params.messageId,
      path: params.path,
      versionNumber,
      operation: params.operation,
      beforeContent: params.beforeContent,
      afterContent: params.afterContent,
      hunks,
      patch: buildUnifiedPatch(params.path, hunks, params.operation),
      addedLines,
      removedLines,
      createdAt,
    };
  }

  private async executeViewWorkspace(
    sessionId: string,
    viewId: string,
    args: Record<string, unknown>,
  ): Promise<unknown> {
    const store = this.deps.viewGitStore;
    if (!store) {
      throw new Error('View workspace store is not configured');
    }
    if (!store.repoExists(viewId)) {
      throw new Error(`View workspace not found: ${viewId}`);
    }
    const operationType = args.operationType;
    const effectiveRef = await store.getEffectiveRef(viewId, sessionId);

    if (operationType === 'read') {
      const relPath = normalizeRelPath(args.path);
      const text = await store.readFile(viewId, effectiveRef, relPath);
      if (text === null) {
        throw new Error(`File not found in view ${viewId}: ${relPath}`);
      }
      const allLines = text.split(/\r?\n/);
      const totalLines = allLines.length;
      const startLine =
        typeof args.startLine === 'number' && Number.isFinite(args.startLine)
          ? Math.max(1, Math.floor(args.startLine))
          : 1;
      const endLine =
        typeof args.endLine === 'number' && Number.isFinite(args.endLine)
          ? Math.min(totalLines, Math.max(startLine, Math.floor(args.endLine)))
          : totalLines;
      const sliced =
        startLine === 1 && endLine === totalLines
          ? text
          : allLines.slice(startLine - 1, endLine).join('\n');
      return {
        workspaceId: viewId,
        ref: effectiveRef,
        path: relPath,
        content: sliced,
        totalLines,
        startLine,
        endLine,
        size: Buffer.byteLength(text, 'utf8'),
      };
    }

    if (operationType === 'searchFilename' || operationType === 'searchFileContents') {
      const query = typeof args.query === 'string' ? args.query.trim() : '';
      if (!query) throw new Error('query is required');
      const prefix = normalizePrefix(args.path);
      const files = await store.readTreeFiles(viewId, effectiveRef);
      const regex = globToRegex(query);
      const matches: Array<{ path: string; line?: number; text?: string }> = [];
      for (const [filePath, content] of files.entries()) {
        if (prefix && !filePath.startsWith(prefix)) continue;
        if (operationType === 'searchFilename') {
          const hit = regex ? regex.test(filePath) : filePath.toLowerCase().includes(query.toLowerCase());
          if (hit) matches.push({ path: filePath });
        } else {
          const lines = content.split(/\r?\n/);
          for (let i = 0; i < lines.length; i++) {
            const line = lines[i]!;
            if (line.toLowerCase().includes(query.toLowerCase())) {
              matches.push({ path: filePath, line: i + 1, text: line.slice(0, 200) });
              if (matches.length >= 100) break;
            }
          }
        }
        if (matches.length >= 100) break;
      }
      return { workspaceId: viewId, ref: effectiveRef, matches };
    }

    let operations: ViewBatchOperation[];
    let commitMsg: string;

    if (operationType === 'batch') {
      if (!Array.isArray(args.operations) || args.operations.length === 0) {
        throw new Error('operations (non-empty array) is required for operationType="batch"');
      }
      if (typeof args.commitMsg !== 'string' || !args.commitMsg.trim()) {
        throw new Error('commitMsg (non-empty string) is required for operationType="batch"');
      }
      operations = args.operations as ViewBatchOperation[];
      commitMsg = args.commitMsg.trim();
    } else if (operationType === 'new' || operationType === 'edit' || operationType === 'delete') {
      const relPath = normalizeRelPath(args.path);
      operations = [
        {
          operationType,
          path: relPath,
          content: typeof args.content === 'string' ? args.content : undefined,
          oldText: typeof args.oldText === 'string' ? args.oldText : undefined,
          newText: typeof args.newText === 'string' ? args.newText : undefined,
          replaceAll: args.replaceAll === true,
        },
      ];
      commitMsg =
        typeof args.commitMsg === 'string' && args.commitMsg.trim()
          ? args.commitMsg.trim()
          : `${operationType} ${relPath}`;
    } else {
      throw new Error(`Unsupported operationType for view workspace: ${String(operationType)}`);
    }

    const commit = await store.commitBatch(viewId, {
      threadId: sessionId,
      operations,
      commitMsg,
    });
    const bundle = await bundleViewFromTree(commit.treeFiles);
    const draftStatus = await store.getDraftStatus(viewId, sessionId);

    this.deps.broadcast('view_updated', {
      viewId,
      sessionId,
      ref: commit.ref,
      commitSha: commit.commitSha,
      aheadCount: draftStatus.aheadCount,
      bundleOk: bundle.ok,
    });

    return {
      workspaceId: viewId,
      ref: commit.ref,
      commitSha: commit.commitSha,
      filesChanged: commit.filesChanged,
      draftAheadCount: draftStatus.aheadCount,
      bundle: {
        ok: bundle.ok,
        errors: bundle.errors,
        warnings: bundle.warnings,
      },
    };
  }

  async execute(sessionId: string, args: Record<string, unknown>): Promise<unknown> {
    if (typeof args.workspaceId === 'string' && args.workspaceId.trim()) {
      return this.executeViewWorkspace(sessionId, args.workspaceId.trim(), args);
    }
    const operationType = args.operationType;
    const { scope, ownerId } = this.resolveSessionWorkspace(sessionId);
    const messageId = this.deps.getActiveTurnMessageId(sessionId);

    switch (operationType) {
      case 'read': {
        const relPath = normalizeRelPath(args.path);
        const result = this.deps.workspaceManager.readFile(scope, ownerId, relPath);
        if (isBinaryBuffer(result.buffer)) {
          throw new Error(`Cannot read binary file as UTF-8 text: ${relPath}`);
        }
        const text = result.buffer.toString('utf8');
        const allLines = text.split(/\r?\n/);
        const totalLines = allLines.length;
        const startLine =
          typeof args.startLine === 'number' && Number.isFinite(args.startLine)
            ? Math.max(1, Math.floor(args.startLine))
            : 1;
        const endLine =
          typeof args.endLine === 'number' && Number.isFinite(args.endLine)
            ? Math.min(totalLines, Math.max(startLine, Math.floor(args.endLine)))
            : totalLines;
        const sliced =
          startLine === 1 && endLine === totalLines
            ? text
            : allLines.slice(startLine - 1, endLine).join('\n');
        return {
          path: relPath,
          content: sliced,
          totalLines,
          startLine,
          endLine,
          size: result.size,
        };
      }

      case 'new': {
        const relPath = normalizeRelPath(args.path);
        if (typeof args.content !== 'string') {
          throw new Error('content (string) is required for operationType="new"');
        }
        const safePath = this.deps.workspaceManager.resolveSafePath(scope, ownerId, relPath);
        if (existsSync(safePath)) {
          throw new Error(
            `File already exists: ${relPath}. Use operationType="edit" to modify an existing file.`,
          );
        }
        this.deps.workspaceManager.writeFile(scope, ownerId, relPath, args.content);
        const entry = this.recordVersion({
          sessionId,
          messageId,
          path: relPath,
          operation: 'new',
          beforeContent: null,
          afterContent: args.content,
        });
        return {
          path: relPath,
          operation: 'new',
          versionNumber: entry.versionNumber,
          addedLines: entry.addedLines,
          removedLines: entry.removedLines,
        };
      }

      case 'edit': {
        const relPath = normalizeRelPath(args.path);
        if (typeof args.oldText !== 'string' || typeof args.newText !== 'string') {
          throw new Error('oldText and newText strings are required for operationType="edit"');
        }
        if (args.oldText.length === 0) {
          throw new Error('oldText must not be empty');
        }
        const existing = this.deps.workspaceManager.readFile(scope, ownerId, relPath);
        if (isBinaryBuffer(existing.buffer)) {
          throw new Error(`Cannot edit binary file: ${relPath}`);
        }
        const beforeContent = existing.buffer.toString('utf8');
        const occurrences = countOccurrences(beforeContent, args.oldText);
        if (occurrences === 0) {
          throw new Error(`oldText not found in ${relPath}`);
        }
        const replaceAll = args.replaceAll === true;
        if (occurrences > 1 && !replaceAll) {
          throw new Error(
            `oldText matched ${occurrences} locations in ${relPath}; provide more surrounding context or set replaceAll=true`,
          );
        }
        const afterContent = replaceAll
          ? beforeContent.split(args.oldText).join(args.newText)
          : beforeContent.replace(args.oldText, args.newText);
        this.deps.workspaceManager.writeFile(scope, ownerId, relPath, afterContent);
        const entry = this.recordVersion({
          sessionId,
          messageId,
          path: relPath,
          operation: 'edit',
          beforeContent,
          afterContent,
        });
        return {
          path: relPath,
          operation: 'edit',
          replacements: replaceAll ? occurrences : 1,
          versionNumber: entry.versionNumber,
          addedLines: entry.addedLines,
          removedLines: entry.removedLines,
        };
      }

      case 'delete': {
        const relPath = normalizeRelPath(args.path);
        const existing = this.deps.workspaceManager.readFile(scope, ownerId, relPath);
        const beforeContent = isBinaryBuffer(existing.buffer)
          ? '[binary file]'
          : existing.buffer.toString('utf8');
        const deleted = this.deps.workspaceManager.deleteFile(scope, ownerId, relPath);
        if (!deleted) {
          throw new Error(`File not found: ${relPath}`);
        }
        const entry = this.recordVersion({
          sessionId,
          messageId,
          path: relPath,
          operation: 'delete',
          beforeContent,
          afterContent: null,
        });
        return {
          path: relPath,
          operation: 'delete',
          versionNumber: entry.versionNumber,
          addedLines: entry.addedLines,
          removedLines: entry.removedLines,
        };
      }

      case 'searchFilename': {
        const query = typeof args.query === 'string' ? args.query.trim() : '';
        const prefix = normalizePrefix(args.path);
        const all = this.deps.workspaceManager.listFiles(scope, ownerId);
        const scoped = prefix
          ? all.filter((f) => f.path === prefix || f.path.startsWith(`${prefix}/`))
          : all;
        const regex = query ? globToRegex(query) : null;
        const lower = query.toLowerCase();
        const matches = !query
          ? scoped
          : scoped.filter((f) =>
              regex ? regex.test(f.path) : f.path.toLowerCase().includes(lower),
            );
        return {
          matches: matches.slice(0, 100).map((f) => ({
            path: f.path,
            size: f.size,
            updatedAt: f.updatedAt,
          })),
          total: matches.length,
          truncated: matches.length > 100,
        };
      }

      case 'searchFileContents': {
        const query = typeof args.query === 'string' ? args.query : '';
        if (!query) {
          throw new Error('query is required for operationType="searchFileContents"');
        }
        const prefix = normalizePrefix(args.path);
        const all = this.deps.workspaceManager.listFiles(scope, ownerId);
        const scoped = prefix
          ? all.filter((f) => f.path === prefix || f.path.startsWith(`${prefix}/`))
          : all;
        const lowerQuery = query.toLowerCase();
        const matches: Array<{ path: string; line: number; text: string }> = [];
        const MAX_HITS = 50;

        for (const file of scoped) {
          if (matches.length >= MAX_HITS) break;
          if (file.size > 1_048_576) continue;
          let result;
          try {
            result = this.deps.workspaceManager.readFile(scope, ownerId, file.path);
          } catch {
            continue;
          }
          if (isBinaryBuffer(result.buffer)) continue;
          const lines = result.buffer.toString('utf8').split(/\r?\n/);
          for (let i = 0; i < lines.length; i++) {
            if (lines[i].toLowerCase().includes(lowerQuery)) {
              matches.push({
                path: file.path,
                line: i + 1,
                text: lines[i].slice(0, 300),
              });
              if (matches.length >= MAX_HITS) break;
            }
          }
        }

        return {
          matches,
          truncated: matches.length >= MAX_HITS,
        };
      }

      default:
        throw new Error(`Unsupported operationType: ${String(operationType)}`);
    }
  }

  getEditedFilesByMessage(sessionId: string): Record<string, EditedFileSummary[]> {
    const rows = this.deps.db
      .select()
      .from(schema.workspaceFileVersions)
      .where(eq(schema.workspaceFileVersions.sessionId, sessionId))
      .orderBy(asc(schema.workspaceFileVersions.versionNumber))
      .all();

    const byMessage: Record<string, Map<string, EditedFileSummary>> = {};
    for (const row of rows) {
      if (!row.messageId) continue;
      const msgMap = (byMessage[row.messageId] ??= new Map());
      const op = row.operation as WorkspaceMutationOperation;
      const prev = msgMap.get(row.path);
      if (!prev) {
        msgMap.set(row.path, {
          path: row.path,
          operation: op,
          addedLines: row.addedLines,
          removedLines: row.removedLines,
          versionNumber: row.versionNumber,
          messageId: row.messageId,
        });
      } else {
        const mergedOp: WorkspaceMutationOperation =
          op === 'delete' ? 'delete' : prev.operation === 'new' ? 'new' : 'edit';
        msgMap.set(row.path, {
          path: row.path,
          operation: mergedOp,
          addedLines: prev.addedLines + row.addedLines,
          removedLines: prev.removedLines + row.removedLines,
          versionNumber: row.versionNumber,
          messageId: row.messageId,
        });
      }
    }

    const result: Record<string, EditedFileSummary[]> = {};
    for (const [msgId, map] of Object.entries(byMessage)) {
      result[msgId] = [...map.values()];
    }
    return result;
  }

  getFileHistory(sessionId: string, relPath: string): {
    path: string;
    currentContent: string | null;
    exists: boolean;
    versions: WorkspaceFileVersionEntry[];
  } {
    const normPath = normalizeRelPath(relPath);
    const { scope, ownerId } = this.resolveSessionWorkspace(sessionId);

    const rows = this.deps.db
      .select()
      .from(schema.workspaceFileVersions)
      .where(
        and(
          eq(schema.workspaceFileVersions.sessionId, sessionId),
          eq(schema.workspaceFileVersions.path, normPath),
        ),
      )
      .orderBy(desc(schema.workspaceFileVersions.versionNumber))
      .all();

    let currentContent: string | null = null;
    let exists = false;
    try {
      const read = this.deps.workspaceManager.readFile(scope, ownerId, normPath);
      exists = true;
      currentContent = isBinaryBuffer(read.buffer)
        ? '[Binary file]'
        : read.buffer.toString('utf8');
    } catch {
      exists = false;
      currentContent = null;
    }

    const versions: WorkspaceFileVersionEntry[] = rows.map((r) => {
      let hunks: DiffHunk[] = [];
      try {
        const parsed = JSON.parse(r.diffHunksJson);
        if (Array.isArray(parsed)) hunks = parsed;
      } catch {
        hunks = [];
      }
      const operation = r.operation as WorkspaceMutationOperation;
      return {
        id: r.id,
        sessionId: r.sessionId,
        messageId: r.messageId,
        path: r.path,
        versionNumber: r.versionNumber,
        operation,
        beforeContent: r.beforeContent,
        afterContent: r.afterContent,
        hunks,
        patch: buildUnifiedPatch(r.path, hunks, operation),
        addedLines: r.addedLines,
        removedLines: r.removedLines,
        createdAt: r.createdAt,
      };
    });

    return {
      path: normPath,
      currentContent,
      exists,
      versions,
    };
  }
}
