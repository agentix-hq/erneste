import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  isRemoteHost,
  isRemoteInputProvider,
  type SttCompareResult,
  type VoiceInputProvider,
} from '../lib/voice';
import { VoicePlayground } from './VoicePlayground';

const localWyoming: VoiceInputProvider = {
  id: 'stt-local-wyoming',
  name: 'Local Wyoming Whisper',
  active: true,
  provider: 'wyoming',
  host: 'wyoming-whisper',
  port: 10300,
  model: 'base.en',
};

const remoteOpenAi: VoiceInputProvider = {
  id: 'stt-remote-openai',
  name: 'OpenAI Cloud',
  active: false,
  provider: 'openai',
  baseUrl: 'https://api.openai.com/v1',
  model: 'whisper-1',
  hasKey: true,
};

const browserProvider: VoiceInputProvider = {
  id: 'stt-browser',
  name: 'Browser Dictation',
  active: false,
  provider: 'browser',
  lang: 'en-US',
};

const mockVoices: SpeechSynthesisVoice[] = [
  {
    voiceURI: 'local-en-us',
    name: 'Samantha',
    lang: 'en-US',
    localService: true,
    default: true,
  },
  {
    voiceURI: 'remote-en-gb',
    name: 'Google UK English Female',
    lang: 'en-GB',
    localService: false,
    default: false,
  },
];

describe('isRemoteHost & isRemoteInputProvider', () => {
  test('classifies localhost, LAN, Docker single-label, and Tailscale hosts as local', () => {
    expect(isRemoteHost('localhost')).toBe(false);
    expect(isRemoteHost('http://localhost:8000')).toBe(false);
    expect(isRemoteHost('127.0.0.1')).toBe(false);
    expect(isRemoteHost('::1')).toBe(false);
    expect(isRemoteHost('0.0.0.0')).toBe(false);
    expect(isRemoteHost('192.168.1.42')).toBe(false);
    expect(isRemoteHost('10.0.0.5')).toBe(false);
    expect(isRemoteHost('172.20.0.10')).toBe(false);
    expect(isRemoteHost('100.100.10.2')).toBe(false);
    expect(isRemoteHost('wyoming-whisper')).toBe(false);
    expect(isRemoteHost('http://faster-whisper:8000/v1')).toBe(false);
    expect(isRemoteHost('whisper.local')).toBe(false);
    expect(isRemoteHost('whisper.lan')).toBe(false);
    expect(isRemoteHost('whisper.home')).toBe(false);
    expect(isRemoteHost('whisper.internal')).toBe(false);
  });

  test('classifies public domains and public IPs as remote', () => {
    expect(isRemoteHost('https://api.openai.com')).toBe(true);
    expect(isRemoteHost('https://api.openai.com/v1')).toBe(true);
    expect(isRemoteHost('stt.example.com')).toBe(true);
    expect(isRemoteHost('8.8.8.8')).toBe(true);
  });

  test('isRemoteInputProvider checks provider type and host/baseUrl', () => {
    expect(isRemoteInputProvider(browserProvider)).toBe(false);
    expect(isRemoteInputProvider(localWyoming)).toBe(false);
    expect(isRemoteInputProvider(remoteOpenAi)).toBe(true);
  });
});

describe('VoicePlayground rendering', () => {
  test('renders Remote Provider Notice when a remote provider is selected', () => {
    const html = renderToStaticMarkup(
      <VoicePlayground
        inputProviders={[localWyoming, remoteOpenAi, browserProvider]}
        voices={mockVoices}
        initialSelectedIds={[localWyoming.id, remoteOpenAi.id]}
        initialTab="stt"
      />,
    );

    expect(html).toContain('role="alert"');
    expect(html).toContain('Remote Provider Notice');
    expect(html).toContain('OpenAI Cloud');
    expect(html).toContain('Playground runs never change your active default voice settings.');
  });

  test('does not render Remote Provider Notice when only local providers are selected', () => {
    const html = renderToStaticMarkup(
      <VoicePlayground
        inputProviders={[localWyoming, remoteOpenAi]}
        voices={mockVoices}
        initialSelectedIds={[localWyoming.id]}
        initialTab="stt"
      />,
    );

    expect(html).not.toContain('role="alert"');
    expect(html).not.toContain('Remote Provider Notice');
  });

  test('renders side-by-side result cards with transcript, latency, model, and error details', () => {
    const results: SttCompareResult[] = [
      {
        providerId: localWyoming.id,
        providerName: 'Local Wyoming Whisper',
        provider: 'wyoming',
        model: 'base.en',
        isRemote: false,
        transcript: 'Hello world from local whisper',
        latencyMs: 245,
      },
      {
        providerId: remoteOpenAi.id,
        providerName: 'OpenAI Cloud',
        provider: 'openai',
        model: 'whisper-1',
        isRemote: true,
        latencyMs: 612,
        error: 'Upstream returned 401 Unauthorized',
      },
    ];

    const html = renderToStaticMarkup(
      <VoicePlayground
        inputProviders={[localWyoming, remoteOpenAi]}
        voices={mockVoices}
        initialResults={results}
        initialTab="stt"
      />,
    );

    expect(html).toContain('Local Wyoming Whisper');
    expect(html).toContain('base.en');
    expect(html).toContain('245 ms');
    expect(html).toContain('Hello world from local whisper');
    expect(html).toContain('OpenAI Cloud');
    expect(html).toContain('whisper-1');
    expect(html).toContain('612 ms');
    expect(html).toContain('Upstream returned 401 Unauthorized');
  });

  test('renders TTS Compare tab with sample text input and browser voice play controls', () => {
    const html = renderToStaticMarkup(
      <VoicePlayground
        inputProviders={[localWyoming]}
        voices={mockVoices}
        initialTab="tts"
      />,
    );

    expect(html).toContain('The quick brown fox jumps over the lazy dog.');
    expect(html).toContain('Samantha');
    expect(html).toContain('Google UK English Female');
    expect(html).toContain('Play Samantha');
    expect(html).toContain('Play Google UK English Female');
  });
});
