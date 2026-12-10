import { createConnection } from 'node:net';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import type { createAuth } from './auth';
import type { ErnesteDb } from './db';
import { appSettings, user } from './db/schema';
import { decryptSecret, encryptSecret } from '../../../packages/mcp-gateway/src/index';
import { getOAuthSecretKey } from './oauth-store';

const format = { rate: 16000, width: 2, channels: 1 };
const audioLimit = 60 * format.rate * format.width + 44;
const responseLimit = 256 * 1024;
const field = z.string().trim().min(1).max(256);
const configSchema = z.discriminatedUnion('provider', [
  z.object({ provider: z.literal('off') }),
  z.object({
    provider: z.literal('openai'), model: field,
    baseUrl: z.string().max(2048).url().refine((value) => {
      const url = new URL(value);
      return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && !url.search && !url.hash;
    }),
    apiKey: z.string().max(4096).regex(/^[!-~]*$/).optional(),
  }),
  z.object({
    provider: z.literal('wyoming'), model: field.optional(),
    host: field.regex(/^[a-zA-Z0-9._:-]+$/), port: z.number().int().min(1).max(65535),
  }),
]);
type Config = z.infer<typeof configSchema>;
type Stored = Exclude<Config, { provider: 'openai' }> |
  (Omit<Extract<Config, { provider: 'openai' }>, 'apiKey'> & { keyEnc?: string });

async function read(body: ReadableStream<Uint8Array> | null, limit: number, signal: AbortSignal) {
  if (!body) return Buffer.alloc(0);
  const reader = body.getReader();
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', cancel, { once: true });
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      signal.throwIfAborted();
      const { value, done } = await reader.read();
      signal.throwIfAborted();
      if (done) return Buffer.concat(chunks, size);
      size += value.length;
      if (size > limit) throw new Error('Size limit exceeded');
      chunks.push(value);
    }
  } finally {
    signal.removeEventListener('abort', cancel);
    cancel();
  }
}

