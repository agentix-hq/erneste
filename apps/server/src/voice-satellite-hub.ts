import { createHash, randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { PluginHost, ProfilePolicy } from '../../../packages/mcp-gateway/src/index';
import type { ErnesteDb } from './db';
import {
  chatSessions,
  messages,
  voicePipelines,
  voiceSatelliteSessions,
  voiceSatellites,
} from './db/schema';
import {
  buildPluginStaticCommandSets,
  buildSatelliteManifest,
  loadStaticCommandSets,
  matchStaticCommand,
  resolveVoicePipelineExecution,
  serializePipeline,
} from './voice-pipelines';

export interface VoiceSatelliteSocket {
  data?: {
    kind?: 'connector' | 'voice_satellite';
    token?: string | null;
    satelliteId?: string | null;
  };
  send(data: string | Uint8Array | ArrayBuffer): void;
  close(code?: number, reason?: string): void;
}

export type SatelliteTurnEvent =
  | { type: 'text_delta'; text: string }
  | { type: 'tool_call'; name: string }
  | { type: 'error'; message: string };

export interface VoiceSatelliteHubDeps {
  db: ErnesteDb;
  pluginHost?: PluginHost;
  transcribeAudio?: (
    providerId: string | null | undefined,
    audio: Buffer,
    signal: AbortSignal,
  ) => Promise<{ text: string; providerId: string } | { error: string; status: number }>;
  synthesizeSpeech?: (
    opts: {
      text: string;
      providerId?: string | null;
      voice?: string | null;
      responseFormat?: 'pcm' | 'wav';
    },
    signal: AbortSignal,
  ) => Promise<
    | {
        sampleRate: number;
        channels: number;
        bitDepth: number;
        contentType: string;
        stream: ReadableStream<Uint8Array>;
      }
    | { error: string; status: number }
  >;
  streamTurn?: (opts: {
    sessionId: string;
    harness: string;
    model?: string | null;
    prompt: string;
    instructionsAppend?: string | null;
    signal?: AbortSignal;
  }) => AsyncIterable<SatelliteTurnEvent>;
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
  onApprovalListener?: (
    handler: (event: { sessionId?: string | null; approvalId: string; toolName?: string }) => void,
  ) => () => void;
}

const helloSchema = z.object({
  type: z.literal('satellite_hello'),
  token: z.string().trim().min(1).optional(),
  version: z.string().max(64).optional(),
  capabilities: z.record(z.string(), z.unknown()).optional(),
  cachedModelHashes: z.record(z.string(), z.string()).optional(),
});

const stateSchema = z.object({
  type: z.literal('satellite_state'),
  state: z.enum(['idle', 'capturing', 'processing', 'speaking']),
  activeTurnId: z.string().max(128).optional(),
});

const turnAudioSchema = z.object({
  type: z.literal('turn_audio'),
  turnId: z.string().trim().min(1).max(128),
  wakeWordId: z.string().max(128).optional(),
  pipelineId: z.string().max(128).optional(),
  sampleRate: z.number().int().positive().default(16000),
  channels: z.number().int().positive().default(1),
  bitDepth: z.number().int().positive().default(16),
  format: z.enum(['wav', 'pcm']).default('wav'),
  audioBase64: z.string().optional(),
});

const turnCancelSchema = z.object({
  type: z.literal('turn_cancel'),
  turnId: z.string().trim().min(1).max(128),
});

interface ConnectionState {
  satelliteId: string;
  socket: VoiceSatelliteSocket;
  state: 'idle' | 'capturing' | 'processing' | 'speaking';
  activeTurnId: string | null;
  pendingBinaryTurn: z.infer<typeof turnAudioSchema> | null;
  lastSeenAt: number;
}

/**
 * Split streaming LLM text into speakable sentence chunks without holding the
 * whole response in memory.
 */
export function extractSpeakableSentences(buffer: string): { sentences: string[]; remainder: string } {
  const sentences: string[] = [];
  let remaining = buffer;
  const re = /([\s\S]*?[.!?]+(?:\s+|$))/;
  while (true) {
    const match = re.exec(remaining);
    if (!match || !match[1]) break;
    const candidate = match[1].trim();
    if (candidate.length > 0) sentences.push(candidate);
    remaining = remaining.slice(match[1].length);
  }
  return { sentences, remainder: remaining };
}

function interpolateTemplate(template: string, context: Record<string, unknown>): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g, (_match, path: string) => {
    const parts = path.split('.');
    let current: unknown = context;
    for (const part of parts) {
      if (current && typeof current === 'object' && part in (current as Record<string, unknown>)) {
        current = (current as Record<string, unknown>)[part];
      } else {
        return '';
      }
    }
    return current === undefined || current === null ? '' : String(current);
  });
}

function hashToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

export class VoiceSatelliteHub {
  private readonly connections = new Map<string, ConnectionState>();
  private readonly socketToSatellite = new WeakMap<VoiceSatelliteSocket, string>();
  private readonly activeTurnControllers = new Map<string, { controller: AbortController; sessionId?: string }>();
  private readonly unsubApproval?: () => void;

  constructor(private readonly deps: VoiceSatelliteHubDeps) {
    if (deps.onApprovalListener) {
      this.unsubApproval = deps.onApprovalListener((event) => {
        if (!event.sessionId) return;
        for (const [turnId, info] of this.activeTurnControllers.entries()) {
          if (info.sessionId === event.sessionId) {
            const satId = turnId.split(':')[0];
            const conn = satId ? this.connections.get(satId) : undefined;
            if (conn) {
              this.sendJson(conn.socket, {
                type: 'turn_status',
                turnId: turnId.slice(satId.length + 1),
                stage: 'approval_waiting',
                approvalId: event.approvalId,
                message: event.toolName
                  ? `I need your approval on your phone to use ${event.toolName}.`
                  : 'I need your approval on your phone to continue.',
              });
            }
          }
        }
      });
    }
  }

  dispose(): void {
    this.unsubApproval?.();
    for (const info of this.activeTurnControllers.values()) {
      info.controller.abort();
    }
    this.activeTurnControllers.clear();
    for (const conn of this.connections.values()) {
      try {
        conn.socket.close(1001, 'Server shutting down');
      } catch {
        // ignore
      }
    }
    this.connections.clear();
  }

  authenticateToken(rawToken: string | null | undefined) {
    if (!rawToken) return null;
    const tokenHash = hashToken(rawToken.trim());
    const row = this.deps.db
      .select()
      .from(voiceSatellites)
      .where(eq(voiceSatellites.tokenHash, tokenHash))
      .get();
    if (!row || row.status !== 'paired') return null;
    return row;
  }

  isOnline(satelliteId: string): boolean {
    return this.connections.has(satelliteId);
  }

  getSatelliteState(satelliteId: string): ConnectionState['state'] | null {
    return this.connections.get(satelliteId)?.state ?? null;
  }

  open(socket: VoiceSatelliteSocket): void {
    const token = socket.data?.token;
    if (!token) return; // Wait for satellite_hello.token fallback
    const sat = this.authenticateToken(token);
    if (!sat) {
      socket.close(4001, 'Unauthorized');
      return;
    }
    this.registerConnection(sat, socket);
  }

  close(socket: VoiceSatelliteSocket): void {
    const satId = this.socketToSatellite.get(socket) ?? socket.data?.satelliteId;
    if (!satId) return;
    const existing = this.connections.get(satId);
    if (existing && existing.socket === socket) {
      this.connections.delete(satId);
    }
    for (const [key, info] of this.activeTurnControllers.entries()) {
      if (key.startsWith(`${satId}:`)) {
        info.controller.abort();
        this.activeTurnControllers.delete(key);
      }
    }
  }

