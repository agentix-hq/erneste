import { afterEach, expect, test } from 'bun:test';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { createApp } from '../src/app';
import { createDb } from '../src/db';
import { isRemoteHost } from '../src/voice';

const cleanup: Array<() => void> = [];
afterEach(() => cleanup.splice(0).forEach((close) => close()));

async function setup() {
  const app = createApp(createDb(':memory:'), { requireAuth: false });
  const signUp = await app.request('/api/auth/sign-up/email', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'operator@example.com', name: 'Operator', password: 'test-password-123' }),
  });
  expect(signUp.status).toBe(200);
  const cookie = signUp.headers.getSetCookie()[0]!.split(';')[0]!;
  return {
    app,
    request: (operation: string, method = 'GET', body?: BodyInit, extra?: Record<string, string>) =>
      app.request('/api/voice/' + operation, {
        method, body, headers: { cookie, 'X-Erneste-Voice': '1', ...extra },
      }),
  };
}

function recording() {
  const header = Buffer.from('524946462600000057415645666d74201000000001000100803e0000007d0000020010006461746102000000', 'hex');
  return new Uint8Array(Buffer.concat([header, Buffer.from([1, 2])]));
}

test('OpenAI settings are authenticated and transcription sends normalized multipart to the saved endpoint', async () => {
  const { app, request } = await setup();
  expect((await app.request('/api/voice/settings')).status).toBe(401);
  const calls: Array<{ path: string; auth: string | null; form: FormData }> = [];
  const server = Bun.serve({
    hostname: '127.0.0.1', port: 0,
    async fetch(req) {
      calls.push({ path: new URL(req.url).pathname, auth: req.headers.get('authorization'), form: await req.formData() });
      return Response.json({ text: '  hello from STT  ' });
    },
  });
  cleanup.push(() => { void server.stop(true); });
  const settings = { provider: 'openai', baseUrl: server.url.href + 'v1/', model: 'configured-model', apiKey: 'secret-key' };
  const previousKey = process.env.ERNESTE_SECRET_KEY;
  process.env.ERNESTE_SECRET_KEY = 'test-deployment-secret';
  cleanup.push(() => {
    if (previousKey === undefined) delete process.env.ERNESTE_SECRET_KEY;
    else process.env.ERNESTE_SECRET_KEY = previousKey;
  });
  const save = await request('settings', 'PUT', JSON.stringify(settings));
  expect(save.status).toBe(200);
  const stored = await (await request('settings')).json();
  expect(stored.settings).toEqual({ provider: 'openai', baseUrl: settings.baseUrl, model: settings.model, hasKey: true });
  expect((await request('test', 'POST')).status).toBe(200);
  expect((await request('transcribe', 'POST', 'invalid')).status).toBe(400);
  const response = await request('transcribe', 'POST', recording(), { 'X-Erneste-Language': 'en' });
  expect(await response.json()).toEqual({ text: 'hello from STT' });
  expect(calls).toHaveLength(2);
  const { path, auth, form } = calls[1]!;
  expect(path).toBe('/v1/audio/transcriptions');
  expect(auth).toBe('Bearer secret-key');
  expect(form.get('model')).toBe('configured-model');
  expect(form.get('language')).toBe('en');
  const file = form.get('file') as File;
  expect(file.type).toMatch(/^audio\/(x-)?wav$/);
  expect(new Uint8Array(await file.arrayBuffer())).toEqual(recording());

  const old = process.env.ERNESTE_VOICE_ADMIN_USER_ID;
  process.env.ERNESTE_VOICE_ADMIN_USER_ID = 'a-different-user';
  try {
    expect(await (await request('settings')).json()).toMatchObject({ enabled: true, canConfigure: false, activeProvider: 'openai' });
    expect((await request('settings', 'PUT', JSON.stringify(settings))).status).toBe(403);
    expect((await request('test', 'POST')).status).toBe(403);
    expect((await request('transcribe', 'POST', recording())).status).toBe(200);
  } finally {
    if (old === undefined) delete process.env.ERNESTE_VOICE_ADMIN_USER_ID;
    else process.env.ERNESTE_VOICE_ADMIN_USER_ID = old;
  }
});

