import { createHash } from 'node:crypto';
import { createConnection } from 'node:net';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import type { createAuth } from './auth';
import type { HarnessAdapter } from '@erneste/acp-bridge';
import {
  InternalGenerationConfigSchema,
  runInternalGeneration,
} from './internal-generation';
import type { ErnesteDb } from './db';
import { appSettings, bearerTokens, user } from './db/schema';
import { decryptSecret, encryptSecret } from '../../../packages/mcp-gateway/src/index';
import { getOAuthSecretKey } from './oauth-store';
import type { PluginHost, ProfilePolicy } from '../../../packages/mcp-gateway/src/index';
import { voicePipelineRoutes } from './voice-pipelines';

const format = { rate: 16000, width: 2, channels: 1 };
const audioLimit = 60 * format.rate * format.width + 44;
const responseLimit = 256 * 1024;
const field = z.string().trim().min(1).max(256);
const httpUrl = z.string().max(2048).url().refine((value) => {
  const url = new URL(value);
  return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && !url.search && !url.hash;
});
const apiKeyField = z
  .string()
  .transform((value) => value.trim().replace(/^Bearer\s+/i, '').trim())
  .pipe(z.string().max(4096).regex(/^[!-~]*$/))
  .optional();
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
    allowInsecureCerts: z.boolean().optional(),
    pluginId: field.optional(),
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
    provider: z.literal('openai'), model: field, voice: field.optional(), voices: z.array(field).max(512).optional(), baseUrl: httpUrl, apiKey: apiKeyField,
    allowInsecureCerts: z.boolean().optional(),
    pluginId: field.optional(),
  }),
  z.object({
    id: field, name: field, active: z.boolean(),
    provider: z.literal('wyoming'), voice: field.optional(), host: hostField, port: portField,
  }),
  z.object({
    id: field, name: field, active: z.boolean(),
    provider: z.literal('gemini'), model: field, voice: field.optional(), baseUrl: httpUrl.optional(), apiKey: apiKeyField,
    allowInsecureCerts: z.boolean().optional(),
  }),
]);

const voicePluginTestSchema = z.object({
  pluginId: field.optional(),
  kind: z.literal('air-voice'),
  baseUrl: httpUrl,
  apiKey: apiKeyField,
  allowInsecureCerts: z.boolean().optional(),
});

const voicePluginConnectSchema = z.object({
  id: field.optional(),
  kind: z.literal('air-voice'),
  baseUrl: httpUrl,
  apiKey: apiKeyField,
  allowInsecureCerts: z.boolean().optional(),
});

export const VoicePipelineSchema = z.object({
  id: field,
  name: field,
  kind: z.literal('tts').default('tts'),
  active: z.boolean(),
  outputProviderId: field,
  voice: field.optional(),
  cleanup: InternalGenerationConfigSchema,
});

export type VoicePipeline = z.infer<typeof VoicePipelineSchema>;

const multiConfigSchema = z.object({
  providers: z.array(inputProviderSchema).max(32),
  outputProviders: z.array(outputProviderSchema).max(32).optional(),
  pipelines: z.array(VoicePipelineSchema).max(32).optional(),
});

function loadVoicePipelines(db: ErnesteDb): VoicePipeline[] {
  const row = db.select().from(appSettings).where(eq(appSettings.key, 'voice_pipelines')).get();
  if (!row) return [];
  try {
    const parsed = JSON.parse(row.value) as { pipelines?: unknown[] };
    if (!Array.isArray(parsed?.pipelines)) return [];
    const out: VoicePipeline[] = [];
    for (const item of parsed.pipelines) {
      const valid = VoicePipelineSchema.safeParse(item);
      if (valid.success) out.push(valid.data);
    }
    return out;
  } catch {
    return [];
  }
}

function saveVoicePipelines(db: ErnesteDb, pipelines: VoicePipeline[], now = new Date().toISOString()) {
  let seenActive = false;
  const normalized = pipelines.map((p) => {
    const active = p.active && !seenActive;
    if (active) seenActive = true;
    return { ...p, active };
  });
  const row = { key: 'voice_pipelines', value: JSON.stringify({ pipelines: normalized }), updatedAt: now };
  db.insert(appSettings).values(row).onConflictDoUpdate({ target: appSettings.key, set: row }).run();
  return normalized;
}

const playgroundCompareTargetsSchema = z.array(
  z.object({
    providerId: field,
    model: z.string().trim().max(256).optional(),
  }),
).min(1).max(8);

export function isRemoteHost(hostOrUrl: string): boolean {
  let host = hostOrUrl.trim().toLowerCase();
  if (!host) return false;
  if (host.includes('://')) {
    try {
      host = new URL(host).hostname.toLowerCase();
    } catch {
      return true;
    }
  }
  if (host.startsWith('[') && host.endsWith(']')) {
    host = host.slice(1, -1);
  }
  if (host.endsWith('.')) {
    host = host.slice(0, -1);
  }
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '0.0.0.0' ||
    host === '::'
  ) {
    return false;
  }
  if (
    host.endsWith('.local') ||
    host.endsWith('.lan') ||
    host.endsWith('.home') ||
    host.endsWith('.internal')
  ) {
    return false;
  }
  if (host.includes(':')) {
    if (host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80:')) {
      return false;
    }
    return true;
  }
  if (!host.includes('.')) {
    return false;
  }
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 10) return false;
    if (a === 127) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 169 && b === 254) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
  }
  return true;
}

type InputProviderInput = z.infer<typeof inputProviderSchema>;
type StoredInputProvider =
  | Extract<InputProviderInput, { provider: 'browser' | 'wyoming' }>
  | (Omit<Extract<InputProviderInput, { provider: 'openai' }>, 'apiKey'> & { keyEnc?: string });

type OutputProviderInput = z.infer<typeof outputProviderSchema>;
type StoredOutputProvider =
  | Extract<OutputProviderInput, { provider: 'browser' | 'wyoming' }>
  | (Omit<Extract<OutputProviderInput, { provider: 'openai' }>, 'apiKey'> & { keyEnc?: string })
  | (Omit<Extract<OutputProviderInput, { provider: 'gemini' }>, 'apiKey'> & { keyEnc?: string });

export type StoredVoicePlugin = {
  id: string;
  kind: 'air-voice';
  name: string;
  baseUrl: string;
  allowInsecureCerts?: boolean;
  keyEnc?: string;
  connected: boolean;
  lastSyncedAt?: string;
  lastSyncError?: string;
  importedInputIds?: string[];
  importedOutputIds?: string[];
};

