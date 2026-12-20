import { useEffect, useRef, useState } from 'react';
import {
  canPlayPcmStream,
  isPcmResponse,
  parsePcmHeaders,
  StreamingPcmPlayer,
} from './pcm-player';
import { SentencePipelineBuffer, splitTextIntoSentences } from './sentence-splitter';

export type VoiceSettings =
  | { provider: 'off' }
  | { provider: 'openai'; baseUrl: string; model: string; hasKey?: boolean; apiKey?: string }
  | { provider: 'wyoming'; host: string; port: number; model?: string };

export type VoiceInputProvider =
  | { id: string; name: string; active: boolean; provider: 'browser'; lang?: string }
  | { id: string; name: string; active: boolean; provider: 'openai'; baseUrl: string; model: string; allowInsecureCerts?: boolean; hasKey?: boolean; apiKey?: string; pluginId?: string }
  | { id: string; name: string; active: boolean; provider: 'wyoming'; host: string; port: number; model?: string };

export type VoiceOutputProvider =
  | { id: string; name: string; active: boolean; provider: 'browser'; voiceURI?: string }
  | { id: string; name: string; active: boolean; provider: 'openai'; baseUrl?: string; model: string; voice?: string; voices?: string[]; allowInsecureCerts?: boolean; hasKey?: boolean; apiKey?: string; pluginId?: string }
  | { id: string; name: string; active: boolean; provider: 'wyoming'; host: string; port: number; voice?: string }
  | { id: string; name: string; active: boolean; provider: 'gemini'; baseUrl?: string; model: string; voice?: string; allowInsecureCerts?: boolean; hasKey?: boolean; apiKey?: string };

export type VoicePipeline = {
  id: string;
  name: string;
  kind: 'tts';
  active: boolean;
  outputProviderId: string;
  voice?: string;
  cleanup: {
    enabled: boolean;
    engineType: 'direct-openai' | 'harness';
    providerId?: string;
    harness?: string;
    model?: string;
    systemPrompt: string;
    timeoutMs: number;
  };
};

export const GEMINI_TTS_MODELS = [
  'gemini-2.5-flash-preview-tts',
  'gemini-2.5-pro-preview-tts',
] as const;

export const GEMINI_TTS_VOICES = [
  'Kore',
  'Puck',
  'Charon',
  'Fenrir',
  'Aoede',
  'Leda',
  'Orus',
  'Zephyr',
] as const;

export type VoiceProviderPlugin = {
  id: string;
  kind: 'air-voice';
  name: string;
  baseUrl: string;
  allowInsecureCerts?: boolean;
  hasKey?: boolean;
  connected: boolean;
  lastSyncedAt?: string;
  lastSyncError?: string;
  importedInputCount?: number;
  importedOutputCount?: number;
};

export type SttCompareTarget = { providerId: string; model?: string };

export type SttCompareResult = {
  providerId: string;
  providerName: string;
  provider: 'openai' | 'wyoming' | 'browser' | 'unknown';
  model?: string;
  isRemote: boolean;
  transcript?: string;
  latencyMs: number;
  error?: string;
};

function extractHostname(hostOrUrl: string): string {
  const trimmed = hostOrUrl.trim();
  if (!trimmed) return '';
  if (trimmed.includes('://')) {
    try {
      return new URL(trimmed).hostname.toLowerCase();
    } catch {
      return trimmed.toLowerCase();
    }
  }
  if (trimmed.startsWith('[')) {
    const end = trimmed.indexOf(']');
    if (end !== -1) return trimmed.slice(1, end).toLowerCase();
  }
  const colonCount = (trimmed.match(/:/g) ?? []).length;
  if (colonCount === 1) {
    return trimmed.slice(0, trimmed.indexOf(':')).toLowerCase();
  }
  return trimmed.toLowerCase();
}