  async message(socket: VoiceSatelliteSocket, raw: string | Uint8Array | Buffer): Promise<void> {
    if (typeof raw !== 'string') {
      const satId = this.socketToSatellite.get(socket);
      const conn = satId ? this.connections.get(satId) : undefined;
      if (!conn || !conn.pendingBinaryTurn) return;
      const meta = conn.pendingBinaryTurn;
      conn.pendingBinaryTurn = null;
      const audioBuf = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
      void this.handleTurnAudio(conn, meta, audioBuf);
      return;
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      socket.send(JSON.stringify({ type: 'error', message: 'Invalid JSON frame' }));
      return;
    }

    const msgType = parsed.type;
    if (msgType === 'ping') {
      const satId = this.socketToSatellite.get(socket);
      if (satId) this.touchSatellite(satId);
      this.sendJson(socket, { type: 'pong' });
      return;
    }

    if (msgType === 'satellite_hello') {
      const result = helloSchema.safeParse(parsed);
      if (!result.success) {
        this.sendJson(socket, { type: 'error', message: 'Invalid satellite_hello' });
        return;
      }
      const existingSatId = this.socketToSatellite.get(socket);
      let sat = existingSatId
        ? this.deps.db.select().from(voiceSatellites).where(eq(voiceSatellites.id, existingSatId)).get()
        : null;
      if (!sat) {
        sat = this.authenticateToken(result.data.token ?? socket.data?.token);
      }
      if (!sat || sat.status !== 'paired') {
        socket.close(4001, 'Unauthorized');
        return;
      }
      const now = new Date().toISOString();
      this.deps.db
        .update(voiceSatellites)
        .set({
          ...(result.data.capabilities ? { capabilitiesJson: JSON.stringify(result.data.capabilities) } : {}),
          lastSeenAt: now,
          updatedAt: now,
        })
        .where(eq(voiceSatellites.id, sat.id))
        .run();
      this.registerConnection(sat, socket);
      return;
    }

    const satId = this.socketToSatellite.get(socket);
    const conn = satId ? this.connections.get(satId) : undefined;
    if (!conn) {
      socket.close(4001, 'Unauthorized');
      return;
    }
    this.touchSatellite(conn.satelliteId);

    if (msgType === 'satellite_state') {
      const result = stateSchema.safeParse(parsed);
      if (result.success) {
        conn.state = result.data.state;
        conn.activeTurnId = result.data.activeTurnId ?? null;
      }
      return;
    }

    if (msgType === 'turn_cancel') {
      const result = turnCancelSchema.safeParse(parsed);
      if (!result.success) return;
      const key = `${conn.satelliteId}:${result.data.turnId}`;
      const info = this.activeTurnControllers.get(key);
      if (info) {
        info.controller.abort();
        this.activeTurnControllers.delete(key);
      }
      this.sendJson(conn.socket, {
        type: 'turn_status',
        turnId: result.data.turnId,
        stage: 'done',
        cancelled: true,
      });
      return;
    }

    if (msgType === 'turn_audio') {
      const result = turnAudioSchema.safeParse(parsed);
      if (!result.success) {
        this.sendJson(conn.socket, { type: 'error', message: 'Invalid turn_audio payload' });
        return;
      }
      if (result.data.audioBase64) {
        const audioBuf = Buffer.from(result.data.audioBase64, 'base64');
        void this.handleTurnAudio(conn, result.data, audioBuf);
      } else {
        conn.pendingBinaryTurn = result.data;
      }
    }
  }

  broadcastManifest(targetSatelliteId?: string): void {
    const targets = targetSatelliteId
      ? ([this.connections.get(targetSatelliteId)].filter(Boolean) as ConnectionState[])
      : Array.from(this.connections.values());

    for (const conn of targets) {
      const sat = this.deps.db
        .select()
        .from(voiceSatellites)
        .where(eq(voiceSatellites.id, conn.satelliteId))
        .get();
      if (!sat || sat.status !== 'paired') {
        conn.socket.close(4001, 'Satellite revoked');
        this.connections.delete(conn.satelliteId);
        continue;
      }
      const manifest = buildSatelliteManifest(this.deps.db, sat);
      this.sendJson(conn.socket, manifest);
    }
  }

  private registerConnection(sat: typeof voiceSatellites.$inferSelect, socket: VoiceSatelliteSocket): void {
    const existing = this.connections.get(sat.id);
    if (existing && existing.socket !== socket) {
      try {
        existing.socket.close(4000, 'Replaced by new connection');
      } catch {
        // ignore
      }
    }
    const conn: ConnectionState = {
      satelliteId: sat.id,
      socket,
      state: 'idle',
      activeTurnId: null,
      pendingBinaryTurn: null,
      lastSeenAt: Date.now(),
    };
    this.connections.set(sat.id, conn);
    this.socketToSatellite.set(socket, sat.id);
    if (socket.data) socket.data.satelliteId = sat.id;
    this.touchSatellite(sat.id);

    const manifest = buildSatelliteManifest(this.deps.db, sat);
    this.sendJson(socket, manifest);
  }

