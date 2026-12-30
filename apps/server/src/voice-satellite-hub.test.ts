import { describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import {
  homeAssistantPlugin,
  PluginHost,
} from '../../../packages/mcp-gateway/src/index';
import { createDb } from './db';
import { agentProfiles, voicePipelines, voiceSatellites, wakeWordModels } from './db/schema';
import {
  extractSpeakableSentences,
  VoiceSatelliteHub,
  type SatelliteTurnEvent,
  type VoiceSatelliteSocket,
} from './voice-satellite-hub';

class MockSocket implements VoiceSatelliteSocket {
  data: VoiceSatelliteSocket['data'];
  sent: Array<string | Uint8Array | ArrayBuffer> = [];
  closed: { code?: number; reason?: string } | null = null;

  constructor(token?: string | null) {
    this.data = { kind: 'voice_satellite', token: token ?? null };
  }

  send(data: string | Uint8Array | ArrayBuffer): void {
    this.sent.push(data);
  }

  close(code?: number, reason?: string): void {
    this.closed = { code, reason };
  }

  jsonMessages(): Array<Record<string, unknown>> {
    return this.sent
      .filter((m): m is string => typeof m === 'string')
      .map((m) => JSON.parse(m) as Record<string, unknown>);
  }

  binaryFrames(): Uint8Array[] {
    return this.sent
      .filter((m): m is Uint8Array | ArrayBuffer => typeof m !== 'string')
      .map((m) => (m instanceof Uint8Array ? m : new Uint8Array(m)));
  }
}

function seedTestDb() {
  const db = createDb(':memory:');
  const now = new Date().toISOString();
  const token = 'vsat_test_token_123456';
  const tokenHash = createHash('sha256').update(token).digest('hex');

  db.insert(agentProfiles)
    .values({
      id: 'agent-assistant',
      name: 'Assistant',
      defaultHarness: 'opencode',
      defaultModel: 'local-model',
      instructions: 'Be concise.',
      createdAt: now,
      updatedAt: now,
    })
    .run();

  db.insert(wakeWordModels)
    .values({
      id: 'ww-jarvis',
      name: 'Hey Jarvis',
      slug: 'hey_jarvis',
      filePath: '/tmp/nonexistent-hey-jarvis.onnx',
      sha256: 'abc123',
      sizeBytes: 100,
      defaultThreshold: '0.5',
      engine: 'openwakeword_onnx',
      createdAt: now,
      updatedAt: now,
    })
    .run();

  db.insert(voicePipelines)
    .values({
      id: 'pipe-main',
      name: 'Main Pipeline',
      enabled: true,
      isDefault: true,
      wakeWordIdsJson: JSON.stringify(['ww-jarvis']),
      targetKind: 'agent',
      targetJson: JSON.stringify({ kind: 'agent', agentProfileId: 'agent-assistant' }),
      permissionScope: 'read_only_ask',
      createdAt: now,
      updatedAt: now,
    })
    .run();

  db.insert(voiceSatellites)
    .values({
      id: 'sat-mini',
      name: 'Mac mini',
      tokenHash,
      status: 'paired',
      enabledPipelineIdsJson: null,
      capabilitiesJson: '{}',
      createdAt: now,
      updatedAt: now,
    })
    .run();

  return { db, token };
}

describe('extractSpeakableSentences', () => {
  test('splits complete sentences and keeps remainder', () => {
    const res = extractSpeakableSentences('Hello world. How are you? I am ');
    expect(res.sentences).toEqual(['Hello world.', 'How are you?']);
    expect(res.remainder).toBe('I am ');
  });
});

describe('VoiceSatelliteHub', () => {
  test('rejects invalid or missing token', async () => {
    const { db } = seedTestDb();
    const hub = new VoiceSatelliteHub({ db });

    const bad = new MockSocket('vsat_invalid');
    hub.open(bad);
    expect(bad.closed?.code).toBe(4001);
    expect(hub.isOnline('sat-mini')).toBe(false);

    const noToken = new MockSocket(null);
    hub.open(noToken);
    await hub.message(noToken, JSON.stringify({ type: 'satellite_state', state: 'idle' }));
    expect(noToken.closed?.code).toBe(4001);
  });

  test('authenticates via upgrade token and sends manifest_sync', () => {
    const { db, token } = seedTestDb();
    const hub = new VoiceSatelliteHub({ db });
    const sock = new MockSocket(token);

    hub.open(sock);
    expect(hub.isOnline('sat-mini')).toBe(true);

    const msgs = sock.jsonMessages();
    expect(msgs.length).toBe(1);
    expect(msgs[0]?.type).toBe('manifest_sync');
    expect((msgs[0]?.pipelines as Array<{ id: string }>)[0]?.id).toBe('pipe-main');
    expect((msgs[0]?.wakeWords as Array<{ id: string }>)[0]?.id).toBe('ww-jarvis');
  });

  test('authenticates via satellite_hello token fallback and broadcasts manifest updates', async () => {
    const { db, token } = seedTestDb();
    const hub = new VoiceSatelliteHub({ db });
    const sock = new MockSocket(null);

    hub.open(sock);
    await hub.message(
      sock,
      JSON.stringify({ type: 'satellite_hello', token, capabilities: { os: 'darwin' } }),
    );
    expect(hub.isOnline('sat-mini')).toBe(true);
    expect(sock.jsonMessages()[0]?.type).toBe('manifest_sync');

    hub.broadcastManifest();
    expect(sock.jsonMessages().filter((m) => m.type === 'manifest_sync').length).toBe(2);
  });

  test('runs turn_audio -> STT -> streaming turn -> sentence-pipelined PCM TTS', async () => {
    const { db, token } = seedTestDb();
    const hub = new VoiceSatelliteHub({
      db,
      transcribeAudio: async () => ({ text: 'What is two plus two?', providerId: 'stt-1' }),
      streamTurn: async function* (): AsyncGenerator<SatelliteTurnEvent> {
        yield { type: 'text_delta', text: 'It is four. ' };
        yield { type: 'text_delta', text: 'Anything else?' };
      },
      synthesizeSpeech: async ({ text }) => ({
        sampleRate: 24000,
        channels: 1,
        bitDepth: 16,
        contentType: 'audio/pcm',
        stream: new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(`PCM:${text}`));
            controller.close();
          },
        }),
      }),
    });

    const sock = new MockSocket(token);
    hub.open(sock);

    await hub.message(
      sock,
      JSON.stringify({
        type: 'turn_audio',
        turnId: 'turn-1',
        pipelineId: 'pipe-main',
        format: 'wav',
        audioBase64: Buffer.from('fake-wav').toString('base64'),
      }),
    );

    // Wait for async handleTurnAudio to complete
    for (let i = 0; i < 40; i++) {
      if (sock.jsonMessages().some((m) => m.type === 'turn_status' && m.stage === 'done')) break;
      await Bun.sleep(10);
    }

    const stages = sock
      .jsonMessages()
      .filter((m) => m.type === 'turn_status')
      .map((m) => m.stage);
    expect(stages).toContain('transcribing');
    expect(stages).toContain('matching_command');
    expect(stages).toContain('thinking');
    expect(stages).toContain('speaking');
    expect(stages[stages.length - 1]).toBe('done');

    const bin = sock.binaryFrames().map((b) => new TextDecoder().decode(b));
    expect(bin).toEqual(['PCM:It is four.', 'PCM:Anything else?']);
  });

  test('executes plugin:home-assistant static pipeline through callTool with effective policy', async () => {
    const { db, token } = seedTestDb();
    db.update(voicePipelines)
      .set({ staticCommandSetIdsJson: JSON.stringify(['plugin:home-assistant']) })
      .run();

    const host = new PluginHost();
    const haEntities = [
      { entity_id: 'light.kitchen_ceiling', domain: 'light', state: 'on', friendly_name: 'Kitchen Ceiling Lights' },
    ];
    host.register(
      homeAssistantPlugin({
        listEntities: async () => haEntities,
        getEntityState: async () => ({}),
        callService: async (domain, service, data) => ({ domain, service, data }),
      }),
    );

    const calls: Array<{ toolName: string; args: Record<string, unknown> }> = [];
    const hub = new VoiceSatelliteHub({
      db,
      pluginHost: host,
      transcribeAudio: async () => ({ text: 'turn off kitchen lights', providerId: 'stt-1' }),
      callTool: async (_ctx, toolName, args) => {
        calls.push({ toolName, args });
        return host.execute(toolName, args);
      },
      synthesizeSpeech: async ({ text }) => ({
        sampleRate: 24000,
        channels: 1,
        bitDepth: 16,
        contentType: 'audio/pcm',
        stream: new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(`PCM:${text}`));
            controller.close();
          },
        }),
      }),
    });

    const sock = new MockSocket(token);
    hub.open(sock);

    await hub.message(
      sock,
      JSON.stringify({
        type: 'turn_audio',
        turnId: 'turn-ha-1',
        pipelineId: 'pipe-main',
        format: 'wav',
        audioBase64: Buffer.from('fake-wav').toString('base64'),
      }),
    );

    for (let i = 0; i < 40; i++) {
      if (sock.jsonMessages().some((m) => m.type === 'turn_status' && m.stage === 'done')) break;
      await Bun.sleep(10);
    }

    expect(calls).toEqual([
      { toolName: 'home-assistant.list_entities', args: {} },
      { toolName: 'home-assistant.turn_off', args: { entity_id: 'light.kitchen_ceiling' } },
    ]);

    const bin = sock.binaryFrames().map((b) => new TextDecoder().decode(b));
    expect(bin).toEqual(['PCM:Turned off Kitchen Ceiling Lights.']);
  });
});