test('Wyoming describes models, selects the sole model and exchanges framed PCM and transcript over TCP', async () => {
  const { request } = await setup();
  const events: Array<{ type: string; data: unknown; payload: Buffer }> = [];
  const server = createServer((socket) => {
    let buffer = Buffer.alloc(0);
    function reply(type: string, data: object) {
      const json = JSON.stringify(data);
      socket.write(JSON.stringify({ type, data_length: Buffer.byteLength(json) }) + '\n');
      socket.end(json);
    }
    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, Buffer.from(chunk)]);
      let newline = buffer.indexOf(10);
      while (newline >= 0) {
        const { type, data_length: dataLength, payload_length: payloadLength } = JSON.parse(buffer.subarray(0, newline).toString());
        const start = newline + 1;
        const end = start + dataLength + payloadLength;
        if (buffer.length < end) break;
        const data = dataLength ? JSON.parse(buffer.subarray(start, start + dataLength).toString()) : undefined;
        events.push({ type, data, payload: buffer.subarray(end - payloadLength, end) });
        buffer = buffer.subarray(end);
        if (type === 'describe') reply('info', { asr: [{ models: [{ name: 'sole-model' }] }] });
        if (type === 'audio-stop') reply('transcript', { text: ' recognized ' });
        newline = buffer.indexOf(10);
      }
    });
  });
  server.listen(0, '127.0.0.1');
  cleanup.push(() => server.close());
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected TCP address');
  const settings = { provider: 'wyoming', host: '127.0.0.1', port: address.port };
  expect((await request('settings', 'PUT', JSON.stringify(settings))).status).toBe(200);
  expect(await (await request('test', 'POST')).json()).toEqual({ models: ['sole-model'] });
  const result = await request('transcribe', 'POST', recording());
  expect(await result.json()).toEqual({ text: 'recognized' });
  expect(events.map((event) => event.type)).toEqual(['describe', 'describe', 'transcribe', 'audio-start', 'audio-chunk', 'audio-stop']);
  expect(events[2]?.data).toEqual({ name: 'sole-model' });
  expect(events[3]?.data).toEqual({ rate: 16000, width: 2, channels: 1 });
  expect(events[4]?.payload).toEqual(Buffer.from([1, 2]));
});

test('Multiple voice input and output providers persist, enforce single active, and support testing by providerId', async () => {
  const { request } = await setup();
  const payload = {
    providers: [
      { id: 'wyoming-1', name: 'Office Whisper', active: true, provider: 'wyoming', host: '127.0.0.1', port: 10300 },
      { id: 'wyoming-2', name: 'Lab Whisper', active: true, provider: 'wyoming', host: '127.0.0.1', port: 10301 },
    ],
    outputProviders: [
      { id: 'browser-1', name: 'Browser Default', active: true, provider: 'browser', voiceURI: '' },
      { id: 'wyoming-tts-1', name: 'Piper TTS', active: false, provider: 'wyoming', host: '127.0.0.1', port: 10200, voice: 'en_US-lessac' },
    ],
  };
  expect((await request('settings', 'PUT', JSON.stringify(payload))).status).toBe(200);
  const stored = await (await request('settings')).json();
  expect(stored.enabled).toBe(true);
  expect(stored.providers).toHaveLength(2);
  expect(stored.providers[0].active).toBe(true);
  expect(stored.providers[1].active).toBe(false);
  expect(stored.outputProviders).toHaveLength(2);
  expect(stored.outputProviders[1].name).toBe('Piper TTS');
  expect((await request('test', 'POST', JSON.stringify({ providerId: 'missing-id' }))).status).toBe(404);
});

