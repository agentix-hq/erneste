export type PipelineNodeKind = 'wake_word' | 'stt' | 'static_commands' | 'target' | 'tts';

export type VoicePermissionScope = 'read_only_ask' | 'read_only_deny' | 'inherit';

export interface WakeWordModelMock {
  id: string;
  name: string;
  slug: string;
  sha256: string;
  sizeLabel: string;
  threshold: number;
}

export interface StaticCommandRuleMock {
  id: string;
  setId: string;
  description: string;
  pattern: string;
  displayPattern: string;
  slots: string[];
  tool: string;
  argsTemplate: Record<string, string>;
  responseTemplate: string;
  access: 'read' | 'write';
}

export interface AgentOverrideMock {
  toolPolicyId: string;
  permissionScope: VoicePermissionScope | '';
  model: string;
  contextTier: '' | 'compact' | 'standard' | 'full';
  instructionsAppend: string;
}

export interface PipelineMock {
  id: string;
  name: string;
  enabled: boolean;
  isDefault: boolean;
  wakeWordIds: string[];
  wakeThresholdOverride: number;
  sttProviderId: string; // '' => active default
  vadSilenceMs: number;
  maxCaptureMs: number;
  staticCommandSetIds: string[];
  useDecisionClassifier: boolean;
  targetKind: 'agent' | 'router';
  agentProfileId: string;
  agentOverride: AgentOverrideMock;
  routerId: string;
  presetId: string;
  agentOverrides: Record<string, AgentOverrideMock>;
  permissionScope: VoicePermissionScope;
  sensitiveTools: string;
  ttsProviderId: string; // '' => active default
  ttsVoice: string;
  sessionIdleTimeoutMin: number;
  approvalTimeoutSec: number;
}

export const BASE_MODELS_MOCK = [
  { kind: 'melspectrogram', file: 'melspectrogram.onnx', status: 'ready' as const, sha256: 'a91f4c…e821', size: '1.1 MB' },
  { kind: 'embedding_model', file: 'embedding_model.onnx', status: 'ready' as const, sha256: '4b82d0…73c9', size: '1.4 MB' },
];

export const WAKE_WORDS_MOCK: WakeWordModelMock[] = [
  { id: 'ww-mini', name: 'Hey Mini', slug: 'hey_mini', sha256: '9f2a1c…d04b', sizeLabel: '2.3 MB', threshold: 0.52 },
  { id: 'ww-erneste', name: 'Hey Erneste', slug: 'hey_erneste', sha256: '3c7e8a…11f2', sizeLabel: '2.1 MB', threshold: 0.55 },
  { id: 'ww-jarvis', name: 'Jarvis', slug: 'jarvis', sha256: '71b0dd…8a90', sizeLabel: '2.4 MB', threshold: 0.5 },
];

export const STT_PROVIDERS_MOCK = [
  { id: '', label: 'Active default (AIR Voice · parakeet-ultra)', kind: 'default', isLocal: true },
  { id: 'stt-air-parakeet', label: 'AIR Voice · parakeet-ultra', kind: 'OpenAI-compatible', isLocal: true },
  { id: 'stt-wyoming', label: 'Local Wyoming Whisper', kind: 'Wyoming', isLocal: true },
  { id: 'stt-browser', label: 'Browser Web Speech', kind: 'Browser', isLocal: true },
];

export const TTS_PROVIDERS_MOCK = [
  { id: '', label: 'Active default (AIR Voice · phonon-40m)', kind: 'default', streaming: true, voices: ['Easton', 'Clara', 'Theo', 'Maya'] },
  { id: 'tts-air-phonon', label: 'AIR Voice · phonon-40m-multilingual', kind: 'OpenAI-compatible', streaming: true, voices: ['Easton', 'Clara', 'Theo', 'Maya'] },
  { id: 'tts-gemini', label: 'Gemini TTS', kind: 'Gemini', streaming: false, voices: ['Puck', 'Charon', 'Kore', 'Zephyr'] },
  { id: 'tts-browser', label: 'Browser Speech Synthesis', kind: 'Browser', streaming: false, voices: ['System Default'] },
];

export const AGENTS_MOCK = [
  { id: 'agent-calendar', name: 'Calendar', defaultModel: 'qwen3-8b', policies: ['Default', 'Read-only', 'Full Access'] },
  { id: 'agent-home', name: 'Smart Home', defaultModel: 'qwen3-8b', policies: ['Default', 'Lights & Sensors Only', 'Read-only'] },
  { id: 'agent-research', name: 'Research', defaultModel: 'gemini-4-neon', policies: ['Default', 'Web Read-only'] },
  { id: 'agent-devops', name: 'DevOps', defaultModel: 'claude-sonnet-4-5', policies: ['Default', 'Read-only', 'Safe Diagnostics'] },
];

