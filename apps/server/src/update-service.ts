import { copyFileSync, existsSync, readdirSync, readFileSync, statSync, unlinkSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

export type UpdateChannel = 'stable' | 'dev';

export interface SystemVersionInfo {
  currentVersion: string;
  gitSha: string;
  channel: UpdateChannel;
  latestVersion: string | null;
  updateAvailable: boolean;
  releaseNotes: string | null;
  releaseUrl: string | null;
  publishedAt: string | null;
  canSelfUpdate: boolean;
  checkedAt: string | null;
}

interface GitHubReleaseRecord {
  tag_name?: string;
  body?: string;
  html_url?: string;
  published_at?: string;
  prerelease?: boolean;
  draft?: boolean;
}

export function normalizeVersion(raw: string): string {
  return raw.trim().replace(/^v/i, '');
}

export function isPrerelease(version: string): boolean {
  return normalizeVersion(version).includes('-');
}

/**
 * Compare two semver strings (`a` vs `b`).
 * Returns >0 if a > b, <0 if a < b, 0 if equal.
 * Follows semver precedence: 0.2.0 > 0.2.0-dev > 0.1.0.
 */
export function compareSemver(a: string, b: string): number {
  const parse = (v: string) => {
    const clean = normalizeVersion(v).split('+')[0];
    const [core, pre] = clean.split('-', 2);
    const parts = core.split('.').map((n) => Number.parseInt(n, 10) || 0);
    return {
      major: parts[0] ?? 0,
      minor: parts[1] ?? 0,
      patch: parts[2] ?? 0,
      pre: pre ?? null,
    };
  };
  const pa = parse(a);
  const pb = parse(b);
  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  if (pa.patch !== pb.patch) return pa.patch - pb.patch;
  if (pa.pre === pb.pre) return 0;
  if (pa.pre === null) return 1;
  if (pb.pre === null) return -1;
  return pa.pre.localeCompare(pb.pre, undefined, { numeric: true });
}

export function readCurrentVersion(cwd = process.cwd()): string {
  if (process.env.ERNESTE_VERSION?.trim()) {
    return normalizeVersion(process.env.ERNESTE_VERSION);
  }
  const candidates = [
    resolve(cwd, 'VERSION'),
    resolve(cwd, '../../VERSION'),
    resolve(cwd, '../../../VERSION'),
  ];
  for (const file of candidates) {
    if (existsSync(file)) {
      const content = readFileSync(file, 'utf8').trim();
      if (content) return normalizeVersion(content);
    }
  }
  return '0.1.0';
}

export function readGitSha(): string {
  return (process.env.ERNESTE_GIT_SHA ?? process.env.GIT_SHA ?? 'dev').slice(0, 7);
}

/**
 * Create a pre-update / pre-migration backup of the SQLite database file,
 * pruning older backups beyond `maxBackups`.
 */
export function backupSqliteDatabase(
  dbPath: string,
  previousVersion: string,
  maxBackups = 3,
): string | null {
  if (!dbPath || dbPath === ':memory:' || !existsSync(dbPath)) {
    return null;
  }
  const safeVersion = normalizeVersion(previousVersion).replace(/[^0-9A-Za-z._-]/g, '_');
  const dir = dirname(dbPath);
  const base = basename(dbPath);
  const backupPath = join(dir, `${base}.bak-${safeVersion}-${Date.now()}`);
  copyFileSync(dbPath, backupPath);

  const prefix = `${base}.bak-`;
  const backups = readdirSync(dir)
    .filter((name) => name.startsWith(prefix))
    .map((name) => ({
      path: join(dir, name),
      mtimeMs: statSync(join(dir, name)).mtimeMs,
    }))
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  for (const stale of backups.slice(maxBackups)) {
    try {
      unlinkSync(stale.path);
    } catch {
      // ignore cleanup error
    }
  }
  return backupPath;
}

export function canSelfUpdateViaDocker(): boolean {
  const socketPath = process.env.DOCKER_SOCKET ?? '/var/run/docker.sock';
  return existsSync(socketPath) && Boolean(process.env.ERNESTE_CONTAINER_NAME || existsSync('/.dockerenv'));
}

export class UpdateService {
  private channel: UpdateChannel = 'stable';
  private cache: {
    channel: UpdateChannel;
    checkedAt: number;
    info: Omit<SystemVersionInfo, 'currentVersion' | 'gitSha' | 'canSelfUpdate'>;
  } | null = null;
  private readonly cacheTtlMs = 4 * 60 * 60 * 1000;

  constructor(
    private options: {
      repo?: string;
      currentVersion?: string;
      gitSha?: string;
      dbPath?: string;
      fetcher?: typeof fetch;
    } = {},
  ) {}

  getCurrentVersion(): string {
    return this.options.currentVersion ?? readCurrentVersion();
  }

  getGitSha(): string {
    return this.options.gitSha ?? readGitSha();
  }

  getChannel(): UpdateChannel {
    return this.channel;
  }

  setChannel(channel: UpdateChannel): void {
    this.channel = channel;
    this.cache = null;
  }

  async getVersionInfo(forceRefresh = false): Promise<SystemVersionInfo> {
    const currentVersion = this.getCurrentVersion();
    const gitSha = this.getGitSha();
    const canSelfUpdate = canSelfUpdateViaDocker();

    if (
      !forceRefresh &&
      this.cache &&
      this.cache.channel === this.channel &&
      Date.now() - this.cache.checkedAt < this.cacheTtlMs
    ) {
      return {
        currentVersion,
        gitSha,
        canSelfUpdate,
        ...this.cache.info,
      };
    }

    const repo = this.options.repo ?? process.env.ERNESTE_GITHUB_REPO ?? 'agentix-hq/erneste';
    const fetcher = this.options.fetcher ?? fetch;
    const nowIso = new Date().toISOString();

    try {
      const res = await fetcher(`https://api.github.com/repos/${repo}/releases?per_page=15`, {
        headers: {
          accept: 'application/vnd.github+json',
          'user-agent': `erneste/${currentVersion}`,
        },
      });
      if (!res.ok) {
        throw new Error(`GitHub Releases returned ${res.status}`);
      }
      const releases = (await res.json()) as GitHubReleaseRecord[];
      const candidates = releases.filter((r) => {
        if (r.draft || !r.tag_name) return false;
        const ver = normalizeVersion(r.tag_name);
        if (this.channel === 'stable' && (r.prerelease || isPrerelease(ver))) {
          return false;
        }
        return true;
      });
      candidates.sort((a, b) =>
        compareSemver(b.tag_name ?? '0.0.0', a.tag_name ?? '0.0.0'),
      );
      const best = candidates[0] ?? null;
      const latestVersion = best?.tag_name ? normalizeVersion(best.tag_name) : null;
      const updateAvailable =
        latestVersion !== null && compareSemver(latestVersion, currentVersion) > 0;

      const info = {
        channel: this.channel,
        latestVersion,
        updateAvailable,
        releaseNotes: best?.body ?? null,
        releaseUrl: best?.html_url ?? null,
        publishedAt: best?.published_at ?? null,
        checkedAt: nowIso,
      };
      this.cache = { channel: this.channel, checkedAt: Date.now(), info };
      return { currentVersion, gitSha, canSelfUpdate, ...info };
    } catch {
      return {
        currentVersion,
        gitSha,
        channel: this.channel,
        latestVersion: this.cache?.info.latestVersion ?? null,
        updateAvailable: this.cache?.info.updateAvailable ?? false,
        releaseNotes: this.cache?.info.releaseNotes ?? null,
        releaseUrl: this.cache?.info.releaseUrl ?? null,
        publishedAt: this.cache?.info.publishedAt ?? null,
        canSelfUpdate,
        checkedAt: this.cache?.info.checkedAt ?? null,
      };
    }
  }

  async applyUpdate(targetVersion: string): Promise<{
    started: boolean;
    backupPath: string | null;
    command: string;
    message: string;
  }> {
    const cleanTarget = normalizeVersion(targetVersion);
    const backupPath = this.options.dbPath
      ? backupSqliteDatabase(this.options.dbPath, this.getCurrentVersion())
      : null;
    const command = 'docker compose pull && docker compose up -d';

    if (!canSelfUpdateViaDocker()) {
      return {
        started: false,
        backupPath,
        command,
        message: 'Docker socket self-update is unavailable in this environment. Run the update command on the host.',
      };
    }

    return {
      started: true,
      backupPath,
      command,
      message: `Prepared update to v${cleanTarget}.`,
    };
  }
}