test('POST /api/voice/transcribe accepts user API Bearer tokens without session cookies', async () => {
  const { app, request } = await setup();
  const server = Bun.serve({
    hostname: '127.0.0.1', port: 0,
    async fetch() {
      return Response.json({ text: 'from bearer token' });
    },
  });
  cleanup.push(() => { void server.stop(true); });
  expect((await request('settings', 'PUT', JSON.stringify({
    provider: 'openai', baseUrl: server.url.href, model: 'parakeet-ultra',
  }))).status).toBe(200);

  const created = await app.request('/api/settings/tokens', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tokenType: 'api', label: 'Mini CLI' }),
  });
  expect(created.status).toBe(201);
  const { secret } = await created.json() as { secret: string };
  expect(secret.startsWith('ern_api_')).toBe(true);

  const response = await app.request('/api/voice/transcribe', {
    method: 'POST',
    headers: { Authorization: `Bearer ${secret}` },
    body: recording(),
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ text: 'from bearer token' });
});

function createCompareForm(
  targets: unknown,
  fileData: Uint8Array | string = recording(),
  language?: string,
) {
  const form = new FormData();
  if (targets !== undefined) {
    form.set('targets', typeof targets === 'string' ? targets : JSON.stringify(targets));
  }
  if (fileData instanceof Uint8Array) {
    form.set('file', new Blob([new Uint8Array(fileData)], { type: 'audio/wav' }), 'clip.wav');
  } else if (typeof fileData === 'string') {
    form.set('file', new Blob([fileData], { type: 'audio/wav' }), 'clip.wav');
  }
  if (language !== undefined) form.set('language', language);
  return form;
}

test('isRemoteHost classifies local/LAN hosts vs public remote hosts', () => {
  expect(isRemoteHost('localhost')).toBe(false);
  expect(isRemoteHost('http://127.0.0.1:8000/v1')).toBe(false);
  expect(isRemoteHost('::1')).toBe(false);
  expect(isRemoteHost('0.0.0.0')).toBe(false);
  expect(isRemoteHost('http://whisper.local:9000')).toBe(false);
  expect(isRemoteHost('asr.lan')).toBe(false);
  expect(isRemoteHost('asr.home')).toBe(false);
  expect(isRemoteHost('asr.internal')).toBe(false);
  expect(isRemoteHost('10.0.0.5')).toBe(false);
  expect(isRemoteHost('172.16.4.2')).toBe(false);
  expect(isRemoteHost('192.168.1.42')).toBe(false);
  expect(isRemoteHost('169.254.1.1')).toBe(false);
  expect(isRemoteHost('100.64.12.34')).toBe(false);
  expect(isRemoteHost('fd12:3456::1')).toBe(false);
  expect(isRemoteHost('wyoming-whisper')).toBe(false);

  expect(isRemoteHost('https://api.openai.com/v1')).toBe(true);
  expect(isRemoteHost('https://api.groq.com/openai/v1')).toBe(true);
  expect(isRemoteHost('8.8.8.8')).toBe(true);
});

