import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { HarnessAdapterRegistry, type HarnessAdapter } from '@erneste/acp-bridge';
import { evaluatePolicy, type ProfilePolicy } from '@erneste/mcp-gateway';
import { createApp } from '../src/app';
import { createDb } from '../src/db';
import * as schema from '../src/db/schema';
import { createRuntime } from '../src/runtime';

const execFileAsync = promisify(execFile);

const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function createTempSkillGitRepo(): Promise<string> {
  const repoDir = await makeTempDir('erneste-skills-api-repo-');
  await execFileAsync('git', ['init', '-b', 'main'], { cwd: repoDir });
  await execFileAsync('git', ['config', 'user.email', 'test@erneste.local'], { cwd: repoDir });
  await execFileAsync('git', ['config', 'user.name', 'Erneste Test'], { cwd: repoDir });

  await mkdir(join(repoDir, 'skills', 'code-review'), { recursive: true });
  await writeFile(
    join(repoDir, 'skills', 'code-review', 'SKILL.md'),
    `---
name: Code Review
slug: code-review
description: Thorough code review checklist
minContextTier: standard
---
# Code Review

Check correctness, tests, and edge cases.
`,
  );

  await execFileAsync('git', ['add', '.'], { cwd: repoDir });
  await execFileAsync('git', ['commit', '-m', 'Initial skill commit'], { cwd: repoDir });
  return repoDir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true });
  }
});

function createFakeAdapter(capturedPrompts: string[]): HarnessAdapter {
  return {
    id: 'codex',
    harness: 'codex',
    async healthCheck() {
      return true;
    },
    async listModels() {
      return [];
    },
    async startSession() {
      return 'fake-harness-session-1';
    },
    async *sendPrompt(_sessionId: string, prompt: string) {
      capturedPrompts.push(prompt);
      yield { type: 'text_delta', text: 'Ack from fake adapter.' };
      yield { type: 'done' };
    },
    async cancel() {},
  };
}

