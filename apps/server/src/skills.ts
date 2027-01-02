import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative } from 'node:path';
import { promisify } from 'node:util';
import { and, eq, inArray } from 'drizzle-orm';
import { decryptSecret, encryptSecret } from '@erneste/mcp-gateway';
import type {
  ContextTier,
  Skill,
  SkillAssignmentOwnerType,
  SkillDiffEntry,
  SkillSource,
  SkillSourceKind,
  SkillUpdateCheck,
} from '@erneste/shared';
import type { ErnesteDb } from './db';
import { skillAssignments, skillOptOuts, skills, skillSources } from './db/schema';

const execFileAsync = promisify(execFile);

const MANUAL_SOURCE_ID = 'source-manual';
export const BUILTIN_SOURCE_ID = 'source-builtin';
export const BUILTIN_CREATE_DOCUMENT_SKILL_ID = 'builtin:create_document';
export const BUILTIN_VIEWS_SKILL_ID = 'builtin:views';
export const BUILTIN_BROWSER_SKILL_ID = 'builtin:browser';
const VALID_TIERS = new Set<ContextTier>(['compact', 'standard', 'full']);
const BUILTIN_TIMESTAMP = '2026-01-01T00:00:00.000Z';

const VIEWS_SKILL_CONTENT = `---
name: Generative UI Views
slug: views
description: Create and iterate on interactive React Views and live Code Mode mini-apps using view_quickdraft and workspace_file.
minContextTier: compact
associatedTools:
  - view_quickdraft
  - workspace_file
---

# Generative UI Views

Use **Views** for interactive dashboards, charts, calculators, and live data-backed mini-apps rendered in Erneste's sandboxed React iframe.

## 1. Creating a View (\`view_quickdraft\`)
Call \`view_quickdraft\` with:
- \`title\`: Short descriptive title
- \`appTsx\`: Standard React/TSX component (\`export default function App({ data, inputs, setInput, refresh }) { ... }\`)
- \`queryTs\` *(optional)*: Server-side Code Mode script that calls \`await mcp.call(toolName, args)\` (with \`inputs\` in scope) and returns JSON data.
- \`inputs\` *(optional)*: Default input values object.

## 2. Iterating on a View (\`workspace_file\` with \`workspaceId\`)
Once created, edit the View's bare Git-tree workspace using \`workspace_file\` with \`workspaceId: "<viewId>"\`:
- Use \`operationType: "batch"\` with \`operations: [{ operationType: "edit"|"new"|"delete", path, ... }]\` and \`commitMsg\` for atomic multi-file edits.
- Edits commit to your thread's isolated draft ref (\`refs/drafts/<threadId>\`) and return instant bundle/compile feedback. The user approves changes non-blockingly via **Save Version** in the View top bar.

## 3. Pre-Bundled \`@erneste/ui\` Components
Import from \`@erneste/ui\` (styled with Erneste's \`DESIGN.md\` CSS variables):
- \`Card({ title?, subtitle?, actions?, children })\`
- \`Metric({ label, value, delta?, tone?: 'default'|'success'|'warning'|'danger' })\`
- \`Badge({ children, tone?: 'default'|'accent'|'success'|'warning'|'danger' })\`
- \`Table({ columns: [{ key, label, align? }], rows: Record<string, unknown>[] })\`
- \`BarChart({ data: [{ label, value, color? }], max? })\`
- \`Button({ children, onClick, variant?: 'primary'|'secondary'|'ghost' })\`
- \`Tabs({ items: [{ id, label, content }], activeId?, onChange? })\`
`;

