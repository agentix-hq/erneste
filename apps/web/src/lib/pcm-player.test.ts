import { describe, expect, test } from 'bun:test';
import {
  isPcmResponse,
  parsePcmHeaders,
  pcm16ToFloat32Channels,
  PcmFrameAccumulator,
  StreamingPcmPlayer,
} from './pcm-player';

function makeInt16Pcm(samples: number[]): Uint8Array {
  const buf = new ArrayBuffer(samples.length * 2);
  const view = new DataView(buf);
  samples.forEach((s, i) => view.setInt16(i * 2, s, true));
  return new Uint8Array(buf);
}

describe('parsePcmHeaders & isPcmResponse', () => {
  test('parses X-Sample-Rate, X-Channels, X-Bit-Depth with defaults', () => {
    const headers = new Headers({
      'Content-Type': 'audio/pcm',
      'X-Sample-Rate': '24000',
      'X-Channels': '1',
      'X-Bit-Depth': '16',
    });
    expect(isPcmResponse(headers)).toBe(true);
    expect(parsePcmHeaders(headers)).toEqual({ sampleRate: 24000, channels: 1, bitDepth: 16 });
  });

  test('detects WAV responses as non-PCM for fallback', () => {
    const headers = new Headers({ 'Content-Type': 'audio/wav' });
    expect(isPcmResponse(headers)).toBe(false);
  });

  test('falls back to defaults for missing or invalid headers', () => {
    const headers = new Headers({ 'X-Sample-Rate': 'not-a-number' });
    expect(parsePcmHeaders(headers)).toEqual({ sampleRate: 24000, channels: 1, bitDepth: 16 });
  });
});

describe('PcmFrameAccumulator', () => {
  test('aligns odd-length chunks onto 2-byte 16-bit frame boundaries', () => {
    const acc = new PcmFrameAccumulator(1, 16);
    const full = makeInt16Pcm([1000, -1000, 2000]); // 6 bytes
    const part1 = acc.push(full.subarray(0, 1)); // 1 byte -> buffered
    expect(part1).toBeNull();

    const part2 = acc.push(full.subarray(1, 4)); // +3 bytes = 4 bytes -> emits 4 bytes (2 samples)
    expect(part2?.byteLength).toBe(4);
    expect(Array.from(part2!)).toEqual(Array.from(full.subarray(0, 4)));

    const part3 = acc.push(full.subarray(4, 6)); // +2 bytes -> emits 2 bytes (1 sample)
    expect(part3?.byteLength).toBe(2);
    expect(Array.from(part3!)).toEqual(Array.from(full.subarray(4, 6)));
  });
});

describe('pcm16ToFloat32Channels', () => {
  test('converts signed 16-bit LE PCM to normalized Float32', () => {
    const bytes = makeInt16Pcm([0, 32767, -32768]);
    const [mono] = pcm16ToFloat32Channels(bytes, 1);
    expect(mono!.length).toBe(3);
    expect(mono![0]).toBeCloseTo(0, 4);
    expect(mono![1]).toBeCloseTo(1, 4);
    expect(mono![2]).toBeCloseTo(-1, 4);
  });
});

describe('StreamingPcmPlayer', () => {
  function createMockAudioContext() {
    const startedSources: Array<{
      startAt: number;
      duration: number;
      stopped: boolean;
      triggerEnd: () => void;
    }> = [];
    let closed = false;

    const ctx = {
      currentTime: 0,
      state: 'running',
      destination: {},
      resume: async () => {},
      close: async () => {
        closed = true;
      },
      createBuffer: (channels: number, length: number, sampleRate: number) => {
        const channelArrays = Array.from({ length: channels }, () => new Float32Array(length));
        return {
          duration: length / sampleRate,
          length,
          sampleRate,
          numberOfChannels: channels,
          copyToChannel: (src: Float32Array, ch: number) => {
            channelArrays[ch]!.set(src);
          },
        };
      },
      createBufferSource: () => {
        const record = {
          startAt: 0,
          duration: 0,
          stopped: false,
          triggerEnd: () => {},
        };
        const node = {
          buffer: null as { duration: number } | null,
          onended: null as (() => void) | null,
          connect: () => {},
          disconnect: () => {},
          start: (when = 0) => {
            record.startAt = when;
            record.duration = node.buffer?.duration ?? 0;
            record.triggerEnd = () => node.onended?.();
            startedSources.push(record);
          },
          stop: () => {
            record.stopped = true;
          },
        };
        return node;
      },
    } as unknown as AudioContext;

    return { ctx, startedSources, isClosed: () => closed };
  }

  test('buffers until jitter threshold before scheduling, then schedules back-to-back', async () => {
    const mock = createMockAudioContext();
    const player = new StreamingPcmPlayer({
      jitterBufferMs: 150,
      createAudioContext: () => mock.ctx,
    });
    player.configure({ sampleRate: 24000, channels: 1, bitDepth: 16 });

    // 100 ms of 24kHz mono 16-bit PCM = 2400 samples = 4800 bytes (< 150 ms threshold of 7200 bytes)
    player.push(new Uint8Array(4800));
    expect(mock.startedSources.length).toBe(0);

    // Push another 100 ms -> total 200 ms >= 150 ms -> starts playback!
    player.push(new Uint8Array(4800));
    expect(mock.startedSources.length).toBe(1);
    expect(mock.startedSources[0]!.duration).toBeCloseTo(0.2, 4);

    // Next chunk streams immediately and is scheduled right after the first
    player.push(new Uint8Array(4800));
    expect(mock.startedSources.length).toBe(2);
    expect(mock.startedSources[1]!.startAt).toBeCloseTo(
      mock.startedSources[0]!.startAt + mock.startedSources[0]!.duration,
      4,
    );

    player.end();
    const donePromise = player.waitUntilDone();
    mock.startedSources[0]!.triggerEnd();
    mock.startedSources[1]!.triggerEnd();
    await donePromise;
    expect(mock.isClosed()).toBe(true);
  });

  test('stop() immediately stops active sources and resolves waitUntilDone()', async () => {
    const mock = createMockAudioContext();
    const player = new StreamingPcmPlayer({
      jitterBufferMs: 100,
      createAudioContext: () => mock.ctx,
    });
    player.configure({ sampleRate: 24000, channels: 1, bitDepth: 16 });
    player.push(new Uint8Array(9600)); // 200 ms -> starts immediately
    expect(mock.startedSources.length).toBe(1);

    const donePromise = player.waitUntilDone();
    player.stop();
    await donePromise;

    expect(mock.startedSources[0]!.stopped).toBe(true);
    expect(mock.isClosed()).toBe(true);
  });
});
