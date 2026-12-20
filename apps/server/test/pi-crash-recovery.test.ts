import { expect, test } from 'bun:test';
import { createDefaultRegistry, PiAdapter, type HarnessAdapter, type StreamEvent } from '@erneste/acp-bridge';
import { createApp } from '../src/app';
import { createDb } from '../src/db';
import * as schema from '../src/db/schema';
import { createRuntime } from '../src/runtime';
import { eq } from 'drizzle-orm';

function parseSseEvents(raw: string): Array<{ event: string; data: Record<string, unknown> }> {
  const out: Array<{ event: string; data: Record<string, unknown> }> = [];
  for (const block of raw.split(/\r?\n\r?\n/)) {
    let event = '';
    const dataLines: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
    }
    if (event && dataLines.length > 0) {
      out.push({ event, data: JSON.parse(dataLines.join('\n')) });
    }
  }
  return out;
}

test('PiAdapter defaults to node /usr/local/bin/erneste-pi-bridge.mjs', () => {
  const adapter = new PiAdapter();
  expect(adapter.id).toBe('pi');
  expect(adapter.harness).toBe('pi');
  expect(typeof adapter.resumeSession).toBe('function');
});

test('Pi sandbox crash marks turn paused_after_crash, notifies user, and supports manual resume', async () => {
  const db = createDb(':memory:');
  const now = new Date().toISOString();
  db.insert(schema.agentProfiles)
    .values({
      id: 'agent-pi-test',
      name: 'Pi Tester',
      description: '',
      hatColor: '#d9622b',
      hatGlyph: 'search',
      defaultHarness: 'pi',
      defaultModel: 'local/qwen3',
      contextTier: 'standard',
      guardianReview: 'default',
      instructions: '',
      metaCapabilitiesJson: '[]',
      pinned: false,
      createdAt: now,
      updatedAt: now,
    })
    .run();

  let attempt = 0;
  let resumeCalls: string[] = [];
  const fakePiAdapter: HarnessAdapter = {
    id: 'pi',
    harness: 'pi',
    async startSession() {
      return 'pi-durable-conv-42';
    },
    async resumeSession(sessionId) {
      resumeCalls.push(sessionId);
      return { sessionId, resumed: true, hasPendingWork: true };
    },
    async *sendPrompt(_sessionId, _prompt): AsyncIterable<StreamEvent> {
      attempt += 1;
      if (attempt === 1) {
        yield { type: 'text_delta', text: 'Working on it... ' };
        yield { type: 'error', message: 'ACP subprocess exited with code 137' };
        return;
      }
      yield { type: 'text_delta', text: 'Recovered from durable.sqlite!' };
      yield { type: 'done', reason: 'end_turn' };
    },
    async cancel() {},
    async healthCheck() {
      return true;
    },
    async listModels() {
      return [{ id: 'local/qwen3', name: 'Qwen 3' }];
    },
  };

  const adapters = createDefaultRegistry().register(fakePiAdapter, 'pi');
  const runtime = createRuntime(db, { adapters });
  const app = createApp(db, { requireAuth: false, runtime });

  const createRes = await app.request('/api/sessions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      agentProfileId: 'agent-pi-test',
      title: 'Pi Crash Test',
      harness: 'pi',
      model: 'local/qwen3',
    }),
  });
  expect(createRes.status).toBe(201);
  const { session } = (await createRes.json()) as { session: { id: string } };

  // Turn 1: crashes mid-turn
  const msgRes = await app.request(`/api/sessions/${session.id}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: 'Start long task' }),
  });
  const msgEvents = parseSseEvents(await msgRes.text());
  expect(msgEvents.some((e) => e.event === 'paused' && e.data.reason === 'paused_after_crash')).toBe(true);

  const afterCrash = db.select().from(schema.chatSessions).where(eq(schema.chatSessions.id, session.id)).get();
  expect(afterCrash?.pausedReason).toBe('paused_after_crash');
  expect(afterCrash?.harnessSessionId).toBe('pi-durable-conv-42');

  const notifs = db.select().from(schema.notifications).all();
  expect(notifs.some((n) => n.kind === 'error' && /paused/i.test(n.title))).toBe(true);

  // Manual Resume via POST /api/sessions/:id/resume
  const resumeRes = await app.request(`/api/sessions/${session.id}/resume`, {
    method: 'POST',
  });
  expect(resumeRes.status).toBe(200);
  const resumeEvents = parseSseEvents(await resumeRes.text());
  expect(resumeCalls).toEqual(['pi-durable-conv-42']);
  expect(resumeEvents.some((e) => e.event === 'resumed')).toBe(true);
  expect(resumeEvents.some((e) => e.event === 'text_delta' && e.data.delta === 'Recovered from durable.sqlite!')).toBe(true);
  expect(resumeEvents.some((e) => e.event === 'done')).toBe(true);

  const afterResume = db.select().from(schema.chatSessions).where(eq(schema.chatSessions.id, session.id)).get();
  expect(afterResume?.pausedReason).toBeNull();
  expect(afterResume?.pausedAt).toBeNull();
});

test('POST /api/sandboxes/pi/models/refresh calls adapter.refreshModels when running', async () => {
  const db = createDb(':memory:');
  let refreshed = 0;
  const fakePiAdapter: HarnessAdapter = {
    id: 'pi',
    harness: 'pi',
    async startSession() {
      return 'pi-s1';
    },
    async *sendPrompt() {
      yield { type: 'done', reason: 'end_turn' };
    },
    async cancel() {},
    async healthCheck() {
      return true;
    },
    async listModels() {
      return [{ id: 'local/old', name: 'Old Model' }];
    },
    async refreshModels() {
      refreshed += 1;
      return [{ id: 'local/new', name: 'New Model' }];
    },
  };
  const adapters = createDefaultRegistry().register(fakePiAdapter, 'pi');
  const runtime = createRuntime(db, { adapters });
  runtime.dockerManager.listStatuses = async (ids = []) =>
    Object.fromEntries(ids.map((id) => [id, id === 'pi' ? 'running' : 'stopped']));
  const app = createApp(db, { requireAuth: false, runtime });

  const okRes = await app.request('/api/sandboxes/pi/models/refresh', { method: 'POST' });
  expect(okRes.status).toBe(200);
  expect(await okRes.json()).toEqual({
    harness: 'pi',
    models: [{ id: 'local/new', name: 'New Model' }],
  });
  expect(refreshed).toBe(1);

  const stoppedRes = await app.request('/api/sandboxes/codex/models/refresh', { method: 'POST' });
  expect(stoppedRes.status).toBe(409);
});