export function isRemoteHost(hostOrUrl: string): boolean {
  const raw = extractHostname(hostOrUrl).replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!raw) return false;
  if (raw === 'localhost' || raw === '127.0.0.1' || raw === '::1' || raw === '0.0.0.0') {
    return false;
  }
  if (
    raw.endsWith('.local') ||
    raw.endsWith('.lan') ||
    raw.endsWith('.home') ||
    raw.endsWith('.internal')
  ) {
    return false;
  }
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(raw);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 10 || a === 127) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 169 && b === 254) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    return true;
  }
  if (raw.includes(':')) {
    // IPv6: loopback (::1 already handled), ULA (fc00::/7 -> fc* / fd*), link-local (fe80::/10)
    if (raw.startsWith('fc') || raw.startsWith('fd') || raw.startsWith('fe80:')) return false;
    return true;
  }
  // Single-label hostnames (e.g. Docker Compose service names like "wyoming-whisper")
  if (!raw.includes('.')) return false;
  return true;
}

export function isRemoteInputProvider(provider: VoiceInputProvider): boolean {
  if (provider.provider === 'browser') return false;
  if (provider.provider === 'openai') return isRemoteHost(provider.baseUrl);
  return isRemoteHost(provider.host);
}

export function isRemoteOutputProvider(provider: VoiceOutputProvider): boolean {
  if (provider.provider === 'browser') return false;
  if (provider.provider === 'openai' || provider.provider === 'gemini') {
    return provider.baseUrl ? isRemoteHost(provider.baseUrl) : true;
  }
  return isRemoteHost(provider.host);
}