test('POST /api/voice/playground/stt-compare runs OpenAI and Wyoming targets in parallel with model override and preserves active settings', async () => {
  const { request } = await setup();
  const openaiCalls: Array<{ model: FormDataEntryValue | null; language: FormDataEntryValue | null }> = [];
  const openaiServer = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(req) {
      const form = await req.formData();
      openaiCalls.push({ model: form.get('model'), language: form.get('language') });
      return Response.json({ text: `openai:${form.get('model')}` });
    },
  });
  cleanup.push(() => { void openaiServer.stop(true); });

  const wyomingModels: Array<string | undefined> = [];
  const wyomingServer = createServer((socket) => {
    let buffer = Buffer.alloc(0);
    function reply(type: string, data: object) {
      const json = JSON.stringify(data);
      socket.write(JSON.stringify({ type, data_length: Buffer.byteLength(json) }) + '\n');
      socket.end(json);
    }
    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, Buffer.from(chunk)]);
      let newline = buffer.indexOf(10);
      while (newline >= 0) {
        const { type, data_length: dataLength, payload_length: payloadLength } = JSON.parse(buffer.subarray(0, newline).toString());
        const start = newline + 1;
        const end = start + dataLength + payloadLength;
        if (buffer.length < end) break;
        const data = dataLength ? JSON.parse(buffer.subarray(start, start + dataLength).toString()) : undefined;
        buffer = buffer.subarray(end);
        if (type === 'transcribe') wyomingModels.push(data?.name);
        if (type === 'audio-stop') reply('transcript', { text: 'wyoming transcript' });
        newline = buffer.indexOf(10);
      }
    });
  });
  wyomingServer.listen(0, '127.0.0.1');
  cleanup.push(() => wyomingServer.close());
  await once(wyomingServer, 'listening');
  const address = wyomingServer.address();
  if (!address || typeof address === 'string') throw new Error('Expected TCP address');

  const savePayload = {
    providers: [
      { id: 'openai-local', name: 'Local OpenAI', active: true, provider: 'openai', baseUrl: openaiServer.url.href, model: 'base-model' },
      { id: 'wyoming-local', name: 'Local Wyoming', active: false, provider: 'wyoming', host: '127.0.0.1', port: address.port, model: 'default-whisper' },
    ],
  };
  expect((await request('settings', 'PUT', JSON.stringify(savePayload))).status).toBe(200);
  const settingsBefore = await (await request('settings')).json();

  const compareForm = createCompareForm(
    [
      { providerId: 'openai-local', model: 'override-model' },
      { providerId: 'wyoming-local', model: 'wyoming-override' },
    ],
    recording(),
    'en',
  );
  const res = await request('playground/stt-compare', 'POST', compareForm);
  expect(res.status).toBe(200);
  expect(res.headers.get('cache-control')).toBe('no-store');
  const body = await res.json() as {
    results: Array<{
      providerId: string;
      providerName: string;
      provider: string;
      model?: string;
      isRemote: boolean;
      transcript?: string;
      latencyMs: number;
      error?: string;
    }>;
  };
  expect(body.results).toHaveLength(2);
  expect(body.results[0]).toMatchObject({
    providerId: 'openai-local',
    providerName: 'Local OpenAI',
    provider: 'openai',
    model: 'override-model',
    isRemote: false,
    transcript: 'openai:override-model',
  });
  expect(body.results[0]!.latencyMs).toBeGreaterThanOrEqual(0);
  expect(body.results[0]!.error).toBeUndefined();

  expect(body.results[1]).toMatchObject({
    providerId: 'wyoming-local',
    providerName: 'Local Wyoming',
    provider: 'wyoming',
    model: 'wyoming-override',
    isRemote: false,
    transcript: 'wyoming transcript',
  });
  expect(body.results[1]!.latencyMs).toBeGreaterThanOrEqual(0);
  expect(body.results[1]!.error).toBeUndefined();

  expect(openaiCalls).toEqual([{ model: 'override-model', language: 'en' }]);
  expect(wyomingModels).toEqual(['wyoming-override']);

  const settingsAfter = await (await request('settings')).json();
  expect(settingsAfter).toEqual(settingsBefore);
});

test('POST /api/voice/playground/stt-compare isolates partial failures and marks remote providers', async () => {
  const { request } = await setup();
  const okServer = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch() {
      return Response.json({ text: 'healthy transcript' });
    },
  });
  const failServer = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch() {
      return Response.json({ error: { message: 'Upstream exploded' } }, { status: 500 });
    },
  });
  cleanup.push(() => { void okServer.stop(true); void failServer.stop(true); });

  const savePayload = {
    providers: [
      { id: 'ok-1', name: 'Healthy Local', active: true, provider: 'openai', baseUrl: okServer.url.href, model: 'm1' },
      { id: 'fail-1', name: 'Broken Local', active: false, provider: 'openai', baseUrl: failServer.url.href, model: 'm2' },
      { id: 'remote-1', name: 'OpenAI Cloud', active: false, provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'whisper-1' },
    ],
  };
  expect((await request('settings', 'PUT', JSON.stringify(savePayload))).status).toBe(200);

  const form = createCompareForm([
    { providerId: 'ok-1' },
    { providerId: 'fail-1' },
    { providerId: 'missing-provider' },
  ]);
  const res = await request('playground/stt-compare', 'POST', form);
  expect(res.status).toBe(200);
  const { results } = await res.json() as {
    results: Array<{
      providerId: string;
      provider: string;
      isRemote: boolean;
      transcript?: string;
      error?: string;
      latencyMs: number;
    }>;
  };
  expect(results).toHaveLength(3);
  expect(results[0]).toMatchObject({ providerId: 'ok-1', provider: 'openai', isRemote: false, transcript: 'healthy transcript' });
  expect(results[0]!.error).toBeUndefined();
  expect(results[1]).toMatchObject({ providerId: 'fail-1', provider: 'openai', isRemote: false });
  expect(results[1]!.transcript).toBeUndefined();
  expect(results[1]!.error).toContain('HTTP 500');
  expect(results[2]).toMatchObject({ providerId: 'missing-provider', provider: 'unknown', isRemote: false, error: 'Voice provider not found' });
});

