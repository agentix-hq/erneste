import { afterEach, expect, test } from 'bun:test';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { createApp } from '../src/app';
import { createDb } from '../src/db';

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
    expect(await (await request('settings')).json()).toEqual({ enabled: true, canConfigure: false, activeProvider: 'openai' });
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