  private touchSatellite(satelliteId: string): void {
    const conn = this.connections.get(satelliteId);
    if (conn) conn.lastSeenAt = Date.now();
    const now = new Date().toISOString();
    this.deps.db
      .update(voiceSatellites)
      .set({ lastSeenAt: now, updatedAt: now })
      .where(eq(voiceSatellites.id, satelliteId))
      .run();
  }

  private sendJson(socket: VoiceSatelliteSocket, payload: unknown): void {
    try {
      socket.send(JSON.stringify(payload));
    } catch {
      // socket closed
    }
  }

  private resolvePipelineRow(pipelineId?: string) {
    const all = this.deps.db.select().from(voicePipelines).all();
    if (pipelineId) {
      const match = all.find((p) => p.id === pipelineId && p.enabled);
      if (match) return match;
    }
    return all.find((p) => p.isDefault && p.enabled) ?? all.find((p) => p.enabled) ?? null;
  }

  private getOrCreateRollingSession(opts: {
    satelliteId: string;
    pipelineId: string;
    resolvedAgentProfileId: string;
    harness: string;
    model?: string | null;
    idleTimeoutMs: number;
  }): string {
    const existing = this.deps.db
      .select()
      .from(voiceSatelliteSessions)
      .where(
        and(
          eq(voiceSatelliteSessions.satelliteId, opts.satelliteId),
          eq(voiceSatelliteSessions.pipelineId, opts.pipelineId),
          eq(voiceSatelliteSessions.resolvedAgentProfileId, opts.resolvedAgentProfileId),
        ),
      )
      .get();

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    if (existing) {
      const lastMs = Date.parse(existing.lastActiveAt || '');
      if (lastMs > 0 && nowMs - lastMs <= opts.idleTimeoutMs) {
        this.deps.db
          .update(voiceSatelliteSessions)
          .set({ lastActiveAt: nowIso })
          .where(eq(voiceSatelliteSessions.id, existing.id))
          .run();
        return existing.sessionId;
      }
      this.deps.db
        .delete(voiceSatelliteSessions)
        .where(eq(voiceSatelliteSessions.id, existing.id))
        .run();
    }

    const sessionId = `vsess-${randomUUID().slice(0, 12)}`;
    this.deps.db
      .insert(chatSessions)
      .values({
        id: sessionId,
        title: `Voice · ${opts.satelliteId}`,
        harness: opts.harness,
        model: opts.model ?? '',
        agentProfileId: opts.resolvedAgentProfileId || 'default',
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .run();

    this.deps.db
      .insert(voiceSatelliteSessions)
      .values({
        id: `vss-${randomUUID().slice(0, 10)}`,
        satelliteId: opts.satelliteId,
        pipelineId: opts.pipelineId,
        resolvedAgentProfileId: opts.resolvedAgentProfileId,
        sessionId,
        lastActiveAt: nowIso,
      })
      .run();

    return sessionId;
  }

  private async streamTtsSentence(
    conn: ConnectionState,
    turnId: string,
    text: string,
    opts: { providerId?: string | null; voice?: string | null },
    signal: AbortSignal,
  ): Promise<void> {
    if (!this.deps.synthesizeSpeech || !text.trim() || signal.aborted) return;
    const result = await this.deps.synthesizeSpeech(
      {
        text: text.trim(),
        providerId: opts.providerId,
        voice: opts.voice,
        responseFormat: 'pcm',
      },
      signal,
    );
    if ('error' in result || signal.aborted) return;

    this.sendJson(conn.socket, {
      type: 'tts_audio_start',
      turnId,
      sampleRate: result.sampleRate,
      channels: result.channels,
      bitDepth: result.bitDepth,
      contentType: result.contentType,
    });

    const reader = result.stream.getReader();
    try {
      while (!signal.aborted) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value && value.byteLength > 0) {
          conn.socket.send(value);
        }
      }
    } finally {
      reader.releaseLock();
      this.sendJson(conn.socket, { type: 'tts_audio_end', turnId });
    }
  }