const CREATE_DOCUMENT_CONTENT = `---
name: Create Document
slug: create_document
description: Create and edit Markdown (.md) documents in the session workspace using workspace_file.
minContextTier: compact
---

# Create Document

When creating a standalone document, report, note, spec, or draft for the user:

1. Create a Markdown (\`.md\`) file in the current session workspace using \`workspace_file\` with \`operationType: "new"\` instead of pasting the entire document only into chat.
2. Create one file per document with a descriptive kebab-case filename (for example, \`architecture-overview.md\` or \`meeting-notes.md\`) and clear Markdown headings.
3. When updating or referencing an existing workspace document, use \`workspace_file\` with \`operationType: "read"\`, \`"edit"\` (search-and-replace), \`"searchFilename"\`, or \`"searchFileContents"\`.
4. In your chat response, briefly summarize what you created or updated and cite the workspace file path(s).
`;

const BROWSER_SKILL_CONTENT = `---
name: Built-in Browser
slug: browser
description: Browse web pages using Erneste's built-in server browser with accessibility-tree-first perception and Browser Control Transfer.
minContextTier: compact
---

# Built-in Browser

When using the built-in server browser (\`browser_*\` tools):

1. Start with \`browser_open\` (supports \`reuseExistingTab\`, \`background\`, and named \`profileId\`) or \`browser_status\` to check open tabs.
2. Prefer **accessibility-tree-first perception**: call \`browser_snapshot\` to inspect page content and get ephemeral \`aria-ref\` locators (e.g. \`e12\`) before calling \`browser_act\`. Pass \`includeImage: true\` only when visual layout matters, or \`save: true\` to archive to the Library.
3. Ephemeral \`aria-ref\` locators are invalidated on navigation, a new snapshot, or **Browser Control Transfer**—always re-snapshot after navigation or control transfer.
4. Use \`browser_wait_for\` after actions that trigger async loading, \`browser_dialog\` for JS alert/confirm/prompt dialogs, \`browser_resize\` (\`fill\`, \`freeform\`, or presets), and \`browser_set_appearance\` for light/dark emulation.
5. \`browser_act\` supports human-like pacing (\`humanLike: true\`, optional \`delayMs\`) when interacting with realistic UIs.
6. **Browser Control Transfer (user-only auth)**: If you encounter a login wall, 2FA prompt, HTTP Basic/Digest Auth challenge, or CAPTCHA, never attempt to guess credentials or bypass it. Call \`browser_request_handoff\` with a clear reason so the user can click **Take Over** in the right panel, complete the step, and click **Hand Back**.
7. High-risk actions (\`browser_evaluate\`, \`browser_download\`) are \`ask\`/\`deny\` by default and respect the active **Tool Policy** and Composer mode.
8. Close tabs you no longer need with \`browser_close\`.
`;

export const BUILTIN_SKILLS: readonly Skill[] = [
  {
    id: BUILTIN_CREATE_DOCUMENT_SKILL_ID,
    sourceId: BUILTIN_SOURCE_ID,
    slug: 'create_document',
    name: 'Create Document',
    description: 'Create and edit Markdown (.md) documents in the session workspace using workspace_file.',
    content: CREATE_DOCUMENT_CONTENT,
    sourcePath: null,
    minContextTier: 'compact',
    pinnedCommit: null,
    isBuiltin: true,
    createdAt: BUILTIN_TIMESTAMP,
    updatedAt: BUILTIN_TIMESTAMP,
  },
  {
    id: BUILTIN_VIEWS_SKILL_ID,
    sourceId: BUILTIN_SOURCE_ID,
    slug: 'views',
    name: 'Generative UI Views',
    description: 'Create and iterate on interactive React Views and live Code Mode mini-apps using view_quickdraft and workspace_file.',
    content: VIEWS_SKILL_CONTENT,
    sourcePath: null,
    minContextTier: 'compact',
    pinnedCommit: null,
    isBuiltin: true,
    createdAt: BUILTIN_TIMESTAMP,
    updatedAt: BUILTIN_TIMESTAMP,
  },
  {
    id: BUILTIN_BROWSER_SKILL_ID,
    sourceId: BUILTIN_SOURCE_ID,
    slug: 'browser',
    name: 'Built-in Browser',
    description: 'Browse web pages using Erneste\'s built-in server browser with accessibility-tree-first perception and Browser Control Transfer.',
    content: BROWSER_SKILL_CONTENT,
    sourcePath: null,
    minContextTier: 'compact',
    pinnedCommit: null,
    isBuiltin: true,
    createdAt: BUILTIN_TIMESTAMP,
    updatedAt: BUILTIN_TIMESTAMP,
  },
];