test('POST /api/voice/playground/stt-compare enforces auth, canConfigure, WAV validation, and target validation', async () => {
  const { app, request } = await setup();

  // 401 without auth
  const unauth = await app.request('/api/voice/playground/stt-compare', {
    method: 'POST',
    body: createCompareForm([{ providerId: 'p1' }]),
  });
  expect(unauth.status).toBe(401);

  // 403 when !canConfigure
  const oldAdmin = process.env.ERNESTE_VOICE_ADMIN_USER_ID;
  process.env.ERNESTE_VOICE_ADMIN_USER_ID = 'someone-else';
  try {
    const forbidden = await request('playground/stt-compare', 'POST', createCompareForm([{ providerId: 'p1' }]));
    expect(forbidden.status).toBe(403);
  } finally {
    if (oldAdmin === undefined) delete process.env.ERNESTE_VOICE_ADMIN_USER_ID;
    else process.env.ERNESTE_VOICE_ADMIN_USER_ID = oldAdmin;
  }

  // 400 invalid WAV
  const badWav = await request('playground/stt-compare', 'POST', createCompareForm([{ providerId: 'p1' }], 'not-a-wav'));
  expect(badWav.status).toBe(400);

  // 400 invalid targets (empty array)
  const emptyTargets = await request('playground/stt-compare', 'POST', createCompareForm([]));
  expect(emptyTargets.status).toBe(400);

  // 400 invalid targets (malformed JSON)
  const badJsonTargets = await request('playground/stt-compare', 'POST', createCompareForm('{not-json'));
  expect(badJsonTargets.status).toBe(400);
});