export const ROUTERS_MOCK = [
  {
    id: 'router-omni',
    name: 'Omni Router',
    candidateAgentIds: ['agent-calendar', 'agent-home', 'agent-research'],
    presets: [
      { id: 'preset-local', name: 'Local Fast (local_only)', policy: 'local_only' },
      { id: 'preset-cloud', name: 'Cloud Frontier (any)', policy: 'any' },
    ],
  },
  {
    id: 'router-home',
    name: 'Home & Ops Router',
    candidateAgentIds: ['agent-home', 'agent-devops'],
    presets: [
      { id: 'preset-home-local', name: 'Homelab Local (local_only)', policy: 'local_only' },
    ],
  },
];

export const COMMAND_SETS_MOCK = [
  { id: 'weather', label: 'Weather', file: 'weather.yaml', ruleCount: 2 },
  { id: 'smart-home', label: 'Smart Home', file: 'smart-home.yaml', ruleCount: 2 },
  { id: 'timers', label: 'Timers', file: 'timers.yaml', ruleCount: 1 },
];

export const STATIC_COMMAND_RULES_MOCK: StaticCommandRuleMock[] = [
  {
    id: 'weather-current',
    setId: 'weather',
    description: 'Check current or tomorrow weather for a city',
    pattern: "^what(?:'s| is) the weather(?: like)? in (?<city>.+?)(?: (?<day>today|tomorrow|this weekend))?$",
    displayPattern: "What's the weather in {city} [{day}]?",
    slots: ['city', 'day'],
    tool: 'weather.get_forecast',
    argsTemplate: { location: '{{city}}', when: '{{day || "today"}}' },
    responseTemplate: "In {{city}} {{day || 'today'}}, it's 14°C and partly cloudy.",
    access: 'read',
  },
  {
    id: 'weather-short',
    setId: 'weather',
    description: 'Short weather lookup',
    pattern: '^weather (?:in|for) (?<city>.+?)(?: (?<day>today|tomorrow))?$',
    displayPattern: 'Weather in {city} [{day}]',
    slots: ['city', 'day'],
    tool: 'weather.get_forecast',
    argsTemplate: { location: '{{city}}', when: '{{day || "today"}}' },
    responseTemplate: "{{city}} ({{day || 'today'}}): 14°C, light breeze.",
    access: 'read',
  },
  {
    id: 'lights-set',
    setId: 'smart-home',
    description: 'Turn lights on or off in a room',
    pattern: '^turn (?<state>on|off) the (?<room>.+?) lights?$',
    displayPattern: 'Turn {state} the {room} lights',
    slots: ['state', 'room'],
    tool: 'smart_home.set_light',
    argsTemplate: { room: '{{room}}', power: '{{state}}' },
    responseTemplate: 'Turned {{state}} the {{room}} lights.',
    access: 'write',
  },
  {
    id: 'temp-read',
    setId: 'smart-home',
    description: 'Read room temperature',
    pattern: "^what(?:'s| is) the temperature in the (?<room>.+)$",
    displayPattern: "What's the temperature in the {room}?",
    slots: ['room'],
    tool: 'smart_home.get_sensor',
    argsTemplate: { room: '{{room}}', metric: 'temperature' },
    responseTemplate: "The {{room}} is 21.4°C.",
    access: 'read',
  },
  {
    id: 'timer-set',
    setId: 'timers',
    description: 'Start a quick countdown timer',
    pattern: '^set a timer for (?<duration>\\d+ (?:seconds?|minutes?|hours?))$',
    displayPattern: 'Set a timer for {duration}',
    slots: ['duration'],
    tool: 'timers.create',
    argsTemplate: { duration: '{{duration}}' },
    responseTemplate: 'Timer set for {{duration}}.',
    access: 'write',
  },
];

export const SATELLITES_MOCK = [
  { id: 'sat-kitchen', name: 'Kitchen Mini', online: true, lastSeen: 'just now', pipelines: 'All enabled', detail: 'macOS · Voice + Cast' },
  { id: 'sat-office', name: 'Office Mini', online: true, lastSeen: '12s ago', pipelines: 'Coding Desk, Home Assistant', detail: 'macOS · Voice + Cast' },
  { id: 'sat-bedroom', name: 'Bedroom Satellite', online: false, lastSeen: '2h ago', pipelines: 'Night Whisper', detail: 'Linux · Voice only' },
];