export async function voiceRequest<T>(operation: string, init?: RequestInit): Promise<T> {
  const response = await fetch('/api/voice/' + operation, {
    ...init, credentials: 'same-origin', headers: { 'X-Erneste-Voice': '1', ...init?.headers },
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Voice request failed');
  return result;
}

export type VoiceStatus = {
  enabled: boolean;
  canConfigure: boolean;
  activeProvider?: 'browser' | 'openai' | 'wyoming' | null;
  activeLang?: string;
  settings?: VoiceSettings;
  providers?: VoiceInputProvider[];
  outputProviders?: VoiceOutputProvider[];
  pipelines?: VoicePipeline[];
  plugins?: VoiceProviderPlugin[];
};

type BrowserSpeechRecognition = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

function getSpeechRecognitionCtor(): (new () => BrowserSpeechRecognition) | undefined {
  if (typeof window === 'undefined') return undefined;
  const w = window as unknown as {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

export const speechRecognitionSupported = Boolean(getSpeechRecognitionCtor());

export async function toWav(recording: Blob): Promise<Blob> {
  // Offline decoding resamples to 16 kHz. Rendering into one channel applies the browser's downmix.
  const decoder = new OfflineAudioContext(1, 1, 16000);
  const decoded = await decoder.decodeAudioData(await recording.arrayBuffer());
  const length = Math.min(decoded.length, 60 * 16000);
  const context = new OfflineAudioContext(1, length, 16000);
  const source = context.createBufferSource();
  source.buffer = decoded;
  source.connect(context.destination);
  source.start();
  const samples = (await context.startRendering()).getChannelData(0);
  const data = new DataView(new ArrayBuffer(44 + samples.length * 2));
  function tag(offset: number, value: string) {
    for (let i = 0; i < value.length; i++) data.setUint8(offset + i, value.charCodeAt(i));
  }
  tag(0, 'RIFF');
  data.setUint32(4, data.byteLength - 8, true);
  tag(8, 'WAVEfmt ');
  data.setUint32(16, 16, true);
  data.setUint16(20, 1, true);
  data.setUint16(22, 1, true);
  data.setUint32(24, 16000, true);
  data.setUint32(28, 32000, true);
  data.setUint16(32, 2, true);
  data.setUint16(34, 16, true);
  tag(36, 'data');
  data.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, index) => {
    const clamped = Math.max(-1, Math.min(1, sample));
    data.setInt16(44 + index * 2, clamped * (clamped < 0 ? 32768 : 32767), true);
  });
  return new Blob([data.buffer], { type: 'audio/wav' });
}

let activeDictation: AbortController | null = null;

export function useDictation(onText: (text: string) => void, seconds = 55) {
  const [state, setState] = useState<'idle' | 'permission' | 'recording' | 'loading'>('idle');
  const [error, setError] = useState('');
  const [activeProvider, setActiveProvider] = useState<'browser' | 'openai' | 'wyoming' | null>(null);
  const [activeLang, setActiveLang] = useState<string | undefined>(undefined);
  const current = useRef<AbortController | null>(null);
  const finish = useRef<(() => void) | null>(null);
  const analyserRef = useRef<{ node: AnalyserNode; data: Uint8Array<ArrayBuffer> } | null>(null);
  const mediaSupported = Boolean(window.isSecureContext && typeof navigator.mediaDevices?.getUserMedia === 'function' &&
    typeof MediaRecorder !== 'undefined' && typeof OfflineAudioContext !== 'undefined');
  const supported = activeProvider === 'browser' ? speechRecognitionSupported : mediaSupported;

  function cancel() {
    if (!current.current) return;
    current.current.abort();
    current.current = null;
    analyserRef.current = null;
    setError('');
    setState('idle');
  }

  function getAmplitude(): number | null {
    const active = analyserRef.current;
    if (!active) return null;
    active.node.getByteTimeDomainData(active.data);
    let sum = 0;
    for (let i = 0; i < active.data.length; i++) {
      const v = (active.data[i] - 128) / 128;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / active.data.length);
    return Math.min(1, rms * 3.5);
  }

  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      void voiceRequest<VoiceStatus>('settings')
        .then((status) => {
          if (cancelled) return;
          setActiveProvider(status.activeProvider ?? null);
          setActiveLang(status.activeLang);
        })
        .catch(() => {});
    };
    refresh();
    window.addEventListener('erneste:voice-settings', refresh);
    return () => {
      cancelled = true;
      window.removeEventListener('erneste:voice-settings', refresh);
      current.current?.abort();
    };
  }, []);

  async function toggle() {
    if (finish.current) {
      finish.current();
      return;
    }
    if (current.current || !supported) return;
    if (activeDictation) {
      setError('Finish the other recording before starting a new one.');
      return;
    }
    const controller = new AbortController();
    activeDictation = controller;
    current.current = controller;
    // Barge-in: starting voice input immediately stops any active TTS playback.
    window.dispatchEvent(new Event('erneste:speech-start'));
    setError('');

    if (activeProvider === 'browser') {
      const Ctor = getSpeechRecognitionCtor();
      if (!Ctor) {
        current.current = null;
        if (activeDictation === controller) activeDictation = null;
        setError('Web Speech API is not supported in this browser.');
        return;
      }
      setState('recording');
      try {
        const transcript = await new Promise<string>((resolve, reject) => {
          const recognition = new Ctor();
          recognition.continuous = true;
          recognition.interimResults = false;
          recognition.lang = activeLang || navigator.language || 'en-US';
          const parts: string[] = [];
          let settled = false;
          const stop = () => {
            finish.current = null;
            try { recognition.stop(); } catch {}
          };
          const timeout = window.setTimeout(stop, seconds * 1000);
          const cleanup = () => {
            clearTimeout(timeout);
            controller.signal.removeEventListener('abort', abort);
            finish.current = null;
          };
          const abort = () => {
            cleanup();
            try { recognition.abort(); } catch {}
            if (!settled) {
              settled = true;
              reject(controller.signal.reason);
            }
          };
          recognition.onresult = (event) => {
            for (let i = 0; i < event.results.length; i++) {
              const res = event.results[i];
              if (res?.isFinal && res[0]?.transcript) {
                parts.push(res[0].transcript.trim());
              }
            }
          };
          recognition.onerror = (event) => {
            cleanup();
            if (!settled) {
              settled = true;
              reject(new Error(
                event.error === 'not-allowed'
                  ? 'Microphone permission was denied.'
                  : `Speech recognition error: ${event.error}`,
              ));
            }
          };
          recognition.onend = () => {
            cleanup();
            if (!settled) {
              settled = true;
              resolve(parts.join(' ').trim());
            }
          };
          controller.signal.addEventListener('abort', abort, { once: true });
          finish.current = stop;
          recognition.start();
        });
        if (!controller.signal.aborted) {
          if (transcript) onText(transcript);
          else setError('No speech was detected.');
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : 'Dictation failed.');
        }
      } finally {
        current.current = null;
        if (activeDictation === controller) activeDictation = null;
        if (!controller.signal.aborted) setState('idle');
      }
      return;
    }

    setState('permission');
    let stream: MediaStream | undefined;
    let audioCtx: AudioContext | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      controller.signal.throwIfAborted();
      try {
        const AudioCtx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          audioCtx = new AudioCtx();
          const source = audioCtx.createMediaStreamSource(stream);
          const node = audioCtx.createAnalyser();
          node.fftSize = 256;
          source.connect(node);
          analyserRef.current = { node, data: new Uint8Array(new ArrayBuffer(node.fftSize)) };
        }
      } catch {
        analyserRef.current = null;
      }
      const recorder = new MediaRecorder(stream);
      const recording = await new Promise<Blob>((resolve, reject) => {
        const chunks: Blob[] = [];
        const stop = () => {
          finish.current = null;
          if (recorder.state !== 'inactive') recorder.stop();
        };
        const timeout = window.setTimeout(stop, seconds * 1000);
        const abort = () => {
          stop();
          stream?.getTracks().forEach((track) => track.stop());
          reject(controller.signal.reason);
        };
        const cleanup = () => {
          clearTimeout(timeout);
          controller.signal.removeEventListener('abort', abort);
          finish.current = null;
        };
        recorder.ondataavailable = (event) => chunks.push(event.data);
        recorder.onstop = () => {
          cleanup();
          resolve(new Blob(chunks, { type: recorder.mimeType }));
        };
        recorder.onerror = () => {
          cleanup();
          reject(new Error('Microphone recording failed'));
        };
        try {
          recorder.start();
          controller.signal.addEventListener('abort', abort, { once: true });
          finish.current = stop;
          setState('recording');
        } catch (error) {
          cleanup();
          reject(error);
        }
      });
      stream.getTracks().forEach((track) => track.stop());
      controller.signal.throwIfAborted();
      setState('loading');
      const body = await toWav(recording);
      const { text } = await voiceRequest<{ text: string }>('transcribe', { method: 'POST', body, signal: controller.signal });
      if (!controller.signal.aborted) {
        if (text) onText(text);
        else setError('No speech was detected.');
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        setError(error instanceof DOMException && error.name === 'NotAllowedError'
          ? 'Microphone permission was denied.' : error instanceof Error ? error.message : 'Dictation failed.');
      }
    } finally {
      analyserRef.current = null;
      if (audioCtx) void audioCtx.close().catch(() => {});
      stream?.getTracks().forEach((track) => track.stop());
      current.current = null;
      if (activeDictation === controller) activeDictation = null;
      if (!controller.signal.aborted) setState('idle');
    }
  }

  return { state, error, supported, toggle, cancel, getAmplitude };
}