const BUILTIN_SKILL_IDS = new Set(BUILTIN_SKILLS.map((s) => s.id));

export function isBuiltinSkillId(id: string): boolean {
  return BUILTIN_SKILL_IDS.has(id);
}

export function isSkillEligibleForTier(skillTier: ContextTier, sessionTier: ContextTier): boolean {
  if (sessionTier === 'full') return true;
  if (sessionTier === 'standard') return skillTier === 'compact' || skillTier === 'standard';
  return skillTier === 'compact';
}

export interface ParsedSkillMarkdown {
  name: string;
  slug: string;
  description: string;
  minContextTier: ContextTier;
  content: string;
  hasFrontmatter: boolean;
}

export function normalizeSkillSlug(raw: string, fallback = 'skill'): string {
  const normalized = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
  return normalized || fallback;
}

function parseFrontmatter(raw: string): { meta: Record<string, string>; body: string; hasFrontmatter: boolean } {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) return { meta: {}, body: raw, hasFrontmatter: false };

  const meta: Record<string, string> = {};
  for (const line of match[1].split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx <= 0) continue;
    const key = trimmed.slice(0, colonIdx).trim();
    let value = trimmed.slice(colonIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    meta[key] = value;
  }

  return { meta, body: match[2], hasFrontmatter: true };
}

function extractFirstHeading(body: string): string | null {
  for (const line of body.split(/\r?\n/)) {
    const match = line.match(/^#\s+(.+?)\s*$/);
    if (match) return match[1].trim();
  }
  return null;
}

function extractFirstParagraph(body: string): string {
  const lines = body.split(/\r?\n/);
  const paragraph: string[] = [];
  let inCodeFence = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('```')) {
      inCodeFence = !inCodeFence;
      if (paragraph.length > 0) break;
      continue;
    }
    if (inCodeFence) continue;
    if (!trimmed) {
      if (paragraph.length > 0) break;
      continue;
    }
    if (trimmed.startsWith('#')) {
      if (paragraph.length > 0) break;
      continue;
    }
    paragraph.push(trimmed);
  }

  return paragraph.join(' ');
}

export function parseSkillMarkdown(raw: string, fallbackSlug?: string): ParsedSkillMarkdown {
  const { meta, body, hasFrontmatter } = parseFrontmatter(raw);
  const heading = extractFirstHeading(body);
  const name = (meta.name || heading || fallbackSlug || 'Untitled Skill').trim();
  const slug = normalizeSkillSlug(meta.slug || fallbackSlug || name, 'skill');
  const description = (meta.description || extractFirstParagraph(body) || '').trim();
  const rawTier = (meta.minContextTier || meta.min_context_tier || 'standard').trim().toLowerCase();
  const minContextTier: ContextTier = VALID_TIERS.has(rawTier as ContextTier)
    ? (rawTier as ContextTier)
    : 'standard';

  return {
    name,
    slug,
    description,
    minContextTier,
    content: raw,
    hasFrontmatter,
  };
}

type DiffOp = { type: 'equal' | 'delete' | 'insert'; line: string };