export const INITIAL_PIPELINES_MOCK: PipelineMock[] = [
  {
    id: 'pipe-home',
    name: 'Home Assistant',
    enabled: true,
    isDefault: true,
    wakeWordIds: ['ww-mini'],
    wakeThresholdOverride: 0.52,
    sttProviderId: 'stt-air-parakeet',
    vadSilenceMs: 1200,
    maxCaptureMs: 15000,
    staticCommandSetIds: ['weather', 'smart-home', 'timers'],
    useDecisionClassifier: true,
    targetKind: 'router',
    agentProfileId: 'agent-home',
    agentOverride: { toolPolicyId: 'Default', permissionScope: '', model: '', contextTier: '', instructionsAppend: '' },
    routerId: 'router-omni',
    presetId: 'preset-local',
    agentOverrides: {
      'agent-calendar': {
        toolPolicyId: 'Read-only',
        permissionScope: 'read_only_ask',
        model: '',
        contextTier: 'compact',
        instructionsAppend: 'Reply in 1–2 short spoken sentences.',
      },
      'agent-home': {
        toolPolicyId: 'Default',
        permissionScope: 'read_only_ask',
        model: 'qwen3-8b',
        contextTier: 'compact',
        instructionsAppend: '',
      },
    },
    permissionScope: 'read_only_ask',
    sensitiveTools: 'email.read_*, calendar.delete_*',
    ttsProviderId: 'tts-air-phonon',
    ttsVoice: 'Easton',
    sessionIdleTimeoutMin: 10,
    approvalTimeoutSec: 90,
  },
  {
    id: 'pipe-coding',
    name: 'Coding Desk',
    enabled: true,
    isDefault: false,
    wakeWordIds: ['ww-erneste'],
    wakeThresholdOverride: 0.55,
    sttProviderId: 'stt-air-parakeet',
    vadSilenceMs: 1500,
    maxCaptureMs: 25000,
    staticCommandSetIds: [],
    useDecisionClassifier: false,
    targetKind: 'agent',
    agentProfileId: 'agent-devops',
    agentOverride: {
      toolPolicyId: 'Safe Diagnostics',
      permissionScope: 'read_only_ask',
      model: 'claude-sonnet-4-5',
      contextTier: 'standard',
      instructionsAppend: 'Summarize logs concisely without reading raw hashes.',
    },
    routerId: 'router-home',
    presetId: 'preset-home-local',
    agentOverrides: {},
    permissionScope: 'read_only_ask',
    sensitiveTools: 'docker.rm, shell.*',
    ttsProviderId: 'tts-gemini',
    ttsVoice: 'Puck',
    sessionIdleTimeoutMin: 15,
    approvalTimeoutSec: 90,
  },
  {
    id: 'pipe-night',
    name: 'Night Whisper',
    enabled: false,
    isDefault: false,
    wakeWordIds: ['ww-jarvis'],
    wakeThresholdOverride: 0.5,
    sttProviderId: 'stt-wyoming',
    vadSilenceMs: 1000,
    maxCaptureMs: 10000,
    staticCommandSetIds: ['smart-home', 'timers'],
    useDecisionClassifier: false,
    targetKind: 'agent',
    agentProfileId: 'agent-home',
    agentOverride: {
      toolPolicyId: 'Lights & Sensors Only',
      permissionScope: 'read_only_deny',
      model: '',
      contextTier: 'compact',
      instructionsAppend: 'Respond in a single very brief confirmation.',
    },
    routerId: 'router-home',
    presetId: 'preset-home-local',
    agentOverrides: {},
    permissionScope: 'read_only_deny',
    sensitiveTools: '',
    ttsProviderId: 'tts-air-phonon',
    ttsVoice: 'Clara',
    sessionIdleTimeoutMin: 5,
    approvalTimeoutSec: 60,
  },
];

export interface StaticMatchResult {
  rule: StaticCommandRuleMock;
  slots: Record<string, string>;
  renderedArgs: Record<string, string>;
  renderedReply: string;
}

export function matchStaticCommand(transcript: string, enabledSetIds: string[]): StaticMatchResult | null {
  const normalized = transcript
    .trim()
    .toLowerCase()
    .replace(/[?!.,;:]+$/g, '')
    .replace(/\s+/g, ' ');
  if (!normalized) return null;

  for (const rule of STATIC_COMMAND_RULES_MOCK) {
    if (!enabledSetIds.includes(rule.setId)) continue;
    const match = new RegExp(rule.pattern, 'i').exec(normalized);
    if (!match) continue;
    const slots: Record<string, string> = {};
    for (const key of rule.slots) {
      if (match.groups?.[key]) slots[key] = match.groups[key].trim();
    }
    const interpolate = (tpl: string) =>
      tpl.replace(/\{\{\s*(\w+)(?:\s*\|\|\s*['"]?([^'"}\s]+)['"]?)?\s*\}\}/g, (_m, name: string, fallback?: string) => {
        return slots[name] || fallback || '';
      });
    const renderedArgs: Record<string, string> = {};
    for (const [k, v] of Object.entries(rule.argsTemplate)) {
      renderedArgs[k] = interpolate(v);
    }
    return {
      rule,
      slots,
      renderedArgs,
      renderedReply: interpolate(rule.responseTemplate),
    };
  }
  return null;
}

export function scopeLabel(scope: VoicePermissionScope): string {
  if (scope === 'read_only_ask') return 'Read-only + Ask';
  if (scope === 'read_only_deny') return 'Strict read-only';
  return 'Inherit policy';
}
