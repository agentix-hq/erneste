import { existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

export interface ViewBatchOperation {
  operationType: 'new' | 'edit' | 'delete';
  path: string;
  content?: string;
  oldText?: string;
  newText?: string;
  replaceAll?: boolean;
}

export interface ViewCommitResult {
  ref: string;
  commitSha: string;
  filesChanged: string[];
  treeFiles: Map<string, string>;
}

export interface ViewDraftStatus {
  hasDraft: boolean;
  aheadCount: number;
  draftSha: string | null;
  mainSha: string | null;
}

export interface ViewHistoryEntry {
  sha: string;
  subject: string;
  body: string;
  createdAt: string;
}

export interface ViewBundleResult {
  ok: boolean;
  code?: string;
  errors: string[];
  warnings: string[];
}

const VALID_ID_RE = /^[a-zA-Z0-9._-]+$/;

function assertSafeId(id: string, label: string): string {
  const trimmed = id.trim();
  if (!trimmed || !VALID_ID_RE.test(trimmed) || trimmed === '.' || trimmed === '..') {
    throw new Error(`Invalid ${label}: ${id}`);
  }
  return trimmed;
}

export function normalizeViewPath(raw: string): string {
  const normalized = raw.trim().replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
  if (!normalized) throw new Error('path is required');
  const segments = normalized.split('/');
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..' || seg === '.git') {
      throw new Error(`Invalid view file path: ${raw}`);
    }
  }
  return segments.join('/');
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

