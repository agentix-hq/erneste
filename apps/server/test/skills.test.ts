import { afterEach, describe, expect, it } from 'bun:test';
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { generateIdentityLayer } from '@erneste/sandbox';
import { createDb } from '../src/db';
import { generateUnifiedDiff, parseSkillMarkdown, SkillsService } from '../src/skills';

const execFileAsync = promisify(execFile);

const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true });
  }
});

async function git(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', ['-C', cwd, ...args]);
  return stdout.trim();
}

describe('parseSkillMarkdown', () => {
  it('parses YAML frontmatter fields including minContextTier', () => {
    const raw = `---
name: Code Review
slug: Code Review!
description: Reviews diffs carefully
min_context_tier: compact
---

# Ignored Heading

Body paragraph.
`;
    const parsed = parseSkillMarkdown(raw);
    expect(parsed.name).toBe('Code Review');
    expect(parsed.slug).toBe('code-review');
    expect(parsed.description).toBe('Reviews diffs carefully');
    expect(parsed.minContextTier).toBe('compact');
    expect(parsed.hasFrontmatter).toBe(true);
  });

  it('falls back to first heading, normalized slug, and first paragraph', () => {
    const raw = `# Deploy Checklist (Prod)

Verify migrations and health checks before promoting a release.

## Details
More info here.
`;
    const parsed = parseSkillMarkdown(raw);
    expect(parsed.name).toBe('Deploy Checklist (Prod)');
    expect(parsed.slug).toBe('deploy-checklist-prod');
    expect(parsed.description).toBe('Verify migrations and health checks before promoting a release.');
    expect(parsed.minContextTier).toBe('standard');
    expect(parsed.hasFrontmatter).toBe(false);
  });
});

describe('generateUnifiedDiff', () => {
  it('produces a readable unified diff for changed lines', () => {
    const diff = generateUnifiedDiff('line 1\nold line\nline 3\n', 'line 1\nnew line\nline 3\n', 'skills/test/SKILL.md');
    expect(diff).toContain('--- a/skills/test/SKILL.md');
    expect(diff).toContain('+++ b/skills/test/SKILL.md');
    expect(diff).toContain('-old line');
    expect(diff).toContain('+new line');
  });
});

describe('SkillsService manual import and assignments', () => {
  it('imports manual skills, assigns to agents and bots, and cascades on delete', () => {
    const db = createDb(':memory:');
    const key = randomBytes(32);
    const service = new SkillsService(db, key);

    const skill1 = service.importManualSkill({
      content: `# Security Audit\n\nCheck for auth bypasses and injection flaws.\n`,
      minContextTier: 'compact',
    });
    const skill2 = service.importManualSkill({
      name: 'Release Notes',
      slug: 'release_notes',
      description: 'Draft concise release notes',
      content: '# Release Notes\n\nSummarize user-facing changes.\n',
      minContextTier: 'full',
    });

    expect(skill1.slug).toBe('security-audit');
    expect(skill1.minContextTier).toBe('compact');
    expect(service.listSkills().filter((s) => !s.isBuiltin)).toHaveLength(2);
    expect(service.listSkills().some((s) => s.slug === 'create_document' && s.isBuiltin)).toBe(true);

    const agentAssigned = service.setAssignedSkills('agent', 'agent-research', [skill1.id, skill2.id]);
    expect(agentAssigned.map((s) => s.id).sort()).toEqual([skill1.id, skill2.id].sort());

    const botAssigned = service.setAssignedSkills('bot', 'bot-1', [skill1.id]);
    expect(botAssigned.map((s) => s.id)).toEqual([skill1.id]);

    service.deleteSkill(skill1.id);
    expect(service.getAssignedSkills('agent', 'agent-research').map((s) => s.id)).toEqual([skill2.id]);
    expect(service.getAssignedSkills('bot', 'bot-1')).toEqual([]);
  });
});