export const speechSupported = typeof window !== 'undefined' &&
  'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
export const voicePreference = 'erneste:speech-voice';

export type SpeechOverride = {
  providerId?: string;
  pipelineId?: string;
  voice?: string;
  voiceURI?: string;
};

let cachedVoiceStatus: VoiceStatus | null = null;
let inflightVoiceStatus: Promise<VoiceStatus | null> | null = null;

async function fetchVoiceStatus(force = false): Promise<VoiceStatus | null> {
  if (!force && cachedVoiceStatus) return cachedVoiceStatus;
  if (!force && inflightVoiceStatus) return inflightVoiceStatus;
  inflightVoiceStatus = voiceRequest<VoiceStatus>('settings')
    .then((res) => {
      cachedVoiceStatus = res;
      return res;
    })
    .catch(() => cachedVoiceStatus)
    .finally(() => {
      inflightVoiceStatus = null;
    });
  return inflightVoiceStatus;
}

export function useSpeech() {
  const [active, setActive] = useState(false);
  const [error, setError] = useState('');
  const [outputProviders, setOutputProviders] = useState<VoiceOutputProvider[]>(
    () => cachedVoiceStatus?.outputProviders ?? [],
  );
  const [pipelines, setPipelines] = useState<VoicePipeline[]>(
    () => cachedVoiceStatus?.pipelines ?? [],
  );
  const [canConfigure, setCanConfigure] = useState<boolean>(
    () => Boolean(cachedVoiceStatus?.canConfigure),
  );
  const playing = useRef<SpeechSynthesisUtterance | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const pcmPlayerRef = useRef<StreamingPcmPlayer | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const streamSessionRef = useRef<{
    splitter: SentencePipelineBuffer;
    queue: string[];
    ended: boolean;
    notify: (() => void) | null;
  } | null>(null);

  const cleanupAudio = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    if (streamSessionRef.current) {
      streamSessionRef.current.ended = true;
      streamSessionRef.current.queue = [];
      streamSessionRef.current.notify?.();
      streamSessionRef.current.notify = null;
      streamSessionRef.current = null;
    }
    if (pcmPlayerRef.current) {
      pcmPlayerRef.current.stop();
      pcmPlayerRef.current = null;
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
  };

  const stop = () => {
    cleanupAudio();
    if (playing.current && speechSupported) speechSynthesis.cancel();
    playing.current = null;
    setActive(false);
  };

  useEffect(() => {
    let mounted = true;
    const refresh = (force = false) => {
      void fetchVoiceStatus(force).then((res) => {
        if (!mounted || !res) return;
        setOutputProviders(res.outputProviders ?? []);
        setPipelines(res.pipelines ?? []);
        setCanConfigure(Boolean(res.canConfigure));
      });
    };
    refresh(false);
    const onSettingsChanged = () => refresh(true);
    const ended = () => {
      cleanupAudio();
      playing.current = null;
      setActive(false);
    };
    window.addEventListener('erneste:voice-settings', onSettingsChanged);
    window.addEventListener('erneste:speech-start', ended);
    return () => {
      mounted = false;
      window.removeEventListener('erneste:voice-settings', onSettingsChanged);
      window.removeEventListener('erneste:speech-start', ended);
      cleanupAudio();
      if (playing.current && speechSupported) speechSynthesis.cancel();
      playing.current = null;
    };
  }, []);

  async function playAudioBlob(blob: Blob, controller: AbortController): Promise<void> {
    if (controller.signal.aborted) return;
    const url = URL.createObjectURL(blob);
    audioUrlRef.current = url;
    const audio = new Audio(url);
    audioRef.current = audio;
    await new Promise<void>((resolve, reject) => {
      const onAbort = () => {
        audio.pause();
        resolve();
      };
      controller.signal.addEventListener('abort', onAbort, { once: true });
      audio.onended = () => {
        controller.signal.removeEventListener('abort', onAbort);
        resolve();
      };
      audio.onerror = () => {
        controller.signal.removeEventListener('abort', onAbort);
        reject(new Error('Audio playback failed.'));
      };
      void audio.play().catch((err) => {
        controller.signal.removeEventListener('abort', onAbort);
        reject(err);
      });
    });
    if (audioRef.current === audio) {
      audioRef.current = null;
    }
    if (audioUrlRef.current === url) {
      URL.revokeObjectURL(url);
      audioUrlRef.current = null;
    }
  }

  async function speakServerWav(
    text: string,
    provider: Extract<VoiceOutputProvider, { provider: 'openai' | 'gemini' }>,
    voice: string | undefined,
    controller: AbortController,
    pipelineId?: string,
  ): Promise<void> {
    const response = await fetch('/api/voice/speak', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'X-Erneste-Voice': '1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        text,
        providerId: provider.id,
        responseFormat: 'wav',
        ...(pipelineId ? { pipelineId } : {}),
        ...(voice ? { voice } : {}),
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({ error: 'Speech synthesis failed.' }));
      throw new Error(err.error || 'Speech synthesis failed.');
    }
    const blob = await response.blob();
    if (controller.signal.aborted) return;
    await playAudioBlob(blob, controller);
  }

  async function streamSentencePcm(
    sentence: string,
    provider: Extract<VoiceOutputProvider, { provider: 'openai' }>,
    voice: string | undefined,
    player: StreamingPcmPlayer,
    controller: AbortController,
    pipelineId?: string,
  ): Promise<'pcm' | 'fallback-wav'> {
    const response = await fetch('/api/voice/speak', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'X-Erneste-Voice': '1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        text: sentence,
        providerId: provider.id,
        responseFormat: 'pcm',
        ...(pipelineId ? { pipelineId } : {}),
        ...(voice ? { voice } : {}),
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      if (response.status === 401 || response.status === 403 || response.status === 404) {
        const err = await response.json().catch(() => ({ error: 'Speech synthesis failed.' }));
        throw new Error(err.error || 'Speech synthesis failed.');
      }
      return 'fallback-wav';
    }

    if (!response.body || !isPcmResponse(response.headers)) {
      const blob = await response.blob();
      if (!controller.signal.aborted) {
        await playAudioBlob(blob, controller);
      }
      return 'pcm';
    }

    player.configure(parsePcmHeaders(response.headers));
    const reader = response.body.getReader();
    const onAbort = () => {
      void reader.cancel().catch(() => {});
    };
    controller.signal.addEventListener('abort', onAbort, { once: true });
    try {
      while (true) {
        if (controller.signal.aborted) break;
        const { value, done } = await reader.read();
        if (done || controller.signal.aborted) break;
        if (value && value.byteLength > 0) {
          player.push(value);
        }
      }
    } finally {
      controller.signal.removeEventListener('abort', onAbort);
      try {
        reader.releaseLock();
      } catch {
        // Ignore
      }
    }
    if (!controller.signal.aborted) {
      player.flushSegment();
    }
    return 'pcm';
  }

  function resolveTarget(override?: SpeechOverride): {
    provider?: VoiceOutputProvider;
    pipeline?: VoicePipeline;
    voice?: string;
  } {
    const pipeline = override?.pipelineId
      ? pipelines.find((p) => p.id === override.pipelineId)
      : !override?.providerId && override?.voiceURI === undefined
        ? pipelines.find((p) => p.active)
        : undefined;
    const providerId = override?.providerId ?? pipeline?.outputProviderId;
    const provider = providerId
      ? outputProviders.find((p) => p.id === providerId)
      : outputProviders.find((p) => p.active);
    const voice = override?.voice ?? pipeline?.voice;
    return { provider, pipeline, voice };
  }

  async function speakServer(
    text: string,
    provider: Extract<VoiceOutputProvider, { provider: 'openai' | 'gemini' }>,
    voiceOverride?: string,
    pipelineId?: string,
  ) {
    cleanupAudio();
    if (speechSupported) speechSynthesis.cancel();
    window.dispatchEvent(new Event('erneste:speech-start'));
    const controller = new AbortController();
    abortRef.current = controller;
    setError('');
    setActive(true);
    const voice = voiceOverride?.trim() || provider.voice;
    try {
      if (provider.provider === 'openai' && canPlayPcmStream()) {
        const sentences = splitTextIntoSentences(text);
        const player = new StreamingPcmPlayer({ jitterBufferMs: 150 });
        pcmPlayerRef.current = player;
        let usedFallback = false;
        for (let i = 0; i < sentences.length; i++) {
          if (controller.signal.aborted) break;
          const result = await streamSentencePcm(
            sentences[i]!,
            provider,
            voice,
            player,
            controller,
            pipelineId,
          );
          if (result === 'fallback-wav') {
            player.stop();
            if (pcmPlayerRef.current === player) pcmPlayerRef.current = null;
            const remaining = sentences.slice(i).join(' ');
            await speakServerWav(remaining, provider, voice, controller, pipelineId);
            usedFallback = true;
            break;
          }
        }
        if (!usedFallback && !controller.signal.aborted) {
          player.end();
          await player.waitUntilDone();
        }
      } else {
        await speakServerWav(text, provider, voice, controller, pipelineId);
      }
      if (!controller.signal.aborted) {
        cleanupAudio();
        setActive(false);
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        cleanupAudio();
        setActive(false);
        setError(err instanceof Error ? err.message : 'Speech playback failed.');
      }
    }
  }

  function startStream(initialText: string, override?: SpeechOverride) {
    const { provider: target, pipeline, voice: pipelineVoice } = resolveTarget(override);

    if (!target || target.provider !== 'openai' || !canPlayPcmStream()) {
      if (initialText.trim()) {
        speak(initialText, override);
      }
      return;
    }

    cleanupAudio();
    if (speechSupported) speechSynthesis.cancel();
    window.dispatchEvent(new Event('erneste:speech-start'));

    const controller = new AbortController();
    abortRef.current = controller;
    const player = new StreamingPcmPlayer({ jitterBufferMs: 150 });
    pcmPlayerRef.current = player;
    const splitter = new SentencePipelineBuffer();
    const session = {
      splitter,
      queue: splitter.updateFullText(initialText),
      ended: false,
      notify: null as (() => void) | null,
    };
    streamSessionRef.current = session;
    setError('');
    setActive(true);
    const voice = pipelineVoice?.trim() || target.voice;

    void (async () => {
      try {
        while (!controller.signal.aborted) {
          if (session.queue.length === 0) {
            if (session.ended) break;
            await new Promise<void>((resolve) => {
              session.notify = resolve;
            });
            session.notify = null;
            continue;
          }
          const sentence = session.queue.shift()!;
          const result = await streamSentencePcm(
            sentence,
            target,
            voice,
            player,
            controller,
            pipeline?.id,
          );
          if (result === 'fallback-wav') {
            player.stop();
            if (pcmPlayerRef.current === player) pcmPlayerRef.current = null;
            await speakServerWav(sentence, target, voice, controller, pipeline?.id);
          }
        }
        if (!controller.signal.aborted && pcmPlayerRef.current === player) {
          player.end();
          await player.waitUntilDone();
        }
        if (!controller.signal.aborted) {
          cleanupAudio();
          setActive(false);
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          cleanupAudio();
          setActive(false);
          setError(err instanceof Error ? err.message : 'Speech playback failed.');
        }
      }
    })();
  }

  function updateStreamText(fullText: string) {
    const session = streamSessionRef.current;
    if (!session || session.ended) return;
    const nextSentences = session.splitter.updateFullText(fullText);
    if (nextSentences.length > 0) {
      session.queue.push(...nextSentences);
      session.notify?.();
    }
  }

  function finishStream() {
    const session = streamSessionRef.current;
    if (!session || session.ended) return;
    const tail = session.splitter.flush();
    if (tail.length > 0) {
      session.queue.push(...tail);
    }
    session.ended = true;
    session.notify?.();
  }

  function speak(text: string, override?: SpeechOverride) {
    if (!text.trim()) {
      setError('This reply has no readable text.');
      return;
    }
    const { provider: target, pipeline, voice: resolvedVoice } = resolveTarget(override);

    if (target?.provider === 'openai' || target?.provider === 'gemini') {
      void speakServer(text.trim(), target, resolvedVoice, pipeline?.id);
      return;
    }

    if (!speechSupported) {
      setError('Speech playback is unavailable in this browser.');
      return;
    }
    const voices = speechSynthesis.getVoices();
    const selected =
      override?.voiceURI !== undefined
        ? override.voiceURI
        : target?.provider === 'browser' && target.voiceURI
          ? target.voiceURI
          : localStorage.getItem(voicePreference);
    const local = voices.filter((voice) => voice.localService);
    const selectedVoice = voices.find((item) => item.voiceURI === selected) ??
      local.find((item) => item.default) ?? local.find((item) => item.lang === navigator.language) ?? local[0];
    if (!selectedVoice) {
      setError('No local speech voice is available. Choose an available voice in Settings → Voice.');
      return;
    }
    const voice = selectedVoice;
    cleanupAudio();
    speechSynthesis.cancel();
    window.dispatchEvent(new Event('erneste:speech-start'));
    const controller = new AbortController();
    abortRef.current = controller;
    setError('');
    setActive(true);

    void (async () => {
      let spokenText = text.trim();
      if (pipeline?.cleanup.enabled) {
        try {
          const res = await fetch('/api/voice/prepare', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'X-Erneste-Voice': '1', 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: spokenText, pipelineId: pipeline.id }),
            signal: controller.signal,
          });
          if (res.ok) {
            const data = (await res.json()) as { text?: string };
            if (data.text?.trim()) spokenText = data.text.trim();
          }
        } catch {
          // Fail open to original text
        }
      }
      if (controller.signal.aborted) return;
      const chunks = spokenText.match(/.{1,180}(?=\s|$)|.{1,180}/gu)?.map((chunk) => chunk.trim()).filter(Boolean) ?? [];
      let index = 0;
      function playNext() {
        const chunk = chunks[index++];
        if (!chunk) {
          playing.current = null;
          setActive(false);
          return;
        }
        const utterance = new SpeechSynthesisUtterance(chunk);
        utterance.voice = voice;
        utterance.lang = voice.lang;
        utterance.onend = () => {
          if (playing.current === utterance) playNext();
        };
        utterance.onerror = () => {
          if (playing.current !== utterance) return;
          playing.current = null;
          setActive(false);
          setError('Speech playback failed.');
        };
        playing.current = utterance;
        speechSynthesis.speak(utterance);
      }
      playNext();
    })();
  }

  return {
    active,
    error,
    outputProviders,
    pipelines,
    canConfigure,
    speak,
    startStream,
    updateStreamText,
    finishStream,
    stop,
  };
}