function diffLines(oldLines: string[], newLines: string[]): DiffOp[] {
  const n = oldLines.length;
  const m = newLines.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));

  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (oldLines[i] === newLines[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const ops: DiffOp[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (oldLines[i] === newLines[j]) {
      ops.push({ type: 'equal', line: oldLines[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      ops.push({ type: 'delete', line: oldLines[i] });
      i++;
    } else {
      ops.push({ type: 'insert', line: newLines[j] });
      j++;
    }
  }
  while (i < n) {
    ops.push({ type: 'delete', line: oldLines[i++] });
  }
  while (j < m) {
    ops.push({ type: 'insert', line: newLines[j++] });
  }
  return ops;
}

export function generateUnifiedDiff(oldText: string, newText: string, path: string): string {
  if (oldText === newText) return '';

  const splitLines = (text: string): string[] => {
    if (!text) return [];
    const lines = text.replace(/\r\n/g, '\n').split('\n');
    if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
    return lines;
  };

  const oldLines = splitLines(oldText);
  const newLines = splitLines(newText);
  const ops = diffLines(oldLines, newLines);

  const header = [`--- a/${path}`, `+++ b/${path}`];
  const body: string[] = [];
  let oldCount = 0;
  let newCount = 0;

  for (const op of ops) {
    if (op.type === 'equal') {
      body.push(` ${op.line}`);
      oldCount++;
      newCount++;
    } else if (op.type === 'delete') {
      body.push(`-${op.line}`);
      oldCount++;
    } else {
      body.push(`+${op.line}`);
      newCount++;
    }
  }

  const oldStart = oldCount === 0 ? 0 : 1;
  const newStart = newCount === 0 ? 0 : 1;
  return [...header, `@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`, ...body].join('\n');
}

interface DiscoveredSkill {
  sourcePath: string;
  parsed: ParsedSkillMarkdown;
}

async function discoverSkillsInRepo(repoDir: string): Promise<DiscoveredSkill[]> {
  const discovered: DiscoveredSkill[] = [];

  async function walk(currentDir: string): Promise<void> {
    const entries = await readdir(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === '.git' || entry.name === 'node_modules') continue;
      const fullPath = join(currentDir, entry.name);
      if (entry.isDirectory()) {
        await walk(fullPath);
        continue;
      }
      if (!entry.isFile() || !entry.name.endsWith('.md')) continue;

      const relPath = relative(repoDir, fullPath).replace(/\\/g, '/');
      const isSkillFile = entry.name === 'SKILL.md';
      const raw = await readFile(fullPath, 'utf8');

      let fallbackSlug: string;
      if (isSkillFile) {
        const parentDir = basename(dirname(fullPath));
        fallbackSlug = parentDir && parentDir !== basename(repoDir) ? parentDir : 'root-skill';
      } else {
        fallbackSlug = basename(entry.name, '.md');
      }

      const parsed = parseSkillMarkdown(raw, fallbackSlug);
      if (isSkillFile || parsed.hasFrontmatter) {
        discovered.push({ sourcePath: relPath, parsed });
      }
    }
  }

  await walk(repoDir);
  discovered.sort((a, b) => a.sourcePath.localeCompare(b.sourcePath));
  return discovered;
}

function sanitizeGitError(err: unknown, token?: string | null): Error {
  const rawMessage = err instanceof Error ? err.message : String(err);
  const safeMessage = token ? rawMessage.split(token).join('[REDACTED]') : rawMessage;
  return new Error(`Git operation failed: ${safeMessage}`);
}

async function withClonedRepo<T>(
  repoUrl: string,
  branch: string | null | undefined,
  token: string | null | undefined,
  allowInsecureCerts: boolean,
  fn: (repoDir: string, headCommit: string) => Promise<T>,
): Promise<T> {
  const workDir = await mkdtemp(join(tmpdir(), 'erneste-skills-'));
  const repoDir = join(workDir, 'repo');
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_TERMINAL_PROMPT: '0',
    ...(allowInsecureCerts ? { GIT_SSL_NO_VERIFY: 'true' } : {}),
  };

  try {
    const cloneArgs = ['clone', '--depth', '1'];
    if (branch && branch.trim()) {
      cloneArgs.push('--branch', branch.trim());
    }

    if (token && token.trim()) {
      const askPassPath = join(workDir, 'askpass.sh');
      await writeFile(
        askPassPath,
        '#!/bin/sh\ncase "$1" in\n  *Username*) echo "x-access-token" ;;\n  *) echo "$ERNESTE_GIT_TOKEN" ;;\nesac\n',
        { mode: 0o700 },
      );
      env.GIT_ASKPASS = askPassPath;
      env.ERNESTE_GIT_TOKEN = token.trim();
    }

    cloneArgs.push(repoUrl, repoDir);
    await execFileAsync('git', cloneArgs, { env });
    const { stdout } = await execFileAsync('git', ['-C', repoDir, 'rev-parse', 'HEAD'], { env });
    const headCommit = stdout.trim();
    return await fn(repoDir, headCommit);
  } catch (err) {
    throw sanitizeGitError(err, token);
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}

function toSkillSource(row: typeof skillSources.$inferSelect): SkillSource {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind as SkillSourceKind,
    repoUrl: row.repoUrl ?? null,
    branch: row.branch ?? null,
    allowInsecureCerts: Boolean(row.allowInsecureCerts),
    hasToken: Boolean(row.encryptedToken),
    pinnedCommit: row.pinnedCommit ?? null,
    latestCommit: row.latestCommit ?? null,
    lastCheckedAt: row.lastCheckedAt ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toSkill(row: typeof skills.$inferSelect): Skill {
  return {
    id: row.id,
    sourceId: row.sourceId,
    slug: row.slug,
    name: row.name,
    description: row.description,
    content: row.content,
    sourcePath: row.sourcePath ?? null,
    minContextTier: (VALID_TIERS.has(row.minContextTier as ContextTier)
      ? row.minContextTier
      : 'standard') as ContextTier,
    pinnedCommit: row.pinnedCommit ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export interface CreateGitSourceInput {
  name: string;
  repoUrl: string;
  branch?: string | null;
  token?: string | null;
  allowInsecureCerts?: boolean;
}

export interface ImportManualSkillInput {
  name?: string;
  slug?: string;
  description?: string;
  content: string;
  minContextTier?: ContextTier;
}

export class SkillsService {
  constructor(
    private readonly db: ErnesteDb,
    private readonly encryptionKey: Uint8Array,
  ) {}

  listSources(): SkillSource[] {
    return this.db.select().from(skillSources).all().map(toSkillSource);
  }

  async createGitSource(input: CreateGitSourceInput): Promise<{ source: SkillSource; skills: Skill[] }> {
    const now = new Date().toISOString();
    const sourceId = `src-${randomUUID()}`;
    const encryptedToken = input.token?.trim()
      ? encryptSecret(input.token.trim(), this.encryptionKey)
      : null;

    const allowInsecureCerts = Boolean(input.allowInsecureCerts);
    return withClonedRepo(input.repoUrl, input.branch, input.token, allowInsecureCerts, async (repoDir, headCommit) => {
      const discovered = await discoverSkillsInRepo(repoDir);

      this.db
        .insert(skillSources)
        .values({
          id: sourceId,
          name: input.name.trim(),
          kind: 'git',
          repoUrl: input.repoUrl.trim(),
          branch: input.branch?.trim() || null,
          allowInsecureCerts,
          encryptedToken,
          pinnedCommit: headCommit,
          latestCommit: headCommit,
          lastCheckedAt: now,
          createdAt: now,
          updatedAt: now,
        })
        .run();

      const insertedSkills: Skill[] = [];
      const seenSlugs = new Set<string>();
      for (const item of discovered) {
        let slug = item.parsed.slug;
        let suffix = 2;
        while (seenSlugs.has(slug)) {
          slug = `${item.parsed.slug}-${suffix++}`;
        }
        seenSlugs.add(slug);

        const row = {
          id: `skill-${randomUUID()}`,
          sourceId,
          slug,
          name: item.parsed.name,
          description: item.parsed.description,
          content: item.parsed.content,
          sourcePath: item.sourcePath,
          minContextTier: item.parsed.minContextTier,
          pinnedCommit: headCommit,
          createdAt: now,
          updatedAt: now,
        };
        this.db.insert(skills).values(row).run();
        insertedSkills.push(toSkill(row));
      }

      const sourceRow = this.db.select().from(skillSources).where(eq(skillSources.id, sourceId)).get()!;
      return { source: toSkillSource(sourceRow), skills: insertedSkills };
    });
  }

  deleteSource(id: string): void {
    const sourceSkills = this.db.select().from(skills).where(eq(skills.sourceId, id)).all();
    const skillIds = sourceSkills.map((s) => s.id);
    if (skillIds.length > 0) {
      this.db.delete(skillAssignments).where(inArray(skillAssignments.skillId, skillIds)).run();
      this.db.delete(skills).where(eq(skills.sourceId, id)).run();
    }
    this.db.delete(skillSources).where(eq(skillSources.id, id)).run();
  }

  async checkSourceUpdates(id: string): Promise<SkillUpdateCheck> {
    const source = this.db.select().from(skillSources).where(eq(skillSources.id, id)).get();
    if (!source) throw new Error(`Skill source not found: ${id}`);
    if (source.kind !== 'git' || !source.repoUrl) {
      return {
        sourceId: source.id,
        hasUpdate: false,
        pinnedCommit: source.pinnedCommit ?? null,
        latestCommit: source.latestCommit ?? null,
        diffs: [],
      };
    }

    const token = source.encryptedToken
      ? decryptSecret(source.encryptedToken, this.encryptionKey)
      : null;

    return withClonedRepo(source.repoUrl, source.branch, token, Boolean(source.allowInsecureCerts), async (repoDir, latestCommit) => {
      const now = new Date().toISOString();
      const existingSkills = this.db.select().from(skills).where(eq(skills.sourceId, id)).all();
      const existingBySlug = new Map(existingSkills.map((s) => [s.slug, s]));
      const discovered = await discoverSkillsInRepo(repoDir);

      const discoveredBySlug = new Map<string, DiscoveredSkill>();
      for (const item of discovered) {
        let slug = item.parsed.slug;
        let suffix = 2;
        while (discoveredBySlug.has(slug)) {
          slug = `${item.parsed.slug}-${suffix++}`;
        }
        discoveredBySlug.set(slug, item);
      }

      const diffs: SkillDiffEntry[] = [];
      for (const [slug, item] of discoveredBySlug) {
        const existing = existingBySlug.get(slug);
        if (!existing) {
          diffs.push({
            slug,
            sourcePath: item.sourcePath,
            status: 'added',
            diff: generateUnifiedDiff('', item.parsed.content, item.sourcePath),
          });
        } else if (existing.content !== item.parsed.content) {
          diffs.push({
            slug,
            sourcePath: item.sourcePath,
            status: 'modified',
            diff: generateUnifiedDiff(existing.content, item.parsed.content, item.sourcePath),
          });
        }
      }

      for (const [slug, existing] of existingBySlug) {
        if (!discoveredBySlug.has(slug)) {
          const path = existing.sourcePath ?? `${slug}.md`;
          diffs.push({
            slug,
            sourcePath: path,
            status: 'removed',
            diff: generateUnifiedDiff(existing.content, '', path),
          });
        }
      }

      this.db
        .update(skillSources)
        .set({
          latestCommit,
          lastCheckedAt: now,
          updatedAt: now,
        })
        .where(eq(skillSources.id, id))
        .run();

      return {
        sourceId: source.id,
        hasUpdate: source.pinnedCommit !== latestCommit || diffs.length > 0,
        pinnedCommit: source.pinnedCommit ?? null,
        latestCommit,
        diffs,
      };
    });
  }

  async applySourceUpdate(id: string): Promise<{ source: SkillSource; skills: Skill[] }> {
    const source = this.db.select().from(skillSources).where(eq(skillSources.id, id)).get();
    if (!source) throw new Error(`Skill source not found: ${id}`);
    if (source.kind !== 'git' || !source.repoUrl) {
      throw new Error(`Skill source ${id} is not a git source`);
    }

    const token = source.encryptedToken
      ? decryptSecret(source.encryptedToken, this.encryptionKey)
      : null;

    return withClonedRepo(source.repoUrl, source.branch, token, Boolean(source.allowInsecureCerts), async (repoDir, latestCommit) => {
      const now = new Date().toISOString();
      const existingSkills = this.db.select().from(skills).where(eq(skills.sourceId, id)).all();
      const existingBySlug = new Map(existingSkills.map((s) => [s.slug, s]));
      const discovered = await discoverSkillsInRepo(repoDir);

      const discoveredBySlug = new Map<string, DiscoveredSkill>();
      for (const item of discovered) {
        let slug = item.parsed.slug;
        let suffix = 2;
        while (discoveredBySlug.has(slug)) {
          slug = `${item.parsed.slug}-${suffix++}`;
        }
        discoveredBySlug.set(slug, item);
      }

      for (const [slug, item] of discoveredBySlug) {
        const existing = existingBySlug.get(slug);
        if (existing) {
          this.db
            .update(skills)
            .set({
              name: item.parsed.name,
              description: item.parsed.description,
              content: item.parsed.content,
              sourcePath: item.sourcePath,
              minContextTier: item.parsed.minContextTier,
              pinnedCommit: latestCommit,
              updatedAt: now,
            })
            .where(eq(skills.id, existing.id))
            .run();
        } else {
          this.db
            .insert(skills)
            .values({
              id: `skill-${randomUUID()}`,
              sourceId: id,
              slug,
              name: item.parsed.name,
              description: item.parsed.description,
              content: item.parsed.content,
              sourcePath: item.sourcePath,
              minContextTier: item.parsed.minContextTier,
              pinnedCommit: latestCommit,
              createdAt: now,
              updatedAt: now,
            })
            .run();
        }
      }

      for (const [slug, existing] of existingBySlug) {
        if (!discoveredBySlug.has(slug)) {
          this.db.delete(skillAssignments).where(eq(skillAssignments.skillId, existing.id)).run();
          this.db.delete(skills).where(eq(skills.id, existing.id)).run();
        }
      }

      this.db
        .update(skillSources)
        .set({
          pinnedCommit: latestCommit,
          latestCommit,
          lastCheckedAt: now,
          updatedAt: now,
        })
        .where(eq(skillSources.id, id))
        .run();

      const updatedSource = this.db.select().from(skillSources).where(eq(skillSources.id, id)).get()!;
      const updatedSkills = this.db
        .select()
        .from(skills)
        .where(eq(skills.sourceId, id))
        .all()
        .map(toSkill);

      return { source: toSkillSource(updatedSource), skills: updatedSkills };
    });
  }

  listSkills(): Skill[] {
    const dbSkills = this.db.select().from(skills).all().map(toSkill);
    return [...BUILTIN_SKILLS, ...dbSkills];
  }

  private ensureManualSource(): string {
    const existing = this.db
      .select()
      .from(skillSources)
      .where(eq(skillSources.id, MANUAL_SOURCE_ID))
      .get();
    if (existing) return existing.id;

    const now = new Date().toISOString();
    this.db
      .insert(skillSources)
      .values({
        id: MANUAL_SOURCE_ID,
        name: 'Manual Imports',
        kind: 'manual',
        repoUrl: null,
        branch: null,
        encryptedToken: null,
        pinnedCommit: null,
        latestCommit: null,
        lastCheckedAt: null,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    return MANUAL_SOURCE_ID;
  }

  importManualSkill(input: ImportManualSkillInput): Skill {
    const sourceId = this.ensureManualSource();
    const parsed = parseSkillMarkdown(input.content, input.slug);
    const slug = normalizeSkillSlug(input.slug || parsed.slug, 'skill');
    const name = (input.name?.trim() || parsed.name).trim();
    const description = (input.description !== undefined ? input.description : parsed.description).trim();
    const minContextTier = input.minContextTier ?? parsed.minContextTier;
    const now = new Date().toISOString();

    const existing = this.db
      .select()
      .from(skills)
      .where(and(eq(skills.sourceId, sourceId), eq(skills.slug, slug)))
      .get();

    if (existing) {
      this.db
        .update(skills)
        .set({
          name,
          description,
          content: input.content,
          minContextTier,
          updatedAt: now,
        })
        .where(eq(skills.id, existing.id))
        .run();
      return toSkill(this.db.select().from(skills).where(eq(skills.id, existing.id)).get()!);
    }

    const row = {
      id: `skill-${randomUUID()}`,
      sourceId,
      slug,
      name,
      description,
      content: input.content,
      sourcePath: null,
      minContextTier,
      pinnedCommit: null,
      createdAt: now,
      updatedAt: now,
    };
    this.db.insert(skills).values(row).run();
    return toSkill(row);
  }

  deleteSkill(id: string): void {
    if (isBuiltinSkillId(id)) {
      throw new Error('Built-in skills cannot be deleted');
    }
    this.db.delete(skillAssignments).where(eq(skillAssignments.skillId, id)).run();
    this.db.delete(skills).where(eq(skills.id, id)).run();
  }

  getAssignedSkills(ownerType: SkillAssignmentOwnerType, ownerId: string): Skill[] {
    const optOuts = new Set(
      this.db
        .select()
        .from(skillOptOuts)
        .where(and(eq(skillOptOuts.ownerType, ownerType), eq(skillOptOuts.ownerId, ownerId)))
        .all()
        .map((row) => row.skillId),
    );
    const enabledBuiltins = BUILTIN_SKILLS.filter((s) => !optOuts.has(s.id));

    const assignments = this.db
      .select()
      .from(skillAssignments)
      .where(and(eq(skillAssignments.ownerType, ownerType), eq(skillAssignments.ownerId, ownerId)))
      .all();

    const skillIds = assignments.map((a) => a.skillId).filter((id) => !isBuiltinSkillId(id));
    if (skillIds.length === 0) return enabledBuiltins;

    const assignedDbSkills = this.db
      .select()
      .from(skills)
      .where(inArray(skills.id, skillIds))
      .all()
      .map(toSkill);

    return [...enabledBuiltins, ...assignedDbSkills];
  }

  getSkillForOwner(
    ownerType: SkillAssignmentOwnerType,
    ownerId: string,
    slug: string,
    tier: ContextTier,
  ): Skill | null {
    const normalized = slug.trim().replace(/^\$/, '').toLowerCase();
    if (!normalized) return null;
    const assigned = this.getAssignedSkills(ownerType, ownerId);
    const match = assigned.find((s) => s.slug.toLowerCase() === normalized);
    if (!match) return null;
    if (!isSkillEligibleForTier(match.minContextTier, tier)) return null;
    return match;
  }

  setAssignedSkills(ownerType: SkillAssignmentOwnerType, ownerId: string, skillIds: string[]): Skill[] {
    const uniqueIds = new Set(skillIds);
    const now = new Date().toISOString();

    this.db
      .delete(skillOptOuts)
      .where(and(eq(skillOptOuts.ownerType, ownerType), eq(skillOptOuts.ownerId, ownerId)))
      .run();

    for (const builtin of BUILTIN_SKILLS) {
      if (!uniqueIds.has(builtin.id)) {
        this.db
          .insert(skillOptOuts)
          .values({
            id: `optout-${randomUUID()}`,
            ownerType,
            ownerId,
            skillId: builtin.id,
            createdAt: now,
          })
          .run();
      }
    }

    this.db
      .delete(skillAssignments)
      .where(and(eq(skillAssignments.ownerType, ownerType), eq(skillAssignments.ownerId, ownerId)))
      .run();

    for (const skillId of uniqueIds) {
      if (isBuiltinSkillId(skillId)) continue;
      this.db
        .insert(skillAssignments)
        .values({
          id: `assign-${randomUUID()}`,
          ownerType,
          ownerId,
          skillId,
          createdAt: now,
        })
        .run();
    }

    return this.getAssignedSkills(ownerType, ownerId);
  }
}

export function createSkillsService(db: ErnesteDb, encryptionKey: Uint8Array): SkillsService {
  return new SkillsService(db, encryptionKey);
}
