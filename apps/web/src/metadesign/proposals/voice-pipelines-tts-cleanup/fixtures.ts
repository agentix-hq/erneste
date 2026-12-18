export interface MockVoiceOutput {
  id: string;
  name: string;
  provider: 'openai' | 'gemini' | 'browser';
  model?: string;
  voice?: string;
}

export interface MockDirectProvider {
  id: string;
  name: string;
  modelId: string;
}

export interface MockHarness {
  id: string;
  name: string;
  model: string;
}

export interface MockVoicePipeline {
  id: string;
  name: string;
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
}

export const DEFAULT_CLEANUP_PROMPT =
  'Rewrite the text so it sounds natural when read aloud by a text-to-speech model. Expand numbers, dates, times, currencies, percentages, and common abbreviations into natural spoken words. Remove residual markdown symbols or raw URLs while preserving the exact meaning. Output only the spoken text with no commentary.';

export const MOCK_OUTPUTS: MockVoiceOutput[] = [
  { id: 'air-tts-kokoro', name: 'AIR Voice · kokoro', provider: 'openai', model: 'kokoro', voice: 'af_heart' },
  { id: 'gemini-tts', name: 'Gemini TTS · Flash', provider: 'gemini', model: 'gemini-2.5-flash-preview-tts', voice: 'Kore' },
  { id: 'browser-default', name: 'Web Speech API (Browser)', provider: 'browser' },
];

export const MOCK_DIRECT_PROVIDERS: MockDirectProvider[] = [
  { id: 'dp-ollama', name: 'Local Ollama', modelId: 'qwen3:4b' },
  { id: 'dp-openai', name: 'OpenAI Direct', modelId: 'gpt-4o-mini' },
];

export const MOCK_HARNESSES: MockHarness[] = [
  { id: 'claude-code', name: 'Claude Code', model: 'claude-haiku-4-5' },
  { id: 'gemini', name: 'Gemini CLI', model: 'gemini-2.5-flash' },
];

export const INITIAL_PIPELINES: MockVoicePipeline[] = [
  {
    id: 'pipe-natural-kokoro',
    name: 'Natural Read Aloud',
    active: true,
    outputProviderId: 'air-tts-kokoro',
    voice: 'af_heart',
    cleanup: {
      enabled: true,
      engineType: 'direct-openai',
      providerId: 'dp-ollama',
      model: 'qwen3:4b',
      systemPrompt: DEFAULT_CLEANUP_PROMPT,
      timeoutMs: 8000,
    },
  },
  {
    id: 'pipe-acp-gemini',
    name: 'Gemini Storyteller (ACP)',
    active: false,
    outputProviderId: 'gemini-tts',
    voice: 'Kore',
    cleanup: {
      enabled: true,
      engineType: 'harness',
      harness: 'claude-code',
      model: 'claude-haiku-4-5',
      systemPrompt: DEFAULT_CLEANUP_PROMPT,
      timeoutMs: 8000,
    },
  },
];

export const SAMPLE_CLEANUP_INPUT =
  'The API returned 404 at 14:30 UTC on 2026-12-18, costing $1,250.50 (15.4% over budget). See `apps/server/src/voice.ts` for details.';

export function simulateCleanup(input: string): string {
  return input
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\b404\b/g, 'four oh four')
    .replace(/\b14:30 UTC\b/g, 'two thirty PM U T C')
    .replace(/\b2026-12-18\b/g, 'December eighteenth, twenty twenty-six')
    .replace(/\$1,250\.50/g, 'one thousand two hundred fifty dollars and fifty cents')
    .replace(/\b15\.4%/g, 'fifteen point four percent')
    .replace(/\bAPI\b/g, 'A P I')
    .replace(/apps\/server\/src\/voice\.ts/g, 'the server voice file');
}