const airModelsResponseSchema = z.object({
  data: z.array(
    z.object({
      id: field,
      capability: z.string().optional(),
      owned_by: z.string().optional(),
    }),
  ),
});

const airVoicesResponseSchema = z.object({
  model: z.string().optional(),
  default_voice: z.string().optional(),
  voices: z.array(z.string()).optional(),
});

function normalizeAirBaseUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '').replace(/\/v1$/, '');
}

function makeAirProviderId(prefix: 'air-stt' | 'air-tts', modelId: string): string {
  const safe = modelId.replace(/[^a-zA-Z0-9._-]/g, '_');
  return `${prefix}-${safe}`.slice(0, 256);
}

async function readAirError(response: Response, signal: AbortSignal): Promise<string> {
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
  return `AIR server returned HTTP ${response.status}${detail ? ` (${detail})` : ''}`;
}

export async function discoverAirModels(
  baseUrl: string,
  apiKey: string | undefined,
  signal: AbortSignal,
  allowInsecureCerts = false,
): Promise<{
  inputModels: string[];
  outputModels: string[];
  defaultVoice?: string;
  voices?: string[];
}> {
  const base = normalizeAirBaseUrl(baseUrl);
  const headers: Record<string, string> = apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
  const tlsOption = allowInsecureCerts ? { tls: { rejectUnauthorized: false } } : {};

  const modelsRes = await fetch(`${base}/v1/models`, {
    method: 'GET',
    headers,
    signal,
    redirect: 'error',
    ...tlsOption,
  } as RequestInit);
  if (!modelsRes.ok) {
    throw new Error(await readAirError(modelsRes, signal));
  }
  const modelsBody = (await read(modelsRes.body, responseLimit, signal)).toString().trim();
  const parsedModels = airModelsResponseSchema.parse(JSON.parse(modelsBody));

  const inputModels = [...new Set(
    parsedModels.data
      .filter((m) => m.capability === 'transcription')
      .map((m) => m.id),
  )];
  const outputModels = [...new Set(
    parsedModels.data
      .filter((m) => m.capability === 'speech')
      .map((m) => m.id),
  )];

  let defaultVoice: string | undefined;
  let voices: string[] | undefined;
  try {
    const voicesRes = await fetch(`${base}/v1/audio/voices`, {
      method: 'GET',
      headers,
      signal,
      redirect: 'error',
      ...tlsOption,
    } as RequestInit);
    if (voicesRes.ok) {
      const voicesBody = (await read(voicesRes.body, responseLimit, signal)).toString().trim();
      const parsedVoices = airVoicesResponseSchema.parse(JSON.parse(voicesBody));
      if (parsedVoices.default_voice?.trim()) defaultVoice = parsedVoices.default_voice.trim();
      if (parsedVoices.voices && parsedVoices.voices.length > 0) voices = parsedVoices.voices;
    }
  } catch {
    // Voices endpoint is best-effort; model discovery still succeeds.
  }

  return { inputModels, outputModels, defaultVoice, voices };
}

function loadVoicePlugins(db: ErnesteDb): StoredVoicePlugin[] {
  const row = db.select().from(appSettings).where(eq(appSettings.key, 'voice_plugins')).get();
  if (!row) return [];
  try {
    const parsed = JSON.parse(row.value);
    if (parsed && typeof parsed === 'object' && Array.isArray(parsed.plugins)) {
      return parsed.plugins;
    }
  } catch {
    // Ignore malformed data
  }
  return [];
}

function saveVoicePlugins(db: ErnesteDb, plugins: StoredVoicePlugin[], now: string) {
  const row = { key: 'voice_plugins', value: JSON.stringify({ plugins }), updatedAt: now };
  db.insert(appSettings).values(row).onConflictDoUpdate({ target: appSettings.key, set: row }).run();
}

function serializeVoicePlugin(plugin: StoredVoicePlugin) {
  const { keyEnc, ...rest } = plugin;
  return {
    ...rest,
    hasKey: Boolean(keyEnc),
    importedInputCount: plugin.importedInputIds?.length ?? 0,
    importedOutputCount: plugin.importedOutputIds?.length ?? 0,
  };
}

function loadStoredInputs(db: ErnesteDb): StoredInputProvider[] {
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
}

function loadStoredOutputs(db: ErnesteDb): StoredOutputProvider[] {
  const row = db.select().from(appSettings).where(eq(appSettings.key, 'voice_output')).get();
  if (!row) return defaultOutputProviders;
  const parsed = JSON.parse(row.value);
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === 'object' && 'providers' in parsed && Array.isArray(parsed.providers)) {
    return parsed.providers;
  }
  return defaultOutputProviders;
}