describe('SkillsService git pinned source lifecycle', () => {
  it('pins to exact commit, detects updates with diff without mutating, and applies on demand', async () => {
    const repoDir = await makeTempDir('erneste-skill-repo-');
    await git(repoDir, 'init');
    await git(repoDir, 'config', 'user.email', 'test@erneste.local');
    await git(repoDir, 'config', 'user.name', 'Erneste Test');

    const skillPath = join(repoDir, 'skills', 'code-review', 'SKILL.md');
    await mkdir(join(repoDir, 'skills', 'code-review'), { recursive: true });
    const v1Content = `---
name: Code Review
description: Initial review skill
minContextTier: standard
---

# Code Review

Check correctness and tests.
`;
    await writeFile(skillPath, v1Content, 'utf8');
    await git(repoDir, 'add', '.');
    await git(repoDir, 'commit', '-m', 'Initial skill');
    const commit1 = await git(repoDir, 'rev-parse', 'HEAD');

    const db = createDb(':memory:');
    const key = randomBytes(32);
    const service = new SkillsService(db, key);

    const created = await service.createGitSource({
      name: 'Local Skills Repo',
      repoUrl: repoDir,
    });

    expect(created.source.pinnedCommit).toBe(commit1);
    expect(created.source.latestCommit).toBe(commit1);
    expect(created.skills).toHaveLength(1);
    expect(created.skills[0].slug).toBe('code-review');
    expect(created.skills[0].content).toBe(v1Content);

    const originalSkillId = created.skills[0].id;
    service.setAssignedSkills('agent', 'agent-research', [originalSkillId]);

    // Commit an update in the upstream repo
    const v2Content = `---
name: Code Review
description: Updated review skill
minContextTier: compact
---

# Code Review

Check correctness, security, and tests.
`;
    await writeFile(skillPath, v2Content, 'utf8');
    await git(repoDir, 'add', '.');
    await git(repoDir, 'commit', '-m', 'Update skill');
    const commit2 = await git(repoDir, 'rev-parse', 'HEAD');
    expect(commit2).not.toBe(commit1);

    // Check updates: must NOT mutate pinnedCommit or stored skill content
    const check = await service.checkSourceUpdates(created.source.id);
    expect(check.hasUpdate).toBe(true);
    expect(check.pinnedCommit).toBe(commit1);
    expect(check.latestCommit).toBe(commit2);
    expect(check.diffs).toHaveLength(1);
    expect(check.diffs[0].status).toBe('modified');
    expect(check.diffs[0].diff).toContain('-Check correctness and tests.');
    expect(check.diffs[0].diff).toContain('+Check correctness, security, and tests.');

    const sourceAfterCheck = service.listSources().find((s) => s.id === created.source.id)!;
    expect(sourceAfterCheck.pinnedCommit).toBe(commit1);
    expect(sourceAfterCheck.latestCommit).toBe(commit2);
    expect(service.listSkills().find((s) => s.id === originalSkillId)?.content).toBe(v1Content);

    // Apply update: advances pinnedCommit and updates stored skill content while preserving skill ID
    const applied = await service.applySourceUpdate(created.source.id);
    expect(applied.source.pinnedCommit).toBe(commit2);
    expect(applied.source.latestCommit).toBe(commit2);
    expect(applied.skills).toHaveLength(1);
    expect(applied.skills[0].id).toBe(originalSkillId);
    expect(applied.skills[0].content).toBe(v2Content);
    expect(applied.skills[0].minContextTier).toBe('compact');
    expect(service.getAssignedSkills('agent', 'agent-research')[0].content).toBe(v2Content);

    // Delete source cascades skills and assignments
    service.deleteSource(created.source.id);
    expect(service.listSources()).toHaveLength(0);
    expect(service.listSkills().filter((s) => !s.isBuiltin)).toHaveLength(0);
    expect(service.getAssignedSkills('agent', 'agent-research')).toHaveLength(0);
  });
});

describe('Built-in default skills and opt-out', () => {
  it('enables create_document by default for agents and bots, supports opt-out, and blocks deletion', () => {
    const db = createDb(':memory:');
    const service = new SkillsService(db, new Uint8Array(32).fill(7));

    const agentDefault = service.getAssignedSkills('agent', 'brand-new-agent');
    expect(agentDefault.map((s) => s.slug)).toContain('create_document');

    const botDefault = service.getAssignedSkills('bot', 'brand-new-bot');
    expect(botDefault.map((s) => s.slug)).toContain('create_document');

    // Opt out for agent
    const afterOptOut = service.setAssignedSkills('agent', 'brand-new-agent', []);
    expect(afterOptOut).toHaveLength(0);
    expect(service.getSkillForOwner('agent', 'brand-new-agent', 'create_document', 'compact')).toBeNull();

    // Re-enable for agent
    const afterReEnable = service.setAssignedSkills('agent', 'brand-new-agent', ['builtin:create_document']);
    expect(afterReEnable.map((s) => s.slug)).toEqual(['create_document']);
    expect(service.getSkillForOwner('agent', 'brand-new-agent', 'create_document', 'compact')?.slug).toBe('create_document');

    // Built-in skills cannot be deleted
    expect(() => service.deleteSkill('builtin:create_document')).toThrow('Built-in skills cannot be deleted');
  });
});

describe('generateIdentityLayer ContextTier filtering', () => {
  const sampleSkills = [
    { name: 'compact_skill', content: '# Compact', tier: 'compact' as const },
    { name: 'standard_skill', content: '# Standard', tier: 'standard' as const },
    { name: 'default_skill', content: '# Default' },
    { name: 'full_skill', content: '# Full', tier: 'full' as const },
  ];

  it('includes only compact skills for compact tier', async () => {
    const root = await makeTempDir('erneste-id-compact-');
    const ws = await generateIdentityLayer({
      agentId: 'agent-1',
      root,
      tier: 'compact',
      instructions: 'Be concise.',
      skills: sampleSkills,
    });
    const files = (await readdir(join(ws, '.skills'))).sort();
    expect(files).toEqual(['compact_skill.md']);
  });

  it('includes compact, standard, and untiered skills for standard tier', async () => {
    const root = await makeTempDir('erneste-id-standard-');
    const ws = await generateIdentityLayer({
      agentId: 'agent-1',
      root,
      tier: 'standard',
      instructions: 'Be balanced.',
      skills: sampleSkills,
    });
    const files = (await readdir(join(ws, '.skills'))).sort();
    expect(files).toEqual(['compact_skill.md', 'default_skill.md', 'standard_skill.md']);
  });

  it('includes all skills for full tier', async () => {
    const root = await makeTempDir('erneste-id-full-');
    const ws = await generateIdentityLayer({
      agentId: 'agent-1',
      root,
      tier: 'full',
      instructions: 'Be thorough.',
      skills: sampleSkills,
    });
    const files = (await readdir(join(ws, '.skills'))).sort();
    expect(files).toEqual(['compact_skill.md', 'default_skill.md', 'full_skill.md', 'standard_skill.md']);
  });
});
