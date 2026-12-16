import { useEffect, useRef, useState } from 'react';

export type VoiceSettings =
  | { provider: 'off' }
  | { provider: 'openai'; baseUrl: string; model: string; hasKey?: boolean; apiKey?: string }
  | { provider: 'wyoming'; host: string; port: number; model?: string };

export type VoiceInputProvider =
  | { id: string; name: string; active: boolean; provider: 'browser'; lang?: string }
  | { id: string; name: string; active: boolean; provider: 'openai'; baseUrl: string; model: string; hasKey?: boolean; apiKey?: string; pluginId?: string }
  | { id: string; name: string; active: boolean; provider: 'wyoming'; host: string; port: number; model?: string };

export type VoiceOutputProvider =
  | { id: string; name: string; active: boolean; provider: 'browser'; voiceURI?: string }
  | { id: string; name: string; active: boolean; provider: 'openai'; baseUrl: string; model: string; voice?: string; hasKey?: boolean; apiKey?: string; pluginId?: string }
  | { id: string; name: string; active: boolean; provider: 'wyoming'; host: string; port: number; voice?: string };

export type VoiceProviderPlugin = {
  id: string;
  kind: 'air-voice';
  name: string;
  baseUrl: string;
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

export function useSpeech() {
  const [active, setActive] = useState(false);
  const [error, setError] = useState('');
  const playing = useRef<SpeechSynthesisUtterance | null>(null);
  const stop = () => {
    if (playing.current) speechSynthesis.cancel();
    playing.current = null;
    setActive(false);
  };
  useEffect(() => {
    if (!speechSupported) return;
    const ended = () => { playing.current = null; setActive(false); };
    window.addEventListener('erneste:speech-start', ended);
    return () => {
      window.removeEventListener('erneste:speech-start', ended);
      if (playing.current) speechSynthesis.cancel();
      playing.current = null;
    };
  }, []);
  function speak(text: string) {
    if (!speechSupported) return;
    if (!text.trim()) {
      setError('This reply has no readable text.');
      return;
    }
    const voices = speechSynthesis.getVoices();
    const selected = localStorage.getItem(voicePreference);
    const local = voices.filter((voice) => voice.localService);
    const selectedVoice = voices.find((item) => item.voiceURI === selected) ??
      local.find((item) => item.default) ?? local.find((item) => item.lang === navigator.language) ?? local[0];
    if (!selectedVoice) {
      setError('No local speech voice is available. Choose an available voice in Settings → Voice.');
      return;
    }
    const voice = selectedVoice;
    speechSynthesis.cancel();
    window.dispatchEvent(new Event('erneste:speech-start'));
    const chunks = text.trim().match(/.{1,180}(?=\s|$)|.{1,180}/gu)?.map((chunk) => chunk.trim()).filter(Boolean) ?? [];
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
    setError('');
    setActive(true);
    playNext();
  }
  return { active, error, speak, stop };
}