describe('Skills API, Identity Layer, /compact & invokedSkillIds', () => {
  test('CRUD /api/skill-sources with local git repo: create, list, check-updates, apply-update, delete', async () => {
    const db = createDb(':memory:');
    const app = createApp(db, { requireAuth: false });
    const repoDir = await createTempSkillGitRepo();

    // Create git source
    const createRes = await app.request('/api/skill-sources', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Local Repo', repoUrl: repoDir, branch: 'main' }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { source: { id: string; pinnedCommit: string }; skills: { slug: string }[] };
    expect(created.source.id).toBeTruthy();
    expect(created.source.pinnedCommit).toBeTruthy();
    expect(created.skills.map((s) => s.slug)).toEqual(['code-review']);

    // List sources
    const listRes = await app.request('/api/skill-sources');
    expect(listRes.status).toBe(200);
    const sources = (await listRes.json()) as { id: string }[];
    expect(sources.some((s) => s.id === created.source.id)).toBe(true);

    // Commit an update in the git repo
    await writeFile(
      join(repoDir, 'skills', 'code-review', 'SKILL.md'),
      `---
name: Code Review
slug: code-review
description: Updated code review checklist
minContextTier: standard
---
# Code Review

Check correctness, security, tests, and edge cases.
`,
    );
    await execFileAsync('git', ['add', '.'], { cwd: repoDir });
    await execFileAsync('git', ['commit', '-m', 'Update skill content'], { cwd: repoDir });

    // Check updates
    const checkRes = await app.request(`/api/skill-sources/${created.source.id}/check-updates`, {
      method: 'POST',
    });
    expect(checkRes.status).toBe(200);
    const checkData = (await checkRes.json()) as {
      hasUpdate: boolean;
      pinnedCommit: string;
      latestCommit: string;
      diffs: { slug: string; status: string; diff: string }[];
    };
    expect(checkData.hasUpdate).toBe(true);
    expect(checkData.pinnedCommit).toBe(created.source.pinnedCommit);
    expect(checkData.latestCommit).not.toBe(created.source.pinnedCommit);
    expect(checkData.diffs.length).toBe(1);
    expect(checkData.diffs[0].slug).toBe('code-review');
    expect(checkData.diffs[0].status).toBe('modified');

    // Apply update
    const applyRes = await app.request(`/api/skill-sources/${created.source.id}/apply-update`, {
      method: 'POST',
    });
    expect(applyRes.status).toBe(200);
    const applied = (await applyRes.json()) as {
      source: { pinnedCommit: string };
      skills: { content: string }[];
    };
    expect(applied.source.pinnedCommit).toBe(checkData.latestCommit);
    expect(applied.skills[0].content).toContain('security');

    // Delete source
    const delRes = await app.request(`/api/skill-sources/${created.source.id}`, {
      method: 'DELETE',
    });
    expect(delRes.status).toBe(200);
    expect(await delRes.json()).toEqual({ ok: true });

    const listAfter = (await (await app.request('/api/skill-sources')).json()) as { id: string }[];
    expect(listAfter.some((s) => s.id === created.source.id)).toBe(false);
  }, 15_000);

  test('Manual skills import, list, delete & agent/bot skill assignments', async () => {
    const db = createDb(':memory:');
    const app = createApp(db, { requireAuth: false });

    const importRes = await app.request('/api/skills/manual', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Triage Helper',
        slug: 'triage-helper',
        description: 'Triage incoming issues',
        content: '# Triage Helper\n\nCategorize and prioritize.',
        minContextTier: 'compact',
      }),
    });
    expect(importRes.status).toBe(201);
    const skill = (await importRes.json()) as { id: string; slug: string; minContextTier: string };
    expect(skill.slug).toBe('triage-helper');
    expect(skill.minContextTier).toBe('compact');

    const listRes = await app.request('/api/skills');
    expect(listRes.status).toBe(200);
    const allSkills = (await listRes.json()) as { id: string }[];
    expect(allSkills.some((s) => s.id === skill.id)).toBe(true);

    // Assign to agent
    const putAgentRes = await app.request('/api/agents/agent-research/skills', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ skillIds: [skill.id] }),
    });
    expect(putAgentRes.status).toBe(200);
    const assignedAgent = (await putAgentRes.json()) as { id: string }[];
    expect(assignedAgent.map((s) => s.id)).toEqual([skill.id]);

    const getAgentRes = await app.request('/api/agents/agent-research/skills');
    expect(getAgentRes.status).toBe(200);
    expect(((await getAgentRes.json()) as { id: string }[]).map((s) => s.id)).toEqual([skill.id]);

    // Assign to bot
    const putBotRes = await app.request('/api/bots/bot-triage/skills', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ skillIds: [skill.id] }),
    });
    expect(putBotRes.status).toBe(200);
    expect(((await putBotRes.json()) as { id: string }[]).map((s) => s.id)).toEqual([skill.id]);

    const getBotRes = await app.request('/api/bots/bot-triage/skills');
    expect(getBotRes.status).toBe(200);
    expect(((await getBotRes.json()) as { id: string }[]).map((s) => s.id)).toEqual([skill.id]);

    // Delete skill
    const delSkillRes = await app.request(`/api/skills/${skill.id}`, { method: 'DELETE' });
    expect(delSkillRes.status).toBe(200);
    expect(await delSkillRes.json()).toEqual({ ok: true });
  });

  test('POST /api/sessions/:id/compact preserves all prior messages and appends subtle system marker', async () => {
    const db = createDb(':memory:');
    const app = createApp(db, { requireAuth: false });

    const createSessionRes = await app.request('/api/sessions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ agentProfileId: 'agent-research', harness: 'codex', contextTier: 'standard' }),
    });
    expect(createSessionRes.status).toBe(201);
    const { session } = (await createSessionRes.json()) as { session: { id: string } };

    // Seed prior messages directly in DB
    const now = new Date().toISOString();
    db.insert(schema.messages).values([
      { id: 'compact-msg-1', sessionId: session.id, role: 'user', content: 'First question', createdAt: now },
      { id: 'compact-msg-2', sessionId: session.id, role: 'assistant', content: 'First answer', createdAt: now },
      { id: 'compact-msg-3', sessionId: session.id, role: 'user', content: 'Second question', createdAt: now },
    ]).run();

    const compactRes = await app.request(`/api/sessions/${session.id}/compact`, {
      method: 'POST',
    });
    expect(compactRes.status).toBe(200);
    const compactBody = (await compactRes.json()) as {
      ok: boolean;
      supported: boolean;
      message: string;
      markerMessage: { id: string; role: string; content: string };
    };
    expect(compactBody.ok).toBe(true);
    expect(compactBody.supported).toBe(true);
    expect(compactBody.markerMessage.role).toBe('system');
    expect(compactBody.markerMessage.content).toContain('Working context compacted');

    const rows = db.select().from(schema.messages).where(eq(schema.messages.sessionId, session.id)).all();
    expect(rows.length).toBe(4);
    expect(rows.slice(0, 3).map((r) => r.id)).toEqual(['compact-msg-1', 'compact-msg-2', 'compact-msg-3']);
    expect(rows[3].id).toBe(compactBody.markerMessage.id);
    expect(rows[3].role).toBe('system');
  });

  test('Next turn after /compact uses persisted compacted summary instead of replaying pre-compaction raw turns', async () => {
    const workspace = await makeTempDir('erneste-compact-workspace-');
    const db = createDb(':memory:');
    const capturedPrompts: string[] = [];
    const adapters = new HarnessAdapterRegistry().register(createFakeAdapter(capturedPrompts), 'codex');
    const runtime = createRuntime(db, { workspace, adapters });
    const app = createApp(db, { requireAuth: false, runtime });

    const createSessionRes = await app.request('/api/sessions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ agentProfileId: 'agent-research', harness: 'codex', contextTier: 'compact' }),
    });
    expect(createSessionRes.status).toBe(201);
    const { session } = (await createSessionRes.json()) as { session: { id: string } };

    // Seed pre-compaction turns in DB
    const now = new Date().toISOString();
    db.insert(schema.messages).values([
      { id: 'pre-1', sessionId: session.id, role: 'user', content: 'PRE_COMPACT_SECRET_TURN_1', createdAt: now },
      { id: 'pre-2', sessionId: session.id, role: 'assistant', content: 'PRE_COMPACT_ANSWER_1', createdAt: now },
      { id: 'pre-3', sessionId: session.id, role: 'user', content: 'PRE_COMPACT_SECRET_TURN_2', createdAt: now },
      { id: 'pre-4', sessionId: session.id, role: 'assistant', content: 'PRE_COMPACT_ANSWER_2', createdAt: now },
    ]).run();

    const compactRes = await app.request(`/api/sessions/${session.id}/compact`, { method: 'POST' });
    expect(compactRes.status).toBe(200);

    // Send a new turn after compaction
    const nextRes = await app.request(`/api/sessions/${session.id}/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content: 'Post-compaction follow-up question' }),
    });
    expect(nextRes.status).toBe(200);
    await nextRes.text();

    expect(capturedPrompts.length).toBe(1);
    const prompt = capturedPrompts[0];
    expect(prompt).toContain('<compacted-context>');
    expect(prompt).not.toContain('<conversation-history>');
    expect(prompt).toContain('Post-compaction follow-up question');

    // Visible transcript still preserves all 4 pre-compaction messages + marker + new user/assistant messages
    const rows = db.select().from(schema.messages).where(eq(schema.messages.sessionId, session.id)).all();
    expect(rows.slice(0, 4).map((r) => r.id)).toEqual(['pre-1', 'pre-2', 'pre-3', 'pre-4']);
  });

  test('POST /api/sessions/:id/messages rejects unassigned invokedSkillIds with 403', async () => {
    const db = createDb(':memory:');
    const app = createApp(db, { requireAuth: false });

    const importRes = await app.request('/api/skills/manual', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Secret Skill',
        slug: 'secret-skill',
        content: '# Secret Skill\n\nDo not leak.',
      }),
    });
    const skill = (await importRes.json()) as { id: string };

    const createSessionRes = await app.request('/api/sessions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ agentProfileId: 'agent-research', harness: 'codex', contextTier: 'standard' }),
    });
    const { session } = (await createSessionRes.json()) as { session: { id: string } };

    // Do NOT assign skill to agent-research
    const msgRes = await app.request(`/api/sessions/${session.id}/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        content: 'Please run $secret-skill',
        invokedSkillIds: [skill.id],
      }),
    });
    expect(msgRes.status).toBe(403);
    const errBody = (await msgRes.json()) as { error: string };
    expect(errBody.error).toContain('not assigned');
  });

  test('Assigned invokedSkillIds injects instructions without affecting Permission Layer rules', async () => {
    const workspace = await makeTempDir('erneste-skills-workspace-');
    const db = createDb(':memory:');
    const capturedPrompts: string[] = [];
    const adapters = new HarnessAdapterRegistry().register(createFakeAdapter(capturedPrompts), 'codex');
    const runtime = createRuntime(db, { workspace, adapters });
    const app = createApp(db, { requireAuth: false, runtime });

    // Configure strict permission rules for agent-research
    db.insert(schema.permissionRules).values([
      {
        id: 'rule-ask',
        agentProfileId: 'agent-research',
        toolPattern: 'smarthome.*',
        action: 'ask',
        createdAt: new Date().toISOString(),
      },
      {
        id: 'rule-deny',
        agentProfileId: 'agent-research',
        toolPattern: 'shell.exec',
        action: 'deny',
        createdAt: new Date().toISOString(),
      },
    ]).run();

    // Import and assign a skill
    const importRes = await app.request('/api/skills/manual', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Research Protocol',
        slug: 'research-protocol',
        content: '# Research Protocol\n\nAlways cite sources.',
        minContextTier: 'standard',
      }),
    });
    const skill = (await importRes.json()) as { id: string };

    await app.request('/api/agents/agent-research/skills', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ skillIds: [skill.id] }),
    });

    const createSessionRes = await app.request('/api/sessions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ agentProfileId: 'agent-research', harness: 'codex', contextTier: 'standard' }),
    });
    const { session } = (await createSessionRes.json()) as { session: { id: string } };

    const msgRes = await app.request(`/api/sessions/${session.id}/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        content: 'Summarize quantum computing',
        invokedSkillIds: [skill.id],
      }),
    });
    expect(msgRes.status).toBe(200);
    await msgRes.text(); // drain SSE stream

    // Verify prompt received additive <invoked-skill> block
    expect(capturedPrompts.length).toBe(1);
    expect(capturedPrompts[0]).toContain('<invoked-skill slug="research-protocol">');
    expect(capturedPrompts[0]).toContain('Always cite sources.');

    // Verify Identity Layer wrote .skills/research-protocol.md
    const skillFilePath = join(workspace, 'agents', 'agent-research', '.skills', 'research-protocol.md');
    expect(existsSync(skillFilePath)).toBe(true);
    expect(await readFile(skillFilePath, 'utf8')).toContain('Always cite sources.');

    // Verify Permission Layer rules are completely unaffected
    const rules = db
      .select()
      .from(schema.permissionRules)
      .where(eq(schema.permissionRules.agentProfileId, 'agent-research'))
      .all();
    const policy: ProfilePolicy = {
      rules: rules.map((r) => ({ pattern: r.toolPattern, decision: r.action as 'allow' | 'ask' | 'deny' })),
    };
    expect(evaluatePolicy(policy, 'smarthome.set_light')).toBe('ask');
    expect(evaluatePolicy(policy, 'shell.exec')).toBe('deny');
  });
});