test('AIR Voice plugin tests connection, auto-imports STT/TTS models, syncs additions/removals, and disconnects cleanly', async () => {
  const { request } = await setup();
  const previousKey = process.env.ERNESTE_SECRET_KEY;
  process.env.ERNESTE_SECRET_KEY = 'test-deployment-secret';
  cleanup.push(() => {
    if (previousKey === undefined) delete process.env.ERNESTE_SECRET_KEY;
    else process.env.ERNESTE_SECRET_KEY = previousKey;
  });

  let modelsList = [
    { id: 'qwen3-32b', object: 'model', created: 1700000000, owned_by: 'omlx', capability: 'llm' },
    { id: 'parakeet-ultra', object: 'model', created: 1700000000, owned_by: 'macos-speech', capability: 'transcription' },
    { id: 'phonon-40m-multilingual', object: 'model', created: 1700000000, owned_by: 'phonon-tts', capability: 'speech' },
  ];
  const seenAuth: Array<string | null> = [];

  const airServer = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch(req) {
      const path = new URL(req.url).pathname;
      const auth = req.headers.get('authorization');
      seenAuth.push(auth);
      if (auth !== 'Bearer air-secret-token') {
        return Response.json({ error: { message: 'Invalid token' } }, { status: 401 });
      }
      if (path === '/v1/models') {
        return Response.json({ object: 'list', data: modelsList });
      }
      if (path === '/v1/audio/voices') {
        return Response.json({
          model: 'phonon-40m-multilingual',
          default_voice: 'Easton',
          voices: ['Easton'],
        });
      }
      return new Response('Not found', { status: 404 });
    },
  });
  cleanup.push(() => { void airServer.stop(true); });

  const baseUrl = airServer.url.href.replace(/\/$/, '');

  // Seed a manual provider so we verify AIR sync never clobbers manual providers
  const seedSave = await request('settings', 'PUT', JSON.stringify({
    providers: [{ id: 'manual-browser', name: 'Browser', active: false, provider: 'browser' }],
    outputProviders: [{ id: 'browser-default', name: 'Browser speech', active: true, provider: 'browser', voiceURI: '' }],
  }));
  expect(seedSave.status).toBe(200);

  // 1. Test connection with wrong key fails with 502
  const badTest = await request('plugins/test', 'POST', JSON.stringify({
    kind: 'air-voice',
    baseUrl,
    apiKey: 'wrong-token',
  }));
  expect(badTest.status).toBe(502);

  // 2. Test connection with valid key (including accidental whitespace / Bearer prefix) discovers only transcription & speech models
  const okTest = await request('plugins/test', 'POST', JSON.stringify({
    kind: 'air-voice',
    baseUrl,
    apiKey: '  Bearer air-secret-token  ',
  }));
  expect(okTest.status).toBe(200);
  expect(await okTest.json()).toEqual({
    ok: true,
    inputModels: ['parakeet-ultra'],
    outputModels: ['phonon-40m-multilingual'],
    defaultVoice: 'Easton',
    voices: ['Easton'],
  });

  // 3. Connect AIR Voice -> auto-imports input and output models
  const connectRes = await request('plugins/connect', 'POST', JSON.stringify({
    kind: 'air-voice',
    baseUrl,
    apiKey: 'air-secret-token',
  }));
  expect(connectRes.status).toBe(200);
  const connectBody = await connectRes.json();
  expect(connectBody.connected).toBe(true);
  expect(connectBody.importedInputs).toBe(1);
  expect(connectBody.importedOutputs).toBe(1);
  expect(connectBody.plugin).toMatchObject({
    id: 'air-voice',
    kind: 'air-voice',
    name: 'AIR Voice',
    baseUrl,
    hasKey: true,
    connected: true,
    importedInputCount: 1,
    importedOutputCount: 1,
  });

  const settingsAfterConnect = await (await request('settings')).json();
  expect(settingsAfterConnect.providers).toHaveLength(2);
  expect(settingsAfterConnect.providers.find((p: { id: string }) => p.id === 'air-stt-parakeet-ultra')).toMatchObject({
    name: 'AIR Voice · parakeet-ultra',
    provider: 'openai',
    baseUrl,
    model: 'parakeet-ultra',
    pluginId: 'air-voice',
    hasKey: true,
  });
  expect(settingsAfterConnect.outputProviders.find((p: { id: string }) => p.id === 'air-tts-phonon-40m-multilingual')).toMatchObject({
    name: 'AIR Voice · phonon-40m-multilingual',
    provider: 'openai',
    baseUrl,
    model: 'phonon-40m-multilingual',
    voice: 'Easton',
    voices: ['Easton'],
    pluginId: 'air-voice',
    hasKey: true,
  });

  // 4. Sync after models change on AIR server: add whisper-v3, remove phonon-40m-multilingual
  modelsList = [
    { id: 'parakeet-ultra', object: 'model', created: 1700000000, owned_by: 'macos-speech', capability: 'transcription' },
    { id: 'whisper-v3', object: 'model', created: 1700000000, owned_by: 'macos-speech', capability: 'transcription' },
  ];
  const syncRes = await request('plugins/air-voice/sync', 'POST');
  expect(syncRes.status).toBe(200);
  const syncBody = await syncRes.json();
  expect(syncBody.inputModels).toEqual(['parakeet-ultra', 'whisper-v3']);
  expect(syncBody.outputModels).toEqual([]);

  const settingsAfterSync = await (await request('settings')).json();
  expect(settingsAfterSync.providers.map((p: { id: string }) => p.id)).toEqual([
    'manual-browser',
    'air-stt-parakeet-ultra',
    'air-stt-whisper-v3',
  ]);
  expect(settingsAfterSync.outputProviders.map((p: { id: string }) => p.id)).toEqual([
    'browser-default',
  ]);

  // 5. Disconnect AIR Voice -> removes plugin and its imported providers, keeps manual providers
  const disconnectRes = await request('plugins/air-voice', 'DELETE');
  expect(disconnectRes.status).toBe(200);
  const settingsAfterDisconnect = await (await request('settings')).json();
  expect(settingsAfterDisconnect.plugins).toEqual([]);
  expect(settingsAfterDisconnect.providers.map((p: { id: string }) => p.id)).toEqual(['manual-browser']);
  expect(settingsAfterDisconnect.outputProviders.map((p: { id: string }) => p.id)).toEqual(['browser-default']);
  expect(seenAuth.every((a) => a !== null)).toBe(true);
});

