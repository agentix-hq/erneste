export type PcmFormat = {
  sampleRate: number;
  channels: number;
  bitDepth: number;
};

export const DEFAULT_PCM_FORMAT: PcmFormat = {
  sampleRate: 24000,
  channels: 1,
  bitDepth: 16,
};

function parseClampedInt(value: string | null, fallback: number, min: number, max: number): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value.trim(), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

export function parsePcmHeaders(headers: Headers): PcmFormat {
  return {
    sampleRate: parseClampedInt(headers.get('x-sample-rate'), DEFAULT_PCM_FORMAT.sampleRate, 8000, 192000),
    channels: parseClampedInt(headers.get('x-channels'), DEFAULT_PCM_FORMAT.channels, 1, 2),
    bitDepth: parseClampedInt(headers.get('x-bit-depth'), DEFAULT_PCM_FORMAT.bitDepth, 16, 16),
  };
}

export function isPcmResponse(headers: Headers): boolean {
  const contentType = (headers.get('content-type') ?? '').toLowerCase();
  if (
    contentType.includes('audio/wav') ||
    contentType.includes('audio/x-wav') ||
    contentType.includes('audio/mpeg') ||
    contentType.includes('audio/mp3') ||
    contentType.includes('audio/ogg') ||
    contentType.includes('audio/flac') ||
    contentType.includes('audio/aac') ||
    contentType.includes('audio/webm')
  ) {
    return false;
  }
  if (
    contentType.includes('audio/pcm') ||
    contentType.includes('audio/l16') ||
    contentType.includes('application/octet-stream')
  ) {
    return true;
  }
  return Boolean(headers.get('x-sample-rate'));
}

export function canPlayPcmStream(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return Boolean((w.AudioContext ?? w.webkitAudioContext) && typeof ReadableStream !== 'undefined');
}

/**
 * Accumulates arbitrary incoming byte chunks and emits aligned PCM frames
 * (e.g., 2 bytes per sample for 16-bit mono, 4 bytes per frame for 16-bit stereo).
 */
export class PcmFrameAccumulator {
  private readonly frameBytes: number;
  private remainder: Uint8Array = new Uint8Array(0);

  constructor(channels = 1, bitDepth = 16) {
    this.frameBytes = Math.max(2, channels * Math.floor(bitDepth / 8));
  }

  push(chunk: Uint8Array): Uint8Array | null {
    if (chunk.byteLength === 0) return null;
    let combined: Uint8Array;
    if (this.remainder.byteLength > 0) {
      combined = new Uint8Array(this.remainder.byteLength + chunk.byteLength);
      combined.set(this.remainder, 0);
      combined.set(chunk, this.remainder.byteLength);
    } else {
      combined = chunk;
    }

    const usableBytes = combined.byteLength - (combined.byteLength % this.frameBytes);
    if (usableBytes === 0) {
      this.remainder = combined;
      return null;
    }

    const aligned = combined.subarray(0, usableBytes);
    const leftoverCount = combined.byteLength - usableBytes;
    this.remainder = leftoverCount > 0 ? combined.slice(usableBytes) : new Uint8Array(0);
    return aligned;
  }

  reset() {
    this.remainder = new Uint8Array(0);
  }
}

/**
 * Converts interleaved signed 16-bit little-endian PCM bytes into per-channel Float32Arrays.
 */
export function pcm16ToFloat32Channels(bytes: Uint8Array, channels: number): Float32Array[] {
  const bytesPerSample = 2;
  const frameBytes = bytesPerSample * channels;
  const frameCount = Math.floor(bytes.byteLength / frameBytes);
  const view = new DataView(bytes.buffer, bytes.byteOffset, frameCount * frameBytes);
  const output: Float32Array[] = Array.from({ length: channels }, () => new Float32Array(frameCount));

  for (let frame = 0; frame < frameCount; frame++) {
    for (let ch = 0; ch < channels; ch++) {
      const sample = view.getInt16((frame * channels + ch) * bytesPerSample, true);
      output[ch]![frame] = sample < 0 ? sample / 32768 : sample / 32767;
    }
  }
  return output;
}

export type StreamingPcmPlayerOptions = {
  /** Jitter buffer target in milliseconds before starting playback (default 150 ms). */
  jitterBufferMs?: number;
  /** Optional custom AudioContext factory (useful for testing). */
  createAudioContext?: (sampleRate: number) => AudioContext;
};

/**
 * Progressive Web Audio API player for raw 16-bit PCM streams.
 *
 * Buffers incoming chunks up to `jitterBufferMs` (default 150 ms) before starting
 * playback, then schedules `AudioBufferSourceNode`s back-to-back with sample-accurate
 * timing. Supports appending multiple sequential PCM streams (e.g., sentence-by-sentence
 * TTS) into the same playback queue and immediate cancellation / barge-in via `stop()`.
 */
export class StreamingPcmPlayer {
  private readonly jitterBufferMs: number;
  private readonly createAudioContext?: (sampleRate: number) => AudioContext;

  private ctx: AudioContext | null = null;
  private format: PcmFormat = { ...DEFAULT_PCM_FORMAT };
  private accumulator: PcmFrameAccumulator = new PcmFrameAccumulator(1, 16);
  private pendingChunks: Uint8Array[] = [];
  private pendingBytes = 0;
  private started = false;
  private stopped = false;
  private streamEnded = false;
  private nextPlayTime = 0;
  private activeSources = new Set<AudioBufferSourceNode>();
  private doneResolvers: Array<() => void> = [];