export async function syncAirVoicePlugin(
  db: ErnesteDb,
  pluginId: string,
  signal: AbortSignal,
): Promise<{
  plugin: StoredVoicePlugin;
  inputModels: string[];
  outputModels: string[];
  defaultVoice?: string;
}> {
  const plugins = loadVoicePlugins(db);
  const idx = plugins.findIndex((p) => p.id === pluginId);
  if (idx === -1) throw new Error('Voice provider plugin not found');
  const plugin = plugins[idx]!;
  const now = new Date().toISOString();
  const apiKey = plugin.keyEnc ? decryptSecret(plugin.keyEnc, getOAuthSecretKey()) : undefined;

  try {
    const discovered = await discoverAirModels(plugin.baseUrl, apiKey, signal, Boolean(plugin.allowInsecureCerts));
    const normalizedBase = normalizeAirBaseUrl(plugin.baseUrl);

    // Reconcile voice input providers
    const existingInputs = loadStoredInputs(db);
    const prevPluginInputs = new Map(
      existingInputs
        .filter((p) => p.provider === 'openai' && p.pluginId === plugin.id)
        .map((p) => [p.id, p]),
    );
    const keptInputs = existingInputs.filter(
      (p) => !(p.provider === 'openai' && p.pluginId === plugin.id),
    );
    const importedInputIds: string[] = [];
    const nextPluginInputs: StoredInputProvider[] = discovered.inputModels.map((modelId) => {
      const id = makeAirProviderId('air-stt', modelId);
      importedInputIds.push(id);
      const prev = prevPluginInputs.get(id);
      return {
        id,
        name: `AIR Voice · ${modelId}`,
        active: prev ? prev.active : false,
        provider: 'openai' as const,
        baseUrl: normalizedBase,
        model: modelId,
        allowInsecureCerts: Boolean(plugin.allowInsecureCerts),
        pluginId: plugin.id,
        ...(plugin.keyEnc ? { keyEnc: plugin.keyEnc } : {}),
      };
    });
    const nextInputs = [...keptInputs, ...nextPluginInputs];
    const inRow = { key: 'voice_input', value: JSON.stringify({ providers: nextInputs }), updatedAt: now };
    db.insert(appSettings).values(inRow).onConflictDoUpdate({ target: appSettings.key, set: inRow }).run();

    // Reconcile voice output providers
    const existingOutputs = loadStoredOutputs(db);
    const importedOutputIds = discovered.outputModels.map((modelId) => makeAirProviderId('air-tts', modelId));
    const importedOutputIdSet = new Set(importedOutputIds);
    const prevPluginOutputs = new Map<string, StoredOutputProvider>();
    for (const p of existingOutputs) {
      if ((p.provider === 'openai' && p.pluginId === plugin.id) || importedOutputIdSet.has(p.id)) {
        const existing = prevPluginOutputs.get(p.id);
        if (!existing || (p.provider === 'openai' && p.pluginId === plugin.id)) {
          prevPluginOutputs.set(p.id, p);
        }
      }
    }
    const keptOutputs = existingOutputs.filter(
      (p) => !(p.provider === 'openai' && p.pluginId === plugin.id) && !importedOutputIdSet.has(p.id),
    );
    const nextPluginOutputs: StoredOutputProvider[] = discovered.outputModels.map((modelId) => {
      const id = makeAirProviderId('air-tts', modelId);
      const prev = prevPluginOutputs.get(id);
      const existingVoice = prev && prev.provider === 'openai' ? prev.voice : undefined;
      const voice = existingVoice ?? discovered.defaultVoice;
      return {
        id,
        name: `AIR Voice · ${modelId}`,
        active: prev ? prev.active : false,
        provider: 'openai' as const,
        baseUrl: normalizedBase,
        model: modelId,
        ...(voice ? { voice } : {}),
        ...(discovered.voices && discovered.voices.length > 0 ? { voices: discovered.voices } : {}),
        allowInsecureCerts: Boolean(plugin.allowInsecureCerts),
        pluginId: plugin.id,
        ...(plugin.keyEnc ? { keyEnc: plugin.keyEnc } : {}),
      };
    });
    const nextOutputs = [...keptOutputs, ...nextPluginOutputs];
    const outRow = { key: 'voice_output', value: JSON.stringify({ providers: nextOutputs }), updatedAt: now };
    db.insert(appSettings).values(outRow).onConflictDoUpdate({ target: appSettings.key, set: outRow }).run();

    const updatedPlugin: StoredVoicePlugin = {
      ...plugin,
      baseUrl: normalizedBase,
      connected: true,
      lastSyncedAt: now,
      lastSyncError: undefined,
      importedInputIds,
      importedOutputIds,
    };
    const nextPlugins = plugins.map((p, i) => (i === idx ? updatedPlugin : p));
    saveVoicePlugins(db, nextPlugins, now);

    return {
      plugin: updatedPlugin,
      inputModels: discovered.inputModels,
      outputModels: discovered.outputModels,
      defaultVoice: discovered.defaultVoice,
    };
  } catch (err) {
    const message = err instanceof Error && err.message ? err.message : 'Failed to sync AIR Voice models';
    const updatedPlugin: StoredVoicePlugin = {
      ...plugin,
      lastSyncError: message,
    };
    const nextPlugins = plugins.map((p, i) => (i === idx ? updatedPlugin : p));
    saveVoicePlugins(db, nextPlugins, now);
    throw err;
  }
}

export function startVoicePluginSyncLoop(
  db: ErnesteDb,
  intervalMs = Number(process.env.ERNESTE_VOICE_PLUGIN_SYNC_INTERVAL_MS ?? 300_000),
): { stop: () => void } {
  if (!Number.isFinite(intervalMs) || intervalMs <= 0) {
    return { stop: () => {} };
  }
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    void (async () => {
      try {
        const plugins = loadVoicePlugins(db).filter((p) => p.connected && p.kind === 'air-voice');
        for (const plugin of plugins) {
          try {
            await syncAirVoicePlugin(db, plugin.id, AbortSignal.timeout(15_000));
          } catch {
            // Error is recorded on plugin.lastSyncError
          }
        }
      } finally {
        running = false;
      }
    })();
  }, intervalMs);
  if (typeof timer === 'object' && 'unref' in timer && typeof timer.unref === 'function') {
    timer.unref();
  }
  return {
    stop: () => clearInterval(timer),
  };
}

type Stored =
  | { provider: 'off' }
  | { provider: 'openai'; model: string; baseUrl: string; allowInsecureCerts?: boolean; keyEnc?: string }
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
      ...(config.allowInsecureCerts ? { tls: { rejectUnauthorized: false } } : {}),
    } as RequestInit);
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
    const { baseUrl, model, keyEnc, allowInsecureCerts } = provider;
    return { provider: 'openai', baseUrl, model, ...(allowInsecureCerts ? { allowInsecureCerts } : {}), ...(keyEnc ? { keyEnc } : {}) };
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
  if (provider.provider === 'openai' || provider.provider === 'gemini') {
    const { keyEnc, ...rest } = provider;
    return { ...rest, hasKey: Boolean(keyEnc) };
  }
  return provider;
}

const GEMINI_DEFAULT_BASE_URL = 'https://generativelanguage.googleapis.com';
const GEMINI_DEFAULT_VOICE = 'Kore';