test('Gemini TTS output provider persists encrypted key and /api/voice/speak returns WAV from PCM inlineData', async () => {
  const previousKey = process.env.ERNESTE_SECRET_KEY;
  process.env.ERNESTE_SECRET_KEY = 'gemini-tts-test-secret';
  cleanup.push(() => {
    if (previousKey === undefined) delete process.env.ERNESTE_SECRET_KEY;
    else process.env.ERNESTE_SECRET_KEY = previousKey;
  });

  const pcmPayload = Buffer.from([0x01, 0x00, 0x02, 0x00, 0xff, 0x7f, 0x00, 0x80]);
  const seenRequests: Array<{ path: string; apiKey: string | null; body: unknown }> = [];

  const mockGemini = Bun.serve({
    port: 0,
    async fetch(req) {
      const url = new URL(req.url);
      const body = await req.json();
      seenRequests.push({
        path: url.pathname,
        apiKey: req.headers.get('x-goog-api-key'),
        body,
      });
      if (url.pathname.includes('fail-model')) {
        return Response.json(
          { error: { code: 400, message: 'Unsupported voice', status: 'INVALID_ARGUMENT' } },
          { status: 400 },
        );
      }
      return Response.json({
        candidates: [
          {
            content: {
              parts: [
                {
                  inlineData: {
                    mimeType: 'audio/L16;codec=pcm;rate=24000',
                    data: pcmPayload.toString('base64'),
                  },
                },
              ],
            },
          },
        ],
      });
    },
  });
  cleanup.push(() => mockGemini.stop());

  const { request } = await setup();
  const baseUrl = `http://127.0.0.1:${mockGemini.port}`;

  const saveRes = await request(
    'settings',
    'PUT',
    JSON.stringify({
      providers: [],
      outputProviders: [
        {
          id: 'gemini-flash-tts',
          name: 'Gemini 2.5 Flash TTS',
          active: true,
          provider: 'gemini',
          model: 'gemini-2.5-flash-preview-tts',
          voice: 'Kore',
          baseUrl,
          apiKey: 'AIzaTestKey123',
        },
        {
          id: 'gemini-fail-tts',
          name: 'Gemini Fail TTS',
          active: false,
          provider: 'gemini',
          model: 'fail-model',
          voice: 'Puck',
          baseUrl,
          apiKey: 'AIzaTestKey123',
        },
      ],
    }),
  );
  expect(saveRes.status).toBe(200);

  const settingsRes = await request('settings');
  expect(settingsRes.status).toBe(200);
  const settings = await settingsRes.json();
  expect(settings.outputProviders[0]).toMatchObject({
    id: 'gemini-flash-tts',
    provider: 'gemini',
    model: 'gemini-2.5-flash-preview-tts',
    voice: 'Kore',
    hasKey: true,
  });
  expect(settings.outputProviders[0].apiKey).toBeUndefined();
  expect(settings.outputProviders[0].keyEnc).toBeUndefined();

  // Synthesize speech using the active Gemini TTS provider with a voice override
  const speakRes = await request(
    'speak',
    'POST',
    JSON.stringify({ text: 'Hello from Gemini TTS!', voice: 'Aoede' }),
  );
  expect(speakRes.status).toBe(200);
  expect(speakRes.headers.get('content-type')).toBe('audio/wav');
  const wav = Buffer.from(await speakRes.arrayBuffer());
  expect(wav.subarray(0, 4).toString('ascii')).toBe('RIFF');
  expect(wav.subarray(8, 12).toString('ascii')).toBe('WAVE');
  expect(wav.readUInt32LE(24)).toBe(24000);
  expect(wav.subarray(44)).toEqual(pcmPayload);

  expect(seenRequests[0]).toEqual({
    path: '/v1beta/models/gemini-2.5-flash-preview-tts:generateContent',
    apiKey: 'AIzaTestKey123',
    body: {
      contents: [{ parts: [{ text: 'Hello from Gemini TTS!' }] }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: 'Aoede' },
          },
        },
      },
    },
  });

  // Upstream error surfaces clearly
  const failRes = await request(
    'speak',
    'POST',
    JSON.stringify({ text: 'Test failure', providerId: 'gemini-fail-tts' }),
  );
  expect(failRes.status).toBe(502);
  const failBody = await failRes.json();
  expect(failBody.error).toContain('Unsupported voice');
});

