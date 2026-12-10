import { createHash } from 'node:crypto';
import { createConnection } from 'node:net';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import type { createAuth } from './auth';
import type { ErnesteDb } from './db';
import { appSettings, bearerTokens, user } from './db/schema';
import { decryptSecret, encryptSecret } from '../../../packages/mcp-gateway/src/index';
import { getOAuthSecretKey } from './oauth-store';

const format = { rate: 16000, width: 2, channels: 1 };
const audioLimit = 60 * format.rate * format.width + 44;
const responseLimit = 256 * 1024;
const field = z.string().trim().min(1).max(256);
const httpUrl = z.string().max(2048).url().refine((value) => {
  const url = new URL(value);
  return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && !url.search && !url.hash;
});
const apiKeyField = z.string().max(4096).regex(/^[!-~]*$/).optional();
const hostField = field.regex(/^[a-zA-Z0-9._:-]+$/);
const portField = z.number().int().min(1).max(65535);

const legacyConfigSchema = z.discriminatedUnion('provider', [
  z.object({ provider: z.literal('off') }),
  z.object({ provider: z.literal('openai'), model: field, baseUrl: httpUrl, apiKey: apiKeyField }),
  z.object({ provider: z.literal('wyoming'), model: field.optional(), host: hostField, port: portField }),
]);

const inputProviderSchema = z.discriminatedUnion('provider', [
  z.object({
    id: field, name: field, active: z.boolean(),
    provider: z.literal('browser'), lang: z.string().trim().max(32).optional(),
  }),
  z.object({
    id: field, name: field, active: z.boolean(),
    provider: z.literal('openai'), model: field, baseUrl: httpUrl, apiKey: apiKeyField,
  }),
  z.object({
    id: field, name: field, active: z.boolean(),
    provider: z.literal('wyoming'), model: field.optional(), host: hostField, port: portField,
  }),
]);

const outputProviderSchema = z.discriminatedUnion('provider', [
  z.object({
    id: field, name: field, active: z.boolean(),
    provider: z.literal('browser'), voiceURI: z.string().max(512).optional(),
  }),
  z.object({
    id: field, name: field, active: z.boolean(),
    provider: z.literal('openai'), model: field, voice: field.optional(), baseUrl: httpUrl, apiKey: apiKeyField,
  }),
  z.object({
    id: field, name: field, active: z.boolean(),
    provider: z.literal('wyoming'), voice: field.optional(), host: hostField, port: portField,
  }),
]);

const multiConfigSchema = z.object({
  providers: z.array(inputProviderSchema).max(32),
  outputProviders: z.array(outputProviderSchema).max(32).optional(),
});

type InputProviderInput = z.infer<typeof inputProviderSchema>;
type StoredInputProvider =
  | Extract<InputProviderInput, { provider: 'browser' | 'wyoming' }>
  | (Omit<Extract<InputProviderInput, { provider: 'openai' }>, 'apiKey'> & { keyEnc?: string });

type OutputProviderInput = z.infer<typeof outputProviderSchema>;
type StoredOutputProvider =
  | Extract<OutputProviderInput, { provider: 'browser' | 'wyoming' }>
  | (Omit<Extract<OutputProviderInput, { provider: 'openai' }>, 'apiKey'> & { keyEnc?: string });