  constructor(options: StreamingPcmPlayerOptions = {}) {
    this.jitterBufferMs = options.jitterBufferMs ?? 150;
    this.createAudioContext = options.createAudioContext;
  }

  /**
   * Configure (or reconfigure) the PCM format for the incoming stream.
   * Must be called before pushing bytes for a new stream segment.
   */
  configure(format: PcmFormat) {
    if (this.stopped) return;
    const formatChanged =
      this.format.sampleRate !== format.sampleRate ||
      this.format.channels !== format.channels ||
      this.format.bitDepth !== format.bitDepth;

    if (formatChanged && this.pendingBytes > 0) {
      this.flushPending();
    }

    this.format = { ...format };
    this.accumulator = new PcmFrameAccumulator(format.channels, format.bitDepth);
    this.ensureContext();
  }

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      if (this.createAudioContext) {
        this.ctx = this.createAudioContext(this.format.sampleRate);
      } else {
        const AudioCtx =
          window.AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) {
          throw new Error('Web Audio API is not supported in this browser.');
        }
        this.ctx = new AudioCtx({ sampleRate: this.format.sampleRate });
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
    }
    return this.ctx;
  }

  private get jitterThresholdBytes(): number {
    const bytesPerSecond = this.format.sampleRate * this.format.channels * (this.format.bitDepth / 8);
    return Math.ceil((bytesPerSecond * this.jitterBufferMs) / 1000);
  }

  /**
   * Push a raw PCM byte chunk from an HTTP stream reader.
   */
  push(chunk: Uint8Array) {
    if (this.stopped || chunk.byteLength === 0) return;
    const aligned = this.accumulator.push(chunk);
    if (!aligned || aligned.byteLength === 0) return;

    this.pendingChunks.push(aligned);
    this.pendingBytes += aligned.byteLength;

    if (!this.started) {
      if (this.pendingBytes >= this.jitterThresholdBytes) {
        this.started = true;
        this.flushPending();
      }
    } else {
      this.flushPending();
    }
  }

  /**
   * Flush any buffered PCM bytes (e.g., at the end of a sentence or short utterance).
   */
  flushSegment() {
    if (this.stopped) return;
    this.accumulator.reset();
    if (this.pendingBytes > 0) {
      this.started = true;
      this.flushPending();
    }
  }

  /**
   * Mark that no more PCM streams will be appended; resolves `waitUntilDone()`
   * once all scheduled audio finishes playing.
   */
  end() {
    if (this.stopped) return;
    this.streamEnded = true;
    this.flushSegment();
    this.checkDone();
  }

  /**
   * Wait until `end()` has been called and all scheduled audio has finished playing
   * (or `stop()` was called).
   */
  waitUntilDone(): Promise<void> {
    if (this.stopped || (this.streamEnded && this.activeSources.size === 0 && this.pendingBytes === 0)) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      this.doneResolvers.push(resolve);
    });
  }

  /**
   * Immediately cancel playback, flush the local queue, and release audio resources.
   */
  stop() {
    if (this.stopped) return;
    this.stopped = true;
    this.pendingChunks = [];
    this.pendingBytes = 0;
    this.accumulator.reset();

    for (const source of this.activeSources) {
      try {
        source.onended = null;
        source.stop();
        source.disconnect();
      } catch {
        // Ignore already-stopped nodes
      }
    }
    this.activeSources.clear();

    if (this.ctx) {
      const ctx = this.ctx;
      this.ctx = null;
      void ctx.close().catch(() => {});
    }

    this.resolveDone();
  }

  private flushPending() {
    if (this.stopped || this.pendingBytes === 0) return;
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const merged = new Uint8Array(this.pendingBytes);
    let offset = 0;
    for (const part of this.pendingChunks) {
      merged.set(part, offset);
      offset += part.byteLength;
    }
    this.pendingChunks = [];
    this.pendingBytes = 0;

    const channelData = pcm16ToFloat32Channels(merged, this.format.channels);
    const frameCount = channelData[0]?.length ?? 0;
    if (frameCount === 0) return;

    const audioBuffer = ctx.createBuffer(this.format.channels, frameCount, this.format.sampleRate);
    for (let ch = 0; ch < this.format.channels; ch++) {
      audioBuffer.copyToChannel(channelData[ch] as Float32Array<ArrayBuffer>, ch);
    }

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(ctx.destination);

    const now = ctx.currentTime;
    const startAt = Math.max(now + 0.005, this.nextPlayTime);
    this.nextPlayTime = startAt + audioBuffer.duration;

    this.activeSources.add(source);
    source.onended = () => {
      this.activeSources.delete(source);
      try {
        source.disconnect();
      } catch {
        // Ignore
      }
      this.checkDone();
    };

    source.start(startAt);
  }

  private checkDone() {
    if (this.stopped || (this.streamEnded && this.activeSources.size === 0 && this.pendingBytes === 0)) {
      if (this.ctx) {
        const ctx = this.ctx;
        this.ctx = null;
        void ctx.close().catch(() => {});
      }
      this.resolveDone();
    }
  }

  private resolveDone() {
    const resolvers = this.doneResolvers;
    this.doneResolvers = [];
    for (const resolve of resolvers) {
      resolve();
    }
  }
}