test('POST /api/voice/speak streams raw PCM with X-Sample-Rate/X-Channels/X-Bit-Depth and supports WAV fallback', async () => {
  const seenFormats: string[] = [];
  const chunk1 = new Uint8Array([1, 2, 3, 4]);
  const chunk2 = new Uint8Array([5, 6, 7, 8]);

  const airServer = Bun.serve({
    port: 0,
    async fetch(req) {
      const url = new URL(req.url);
      if (url.pathname === '/v1/audio/speech') {
        const body = (await req.json()) as { response_format?: string };
        seenFormats.push(body.response_format ?? '');
        if (body.response_format === 'pcm') {
          const stream = new ReadableStream<Uint8Array>({
            async start(controller) {
              controller.enqueue(chunk1);
              await Bun.sleep(10);
              controller.enqueue(chunk2);
              controller.close();
            },
          });
          return new Response(stream, {
            status: 200,
            headers: {
              'Content-Type': 'audio/pcm',
              'X-Sample-Rate': '24000',
              'X-Channels': '1',
              'X-Bit-Depth': '16',
            },
          });
        }
        return new Response(new Uint8Array([82, 73, 70, 70]), {
          status: 200,
          headers: { 'Content-Type': 'audio/wav' },
        });
      }
      return new Response('Not found', { status: 404 });
    },
  });

  try {
    const { request } = await setup();
    const saveRes = await request(
      'settings',
      'PUT',
      JSON.stringify({
        providers: [],
        outputProviders: [
          {
            id: 'air-tts-kokoro',
            name: 'AIR Voice · kokoro',
            active: true,
            provider: 'openai',
            baseUrl: `http://127.0.0.1:${airServer.port}`,
            model: 'kokoro',
            voice: 'af_heart',
          },
        ],
      }),
    );
    expect(saveRes.status).toBe(200);

    // Streaming PCM request
    const pcmRes = await request(
      'speak',
      'POST',
      JSON.stringify({ text: 'Streaming PCM test.', responseFormat: 'pcm' }),
    );
    expect(pcmRes.status).toBe(200);
    expect(pcmRes.headers.get('content-type')).toBe('audio/pcm');
    expect(pcmRes.headers.get('x-sample-rate')).toBe('24000');
    expect(pcmRes.headers.get('x-channels')).toBe('1');
    expect(pcmRes.headers.get('x-bit-depth')).toBe('16');
    const receivedBytes = new Uint8Array(await pcmRes.arrayBuffer());
    expect(Array.from(receivedBytes)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);

    // Buffered WAV fallback request
    const wavRes = await request(
      'speak',
      'POST',
      JSON.stringify({ text: 'Buffered WAV test.', responseFormat: 'wav' }),
    );
    expect(wavRes.status).toBe(200);
    expect(wavRes.headers.get('content-type')).toBe('audio/wav');
    expect(Array.from(new Uint8Array(await wavRes.arrayBuffer()))).toEqual([82, 73, 70, 70]);

    expect(seenFormats).toEqual(['pcm', 'wav']);
  } finally {
    airServer.stop(true);
  }
});