  private async handleTurnAudio(
    conn: ConnectionState,
    meta: z.infer<typeof turnAudioSchema>,
    audioBuf: Buffer,
  ): Promise<void> {
    const turnKey = `${conn.satelliteId}:${meta.turnId}`;
    const controller = new AbortController();
    this.activeTurnControllers.set(turnKey, { controller });
    conn.state = 'processing';
    conn.activeTurnId = meta.turnId;

    try {
      const pipelineRow = this.resolvePipelineRow(meta.pipelineId);
      if (!pipelineRow) {
        this.sendJson(conn.socket, {
          type: 'turn_status',
          turnId: meta.turnId,
          stage: 'error',
          message: 'No enabled voice pipeline found.',
        });
        return;
      }
      const pipeline = serializePipeline(pipelineRow);

      // 1. Transcribe
      this.sendJson(conn.socket, {
        type: 'turn_status',
        turnId: meta.turnId,
        stage: 'transcribing',
      });
      if (!this.deps.transcribeAudio) {
        this.sendJson(conn.socket, {
          type: 'turn_status',
          turnId: meta.turnId,
          stage: 'error',
          message: 'STT transcription handler is not configured.',
        });
        return;
      }
      const stt = await this.deps.transcribeAudio(pipeline.sttProviderId, audioBuf, controller.signal);
      if (controller.signal.aborted) return;
      if ('error' in stt) {
        this.sendJson(conn.socket, {
          type: 'turn_status',
          turnId: meta.turnId,
          stage: 'error',
          message: stt.error,
        });
        return;
      }
      const transcript = stt.text.trim();
      if (!transcript) {
        this.sendJson(conn.socket, {
          type: 'turn_status',
          turnId: meta.turnId,
          stage: 'done',
          transcript: '',
        });
        return;
      }

      // 2. Match declarative Static Commands (fast path)
      this.sendJson(conn.socket, {
        type: 'turn_status',
        turnId: meta.turnId,
        stage: 'matching_command',
        transcript,
      });
      const { sets } = loadStaticCommandSets();
      const allCommandSets = [...sets, ...buildPluginStaticCommandSets(this.deps.pluginHost)];
      const matched = matchStaticCommand(transcript, allCommandSets, pipeline.staticCommandSetIds);
      const resolution = resolveVoicePipelineExecution(this.deps.db, pipelineRow);

      if (matched) {
        let replyText = matched.renderedReply;
        if (matched.rule.pluginId && matched.rule.pipelineId) {
          const plugin = this.deps.pluginHost?.get(matched.rule.pluginId);
          if (plugin?.executeStaticPipeline && this.deps.callTool) {
            try {
              const pluginResult = await plugin.executeStaticPipeline(
                matched.rule.pipelineId,
                matched.slots,
                {
                  transcript,
                  pipelineId: pipeline.id,
                  satelliteId: conn.satelliteId,
                  signal: controller.signal,
                  callTool: (toolName, args) => {
                    const qualified = toolName.includes('.')
                      ? toolName
                      : `${matched.rule.pluginId}.${toolName}`;
                    return this.deps.callTool!(
                      {
                        profileId: resolution.resolvedAgentId || 'voice-satellite',
                        sessionId: `voice-cmd-${conn.satelliteId}-${meta.turnId}`,
                        policy: resolution.effectivePolicy,
                        tier: resolution.effectiveContextTier,
                      },
                      qualified,
                      args,
                    );
                  },
                },
              );
              replyText = pluginResult.reply;
            } catch (err) {
              replyText =
                err instanceof Error ? err.message : 'Plugin static pipeline execution failed.';
            }
          } else {
            replyText = `Plugin "${matched.rule.pluginId}" is not available to execute this command.`;
          }
        } else if (matched.rule.tool && this.deps.callTool) {
          try {
            const toolResult = await this.deps.callTool(
              {
                profileId: resolution.resolvedAgentId || 'voice-satellite',
                sessionId: `voice-cmd-${conn.satelliteId}-${meta.turnId}`,
                policy: resolution.effectivePolicy,
                tier: resolution.effectiveContextTier,
              },
              matched.rule.tool,
              matched.renderedArgs,
            );
            if (matched.rule.responseTemplate) {
              replyText = interpolateTemplate(matched.rule.responseTemplate, {
                ...matched.slots,
                result: toolResult,
              });
            }
          } catch (err) {
            replyText = err instanceof Error ? err.message : 'Static command execution failed.';
          }
        }
        this.sendJson(conn.socket, {
          type: 'turn_status',
          turnId: meta.turnId,
          stage: 'speaking',
          transcript,
          text: replyText,
        });
        await this.streamTtsSentence(
          conn,
          meta.turnId,
          replyText,
          { providerId: pipeline.ttsProviderId, voice: pipeline.ttsVoice },
          controller.signal,
        );
        this.sendJson(conn.socket, {
          type: 'turn_status',
          turnId: meta.turnId,
          stage: 'done',
          transcript,
          text: replyText,
        });
        return;
      }

      // 3. Agent / Router Turn (LLM path)
      if (!this.deps.streamTurn) {
        this.sendJson(conn.socket, {
          type: 'turn_status',
          turnId: meta.turnId,
          stage: 'error',
          message: 'Agent turn runner is not configured.',
        });
        return;
      }

      if (resolution.presetPolicy === 'local_only' && !resolution.effectiveModel) {
        this.sendJson(conn.socket, {
          type: 'turn_status',
          turnId: meta.turnId,
          stage: 'error',
          message: 'Router preset requires local_only model, but none is configured.',
        });
        return;
      }

      const harness = resolution.effectiveHarness || 'opencode';
      const sessionId = this.getOrCreateRollingSession({
        satelliteId: conn.satelliteId,
        pipelineId: pipeline.id,
        resolvedAgentProfileId: resolution.resolvedAgentId,
        harness,
        model: resolution.effectiveModel,
        idleTimeoutMs: pipeline.sessionIdleTimeoutMs,
      });

      const activeInfo = this.activeTurnControllers.get(turnKey);
      if (activeInfo) activeInfo.sessionId = sessionId;

      this.sendJson(conn.socket, {
        type: 'turn_status',
        turnId: meta.turnId,
        stage: 'thinking',
        transcript,
      });

      let fullReply = '';
      let sentenceBuffer = '';
      let spokeAny = false;

      for await (const ev of this.deps.streamTurn({
        sessionId,
        harness,
        model: resolution.effectiveModel,
        prompt: transcript,
        instructionsAppend: resolution.instructionsAppend,
        signal: controller.signal,
      })) {
        if (controller.signal.aborted) return;
        if (ev.type === 'error') {
          this.sendJson(conn.socket, {
            type: 'turn_status',
            turnId: meta.turnId,
            stage: 'error',
            message: ev.message,
          });
          return;
        }
        if (ev.type === 'text_delta' && ev.text) {
          fullReply += ev.text;
          sentenceBuffer += ev.text;
          const { sentences, remainder } = extractSpeakableSentences(sentenceBuffer);
          sentenceBuffer = remainder;
          for (const sentence of sentences) {
            if (!spokeAny) {
              spokeAny = true;
              this.sendJson(conn.socket, {
                type: 'turn_status',
                turnId: meta.turnId,
                stage: 'speaking',
                transcript,
                text: sentence,
              });
            }
            await this.streamTtsSentence(
              conn,
              meta.turnId,
              sentence,
              { providerId: pipeline.ttsProviderId, voice: pipeline.ttsVoice },
              controller.signal,
            );
          }
        }
      }

      if (sentenceBuffer.trim() && !controller.signal.aborted) {
        if (!spokeAny) {
          this.sendJson(conn.socket, {
            type: 'turn_status',
            turnId: meta.turnId,
            stage: 'speaking',
            transcript,
            text: sentenceBuffer.trim(),
          });
        }
        await this.streamTtsSentence(
          conn,
          meta.turnId,
          sentenceBuffer.trim(),
          { providerId: pipeline.ttsProviderId, voice: pipeline.ttsVoice },
          controller.signal,
        );
      }

      const nowIso = new Date().toISOString();
      this.deps.db
        .insert(messages)
        .values([
          {
            id: randomUUID(),
            sessionId,
            role: 'user',
            content: transcript,
            createdAt: nowIso,
          },
          {
            id: randomUUID(),
            sessionId,
            role: 'assistant',
            content: fullReply.trim(),
            createdAt: new Date(Date.now() + 1).toISOString(),
          },
        ])
        .run();

      this.sendJson(conn.socket, {
        type: 'turn_status',
        turnId: meta.turnId,
        stage: 'done',
        transcript,
        text: fullReply.trim(),
      });
    } catch (err) {
      if (!controller.signal.aborted) {
        this.sendJson(conn.socket, {
          type: 'turn_status',
          turnId: meta.turnId,
          stage: 'error',
          message: err instanceof Error ? err.message : 'Voice turn failed',
        });
      }
    } finally {
      this.activeTurnControllers.delete(turnKey);
      conn.state = 'idle';
      conn.activeTurnId = null;
    }
  }
}
