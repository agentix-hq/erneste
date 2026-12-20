import { describe, expect, test } from 'bun:test';
import {
  AcpClient,
  createDefaultRegistry,
  type HarnessAdapter,
  type StreamEvent,
} from '@erneste/acp-bridge';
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

describe('session cancellation', () => {
  test('POST /api/sessions/:id/cancel returns 404 for missing session', async () => {
    const db = createDb(':memory:');
    const runtime = createRuntime(db, { adapters: createDefaultRegistry() });
    const app = createApp(db, { requireAuth: false, runtime });

    const res = await app.request('/api/sessions/does-not-exist/cancel', { method: 'POST' });
    expect(res.status).toBe(404);
  });

  test('cancelling an active Pi turn calls adapter.cancel, saves partial text, and does not pause as crash', async () => {
    const db = createDb(':memory:');
    const now = new Date().toISOString();
    db.insert(schema.agentProfiles)
      .values({
        id: 'agent-cancel-test',
        name: 'Cancel Tester',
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

    const cancelledSessionIds: string[] = [];
    let releasePrompt!: () => void;
    const promptStarted = new Promise<void>((resolve) => {
      releasePrompt = resolve;
    });
    let resolveCancelSignal!: () => void;
    const cancelSignal = new Promise<void>((resolve) => {
      resolveCancelSignal = resolve;
    });

    const fakeAdapter: HarnessAdapter = {
      id: 'pi',
      harness: 'pi',
      async startSession() {
        return 'acp-session-cancel-1';
      },
      async *sendPrompt(): AsyncIterable<StreamEvent> {
        yield { type: 'text_delta', text: 'Partial reply' };
        releasePrompt();
        await cancelSignal;
        yield { type: 'error', message: 'ACP subprocess exited with code 137' };
      },
      async cancel(sessionId) {
        cancelledSessionIds.push(sessionId);
        resolveCancelSignal();
      },
      async healthCheck() {
        return true;
      },
      async listModels() {
        return [{ id: 'local/qwen3', name: 'Qwen 3' }];
      },
    };

    const adapters = createDefaultRegistry().register(fakeAdapter, 'pi');
    const runtime = createRuntime(db, { adapters });
    const app = createApp(db, { requireAuth: false, runtime });

    const createRes = await app.request('/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        agentProfileId: 'agent-cancel-test',
        harness: 'pi',
        model: 'local/qwen3',
      }),
    });
    expect(createRes.status).toBe(201);
    const { session } = (await createRes.json()) as { session: { id: string } };

    const msgPromise = app.request(`/api/sessions/${session.id}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify({ content: 'Long generation' }),
    });

    await promptStarted;

    const cancelRes = await app.request(`/api/sessions/${session.id}/cancel`, { method: 'POST' });
    expect(cancelRes.status).toBe(200);
    const cancelJson = (await cancelRes.json()) as { cancelled: boolean; hadActiveTurn: boolean };
    expect(cancelJson.cancelled).toBe(true);
    expect(cancelJson.hadActiveTurn).toBe(true);
    expect(cancelledSessionIds).toEqual(['acp-session-cancel-1']);

    const msgRes = await msgPromise;
    expect(msgRes.status).toBe(200);
    const events = parseSseEvents(await msgRes.text());
    expect(events.some((e) => e.event === 'error')).toBe(false);
    expect(events.some((e) => e.event === 'paused')).toBe(false);
    const done = events.find((e) => e.event === 'done');
    expect(done?.data.cancelled).toBe(true);

    const savedSession = db
      .select()
      .from(schema.chatSessions)
      .where(eq(schema.chatSessions.id, session.id))
      .get();
    expect(savedSession?.pausedReason ?? null).toBeNull();

    const savedMessages = db
      .select()
      .from(schema.messages)
      .where(eq(schema.messages.sessionId, session.id))
      .all();
    const assistant = savedMessages.find((m) => m.role === 'assistant');
    expect(assistant?.content).toBe('Partial reply');
  });

  test('AcpClient.cancel ignores writes after transport exits', async () => {
    let onExitCb: ((err: Error) => void) | undefined;
    let writeCount = 0;
    const client = new AcpClient({
      onLine() {},
      onExit(cb) {
        onExitCb = cb;
      },
      write() {
        writeCount += 1;
        throw new Error('Transport closed');
      },
    });
    onExitCb?.(new Error('exited'));
    await expect(client.cancel('s-1')).resolves.toBeUndefined();
    expect(writeCount).toBe(0);
  });
});