function pcmToWav(pcm: Buffer, sampleRate = 24000, channels = 1, bitsPerSample = 16): Buffer {
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

async function readGeminiError(response: Response, signal: AbortSignal): Promise<string> {
  const errBody = await read(response.body, 4096, signal).then((b) => b.toString().trim()).catch(() => '');
  let detail = '';
  if (errBody) {
    try {
      const parsed = JSON.parse(errBody);
      const msg = parsed?.error?.message ?? parsed?.message;
      const status = parsed?.error?.status;
      detail = [status, typeof msg === 'string' ? msg : ''].filter(Boolean).join(': ');
    } catch {
      detail = errBody.slice(0, 200);
    }
  }
  return `Gemini TTS returned HTTP ${response.status}${detail ? ` (${detail})` : ''}`;
}

async function synthesizeGeminiSpeech(
  target: Extract<StoredOutputProvider, { provider: 'gemini' }>,
  text: string,
  voiceOverride: string | undefined,
  signal: AbortSignal,
): Promise<{ audioBytes: Buffer; contentType: string }> {
  if (!target.keyEnc) {
    throw new Error('Gemini TTS requires an API key.');
  }
  const base = (target.baseUrl || GEMINI_DEFAULT_BASE_URL)
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/v1beta$/, '');
  const model = encodeURIComponent(target.model.trim());
  const voiceName = voiceOverride?.trim() || target.voice?.trim() || GEMINI_DEFAULT_VOICE;
  const apiKey = decryptSecret(target.keyEnc, getOAuthSecretKey());

  const response = await fetch(`${base}/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    signal,
    redirect: 'error',
    ...(target.allowInsecureCerts ? { tls: { rejectUnauthorized: false } } : {}),
    body: JSON.stringify({
      contents: [{ parts: [{ text }] }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName },
          },
        },
      },
    }),
  });
  if (!response.ok) {
    throw new Error(await readGeminiError(response, signal));
  }
  const raw = await read(response.body, 24 * 1024 * 1024, signal);
  const payload = JSON.parse(raw.toString()) as {
    candidates?: Array<{
      content?: {
        parts?: Array<{
          inlineData?: { mimeType?: string; data?: string };
        }>;
      };
    }>;
  };
  const inlineData = payload.candidates
    ?.flatMap((candidate) => candidate.content?.parts ?? [])
    .find((part) => typeof part.inlineData?.data === 'string' && part.inlineData.data.length > 0)?.inlineData;
  if (!inlineData?.data) {
    throw new Error('Gemini TTS response did not include audio data.');
  }
  const rawAudio = Buffer.from(inlineData.data, 'base64');
  const mimeType = (inlineData.mimeType ?? 'audio/L16;codec=pcm;rate=24000').trim();
  const normalizedMime = mimeType.toLowerCase();
  if (
    normalizedMime.startsWith('audio/wav') ||
    normalizedMime.startsWith('audio/x-wav') ||
    normalizedMime.startsWith('audio/mpeg') ||
    normalizedMime.startsWith('audio/mp3') ||
    normalizedMime.startsWith('audio/ogg') ||
    normalizedMime.startsWith('audio/flac') ||
    normalizedMime.startsWith('audio/aac') ||
    normalizedMime.startsWith('audio/webm')
  ) {
    return { audioBytes: rawAudio, contentType: mimeType };
  }
  const rateMatch = /rate=(\d+)/i.exec(mimeType);
  const sampleRate = rateMatch ? Math.max(8000, Math.min(192000, Number(rateMatch[1]))) : 24000;
  return { audioBytes: pcmToWav(rawAudio, sampleRate, 1, 16), contentType: 'audio/wav' };
}

const defaultOutputProviders: StoredOutputProvider[] = [
  { id: 'browser-default', name: 'Browser speech', active: true, provider: 'browser', voiceURI: '' },
];

export async function transcribeAudioBuffer(
  db: ErnesteDb,
  providerId: string | null | undefined,
  audio: Buffer,
  signal: AbortSignal,
  language?: string,
): Promise<{ text: string; providerId: string } | { error: string; status: number }> {
  const inputs = loadStoredInputs(db);
  const target = providerId
    ? inputs.find((p) => p.id === providerId)
    : inputs.find((p) => p.active);
  const legacy = toLegacySettings(target);
  if (!target || legacy.provider === 'off') {
    return { error: 'No server-side speech-to-text provider is configured.', status: 400 };
  }
  try {
    const text = await transcribe(legacy, audio, signal, language);
    return { text, providerId: target.id };
  } catch (err) {
    const detail = err instanceof Error && err.message ? err.message : 'Transcription failed';
    return { error: signal.aborted ? 'Speech provider timed out' : detail, status: signal.aborted ? 504 : 502 };
  }
}

export async function synthesizeSpeechStream(
  db: ErnesteDb,
  opts: {
    text: string;
    providerId?: string | null;
    voice?: string | null;
    language?: string;
    responseFormat?: 'pcm' | 'wav';
  },
  signal: AbortSignal,
): Promise<
  | {
      sampleRate: number;
      channels: number;
      bitDepth: number;
      contentType: string;
      stream: ReadableStream<Uint8Array>;
    }
  | { error: string; status: number }
> {
  const outputs = loadStoredOutputs(db);
  const target = opts.providerId
    ? outputs.find((p) => p.id === opts.providerId)
    : outputs.find((p) => p.active);
  if (!target) {
    return { error: 'No voice output provider is configured.', status: 404 };
  }
  if (target.provider !== 'openai' && target.provider !== 'gemini') {
    return { error: `Server-side speech synthesis is not supported for provider "${target.provider}".`, status: 400 };
  }
  if (target.provider === 'gemini') {
    if (!target.keyEnc) {
      return { error: 'Gemini TTS requires an API key.', status: 400 };
    }
    try {
      const { audioBytes, contentType } = await synthesizeGeminiSpeech(
        target,
        opts.text,
        opts.voice ?? undefined,
        signal,
      );
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array(audioBytes));
          controller.close();
        },
      });
      return { sampleRate: 24000, channels: 1, bitDepth: 16, contentType, stream };
    } catch (err) {
      const detail = err instanceof Error && err.message ? err.message : 'Speech synthesis failed';
      return { error: signal.aborted ? 'Speech provider timed out' : detail, status: signal.aborted ? 504 : 502 };
    }
  }
  const base = target.baseUrl
    .replace(/\/+$/, '')
    .replace(/\/v1\/audio\/speech$/, '')
    .replace(/\/v1$/, '');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(target.keyEnc ? { Authorization: 'Bearer ' + decryptSecret(target.keyEnc, getOAuthSecretKey()) } : {}),
  };
  const requestedFormat = opts.responseFormat ?? 'pcm';
  try {
    const response = await fetch(`${base}/v1/audio/speech`, {
      method: 'POST',
      headers,
      signal,
      redirect: 'error',
      ...(target.allowInsecureCerts ? { tls: { rejectUnauthorized: false } } : {}),
      body: JSON.stringify({
        model: target.model,
        input: opts.text,
        voice: opts.voice ?? target.voice ?? 'default',
        response_format: requestedFormat,
        ...(opts.language ? { language: opts.language } : {}),
      }),
    });
    if (!response.ok) {
      throw new Error(await readAirError(response, signal));
    }
    if (requestedFormat === 'pcm' && response.body) {
      return {
        sampleRate: Number(response.headers.get('x-sample-rate') || '24000') || 24000,
        channels: Number(response.headers.get('x-channels') || '1') || 1,
        bitDepth: Number(response.headers.get('x-bit-depth') || '16') || 16,
        contentType: response.headers.get('content-type') || 'audio/pcm',
        stream: response.body,
      };
    }
    const audioBytes = await read(response.body, 16 * 1024 * 1024, signal);
    const contentType = response.headers.get('content-type') || 'audio/wav';
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(audioBytes));
        controller.close();
      },
    });
    return { sampleRate: 24000, channels: 1, bitDepth: 16, contentType, stream };
  } catch (err) {
    const detail = err instanceof Error && err.message ? err.message : 'Speech synthesis failed';
    return { error: signal.aborted ? 'Speech provider timed out' : detail, status: signal.aborted ? 504 : 502 };
  }
}

export function voiceRoutes(
  db: ErnesteDb,
  auth: ReturnType<typeof createAuth>,
  voiceOpts?: {
    adapters?: { get(id: string): HarnessAdapter | undefined };
    workspaceDir?: string;
    onCatalogChange?: () => void;
    isSatelliteOnline?: (satelliteId: string) => boolean;
    pluginHost?: PluginHost;
    callTool?: (
      ctx: {
        profileId: string;
        sessionId: string;
        policy: ProfilePolicy;
        tier: 'compact' | 'standard' | 'full';
      },
      toolName: string,
      args: Record<string, unknown>,
    ) => Promise<unknown>;
  },
) {
  const loadInputs = (): StoredInputProvider[] => loadStoredInputs(db);
  const loadOutputs = (): StoredOutputProvider[] => loadStoredOutputs(db);

  const authenticate = async (c: {
    req: { raw: Request; method: string; header: (name: string) => string | undefined };
    header: (name: string, value: string) => void;
    json: (data: unknown, status?: 401 | 403) => Response;
  }) => {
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
    if (!userId) return { error: c.json({ error: 'Unauthorized' }, 401) };
    if (!viaBearer && c.req.method !== 'GET' && (!c.req.header('X-Erneste-Voice') ||
      c.req.header('Sec-Fetch-Site') === 'cross-site')) return { error: c.json({ error: 'Forbidden' }, 403) };
    const configuredAdmin = process.env.ERNESTE_VOICE_ADMIN_USER_ID;
    const canConfigure = configuredAdmin
      ? userId === configuredAdmin
      : process.env.ERNESTE_ALLOW_MULTI_USER !== '1' &&
        db.select({ id: user.id }).from(user).limit(2).all().length === 1;
    c.header('Cache-Control', 'no-store');
    return { userId, viaBearer, canConfigure };
  };

  const pipelineApp = voicePipelineRoutes(db, authenticate, {
    onCatalogChange: voiceOpts?.onCatalogChange,
    isSatelliteOnline: voiceOpts?.isSatelliteOnline,
    pluginHost: voiceOpts?.pluginHost,
    callTool: voiceOpts?.callTool,
  });

  return new Hono()
    .route('/', pipelineApp)
    .post('/api/voice/plugins/test', async (c) => {
      const authResult = await authenticate(c);
      if ('error' in authResult) return authResult.error;
      if (!authResult.canConfigure) return c.json({ error: 'Forbidden' }, 403);
      const signal = AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(15_000)]);
      let parsed: z.infer<typeof voicePluginTestSchema>;
      try {
        const raw = await read(c.req.raw.body, 8192, signal);
        parsed = voicePluginTestSchema.parse(JSON.parse(raw.toString()));
      } catch (err) {
        const issue = err instanceof z.ZodError ? err.issues[0] : undefined;
        const path = issue?.path?.join('.');
        const hint = path === 'baseUrl'
          ? 'Base URL must be a valid http:// or https:// URL without query or credentials.'
          : path === 'apiKey'
            ? 'API key contains unsupported characters.'
            : 'Invalid plugin test request. Check the base URL and API key.';
        return c.json({ error: hint }, 400);
      }
      const existing = parsed.pluginId
        ? loadVoicePlugins(db).find((p) => p.id === parsed.pluginId)
        : undefined;
      let resolvedKey: string | undefined;
      if (parsed.apiKey !== undefined) {
        resolvedKey = parsed.apiKey || undefined;
      } else if (existing?.keyEnc && normalizeAirBaseUrl(parsed.baseUrl) === normalizeAirBaseUrl(existing.baseUrl)) {
        resolvedKey = decryptSecret(existing.keyEnc, getOAuthSecretKey());
      }
      try {
        const result = await discoverAirModels(parsed.baseUrl, resolvedKey, signal, Boolean(parsed.allowInsecureCerts));
        return c.json({
          ok: true,
          inputModels: result.inputModels,
          outputModels: result.outputModels,
          ...(result.defaultVoice ? { defaultVoice: result.defaultVoice } : {}),
          ...(result.voices ? { voices: result.voices } : {}),
        });
      } catch (err) {
        const detail = err instanceof Error && err.message ? err.message : 'Could not reach AIR Voice server';
        return c.json({ error: signal.aborted ? 'AIR Voice server timed out' : detail }, signal.aborted ? 504 : 502);
      }
    })
    .post('/api/voice/plugins/connect', async (c) => {
      const authResult = await authenticate(c);
      if ('error' in authResult) return authResult.error;
      if (!authResult.canConfigure) return c.json({ error: 'Forbidden' }, 403);
      const signal = AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(20_000)]);
      let parsed: z.infer<typeof voicePluginConnectSchema>;
      try {
        const raw = await read(c.req.raw.body, 8192, signal);
        parsed = voicePluginConnectSchema.parse(JSON.parse(raw.toString()));
      } catch (err) {
        const issue = err instanceof z.ZodError ? err.issues[0] : undefined;
        const path = issue?.path?.join('.');
        const hint = path === 'baseUrl'
          ? 'Base URL must be a valid http:// or https:// URL without query or credentials.'
          : path === 'apiKey'
            ? 'API key contains unsupported characters.'
            : 'Invalid plugin configuration. Check the base URL and API key.';
        return c.json({ error: hint }, 400);
      }
      if (parsed.apiKey && !process.env.ERNESTE_SECRET_KEY?.trim()) {
        return c.json({ error: 'Set ERNESTE_SECRET_KEY on the server before saving an API key.' }, 400);
      }
      const pluginId = parsed.id ?? 'air-voice';
      const plugins = loadVoicePlugins(db);
      const existing = plugins.find((p) => p.id === pluginId);
      const normalizedBase = normalizeAirBaseUrl(parsed.baseUrl);
      const keyEnc = parsed.apiKey
        ? encryptSecret(parsed.apiKey, getOAuthSecretKey())
        : parsed.apiKey === undefined && existing?.keyEnc && normalizedBase === normalizeAirBaseUrl(existing.baseUrl)
          ? existing.keyEnc
          : undefined;
      const now = new Date().toISOString();
      const nextPlugin: StoredVoicePlugin = {
        id: pluginId,
        kind: 'air-voice',
        name: 'AIR Voice',
        baseUrl: normalizedBase,
        allowInsecureCerts: Boolean(parsed.allowInsecureCerts),
        ...(keyEnc ? { keyEnc } : {}),
        connected: true,
        lastSyncedAt: existing?.lastSyncedAt,
        lastSyncError: undefined,
        importedInputIds: existing?.importedInputIds ?? [],
        importedOutputIds: existing?.importedOutputIds ?? [],
      };
      const nextPlugins = existing
        ? plugins.map((p) => (p.id === pluginId ? nextPlugin : p))
        : [...plugins, nextPlugin];
      saveVoicePlugins(db, nextPlugins, now);
      try {
        const synced = await syncAirVoicePlugin(db, pluginId, signal);
        return c.json({
          connected: true,
          plugin: serializeVoicePlugin(synced.plugin),
          importedInputs: synced.inputModels.length,
          importedOutputs: synced.outputModels.length,
          inputModels: synced.inputModels,
          outputModels: synced.outputModels,
        });
      } catch (err) {
        // Roll back newly created plugin on initial connect failure so user isn't stuck with broken state
        if (!existing) {
          saveVoicePlugins(db, plugins, now);
        }
        const detail = err instanceof Error && err.message ? err.message : 'Could not connect to AIR Voice server';
        return c.json({ error: signal.aborted ? 'AIR Voice server timed out' : detail }, signal.aborted ? 504 : 502);
      }
    })
    .post('/api/voice/plugins/:id/sync', async (c) => {
      const authResult = await authenticate(c);
      if ('error' in authResult) return authResult.error;
      if (!authResult.canConfigure) return c.json({ error: 'Forbidden' }, 403);
      const pluginId = c.req.param('id');
      const existing = loadVoicePlugins(db).find((p) => p.id === pluginId);
      if (!existing) return c.json({ error: 'Voice provider plugin not found' }, 404);
      const signal = AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(20_000)]);
      try {
        const synced = await syncAirVoicePlugin(db, pluginId, signal);
        return c.json({
          synced: true,
          plugin: serializeVoicePlugin(synced.plugin),
          importedInputs: synced.inputModels.length,
          importedOutputs: synced.outputModels.length,
          inputModels: synced.inputModels,
          outputModels: synced.outputModels,
        });
      } catch (err) {
        const detail = err instanceof Error && err.message ? err.message : 'Failed to sync AIR Voice models';
        return c.json({ error: signal.aborted ? 'AIR Voice server timed out' : detail }, signal.aborted ? 504 : 502);
      }
    })
    .delete('/api/voice/plugins/:id', async (c) => {
      const authResult = await authenticate(c);
      if ('error' in authResult) return authResult.error;
      if (!authResult.canConfigure) return c.json({ error: 'Forbidden' }, 403);
      const pluginId = c.req.param('id');
      const plugins = loadVoicePlugins(db);
      const existing = plugins.find((p) => p.id === pluginId);
      if (!existing) return c.json({ error: 'Voice provider plugin not found' }, 404);
      const now = new Date().toISOString();
      saveVoicePlugins(db, plugins.filter((p) => p.id !== pluginId), now);

      // Remove providers managed by this plugin
      const nextInputs = loadInputs().filter((p) => !(p.provider === 'openai' && p.pluginId === pluginId));
      const inRow = { key: 'voice_input', value: JSON.stringify({ providers: nextInputs }), updatedAt: now };
      db.insert(appSettings).values(inRow).onConflictDoUpdate({ target: appSettings.key, set: inRow }).run();

      const nextOutputs = loadOutputs().filter((p) => !(p.provider === 'openai' && p.pluginId === pluginId));
      const outRow = { key: 'voice_output', value: JSON.stringify({ providers: nextOutputs }), updatedAt: now };
      db.insert(appSettings).values(outRow).onConflictDoUpdate({ target: appSettings.key, set: outRow }).run();

      return c.json({ disconnected: true });
    })
    .post('/api/voice/pipelines/test-cleanup', async (c) => {
      const authResult = await authenticate(c);
      if ('error' in authResult) return authResult.error;
      if (!authResult.canConfigure) return c.json({ error: 'Forbidden' }, 403);
      const signal = AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(35_000)]);
      let body: { text: string; pipelineId?: string; cleanup?: z.infer<typeof InternalGenerationConfigSchema> };
      try {
        const raw = await read(c.req.raw.body, 32768, signal);
        body = z
          .object({
            text: z.string().trim().min(1).max(8192),
            pipelineId: field.optional(),
            cleanup: InternalGenerationConfigSchema.optional(),
          })
          .parse(JSON.parse(raw.toString()));
      } catch {
        return c.json({ error: 'Invalid cleanup test request' }, 400);
      }
      let cleanup = body.cleanup;
      if (!cleanup && body.pipelineId) {
        cleanup = loadVoicePipelines(db).find((p) => p.id === body.pipelineId)?.cleanup;
      }
      if (!cleanup) {
        return c.json({ error: 'Missing cleanup configuration' }, 400);
      }
      const result = await runInternalGeneration(
        body.text,
        { ...cleanup, enabled: true },
        {
          db,
          adapters: voiceOpts?.adapters,
          workspaceDir: voiceOpts?.workspaceDir,
          signal,
        },
        { maxOutputChars: 8192 },
      );
      return c.json({
        originalText: body.text,
        cleanedText: result.text,
        latencyMs: result.latencyMs,
        usedFallback: result.usedFallback,
        ...(result.error ? { error: result.error } : {}),
      });
    })
    .post('/api/voice/prepare', async (c) => {
      const authResult = await authenticate(c);
      if ('error' in authResult) return authResult.error;
      const signal = AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(35_000)]);
      let body: { text: string; pipelineId?: string };
      try {
        const raw = await read(c.req.raw.body, 32768, signal);
        body = z
          .object({
            text: z.string().trim().min(1).max(8192),
            pipelineId: field.optional(),
          })
          .parse(JSON.parse(raw.toString()));
      } catch {
        return c.json({ error: 'Invalid prepare speech request' }, 400);
      }
      const pipelines = loadVoicePipelines(db);
      const pipeline = body.pipelineId
        ? pipelines.find((p) => p.id === body.pipelineId)
        : pipelines.find((p) => p.active);
      if (!pipeline || !pipeline.cleanup.enabled) {
        return c.json({ text: body.text, usedFallback: false, latencyMs: 0 });
      }
      const result = await runInternalGeneration(
        body.text,
        pipeline.cleanup,
        {
          db,
          adapters: voiceOpts?.adapters,
          workspaceDir: voiceOpts?.workspaceDir,
          signal,
        },
        { maxOutputChars: 8192 },
      );
      return c.json({
        text: result.text,
        usedFallback: result.usedFallback,
        latencyMs: result.latencyMs,
      });
    })
    .post('/api/voice/speak', async (c) => {
      const authResult = await authenticate(c);
      if ('error' in authResult) return authResult.error;
      const signal = AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(60_000)]);
      let parsed: {
        text: string;
        providerId?: string;
        pipelineId?: string;
        skipCleanup?: boolean;
        voice?: string;
        language?: string;
        responseFormat?: 'pcm' | 'wav';
      };
      try {
        const raw = await read(c.req.raw.body, 32768, signal);
        parsed = z.object({
          text: z.string().trim().min(1).max(8192),
          providerId: field.optional(),
          pipelineId: field.optional(),
          skipCleanup: z.boolean().optional(),
          voice: field.optional(),
          language: z.string().trim().max(32).optional(),
          responseFormat: z.enum(['pcm', 'wav']).optional(),
        }).parse(JSON.parse(raw.toString()));
      } catch {
        return c.json({ error: 'Invalid speech request' }, 400);
      }
      const pipelines = loadVoicePipelines(db);
      const activePipeline = parsed.pipelineId
        ? pipelines.find((p) => p.id === parsed.pipelineId)
        : !parsed.providerId
          ? pipelines.find((p) => p.active)
          : undefined;
      const effectiveProviderId = parsed.providerId ?? activePipeline?.outputProviderId;
      const effectiveVoice = parsed.voice ?? activePipeline?.voice;

      let speechText = parsed.text;
      if (activePipeline?.cleanup.enabled && !parsed.skipCleanup) {
        const cleaned = await runInternalGeneration(
          parsed.text,
          activePipeline.cleanup,
          {
            db,
            adapters: voiceOpts?.adapters,
            workspaceDir: voiceOpts?.workspaceDir,
            signal,
          },
          { maxOutputChars: 8192 },
        );
        speechText = cleaned.text;
      }

      const outputs = loadOutputs();
      const target = effectiveProviderId
        ? outputs.find((p) => p.id === effectiveProviderId)
        : outputs.find((p) => p.active);
      if (!target) {
        return c.json({ error: 'No voice output provider is configured.' }, 404);
      }
      if (target.provider !== 'openai' && target.provider !== 'gemini') {
        return c.json({ error: `Server-side speech synthesis is not supported for provider "${target.provider}".` }, 400);
      }
      if (target.provider === 'gemini') {
        if (!target.keyEnc) {
          return c.json({ error: 'Gemini TTS requires an API key.' }, 400);
        }
        try {
          const { audioBytes, contentType } = await synthesizeGeminiSpeech(target, speechText, effectiveVoice, signal);
          return new Response(new Uint8Array(audioBytes), {
            status: 200,
            headers: {
              'Content-Type': contentType,
              'Cache-Control': 'no-store',
            },
          });
        } catch (err) {
          const detail = err instanceof Error && err.message ? err.message : 'Speech synthesis failed';
          return c.json({ error: signal.aborted ? 'Speech provider timed out' : detail }, signal.aborted ? 504 : 502);
        }
      }
      const base = target.baseUrl
        .replace(/\/+$/, '')
        .replace(/\/v1\/audio\/speech$/, '')
        .replace(/\/v1$/, '');
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(target.keyEnc ? { Authorization: 'Bearer ' + decryptSecret(target.keyEnc, getOAuthSecretKey()) } : {}),
      };
      const requestedFormat = parsed.responseFormat ?? 'wav';
      try {
        const response = await fetch(`${base}/v1/audio/speech`, {
          method: 'POST',
          headers,
          signal,
          redirect: 'error',
          ...(target.allowInsecureCerts ? { tls: { rejectUnauthorized: false } } : {}),
          body: JSON.stringify({
            model: target.model,
            input: speechText,
            voice: effectiveVoice ?? target.voice ?? 'default',
            response_format: requestedFormat,
            ...(parsed.language ? { language: parsed.language } : {}),
          }),
        });
        if (!response.ok) {
          throw new Error(await readAirError(response, signal));
        }
        if (requestedFormat === 'pcm' && response.body) {
          const contentType = response.headers.get('content-type') || 'audio/pcm';
          const outHeaders: Record<string, string> = {
            'Content-Type': contentType,
            'Cache-Control': 'no-store',
            'X-Sample-Rate': response.headers.get('x-sample-rate') || '24000',
            'X-Channels': response.headers.get('x-channels') || '1',
            'X-Bit-Depth': response.headers.get('x-bit-depth') || '16',
          };
          return new Response(response.body, {
            status: 200,
            headers: outHeaders,
          });
        }
        const audioBytes = await read(response.body, 16 * 1024 * 1024, signal);
        const contentType = response.headers.get('content-type') || 'audio/wav';
        return new Response(audioBytes, {
          status: 200,
          headers: {
            'Content-Type': contentType,
            'Cache-Control': 'no-store',
          },
        });
      } catch (err) {
        const detail = err instanceof Error && err.message ? err.message : 'Speech synthesis failed';
        return c.json({ error: signal.aborted ? 'Speech provider timed out' : detail }, signal.aborted ? 504 : 502);
      }
    })
    .post('/api/voice/playground/stt-compare', async (c) => {
      const authResult = await authenticate(c);
      if ('error' in authResult) return authResult.error;
      if (!authResult.canConfigure) return c.json({ error: 'Forbidden' }, 403);

      let form: FormData;
      try {
        form = await c.req.formData();
      } catch {
        return c.json({ error: 'Expected multipart/form-data request' }, 400);
      }

      const rawTargets = form.get('targets');
      if (typeof rawTargets !== 'string') {
        return c.json({ error: 'Missing targets field' }, 400);
      }
      let targets: z.infer<typeof playgroundCompareTargetsSchema>;
      try {
        targets = playgroundCompareTargetsSchema.parse(JSON.parse(rawTargets));
      } catch {
        return c.json({ error: 'Invalid targets field' }, 400);
      }

      const rawLanguage = form.get('language');
      const language = (typeof rawLanguage === 'string' && rawLanguage.trim() ? rawLanguage.trim() : undefined)
        ?? c.req.header('X-Erneste-Language');
      if (language && !/^[a-z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/.test(language)) {
        return c.json({ error: 'Invalid language' }, 400);
      }

      const file = form.get('file');
      if (!(file instanceof Blob)) {
        return c.json({ error: 'Expected mono 16 kHz, 16-bit PCM WAV audio' }, 400);
      }
      if (file.size > audioLimit) {
        return c.json({ error: 'Recording could not be uploaded or exceeded the size limit' }, 400);
      }
      let audio: Buffer;
      try {
        audio = Buffer.from(await file.arrayBuffer());
      } catch {
        return c.json({ error: 'Recording could not be uploaded or exceeded the size limit' }, 400);
      }
      if (audio.length > audioLimit || audio.length < 46 || audio.length % 2 || !audio.subarray(0, 44).equals(wavHeader(audio.length - 44))) {
        return c.json({ error: 'Expected mono 16 kHz, 16-bit PCM WAV audio' }, 400);
      }

      const signal = AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(25_000)]);
      const inputProviders = loadInputs();
      const byId = new Map(inputProviders.map((p) => [p.id, p]));

      const results = await Promise.all(targets.map(async (target) => {
        const start = performance.now();
        const modelOverride = target.model && target.model.trim().length > 0 ? target.model.trim() : undefined;
        const found = byId.get(target.providerId);
        if (!found) {
          return {
            providerId: target.providerId,
            providerName: target.providerId,
            provider: 'unknown' as const,
            ...(modelOverride ? { model: modelOverride } : {}),
            isRemote: false,
            latencyMs: Math.max(0, Math.round(performance.now() - start)),
            error: 'Voice provider not found',
          };
        }
        if (found.provider === 'browser') {
          return {
            providerId: found.id,
            providerName: found.name,
            provider: 'browser' as const,
            ...(modelOverride ? { model: modelOverride } : {}),
            isRemote: false,
            latencyMs: Math.max(0, Math.round(performance.now() - start)),
            error: 'Browser speech recognition cannot be run on the server',
          };
        }

        const isRemote = found.provider === 'openai' ? isRemoteHost(found.baseUrl) : isRemoteHost(found.host);
        const effectiveModel = modelOverride ?? found.model;
        const runConfig: Exclude<Stored, { provider: 'off' }> = found.provider === 'openai'
          ? {
              provider: 'openai',
              baseUrl: found.baseUrl,
              model: effectiveModel ?? found.model,
              ...(found.keyEnc ? { keyEnc: found.keyEnc } : {}),
            }
          : {
              provider: 'wyoming',
              host: found.host,
              port: found.port,
              ...(effectiveModel ? { model: effectiveModel } : {}),
            };

        try {
          const transcript = await transcribe(runConfig, audio, signal, language);
          return {
            providerId: found.id,
            providerName: found.name,
            provider: found.provider,
            ...(effectiveModel ? { model: effectiveModel } : {}),
            isRemote,
            transcript,
            latencyMs: Math.max(0, Math.round(performance.now() - start)),
          };
        } catch (err) {
          const detail = err instanceof Error && err.message ? err.message : 'Voice provider could not complete the request';
          return {
            providerId: found.id,
            providerName: found.name,
            provider: found.provider,
            ...(effectiveModel ? { model: effectiveModel } : {}),
            isRemote,
            latencyMs: Math.max(0, Math.round(performance.now() - start)),
            error: signal.aborted ? 'Voice provider timed out' : detail,
          };
        }
      }));

      return c.json({ results });
    })
    .all('/api/voice/:operation', async (c) => {
    const authResult = await authenticate(c);
    if ('error' in authResult) return authResult.error;
    const { canConfigure } = authResult;
    const operation = c.req.param('operation');
    const inputProviders = loadInputs();
    const activeInput = inputProviders.find((p) => p.active);
    const config = toLegacySettings(activeInput);
    const enabled = Boolean(activeInput);
    const activeProvider = activeInput?.provider ?? null;
    const activeLang = activeInput?.provider === 'browser' ? activeInput.lang : undefined;
    if (operation === 'settings' && c.req.method === 'GET') {
      const outputProviders = loadOutputs();
      const serializedOutputs = outputProviders.map(serializeOutputProvider);
      if (!canConfigure) {
        return c.json({
          enabled,
          canConfigure,
          activeProvider,
          ...(activeLang ? { activeLang } : {}),
          outputProviders: serializedOutputs.map((p) =>
            p.provider === 'openai' || p.provider === 'gemini'
              ? {
                  id: p.id,
                  name: p.name,
                  active: p.active,
                  provider: p.provider,
                  model: p.model,
                  voice: p.voice,
                  ...(p.provider === 'openai' ? { voices: p.voices, pluginId: p.pluginId } : {}),
                }
              : p,
          ),
          pipelines: loadVoicePipelines(db),
        });
      }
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
        outputProviders: serializedOutputs,
        pipelines: loadVoicePipelines(db),
        plugins: loadVoicePlugins(db).map(serializeVoicePlugin),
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
              if (item.provider === 'openai' || item.provider === 'gemini') {
                const { apiKey, ...fields } = item;
                if (apiKey && !process.env.ERNESTE_SECRET_KEY?.trim()) {
                  return c.json({ error: 'Set ERNESTE_SECRET_KEY on the server before saving an API key.' }, 400);
                }
                const prev = prevOutputs.get(item.id);
                const prevBase = prev && (prev.provider === 'openai' || prev.provider === 'gemini') ? (prev.baseUrl ?? '') : '';
                const nextBase = fields.baseUrl ?? '';
                const keyEnc = apiKey
                  ? encryptSecret(apiKey, getOAuthSecretKey())
                  : apiKey === undefined && prev?.provider === item.provider && nextBase === prevBase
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
          if (parsed.pipelines !== undefined) {
            saveVoicePipelines(db, parsed.pipelines, now);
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