type Stored =
  | { provider: 'off' }
  | { provider: 'openai'; model: string; baseUrl: string; keyEnc?: string }
  | { provider: 'wyoming'; model?: string; host: string; port: number };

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
    const base = config.baseUrl
      .replace(/\/+$/, '')
      .replace(/\/v1\/audio\/transcriptions$/, '')
      .replace(/\/v1$/, '');
    const response = await fetch(base + '/v1/audio/transcriptions', {
      method: 'POST', body: form, signal, redirect: 'error',
      headers: config.keyEnc ? { Authorization: 'Bearer ' + decryptSecret(config.keyEnc, getOAuthSecretKey()) } : {},
    });
    if (!response.ok) {
      const errBody = await read(response.body, 4096, signal).then((b) => b.toString().trim()).catch(() => '');
      let detail = '';
      if (errBody) {
        try {
          const parsed = JSON.parse(errBody);
          const msg = parsed?.error?.message ?? parsed?.message ?? parsed?.error;
          const code = parsed?.error?.code;
          detail = [code, typeof msg === 'string' ? msg : ''].filter(Boolean).join(': ');
        } catch {
          detail = errBody.slice(0, 200);
        }
      }
      throw new Error(`Provider returned HTTP ${response.status}${detail ? ` (${detail})` : ''}`);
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

function toLegacySettings(provider?: StoredInputProvider): Stored {
  if (!provider || provider.provider === 'browser') return { provider: 'off' };
  if (provider.provider === 'openai') {
    const { baseUrl, model, keyEnc } = provider;
    return { provider: 'openai', baseUrl, model, ...(keyEnc ? { keyEnc } : {}) };
  }
  const { host, port, model } = provider;
  return { provider: 'wyoming', host, port, ...(model ? { model } : {}) };
}

function serializeInputProvider(provider: StoredInputProvider) {
  if (provider.provider === 'openai') {
    const { keyEnc, ...rest } = provider;
    return { ...rest, hasKey: Boolean(keyEnc) };
  }
  return provider;
}

function serializeOutputProvider(provider: StoredOutputProvider) {
  if (provider.provider === 'openai') {
    const { keyEnc, ...rest } = provider;
    return { ...rest, hasKey: Boolean(keyEnc) };
  }
  return provider;
}

const defaultOutputProviders: StoredOutputProvider[] = [
  { id: 'browser-default', name: 'Browser speech', active: true, provider: 'browser', voiceURI: '' },
];

export function voiceRoutes(db: ErnesteDb, auth: ReturnType<typeof createAuth>) {
  const loadInputs = (): StoredInputProvider[] => {
    const row = db.select().from(appSettings).where(eq(appSettings.key, 'voice_input')).get();
    if (!row) return [];
    const parsed = JSON.parse(row.value);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && typeof parsed === 'object' && 'providers' in parsed && Array.isArray(parsed.providers)) {
      return parsed.providers;
    }
    if (parsed && typeof parsed === 'object' && parsed.provider && parsed.provider !== 'off') {
      const name = parsed.provider === 'wyoming' ? 'Wyoming' : 'OpenAI-compatible';
      return [{ id: 'default', name, active: true, ...parsed }];
    }
    return [];
  };

  const loadOutputs = (): StoredOutputProvider[] => {
    const row = db.select().from(appSettings).where(eq(appSettings.key, 'voice_output')).get();
    if (!row) return defaultOutputProviders;
    const parsed = JSON.parse(row.value);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && typeof parsed === 'object' && 'providers' in parsed && Array.isArray(parsed.providers)) {
      return parsed.providers;
    }
    return defaultOutputProviders;
  };

  return new Hono().all('/api/voice/:operation', async (c) => {
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    let userId: string | undefined = session?.user?.id;
    let viaBearer = false;
    if (!userId) {
      const authHeader = c.req.header('Authorization') ?? '';
      if (authHeader.toLowerCase().startsWith('bearer ')) {
        const raw = authHeader.slice(7).trim();
        if (raw) {
          const tokenHash = createHash('sha256').update(raw).digest('hex');
          const found = db.select().from(bearerTokens).where(eq(bearerTokens.tokenHash, tokenHash)).get();
          if (found && found.tokenType === 'api') {
            if (!found.userId || db.select({ id: user.id }).from(user).where(eq(user.id, found.userId)).get()) {
              userId = found.userId ?? 'api-token';
              viaBearer = true;
            }
          }
        }
      }
    }
    if (!userId) return c.json({ error: 'Unauthorized' }, 401);
    if (!viaBearer && c.req.method !== 'GET' && (!c.req.header('X-Erneste-Voice') ||
      c.req.header('Sec-Fetch-Site') === 'cross-site')) return c.json({ error: 'Forbidden' }, 403);
    const configuredAdmin = process.env.ERNESTE_VOICE_ADMIN_USER_ID;
    const canConfigure = configuredAdmin
      ? userId === configuredAdmin
      : process.env.ERNESTE_ALLOW_MULTI_USER !== '1' &&
        db.select({ id: user.id }).from(user).limit(2).all().length === 1;
    const operation = c.req.param('operation');
    const inputProviders = loadInputs();
    const activeInput = inputProviders.find((p) => p.active);
    const config = toLegacySettings(activeInput);
    const enabled = Boolean(activeInput);
    const activeProvider = activeInput?.provider ?? null;
    const activeLang = activeInput?.provider === 'browser' ? activeInput.lang : undefined;
    c.header('Cache-Control', 'no-store');
    if (operation === 'settings' && c.req.method === 'GET') {
      if (!canConfigure) return c.json({ enabled, canConfigure, activeProvider, ...(activeLang ? { activeLang } : {}) });
      const outputProviders = loadOutputs();
      const legacy = config.provider === 'openai'
        ? { provider: 'openai' as const, baseUrl: config.baseUrl, model: config.model, hasKey: Boolean(config.keyEnc) }
        : config;
      return c.json({
        enabled,
        canConfigure,
        activeProvider,
        ...(activeLang ? { activeLang } : {}),
        settings: legacy,
        providers: inputProviders.map(serializeInputProvider),
        outputProviders: outputProviders.map(serializeOutputProvider),
      });
    }
    if (operation === 'settings' && c.req.method === 'PUT') {
      if (!canConfigure) return c.json({ error: 'Forbidden' }, 403);
      try {
        const raw = await read(c.req.raw.body, 32768, AbortSignal.timeout(5000));
        const body = JSON.parse(raw.toString());
        const now = new Date().toISOString();
        if (body && typeof body === 'object' && 'providers' in body) {
          const parsed = multiConfigSchema.parse(body);
          const prevInputs = new Map(loadInputs().map((p) => [p.id, p]));
          let seenActiveInput = false;
          const nextInputs: StoredInputProvider[] = [];
          for (const item of parsed.providers) {
            const active = item.active && !seenActiveInput;
            if (active) seenActiveInput = true;
            if (item.provider === 'openai') {
              const { apiKey, ...fields } = item;
              if (apiKey && !process.env.ERNESTE_SECRET_KEY?.trim()) {
                return c.json({ error: 'Set ERNESTE_SECRET_KEY on the server before saving an API key.' }, 400);
              }
              const prev = prevInputs.get(item.id);
              const keyEnc = apiKey
                ? encryptSecret(apiKey, getOAuthSecretKey())
                : apiKey === undefined && prev?.provider === 'openai' && fields.baseUrl === prev.baseUrl
                  ? prev.keyEnc
                  : undefined;
              nextInputs.push({ ...fields, active, ...(keyEnc ? { keyEnc } : {}) });
            } else {
              nextInputs.push({ ...item, active });
            }
          }
          const inRow = { key: 'voice_input', value: JSON.stringify({ providers: nextInputs }), updatedAt: now };
          db.insert(appSettings).values(inRow).onConflictDoUpdate({ target: appSettings.key, set: inRow }).run();

          if (parsed.outputProviders !== undefined) {
            const prevOutputs = new Map(loadOutputs().map((p) => [p.id, p]));
            let seenActiveOutput = false;
            const nextOutputs: StoredOutputProvider[] = [];
            for (const item of parsed.outputProviders) {
              const active = item.active && !seenActiveOutput;
              if (active) seenActiveOutput = true;
              if (item.provider === 'openai') {
                const { apiKey, ...fields } = item;
                if (apiKey && !process.env.ERNESTE_SECRET_KEY?.trim()) {
                  return c.json({ error: 'Set ERNESTE_SECRET_KEY on the server before saving an API key.' }, 400);
                }
                const prev = prevOutputs.get(item.id);
                const keyEnc = apiKey
                  ? encryptSecret(apiKey, getOAuthSecretKey())
                  : apiKey === undefined && prev?.provider === 'openai' && fields.baseUrl === prev.baseUrl
                    ? prev.keyEnc
                    : undefined;
                nextOutputs.push({ ...fields, active, ...(keyEnc ? { keyEnc } : {}) });
              } else {
                nextOutputs.push({ ...item, active });
              }
            }
            const outRow = { key: 'voice_output', value: JSON.stringify({ providers: nextOutputs }), updatedAt: now };
            db.insert(appSettings).values(outRow).onConflictDoUpdate({ target: appSettings.key, set: outRow }).run();
          }
          return c.json({ saved: true });
        }

        const input = legacyConfigSchema.parse(body);
        let settings: Stored = input;
        if (input.provider === 'openai') {
          const { apiKey, ...fields } = input;
          if (apiKey && !process.env.ERNESTE_SECRET_KEY?.trim()) {
            return c.json({ error: 'Set ERNESTE_SECRET_KEY on the server before saving an API key.' }, 400);
          }
          settings = {
            ...fields,
            keyEnc: apiKey
              ? encryptSecret(apiKey, getOAuthSecretKey())
              : apiKey === undefined && config.provider === 'openai' && fields.baseUrl === config.baseUrl
                ? config.keyEnc
                : undefined,
          };
        }
        const nextInputs: StoredInputProvider[] = settings.provider === 'off'
          ? []
          : [{
              id: 'default',
              name: settings.provider === 'wyoming' ? 'Wyoming' : 'OpenAI-compatible',
              active: true,
              ...settings,
            }];
        const row = { key: 'voice_input', value: JSON.stringify({ providers: nextInputs }), updatedAt: now };
        db.insert(appSettings).values(row).onConflictDoUpdate({ target: appSettings.key, set: row }).run();
        return c.json({ saved: true });
      } catch {
        return c.json({ error: 'Could not save voice input settings. Check the provider fields.' }, 400);
      }
    }
    if (c.req.method !== 'POST' || !['test', 'transcribe'].includes(operation)) {
      return c.json({ error: 'Not found' }, 404);
    }
    if (operation === 'test' && !canConfigure) return c.json({ error: 'Forbidden' }, 403);
    const signal = AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(25_000)]);
    let targetConfig = config;
    if (operation === 'test') {
      try {
        const raw = await read(c.req.raw.body, 8192, signal);
        if (raw.length > 0) {
          const parsed = z.object({
            providerId: field.optional(),
            config: z.discriminatedUnion('provider', [
              z.object({ provider: z.literal('browser'), lang: z.string().trim().max(32).optional() }),
              z.object({ provider: z.literal('openai'), model: field, baseUrl: httpUrl, apiKey: apiKeyField }),
              z.object({ provider: z.literal('wyoming'), model: field.optional(), host: hostField, port: portField }),
            ]).optional(),
          }).parse(JSON.parse(raw.toString()));
          if (parsed.config) {
            if (parsed.config.provider === 'browser') return c.json({ ok: true, browser: true });
            if (parsed.config.provider === 'openai') {
              const { apiKey, ...fields } = parsed.config;
              const existing = parsed.providerId ? inputProviders.find((p) => p.id === parsed.providerId) : undefined;
              const keyEnc = apiKey
                ? encryptSecret(apiKey, getOAuthSecretKey())
                : apiKey === undefined && existing?.provider === 'openai' && fields.baseUrl === existing.baseUrl
                  ? existing.keyEnc
                  : undefined;
              targetConfig = { ...fields, ...(keyEnc ? { keyEnc } : {}) };
            } else {
              targetConfig = parsed.config;
            }
          } else if (parsed.providerId) {
            const found = inputProviders.find((p) => p.id === parsed.providerId);
            if (!found) return c.json({ error: 'Voice provider not found' }, 404);
            if (found.provider === 'browser') return c.json({ ok: true, browser: true });
            targetConfig = toLegacySettings(found);
          }
        } else if (activeInput?.provider === 'browser') {
          return c.json({ ok: true, browser: true });
        }
      } catch {
        return c.json({ error: 'Invalid test request' }, 400);
      }
    }
    if (targetConfig.provider === 'off') return c.json({ error: 'Voice input is disabled. See Settings → Voice.' }, 409);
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
      if (operation === 'test' && targetConfig.provider === 'wyoming') {
        return c.json({ models: await models(targetConfig, signal) });
      }
      const text = await transcribe(targetConfig, audio, signal, language);
      return operation === 'test' ? c.json({ ok: true }) : c.json({ text });
    } catch (err) {
      const detail = err instanceof Error && err.message ? err.message : 'Voice provider could not complete the request';
      return c.json({ error: signal.aborted ? 'Voice provider timed out' : detail }, signal.aborted ? 504 : 502);
    }
  });
}