function wavHeader(pcmLength: number) {
  const header = Buffer.alloc(44);
  header.write('RIFF');
  header.writeUInt32LE(pcmLength + 36, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(format.channels, 22);
  header.writeUInt32LE(format.rate, 24);
  header.writeUInt32LE(format.rate * format.width, 28);
  header.writeUInt16LE(format.width, 32);
  header.writeUInt16LE(format.width * 8, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcmLength, 40);
  return header;
}

function frame(type: string, data?: object, payload?: Buffer) {
  // Wyoming places JSON data immediately after the newline-terminated header.
  const json = data ? JSON.stringify(data) : '';
  return Buffer.concat([
    Buffer.from(JSON.stringify({ type, data_length: Buffer.byteLength(json), payload_length: payload?.length ?? 0 }) + '\n'),
    Buffer.from(json), ...(payload ? [payload] : []),
  ]);
}

async function wyoming(config: Extract<Stored, { provider: 'wyoming' }>, expected: string, frames: Buffer[], signal: AbortSignal) {
  const socket = createConnection({ host: config.host, port: config.port, signal });
  try {
    // At most one bounded recording is queued on the socket.
    for (const packet of frames) socket.write(packet);
    let pending = Buffer.alloc(0);
    let received = 0;
    for await (const chunk of socket) {
      received += chunk.length;
      if (received > responseLimit) throw new Error('Wyoming response too large');
      pending = Buffer.concat([pending, chunk]);
      let newline = pending.indexOf(10);
      while (newline >= 0) {
        const header = JSON.parse(pending.subarray(0, newline).toString());
        const dataLength = header.data_length ?? 0;
        const payloadLength = header.payload_length ?? 0;
        if ([dataLength, payloadLength].some((n) => !Number.isSafeInteger(n) || n < 0 || n > responseLimit)) {
          throw new Error('Invalid Wyoming frame');
        }
        const end = newline + 1 + dataLength + payloadLength;
        if (pending.length < end) break;
        const data = dataLength
          ? { ...header.data, ...JSON.parse(pending.subarray(newline + 1, newline + 1 + dataLength).toString()) }
          : header.data;
        if (header.type === expected) return data;
        if (header.type === 'error') throw new Error('Wyoming rejected request');
        pending = pending.subarray(end);
        newline = pending.indexOf(10);
      }
    }
    throw new Error('Wyoming closed the connection');
  } finally {
    socket.destroy();
  }
}

const infoSchema = z.object({
  asr: z.array(z.object({ models: z.array(z.object({ name: field })) })),
});

async function models(config: Extract<Stored, { provider: 'wyoming' }>, signal: AbortSignal) {
  const info = infoSchema.parse(await wyoming(config, 'info', [frame('describe')], signal));
  return [...new Set(info.asr.flatMap((program) => program.models.map((model) => model.name)))];
}

async function transcribe(config: Exclude<Stored, { provider: 'off' }>, audio: Buffer, signal: AbortSignal, language?: string) {
  if (config.provider === 'openai') {
    const form = new FormData();
    form.set('file', new Blob([new Uint8Array(audio)], { type: 'audio/wav' }), 'recording.wav');
    form.set('model', config.model);
    if (language) form.set('language', language);
    const base = config.baseUrl.replace(/\/+$/, '').replace(/\/v1$/, '');
    const response = await fetch(base + '/v1/audio/transcriptions', {
      method: 'POST', body: form, signal, redirect: 'error',
      headers: config.keyEnc ? { Authorization: 'Bearer ' + decryptSecret(config.keyEnc, getOAuthSecretKey()) } : {},
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error('Transcription rejected');
    }
    const body = (await read(response.body, responseLimit, signal)).toString().trim();
    if (response.headers.get('content-type')?.includes('json') || body.startsWith('{')) {
      return z.object({ text: z.string() }).parse(JSON.parse(body)).text.trim();
    }
    return body;
  }
  let name = config.model;
  if (!name) {
    const available = await models(config, signal);
    if (available.length === 1) name = available[0];
  }
  const packets = [frame('transcribe', { name, language }), frame('audio-start', format)];
  for (let offset = 44; offset < audio.length; offset += 3200) {
    packets.push(frame('audio-chunk', format, audio.subarray(offset, offset + 3200)));
  }
  packets.push(frame('audio-stop'));
  const result = await wyoming(config, 'transcript', packets, signal);
  return z.object({ text: z.string() }).parse(result).text.trim();
}

export function voiceRoutes(db: ErnesteDb, auth: ReturnType<typeof createAuth>) {
  const load = (): Stored => {
    const row = db.select().from(appSettings).where(eq(appSettings.key, 'voice_input')).get();
    return row ? JSON.parse(row.value) : { provider: 'off' };
  };
  return new Hono().all('/api/voice/:operation', async (c) => {
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!session) return c.json({ error: 'Unauthorized' }, 401);
    if (c.req.method !== 'GET' && (!c.req.header('X-Erneste-Voice') ||
      c.req.header('Sec-Fetch-Site') === 'cross-site')) return c.json({ error: 'Forbidden' }, 403);
    const configuredAdmin = process.env.ERNESTE_VOICE_ADMIN_USER_ID;
    const canConfigure = configuredAdmin
      ? session.user.id === configuredAdmin
      : process.env.ERNESTE_ALLOW_MULTI_USER !== '1' &&
        db.select({ id: user.id }).from(user).limit(2).all().length === 1;
    const operation = c.req.param('operation');
    const config = load();
    const enabled = config.provider !== 'off';
    c.header('Cache-Control', 'no-store');
    if (operation === 'settings' && c.req.method === 'GET') {
      if (!canConfigure) return c.json({ enabled, canConfigure });
      if (config.provider === 'openai') {
        const { keyEnc, ...settings } = config;
        return c.json({ enabled, canConfigure, settings: { ...settings, hasKey: Boolean(keyEnc) } });
      }
      return c.json({ enabled, canConfigure, settings: config });
    }
    if (operation === 'settings' && c.req.method === 'PUT') {
      if (!canConfigure) return c.json({ error: 'Forbidden' }, 403);
      try {
        const raw = await read(c.req.raw.body, 8192, AbortSignal.timeout(5000));
        const input = configSchema.parse(JSON.parse(raw.toString()));
        let settings: Stored = input;
        if (input.provider === 'openai') {
          const { apiKey, ...fields } = input;
          if (apiKey && !process.env.ERNESTE_SECRET_KEY?.trim()) {
            return c.json({ error: 'Set ERNESTE_SECRET_KEY on the server before saving an API key.' }, 400);
          }
          const previous = load();
          settings = { ...fields, keyEnc: apiKey
            ? encryptSecret(apiKey, getOAuthSecretKey())
            : apiKey === undefined && previous.provider === 'openai' && fields.baseUrl === previous.baseUrl
              ? previous.keyEnc : undefined };
        }
        const row = { key: 'voice_input', value: JSON.stringify(settings), updatedAt: new Date().toISOString() };
        db.insert(appSettings).values(row).onConflictDoUpdate({ target: appSettings.key, set: row }).run();
        return c.json({ saved: true });
      } catch {
        return c.json({ error: 'Could not save voice input settings. Check the provider fields.' }, 400);
      }
    }
    if (c.req.method !== 'POST' || !['test', 'transcribe'].includes(operation)) {
      return c.json({ error: 'Not found' }, 404);
    }
    if (!enabled) return c.json({ error: 'Voice input is disabled. See Settings → Voice.' }, 409);
    if (operation === 'test' && !canConfigure) return c.json({ error: 'Forbidden' }, 403);
    const signal = AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(25_000)]);
    let audio: Buffer;
    const language = c.req.header('X-Erneste-Language');
    if (language && !/^[a-z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/.test(language)) {
      return c.json({ error: 'Invalid language' }, 400);
    }
    try {
      if (operation === 'transcribe') {
        audio = await read(c.req.raw.body, audioLimit, signal);
        if (audio.length < 46 || audio.length % 2 || !audio.subarray(0, 44).equals(wavHeader(audio.length - 44))) {
          return c.json({ error: 'Expected mono 16 kHz, 16-bit PCM WAV audio' }, 400);
        }
      } else {
        audio = Buffer.concat([wavHeader(32000), Buffer.alloc(32000)]);
      }
    } catch {
      return c.json({ error: 'Recording could not be uploaded or exceeded the size limit' }, 400);
    }
    try {
      if (operation === 'test' && config.provider === 'wyoming') {
        return c.json({ models: await models(config, signal) });
      }
      const text = await transcribe(config, audio, signal, language);
      return operation === 'test' ? c.json({ ok: true }) : c.json({ text });
    } catch {
      return c.json({ error: signal.aborted ? 'Voice provider timed out' : 'Voice provider could not complete the request' }, signal.aborted ? 504 : 502);
    }
  });
}
