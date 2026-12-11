import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import {
  basename,
  dirname,
  extname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from "node:path";

export type WorkspaceScope = "project" | "session";

export interface WorkspaceManagerOptions {
  dataDir: string;
}

export interface WorkspaceFileEntry {
  path: string;
  name: string;
  size: number;
  mimeType: string;
  updatedAt: string;
  scope: WorkspaceScope;
  ownerId: string;
}

export interface WorkspaceReadResult {
  buffer: Buffer;
  size: number;
  mimeType: string;
  name: string;
}

const SAFE_ID_REGEX = /^[a-zA-Z0-9._-]+$/;

const MIME_TYPES: Record<string, string> = {
  ".txt": "text/plain",
  ".md": "text/markdown",
  ".markdown": "text/markdown",
  ".json": "application/json",
  ".jsonl": "application/x-ndjson",
  ".yaml": "application/yaml",
  ".yml": "application/yaml",
  ".toml": "application/toml",
  ".xml": "application/xml",
  ".html": "text/html",
  ".htm": "text/html",
  ".css": "text/css",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".cjs": "text/javascript",
  ".ts": "text/typescript",
  ".tsx": "text/typescript",
  ".jsx": "text/javascript",
  ".py": "text/x-python",
  ".go": "text/x-go",
  ".rs": "text/x-rust",
  ".sh": "text/x-shellscript",
  ".csv": "text/csv",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
  ".zip": "application/zip",
  ".gz": "application/gzip",
  ".tar": "application/x-tar",
};

export function inferMimeType(filename: string): string {
  const ext = extname(filename).toLowerCase();
  return MIME_TYPES[ext] ?? "application/octet-stream";
}

function validateScope(scope: WorkspaceScope): "projects" | "sessions" {
  if (scope === "project") return "projects";
  if (scope === "session") return "sessions";
  throw new Error(`Invalid workspace scope: ${String(scope)}`);
}

export function validateWorkspaceOwnerId(ownerId: string): void {
  if (
    typeof ownerId !== "string" ||
    ownerId.length === 0 ||
    ownerId === "." ||
    ownerId === ".." ||
    ownerId.includes("\0") ||
    ownerId.includes("/") ||
    ownerId.includes("\\") ||
    !SAFE_ID_REGEX.test(ownerId)
  ) {
    throw new Error(`Invalid workspace owner ID: ${JSON.stringify(ownerId)}`);
  }
}

function isContainedWithin(targetPath: string, rootPath: string): boolean {
  const normalizedRoot = rootPath.endsWith(sep) ? rootPath : rootPath + sep;
  return targetPath.startsWith(normalizedRoot);
}

function resolveCanonicalPath(targetPath: string): string {
  if (existsSync(targetPath)) {
    return realpathSync(targetPath);
  }

  // Check if targetPath itself is a broken symlink
  try {
    const stat = lstatSync(targetPath);
    if (stat.isSymbolicLink()) {
      throw new Error("Path is a broken symlink");
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
      throw err;
    }
  }

  // Walk up to the nearest existing ancestor
  const missingSegments: string[] = [];
  let current = targetPath;
  while (!existsSync(current)) {
    const parent = dirname(current);
    if (parent === current) {
      break;
    }
    missingSegments.unshift(basename(current));
    current = parent;
  }

  const realAncestor = existsSync(current) ? realpathSync(current) : resolve(current);
  return resolve(realAncestor, ...missingSegments);
}

export class WorkspaceManager {
  private readonly dataDir: string;

  constructor(options: WorkspaceManagerOptions | string) {
    const dir = typeof options === "string" ? options : options.dataDir;
    if (!dir || typeof dir !== "string") {
      throw new Error("WorkspaceManager requires a valid dataDir");
    }
    this.dataDir = resolve(dir);
  }

  getWorkspacePath(scope: WorkspaceScope, ownerId: string): string {
    const scopeDir = validateScope(scope);
    validateWorkspaceOwnerId(ownerId);
    return join(this.dataDir, "workspaces", scopeDir, ownerId);
  }

  ensureWorkspace(scope: WorkspaceScope, ownerId: string): string {
    const wsPath = this.getWorkspacePath(scope, ownerId);
    mkdirSync(wsPath, { recursive: true });
    return wsPath;
  }

  removeWorkspace(scope: WorkspaceScope, ownerId: string): void {
    const wsPath = this.getWorkspacePath(scope, ownerId);
    rmSync(wsPath, { recursive: true, force: true });
  }

  resolveSafePath(scope: WorkspaceScope, ownerId: string, relPath: string): string {
    const wsPath = this.getWorkspacePath(scope, ownerId);

    if (typeof relPath !== "string" || relPath.length === 0) {
      throw new Error("Relative path must be a non-empty string");
    }
    if (relPath.includes("\0")) {
      throw new Error("Path contains null byte");
    }
    if (isAbsolute(relPath) || relPath.startsWith("/") || relPath.startsWith("\\")) {
      throw new Error("Absolute paths are not allowed");
    }

    const rootRealPath = resolveCanonicalPath(wsPath);
    const candidate = resolve(rootRealPath, relPath);

    if (!isContainedWithin(candidate, rootRealPath)) {
      throw new Error(`Path escapes workspace root: ${relPath}`);
    }

    const canonicalTarget = resolveCanonicalPath(candidate);
    if (!isContainedWithin(canonicalTarget, rootRealPath)) {
      throw new Error(`Canonical path escapes workspace root: ${relPath}`);
    }

    return canonicalTarget;
  }

  listFiles(scope: WorkspaceScope, ownerId: string): WorkspaceFileEntry[] {
    const wsPath = this.getWorkspacePath(scope, ownerId);
    if (!existsSync(wsPath)) {
      return [];
    }

    const rootRealPath = realpathSync(wsPath);
    const entries: WorkspaceFileEntry[] = [];
    const visitedDirs = new Set<string>([rootRealPath]);

    const walk = (currentDir: string) => {
      const dirEntries = readdirSync(currentDir, { withFileTypes: true });
      for (const entry of dirEntries) {
        const fullPath = join(currentDir, entry.name);
        let resolvedPath = fullPath;

        if (entry.isSymbolicLink()) {
          try {
            resolvedPath = realpathSync(fullPath);
          } catch {
            // Skip broken symlinks
            continue;
          }
          if (!isContainedWithin(resolvedPath, rootRealPath)) {
            // Skip symlinks pointing outside workspace
            continue;
          }
          const targetStat = statSync(resolvedPath);
          if (targetStat.isDirectory()) {
            if (!visitedDirs.has(resolvedPath)) {
              visitedDirs.add(resolvedPath);
              walk(resolvedPath);
            }
          } else if (targetStat.isFile()) {
            const relPosix = relative(rootRealPath, fullPath).split(sep).join("/");
            entries.push({
              path: relPosix,
              name: entry.name,
              size: targetStat.size,
              mimeType: inferMimeType(entry.name),
              updatedAt: targetStat.mtime.toISOString(),
              scope,
              ownerId,
            });
          }
          continue;
        }

        if (entry.isDirectory()) {
          const dirReal = realpathSync(fullPath);
          if (isContainedWithin(dirReal, rootRealPath) && !visitedDirs.has(dirReal)) {
            visitedDirs.add(dirReal);
            walk(fullPath);
          }
        } else if (entry.isFile()) {
          const fileStat = statSync(fullPath);
          const relPosix = relative(rootRealPath, fullPath).split(sep).join("/");
          entries.push({
            path: relPosix,
            name: entry.name,
            size: fileStat.size,
            mimeType: inferMimeType(entry.name),
            updatedAt: fileStat.mtime.toISOString(),
            scope,
            ownerId,
          });
        }
      }
    };

    walk(rootRealPath);
    entries.sort((a, b) => a.path.localeCompare(b.path));
    return entries;
  }

  readFile(scope: WorkspaceScope, ownerId: string, relPath: string): WorkspaceReadResult {
    const safePath = this.resolveSafePath(scope, ownerId, relPath);
    const buffer = readFileSync(safePath);
    const name = basename(safePath);
    return {
      buffer,
      size: buffer.byteLength,
      mimeType: inferMimeType(name),
      name,
    };
  }

  writeFile(
    scope: WorkspaceScope,
    ownerId: string,
    relPath: string,
    data: Buffer | Uint8Array | string,
  ): WorkspaceFileEntry {
    const wsPath = this.ensureWorkspace(scope, ownerId);
    const safePath = this.resolveSafePath(scope, ownerId, relPath);
    mkdirSync(dirname(safePath), { recursive: true });
    writeFileSync(safePath, data);

    const rootRealPath = realpathSync(wsPath);
    const fileRealPath = realpathSync(safePath);
    const fileStat = statSync(fileRealPath);
    const relPosix = relative(rootRealPath, fileRealPath).split(sep).join("/");
    const name = basename(fileRealPath);

    return {
      path: relPosix,
      name,
      size: fileStat.size,
      mimeType: inferMimeType(name),
      updatedAt: fileStat.mtime.toISOString(),
      scope,
      ownerId,
    };
  }

  deleteFile(scope: WorkspaceScope, ownerId: string, relPath: string): boolean {
    const safePath = this.resolveSafePath(scope, ownerId, relPath);
    if (!existsSync(safePath)) {
      return false;
    }
    if (!statSync(safePath).isFile()) {
      throw new Error("Cannot delete a directory; path must be a file");
    }
    unlinkSync(safePath);
    return true;
  }
}