async function runGit(
  gitDir: string,
  args: string[],
  stdinText?: string,
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  const proc = Bun.spawn(['git', '--git-dir', gitDir, ...args], {
    stdin: stdinText !== undefined ? new Response(stdinText) : 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Erneste',
      GIT_AUTHOR_EMAIL: 'erneste@local',
      GIT_COMMITTER_NAME: 'Erneste',
      GIT_COMMITTER_EMAIL: 'erneste@local',
    },
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { stdout, stderr, exitCode };
}

async function runGitOrThrow(gitDir: string, args: string[], stdinText?: string): Promise<string> {
  const res = await runGit(gitDir, args, stdinText);
  if (res.exitCode !== 0) {
    throw new Error(`git ${args[0]} failed: ${res.stderr.trim() || res.stdout.trim()}`);
  }
  return res.stdout;
}

interface TreeNode {
  blobs: Map<string, string>;
  dirs: Map<string, TreeNode>;
}

function createTreeNode(): TreeNode {
  return { blobs: new Map(), dirs: new Map() };
}

async function buildGitTree(gitDir: string, node: TreeNode): Promise<string> {
  const entries: string[] = [];
  for (const [name, blobSha] of node.blobs.entries()) {
    entries.push(`100644 blob ${blobSha}\t${name}`);
  }
  for (const [name, child] of node.dirs.entries()) {
    const subTreeSha = await buildGitTree(gitDir, child);
    entries.push(`040000 tree ${subTreeSha}\t${name}`);
  }
  entries.sort();
  const out = await runGitOrThrow(gitDir, ['mktree'], entries.join('\n') + (entries.length ? '\n' : ''));
  return out.trim();
}

/**
 * Manages bare Git repositories (`<viewsRoot>/<viewId>.git`) for Generative UI Views.
 * All reads, edits, and parallel thread drafts (`refs/drafts/<threadId>`) operate
 * directly on Git tree objects with zero working-tree checkouts on disk.
 */
export class ViewGitStore {
  private readonly viewsRoot: string;

  constructor(viewsRoot: string) {
    this.viewsRoot = resolve(viewsRoot);
    mkdirSync(this.viewsRoot, { recursive: true });
  }

  getRepoPath(viewId: string): string {
    const safe = assertSafeId(viewId, 'viewId');
    return join(this.viewsRoot, `${safe}.git`);
  }

  draftRef(threadId: string): string {
    const safe = assertSafeId(threadId, 'threadId');
    return `refs/drafts/${safe}`;
  }

  async ensureRepo(viewId: string): Promise<string> {
    const repoPath = this.getRepoPath(viewId);
    if (!existsSync(repoPath)) {
      mkdirSync(repoPath, { recursive: true });
      await runGitOrThrow(repoPath, ['init', '--bare', '--initial-branch=main']);
    }
    return repoPath;
  }

  repoExists(viewId: string): boolean {
    try {
      return existsSync(this.getRepoPath(viewId));
    } catch {
      return false;
    }
  }

  async resolveRef(viewId: string, ref: string): Promise<string | null> {
    const repoPath = this.getRepoPath(viewId);
    if (!existsSync(repoPath)) return null;
    const res = await runGit(repoPath, ['rev-parse', '--verify', '--quiet', ref]);
    if (res.exitCode !== 0) return null;
    return res.stdout.trim() || null;
  }

  async getEffectiveRef(viewId: string, threadId?: string): Promise<string> {
    if (threadId) {
      const dRef = this.draftRef(threadId);
      if (await this.resolveRef(viewId, dRef)) {
        return dRef;
      }
    }
    return 'refs/heads/main';
  }

  async readTreeFiles(viewId: string, ref = 'refs/heads/main'): Promise<Map<string, string>> {
    const repoPath = this.getRepoPath(viewId);
    const sha = await this.resolveRef(viewId, ref);
    const files = new Map<string, string>();
    if (!sha) return files;

    const lsOut = await runGitOrThrow(repoPath, ['ls-tree', '-r', sha]);
    const lines = lsOut.split('\n').filter((l) => l.trim().length > 0);
    for (const line of lines) {
      const tabIdx = line.indexOf('\t');
      if (tabIdx === -1) continue;
      const meta = line.slice(0, tabIdx).split(/\s+/);
      const blobSha = meta[2];
      const filePath = line.slice(tabIdx + 1);
      if (!blobSha || !filePath) continue;
      const content = await runGitOrThrow(repoPath, ['cat-file', '-p', blobSha]);
      files.set(filePath, content);
    }
    return files;
  }

  async readFile(viewId: string, ref: string, path: string): Promise<string | null> {
    const repoPath = this.getRepoPath(viewId);
    const norm = normalizeViewPath(path);
    const res = await runGit(repoPath, ['show', `${ref}:${norm}`]);
    if (res.exitCode !== 0) return null;
    return res.stdout;
  }

  async commitBatch(
    viewId: string,
    opts: {
      threadId?: string;
      operations: ViewBatchOperation[];
      commitMsg: string;
    },
  ): Promise<ViewCommitResult> {
    if (!Array.isArray(opts.operations) || opts.operations.length === 0) {
      throw new Error('operations must be a non-empty array');
    }
    const commitMsg = opts.commitMsg.trim();
    if (!commitMsg) {
      throw new Error('commitMsg is required');
    }

    const repoPath = await this.ensureRepo(viewId);
    const targetRef = opts.threadId ? this.draftRef(opts.threadId) : 'refs/heads/main';
    const existingTargetSha = await this.resolveRef(viewId, targetRef);
    const mainSha = await this.resolveRef(viewId, 'refs/heads/main');
    const parentSha = existingTargetSha ?? mainSha;

    const files = parentSha ? await this.readTreeFiles(viewId, parentSha) : new Map<string, string>();
    const filesChanged = new Set<string>();

    for (const op of opts.operations) {
      const normPath = normalizeViewPath(op.path);
      if (op.operationType === 'new') {
        if (files.has(normPath)) {
          throw new Error(`File already exists: ${normPath}`);
        }
        if (typeof op.content !== 'string') {
          throw new Error(`content is required for new file: ${normPath}`);
        }
        files.set(normPath, op.content);
        filesChanged.add(normPath);
      } else if (op.operationType === 'edit') {
        const current = files.get(normPath);
        if (current === undefined) {
          throw new Error(`File not found: ${normPath}`);
        }
        if (typeof op.oldText !== 'string' || op.oldText.length === 0) {
          throw new Error(`oldText is required for edit: ${normPath}`);
        }
        if (typeof op.newText !== 'string') {
          throw new Error(`newText is required for edit: ${normPath}`);
        }
        const occurrences = countOccurrences(current, op.oldText);
        if (occurrences === 0) {
          throw new Error(`oldText not found in ${normPath}`);
        }
        if (occurrences > 1 && !op.replaceAll) {
          throw new Error(
            `oldText matched ${occurrences} times in ${normPath}; pass replaceAll=true or provide more context`,
          );
        }
        const next = op.replaceAll
          ? current.split(op.oldText).join(op.newText)
          : current.replace(op.oldText, op.newText);
        files.set(normPath, next);
        filesChanged.add(normPath);
      } else if (op.operationType === 'delete') {
        if (!files.has(normPath)) {
          throw new Error(`File not found: ${normPath}`);
        }
        files.delete(normPath);
        filesChanged.add(normPath);
      } else {
        throw new Error(`Unsupported batch operationType: ${(op as { operationType?: string }).operationType}`);
      }
    }

    const root = createTreeNode();
    for (const [filePath, content] of files.entries()) {
      const blobSha = (await runGitOrThrow(repoPath, ['hash-object', '-w', '--stdin'], content)).trim();
      const parts = filePath.split('/');
      let cursor = root;
      for (let i = 0; i < parts.length - 1; i++) {
        const dirName = parts[i]!;
        let nextDir = cursor.dirs.get(dirName);
        if (!nextDir) {
          nextDir = createTreeNode();
          cursor.dirs.set(dirName, nextDir);
        }
        cursor = nextDir;
      }
      cursor.blobs.set(parts[parts.length - 1]!, blobSha);
    }

    const treeSha = await buildGitTree(repoPath, root);
    const commitArgs = ['commit-tree', treeSha];
    if (parentSha) {
      commitArgs.push('-p', parentSha);
    }
    const commitSha = (await runGitOrThrow(repoPath, commitArgs, `${commitMsg}\n`)).trim();
    await runGitOrThrow(repoPath, ['update-ref', targetRef, commitSha]);

    return {
      ref: targetRef,
      commitSha,
      filesChanged: Array.from(filesChanged),
      treeFiles: files,
    };
  }

  async getDraftStatus(viewId: string, threadId: string): Promise<ViewDraftStatus> {
    const repoPath = this.getRepoPath(viewId);
    const mainSha = await this.resolveRef(viewId, 'refs/heads/main');
    const draftSha = await this.resolveRef(viewId, this.draftRef(threadId));
    if (!draftSha) {
      return { hasDraft: false, aheadCount: 0, draftSha: null, mainSha };
    }
    if (!mainSha) {
      const countOut = await runGitOrThrow(repoPath, ['rev-list', '--count', draftSha]);
      return {
        hasDraft: true,
        aheadCount: Number(countOut.trim()) || 1,
        draftSha,
        mainSha: null,
      };
    }
    if (draftSha === mainSha) {
      return { hasDraft: false, aheadCount: 0, draftSha, mainSha };
    }
    const countOut = await runGitOrThrow(repoPath, ['rev-list', '--count', `${mainSha}..${draftSha}`]);
    const aheadCount = Number(countOut.trim()) || 0;
    return { hasDraft: aheadCount > 0, aheadCount, draftSha, mainSha };
  }

  async squashMergeDraft(
    viewId: string,
    threadId: string,
    opts?: { messageId?: string; summary?: string },
  ): Promise<{ commitSha: string; mainSha: string }> {
    const repoPath = await this.ensureRepo(viewId);
    const dRef = this.draftRef(threadId);
    const draftSha = await this.resolveRef(viewId, dRef);
    if (!draftSha) {
      throw new Error(`No draft found for thread ${threadId}`);
    }
    const mainSha = await this.resolveRef(viewId, 'refs/heads/main');
    const treeSha = (await runGitOrThrow(repoPath, ['rev-parse', `${draftSha}^{tree}`])).trim();

    const summary = opts?.summary?.trim() || `Save version from thread ${threadId}`;
    const trailers = [`Thread-Id: ${threadId}`];
    if (opts?.messageId) {
      trailers.push(`Message-Id: ${opts.messageId}`);
    }
    const message = `${summary}\n\n${trailers.join('\n')}\n`;

    const commitArgs = ['commit-tree', treeSha];
    if (mainSha) {
      commitArgs.push('-p', mainSha);
    }
    const commitSha = (await runGitOrThrow(repoPath, commitArgs, message)).trim();
    await runGitOrThrow(repoPath, ['update-ref', 'refs/heads/main', commitSha]);
    await runGitOrThrow(repoPath, ['update-ref', '-d', dRef]);

    return { commitSha, mainSha: commitSha };
  }

  async discardDraft(viewId: string, threadId: string): Promise<boolean> {
    const repoPath = this.getRepoPath(viewId);
    const dRef = this.draftRef(threadId);
    const draftSha = await this.resolveRef(viewId, dRef);
    if (!draftSha) return false;
    await runGitOrThrow(repoPath, ['update-ref', '-d', dRef]);
    return true;
  }

  async listHistory(
    viewId: string,
    ref = 'refs/heads/main',
    limit = 20,
  ): Promise<ViewHistoryEntry[]> {
    const repoPath = this.getRepoPath(viewId);
    const sha = await this.resolveRef(viewId, ref);
    if (!sha) return [];
    const sep = '\x1f';
    const recSep = '\x1e';
    const out = await runGitOrThrow(repoPath, [
      'log',
      '-n',
      String(limit),
      `--format=%H${sep}%s${sep}%b${sep}%cI${recSep}`,
      sha,
    ]);
    return out
      .split(recSep)
      .map((chunk) => chunk.trim())
      .filter(Boolean)
      .map((chunk) => {
        const [commitSha = '', subject = '', body = '', createdAt = ''] = chunk.split(sep);
        return { sha: commitSha, subject, body: body.trim(), createdAt };
      });
  }
}

/**
 * Bundles a View's React/TSX files directly from an in-memory Git tree map using
 * Bun.build's virtual plugin API (zero disk checkout). Externals (`react`, `react-dom`,
 * `lucide-react`, `@erneste/ui`) are resolved by the sandboxed iframe runtime.
 */
export async function bundleViewFromTree(
  files: Map<string, string>,
  entryPath = 'App.tsx',
): Promise<ViewBundleResult> {
  if (!files.has(entryPath)) {
    return {
      ok: false,
      errors: [`Entry file not found in View tree: ${entryPath}`],
      warnings: [],
    };
  }

  const EXTERNALS = new Set([
    'react',
    'react/jsx-runtime',
    'react/jsx-dev-runtime',
    'react-dom',
    'react-dom/client',
    'lucide-react',
    '@erneste/ui',
  ]);

  const virtualFiles: Record<string, string> = {};
  for (const [relPath, contents] of files.entries()) {
    virtualFiles[`/virtual/${relPath}`] = contents;
  }

  try {
    const result = await Bun.build({
      entrypoints: [`/virtual/${entryPath}`],
      files: virtualFiles,
      target: 'browser',
      format: 'esm',
      minify: false,
      sourcemap: 'none',
      jsx: {
        runtime: 'classic',
        factory: 'React.createElement',
        fragment: 'React.Fragment',
      },
      external: Array.from(EXTERNALS),
      plugins: [
        {
          name: 'erneste-view-resolve-ext',
          setup(build) {
            build.onResolve({ filter: /^\.\.?\// }, (args) => {
              const importerDir = args.importer
                .replace(/^\/virtual\//, '')
                .split('/')
                .slice(0, -1);
              const stack = [...importerDir];
              for (const part of args.path.split('/')) {
                if (!part || part === '.') continue;
                if (part === '..') stack.pop();
                else stack.push(part);
              }
              const base = stack.join('/');
              for (const candidate of [
                base,
                `${base}.tsx`,
                `${base}.ts`,
                `${base}.jsx`,
                `${base}.js`,
                `${base}/index.tsx`,
                `${base}/index.ts`,
              ]) {
                if (files.has(candidate)) {
                  return { path: `/virtual/${candidate}` };
                }
              }
              return undefined;
            });
          },
        },
      ],
    });

    const warnings = result.logs
      .filter((l) => l.level === 'warning')
      .map((l) => l.message);
    const errors = result.logs
      .filter((l) => l.level === 'error')
      .map((l) => l.message);

    if (!result.success || result.outputs.length === 0) {
      return {
        ok: false,
        errors: errors.length > 0 ? errors : ['View bundle failed with unknown error'],
        warnings,
      };
    }

    const code = await result.outputs[0]!.text();
    return { ok: true, code, errors: [], warnings };
  } catch (err) {
    const agg = err as { errors?: Array<{ message?: string }> };
    if (Array.isArray(agg?.errors) && agg.errors.length > 0) {
      return {
        ok: false,
        errors: agg.errors.map((e) => e?.message ?? String(e)),
        warnings: [],
      };
    }
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, errors: [message], warnings: [] };
  }
}
