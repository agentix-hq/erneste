import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import {
  applyVoicePermissionScope,
  resolveToolPolicy,
  type ToolAccessKind,
  type ToolPolicyInput,
  type VoicePermissionScope,
} from '../../../packages/mcp-gateway/src/index';
import type { ErnesteDb } from './db';
import {
  agentProfiles,
  routerPresets,
  routers,
  toolPolicies,
  toolPolicyRules,
  voicePipelines,
  voiceSatellites,
  wakeWordModels,
} from './db/schema';

export type { VoicePermissionScope };

export interface VoiceAgentOverride {
  toolPolicyId?: string | null;
  permissionScope?: VoicePermissionScope | null;
  harness?: string | null;
  model?: string | null;
  contextTier?: 'compact' | 'standard' | 'full' | null;
  instructionsAppend?: string | null;
}

export type VoicePipelineTarget =
  | {
      kind: 'agent';
      agentProfileId: string;
      override?: VoiceAgentOverride;
    }
  | {
      kind: 'router';
      routerId: string;
      presetId?: string | null;
      agentOverrides?: Record<string, VoiceAgentOverride>;
    };

export interface StaticCommandRule {
  id: string;
  setId: string;
  description: string;
  pattern: string;
  displayPattern: string;
  examples?: string[];
  slots: string[];
  tool: string;
  argsTemplate: Record<string, string>;
  responseTemplate: string;
  access: 'read' | 'write';
}

export interface StaticCommandSetProperty {
  name: string;
  label: string;
  placeholder?: string;
}

export interface StaticCommandSet {
  id: string;
  label: string;
  file: string;
  source: 'builtin' | 'file';
  defaultProperties?: StaticCommandSetProperty[];
  rules: StaticCommandRule[];
}

export interface StaticCommandMatchResult {
  rule: StaticCommandRule;
  slots: Record<string, string>;
  renderedArgs: Record<string, string>;
  renderedReply: string;
}

export interface VoiceAuthContext {
  userId: string;
  viaBearer: boolean;
  canConfigure: boolean;
}

export type VoiceAuthenticateFn = (c: {
  req: { raw: Request; method: string; header: (name: string) => string | undefined };
  header: (name: string, value: string) => void;
  json: (data: unknown, status?: 401 | 403) => Response;
}) => Promise<VoiceAuthContext | { error: Response }>;

const MAX_ONNX_BYTES = 32 * 1024 * 1024; // 32 MiB
const PAIRING_TTL_MS = 10 * 60 * 1000; // 10 min

export const DEFAULT_BASE_MODELS = {
  melspectrogram: {
    file: 'melspectrogram.onnx',
    sizeBytes: 1_087_958,
    url: 'https://github.com/dscripka/openWakeWord/releases/download/v0.5.1/melspectrogram.onnx',
  },
  embedding_model: {
    file: 'embedding_model.onnx',
    sizeBytes: 1_326_578,
    url: 'https://github.com/dscripka/openWakeWord/releases/download/v0.5.1/embedding_model.onnx',
  },
} as const;

export const DEFAULT_WAKE_WORD_CATALOG = [
  {
    id: 'ww-default-ok-nabu',
    name: 'Okay Nabu',
    slug: 'ok_nabu',
    sizeBytes: 205_647,
    defaultThreshold: '0.50',
    url: 'https://raw.githubusercontent.com/fwartner/home-assistant-wakewords-collection/main/en/ok_nabu/ok_nabu.onnx',
  },
  {
    id: 'ww-default-alexa',
    name: 'Alexa',
    slug: 'alexa',
    sizeBytes: 854_246,
    defaultThreshold: '0.50',
    url: 'https://github.com/dscripka/openWakeWord/releases/download/v0.5.1/alexa_v0.1.onnx',
  },
  {
    id: 'ww-default-hey-jarvis',
    name: 'Hey Jarvis',
    slug: 'hey_jarvis',
    sizeBytes: 1_271_370,
    defaultThreshold: '0.50',
    url: 'https://github.com/dscripka/openWakeWord/releases/download/v0.5.1/hey_jarvis_v0.1.onnx',
  },
  {
    id: 'ww-default-hey-mycroft',
    name: 'Hey Mycroft',
    slug: 'hey_mycroft',
    sizeBytes: 857_691,
    defaultThreshold: '0.50',
    url: 'https://github.com/dscripka/openWakeWord/releases/download/v0.5.1/hey_mycroft_v0.1.onnx',
  },
  {
    id: 'ww-default-hey-rhasspy',
    name: 'Hey Rhasspy',
    slug: 'hey_rhasspy',
    sizeBytes: 204_081,
    defaultThreshold: '0.50',
    url: 'https://github.com/dscripka/openWakeWord/releases/download/v0.5.1/hey_rhasspy_v0.1.onnx',
  },
  {
    id: 'ww-default-timer',
    name: 'Timer',
    slug: 'timer',
    sizeBytes: 1_742_475,
    defaultThreshold: '0.50',
    url: 'https://github.com/dscripka/openWakeWord/releases/download/v0.5.1/timer_v0.1.onnx',
  },
  {
    id: 'ww-default-weather',
    name: 'Weather',
    slug: 'weather',
    sizeBytes: 1_149_158,
    defaultThreshold: '0.50',
    url: 'https://github.com/dscripka/openWakeWord/releases/download/v0.5.1/weather_v0.1.onnx',
  },
] as const;

const DEFAULT_WAKE_WORD_BY_SLUG = new Map<string, (typeof DEFAULT_WAKE_WORD_CATALOG)[number]>(
  DEFAULT_WAKE_WORD_CATALOG.map((entry) => [entry.slug, entry]),
);

function seedDefaultWakeWords(db: ErnesteDb) {
  const dir = getWakeWordDir();
  const now = new Date().toISOString();
  for (const entry of DEFAULT_WAKE_WORD_CATALOG) {
    db.insert(wakeWordModels)
      .values({
        id: entry.id,
        name: entry.name,
        slug: entry.slug,
        filePath: join(dir, `${entry.slug}.onnx`),
        sha256: '',
        sizeBytes: entry.sizeBytes,
        defaultThreshold: entry.defaultThreshold,
        engine: 'openwakeword_onnx',
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing()
      .run();
  }
}

async function fetchCatalogOnnx(url: string, destPath: string): Promise<{ bytes: Uint8Array; sha256: string }> {
  const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) {
    throw new Error(`Failed to fetch default model (${res.status} ${res.statusText})`);
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_ONNX_BYTES) {
    throw new Error(`Downloaded model size out of bounds: ${bytes.byteLength} bytes`);
  }
  mkdirSync(getWakeWordDir(), { recursive: true });
  writeFileSync(destPath, bytes);
  return { bytes, sha256: sha256Hex(bytes) };
}

const voicePermissionScopeSchema = z.enum(['read_only_ask', 'read_only_deny', 'inherit']);
const contextTierSchema = z.enum(['compact', 'standard', 'full']);

const voiceAgentOverrideSchema = z.object({
  toolPolicyId: z.string().trim().min(1).max(256).nullable().optional(),
  permissionScope: voicePermissionScopeSchema.nullable().optional(),
  harness: z.string().trim().min(1).max(128).nullable().optional(),
  model: z.string().trim().min(1).max(256).nullable().optional(),
  contextTier: contextTierSchema.nullable().optional(),
  instructionsAppend: z.string().max(4000).nullable().optional(),
});

const voicePipelineTargetSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('agent'),
    agentProfileId: z.string().trim().min(1).max(256),
    override: voiceAgentOverrideSchema.optional(),
  }),
  z.object({
    kind: z.literal('router'),
    routerId: z.string().trim().min(1).max(256),
    presetId: z.string().trim().min(1).max(256).nullable().optional(),
    agentOverrides: z.record(z.string(), voiceAgentOverrideSchema).optional(),
  }),
]);

const pipelineCreateSchema = z.object({
  name: z.string().trim().min(1).max(128),
  enabled: z.boolean().optional().default(true),
  isDefault: z.boolean().optional().default(false),
  wakeWordIds: z.array(z.string().trim().min(1).max(256)).max(32).optional().default([]),
  wakeThresholdOverride: z.number().min(0.05).max(0.99).nullable().optional(),
  sttProviderId: z.string().trim().min(1).max(256).nullable().optional(),
  ttsProviderId: z.string().trim().min(1).max(256).nullable().optional(),
  ttsVoice: z.string().trim().max(256).nullable().optional(),
  staticCommandSetIds: z.array(z.string().trim().min(1).max(128)).max(64).optional().default([]),
  staticCommandSetProps: z
    .record(z.string(), z.record(z.string(), z.string()))
    .optional(),
  useDecisionClassifier: z.boolean().optional().default(false),
  target: voicePipelineTargetSchema,
  permissionScope: voicePermissionScopeSchema.optional().default('read_only_ask'),
  sensitiveTools: z.array(z.string().trim().min(1).max(256)).max(128).optional().default([]),
  instructionsAppend: z.string().max(4000).nullable().optional(),
  sessionIdleTimeoutMs: z.number().int().min(10_000).max(86_400_000).optional().default(600_000),
  approvalTimeoutMs: z.number().int().min(5_000).max(600_000).optional().default(90_000),
  vadSilenceMs: z.number().int().min(200).max(10_000).optional().default(1_200),
  maxCaptureMs: z.number().int().min(1_000).max(120_000).optional().default(15_000),
});

const pipelinePatchSchema = pipelineCreateSchema.partial();

const yamlRuleSchema = z.object({
  id: z.string().trim().min(1).max(128),
  description: z.string().trim().max(256).optional().default(''),
  pattern: z.string().trim().min(1).max(512),
  displayPattern: z.string().trim().max(256).optional(),
  slots: z.array(z.string().trim().min(1).max(64)).optional(),
  tool: z.string().trim().min(1).max(256),
  argsTemplate: z.record(z.string(), z.string()).optional().default({}),
  responseTemplate: z.string().trim().max(512).optional().default('Done.'),
  access: z.enum(['read', 'write']).optional().default('read'),
});

const yamlCommandSetSchema = z.object({
  id: z.string().trim().min(1).max(128),
  label: z.string().trim().min(1).max(128),
  rules: z.array(yamlRuleSchema).max(200),
});

const BUILTIN_COMMAND_SETS: StaticCommandSet[] = [
  {
    id: 'weather',
    label: 'Weather',
    file: 'weather.yaml',
    source: 'builtin',
    defaultProperties: [
      { name: 'city', label: 'Default city', placeholder: 'e.g. Berlin' },
    ],
    rules: [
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
    ],
  },
  {
    id: 'smart-home',
    label: 'Home Assistant',
    file: 'home-assistant.yaml',
    source: 'builtin',
    defaultProperties: [
      { name: 'room', label: 'Default room', placeholder: 'e.g. living room' },
    ],
    rules: [
      {
        id: 'lights-set',
        setId: 'smart-home',
        description: 'Turn lights on or off in a room (uses default room if omitted)',
        pattern: '^(?:(?:turn|switch) (?<state>on|off) (?:the )?(?:(?<room>.+?) )?lights?|(?:turn|switch) (?:the )?(?:(?<room>.+?) )?lights? (?<state>on|off)|(?:schalte|mache|mach) (?:das |die )?(?:(?<room>.+?) )?licht(?:er)? (?<state>an|ein|aus)|(?:(?<room>.+?) )?licht(?:er)? (?<state>an|ein|aus))$',
        displayPattern: 'Turn {state} the [{room}] lights',
        examples: [
          'Turn {state} the lights',
          'Turn the lights {state}',
          'Turn {state} the {room} lights',
          'Schalte das Licht {state}',
          'Schalte das {room} Licht {state}',
        ],
        slots: ['state', 'room'],
        tool: 'smart-home.set_device_state',
        argsTemplate: { id: 'light.{{room}}', state: '{{state}}' },
        responseTemplate: 'Turned {{state}} the {{room}} lights.',
        access: 'write',
      },
      {
        id: 'lights-brightness',
        setId: 'smart-home',
        description: 'Set light brightness percentage',
        pattern: '^(?:(?:set|dim|brighten) (?:the )?(?<room>.+?)(?: lights?)?(?: brightness)? to (?<level>\\d+) ?(?:%|percent)|(?:dimme|stelle|stell) (?:das |die )?(?<room>.+?)(?: licht(?:er)?)? auf (?<level>\\d+) ?(?:%|prozent))$',
        displayPattern: 'Set {room} to {level}%',
        examples: [
          'Set {room} to {level}%',
          'Dim the {room} lights to {level}%',
          'Dimme {room} auf {level}%',
          'Stelle {room} Licht auf {level} Prozent',
        ],
        slots: ['room', 'level'],
        tool: 'smart-home.set_device_state',
        argsTemplate: { id: 'light.{{room}}', state: 'on', brightness_pct: '{{level}}' },
        responseTemplate: 'Set {{room}} lights to {{level}}%.',
        access: 'write',
      },
      {
        id: 'climate-set',
        setId: 'smart-home',
        description: 'Set room thermostat temperature',
        pattern: '^(?:set (?:the )?(?<room>.+?) (?:thermostat|heating|temperature|climate) to (?<temp>\\d+(?:\\.\\d+)?) ?(?:degrees?|°c|c)?|(?:stelle|stell) (?:die |das )?(?<room>.+?) (?:heizung|temperatur|thermostat) auf (?<temp>\\d+(?:[.,]\\d+)?) ?(?:grad|°c|c)?)$',
        displayPattern: 'Set {room} thermostat to {temp}°C',
        examples: [
          'Set the {room} thermostat to {temp} degrees',
          'Set {room} heating to {temp}',
          'Stelle die {room} Heizung auf {temp} Grad',
          'Stelle {room} Temperatur auf {temp}°C',
        ],
        slots: ['room', 'temp'],
        tool: 'smart-home.set_device_state',
        argsTemplate: { id: 'climate.{{room}}', temperature: '{{temp}}' },
        responseTemplate: 'Set {{room}} thermostat to {{temp}}°C.',
        access: 'write',
      },
      {
        id: 'temp-read',
        setId: 'smart-home',
        description: 'Read room temperature',
        pattern: "^(?:what(?:'s| is) the temperature in (?:the )?(?<room>.+)|wie warm ist es (?:im |in der |in )(?<room>.+)|welche temperatur hat (?:das |die |der )?(?<room>.+))$",
        displayPattern: "What's the temperature in the {room}?",
        examples: [
          "What's the temperature in the {room}?",
          'Wie warm ist es im {room}?',
          'Welche Temperatur hat {room}?',
        ],
        slots: ['room'],
        tool: 'smart-home.list_devices',
        argsTemplate: { room: '{{room}}', metric: 'temperature' },
        responseTemplate: 'Checking the temperature in {{room}}.',
        access: 'read',
      },
      {
        id: 'cover-set',
        setId: 'smart-home',
        description: 'Open or close blinds, shades, or curtains',
        pattern: '^(?:(?<action>open|close) (?:the )?(?<room>.+?) (?:blinds|shades|curtains|shutters)|(?<action>öffne|schließe|schliesse) (?:die )?(?<room>.+?) (?:rollläden|rolllaeden|jalousien|vorhänge|vorhaenge))$',
        displayPattern: '{action} the {room} blinds',
        examples: [
          '{action} the {room} blinds',
          '{action} the {room} shades',
          'Öffne die {room} Rollläden',
          'Schließe die {room} Jalousien',
        ],
        slots: ['action', 'room'],
        tool: 'smart-home.set_device_state',
        argsTemplate: { id: 'cover.{{room}}', state: '{{action}}' },
        responseTemplate: '{{action}}ing the {{room}} blinds.',
        access: 'write',
      },
      {
        id: 'scene-activate',
        setId: 'smart-home',
        description: 'Activate a Home Assistant scene',
        pattern: '^(?:(?:activate|run|turn on|set) (?:the )?(?<scene>.+?) scene|(?:aktiviere|starte) (?:die )?(?:szene (?<scene>.+)|(?<scene>.+?) szene))$',
        displayPattern: 'Activate {scene} scene',
        examples: [
          'Activate {scene} scene',
          'Run {scene} scene',
          'Aktiviere die Szene {scene}',
          'Starte {scene} Szene',
        ],
        slots: ['scene'],
        tool: 'smart-home.set_device_state',
        argsTemplate: { id: 'scene.{{scene}}', state: 'on' },
        responseTemplate: 'Activated the {{scene}} scene.',
        access: 'write',
      },
      {
        id: 'media-control',
        setId: 'smart-home',
        description: 'Play, pause, stop, or skip media playback',
        pattern: '^(?:(?<action>play|pause|stop|resume|skip|next) (?:the )?(?<device>.+?)(?: media| music| tv| speaker)?|(?<action>spiele|pausiere|stoppe|weiter) (?:musik auf |die |den |das )?(?<device>.+?))$',
        displayPattern: '{action} {device}',
        examples: [
          '{action} the {device} TV',
          '{action} {device} speaker',
          'Pausiere {device}',
          'Spiele Musik auf {device}',
        ],
        slots: ['action', 'device'],
        tool: 'smart-home.set_device_state',
        argsTemplate: { id: 'media_player.{{device}}', state: '{{action}}' },
        responseTemplate: 'Sent {{action}} to {{device}}.',
        access: 'write',
      },
      {
        id: 'switch-set',
        setId: 'smart-home',
        description: 'Toggle a smart plug, switch, or fan',
        pattern: '^(?:(?:turn|switch) (?<state>on|off) (?:the )?(?<device>.+?)|(?:turn|switch) (?:the )?(?<device>.+?) (?<state>on|off)|(?:schalte|mache|mach) (?:den |die |das )?(?<device>.+?) (?<state>an|ein|aus))$',
        displayPattern: 'Turn {device} {state}',
        examples: [
          'Turn {device} {state}',
          'Turn {state} the {device}',
          'Switch {device} {state}',
          'Schalte {device} {state}',
          'Mach {device} {state}',
        ],
        slots: ['state', 'device'],
        tool: 'smart-home.set_device_state',
        argsTemplate: { id: 'switch.{{device}}', state: '{{state}}' },
        responseTemplate: 'Turned {{state}} the {{device}}.',
        access: 'write',
      },
    ],
  },
  {
    id: 'timers',
    label: 'Timers',
    file: 'timers.yaml',
    source: 'builtin',
    rules: [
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
    ],
  },
];

function getVoiceDataDir(): string {
  const base = process.env.ERNESTE_DATA_DIR || resolve(process.cwd(), 'data');
  return join(base, 'voice');
}

function getWakeWordDir(): string {
  return join(getVoiceDataDir(), 'wake-words');
}

function getCommandsDir(): string {
  return join(getVoiceDataDir(), 'voice-commands');
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64) || `wake_${randomUUID().slice(0, 6)}`;
}

function sha256Hex(buf: Uint8Array): string {
  return createHash('sha256').update(buf).digest('hex');
}

function extractNamedGroups(pattern: string): string[] {
  const names: string[] = [];
  const re = /\(\?<([a-zA-Z_][a-zA-Z0-9_]*)>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(pattern)) !== null) {
    if (!names.includes(m[1])) names.push(m[1]);
  }
  return names;
}

/**
 * Compile either a regex containing named capture groups (`(?<city>...)`) or
 * human-friendly template syntax (`What's the weather in $CITY [{day}]?`)
 * into a safe case-insensitive regex and list of slot names.
 */
export function compileCommandPattern(rawPattern: string): { regex: RegExp; slots: string[]; regexSource: string } {
  const hasNamedGroup = /\(\?<[a-zA-Z_][a-zA-Z0-9_]*>/.test(rawPattern);
  if (hasNamedGroup) {
    return {
      regex: new RegExp(rawPattern, 'i'),
      slots: extractNamedGroups(rawPattern),
      regexSource: rawPattern,
    };
  }

  const slots: string[] = [];
  const clean = rawPattern.trim().replace(/[?!.,;:]+$/g, '');
  let source = '^';
  const tokenRe = /(\[\s*(?:\$[A-Za-z_]\w*|\{[A-Za-z_]\w*\})\s*\])|(\$[A-Za-z_]\w*)|(\{[A-Za-z_]\w*\})/g;
  let lastIndex = 0;
  let m: RegExpExecArray | null;

  const escapeLit = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  while ((m = tokenRe.exec(clean)) !== null) {
    if (m.index > lastIndex) {
      source += escapeLit(clean.slice(lastIndex, m.index));
    }
    const raw = m[0];
    if (m[1]) {
      // Optional slot like [{day}] or [$DAY]
      const name = raw.replace(/[\[\]\s${}]/g, '').toLowerCase();
      if (!slots.includes(name)) slots.push(name);
      source = source.replace(/\\?\s+$/, '');
      source += `(?:\\s+(?<${name}>.+?))?`;
    } else {
      const name = raw.replace(/[${}]/g, '').toLowerCase();
      if (!slots.includes(name)) slots.push(name);
      source += `(?<${name}>.+?)`;
    }
    lastIndex = tokenRe.lastIndex;
  }
  if (lastIndex < clean.length) {
    source += escapeLit(clean.slice(lastIndex));
  }
  source += '$';
  return {
    regex: new RegExp(source, 'i'),
    slots,
    regexSource: source,
  };
}

export function loadStaticCommandSets(commandsDir = getCommandsDir()): {
  sets: StaticCommandSet[];
  diagnostics: Array<{ file: string; error: string }>;
} {
  const sets: StaticCommandSet[] = [...BUILTIN_COMMAND_SETS];
  const diagnostics: Array<{ file: string; error: string }> = [];

  if (!existsSync(commandsDir)) {
    return { sets, diagnostics };
  }

  const files = readdirSync(commandsDir)
    .filter((f) => f.endsWith('.yaml') || f.endsWith('.yml'))
    .sort();

  for (const file of files) {
    const fullPath = join(commandsDir, file);
    try {
      const text = readFileSync(fullPath, 'utf8');
      const raw = Bun.YAML.parse(text);
      const parsed = yamlCommandSetSchema.parse(raw);
      const compiledRules: StaticCommandRule[] = parsed.rules.map((r) => {
        const compiled = compileCommandPattern(r.pattern);
        return {
          id: r.id,
          setId: parsed.id,
          description: r.description,
          pattern: compiled.regexSource,
          displayPattern: r.displayPattern ?? r.pattern,
          slots: r.slots && r.slots.length > 0 ? r.slots : compiled.slots,
          tool: r.tool,
          argsTemplate: r.argsTemplate,
          responseTemplate: r.responseTemplate,
          access: r.access,
        };
      });

      const existingIdx = sets.findIndex((s) => s.id === parsed.id);
      const entry: StaticCommandSet = {
        id: parsed.id,
        label: parsed.label,
        file: basename(file),
        source: 'file',
        rules: compiledRules,
      };
      if (existingIdx >= 0) {
        sets[existingIdx] = entry;
      } else {
        sets.push(entry);
      }
    } catch (err) {
      diagnostics.push({
        file,
        error: err instanceof Error ? err.message : 'Failed to parse YAML command set',
      });
    }
  }

  return { sets, diagnostics };
}

export function matchStaticCommand(
  transcript: string,
  sets: StaticCommandSet[],
  enabledSetIds?: string[],
  setProps?: Record<string, Record<string, string>>,
): StaticCommandMatchResult | null {
  const normalized = transcript
    .trim()
    .toLowerCase()
    .replace(/[?!.,;:]+$/g, '')
    .replace(/\s+/g, ' ');
  if (!normalized) return null;

  const allowed = enabledSetIds ? new Set(enabledSetIds) : null;

  for (const set of sets) {
    if (allowed && !allowed.has(set.id)) continue;
    const defaultsForSet = setProps?.[set.id] ?? {};
    for (const rule of set.rules) {
      let match: RegExpExecArray | null = null;
      try {
        match = new RegExp(rule.pattern, 'i').exec(normalized);
      } catch {
        continue;
      }
      if (!match) continue;
      const slots: Record<string, string> = {};
      for (const key of rule.slots) {
        const captured = match.groups?.[key]?.trim();
        if (captured) {
          slots[key] = captured;
        } else if (defaultsForSet[key]?.trim()) {
          slots[key] = defaultsForSet[key].trim();
        }
      }
      const interpolate = (tpl: string) =>
        tpl.replace(
          /\{\{\s*(\w+)(?:\s*\|\|\s*['"]?([^'"}\s]+)['"]?)?\s*\}\}/g,
          (_m, name: string, fallback?: string) => slots[name] || fallback || '',
        );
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
  }
  return null;
}

function serializeJsonArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function serializePipeline(row: typeof voicePipelines.$inferSelect) {
  let target: VoicePipelineTarget;
  let staticCommandSetProps: Record<string, Record<string, string>> = {};
  try {
    const rawTarget = JSON.parse(row.targetJson) as VoicePipelineTarget & {
      _staticCommandSetProps?: Record<string, Record<string, string>>;
    };
    if (rawTarget._staticCommandSetProps && typeof rawTarget._staticCommandSetProps === 'object') {
      staticCommandSetProps = rawTarget._staticCommandSetProps;
    }
    const { _staticCommandSetProps: _ignored, ...cleanTarget } = rawTarget;
    target = cleanTarget as VoicePipelineTarget;
  } catch {
    target = { kind: 'agent', agentProfileId: '' };
  }
  return {
    id: row.id,
    name: row.name,
    enabled: row.enabled,
    isDefault: row.isDefault,
    wakeWordIds: serializeJsonArray(row.wakeWordIdsJson),
    wakeThresholdOverride: row.wakeThresholdOverride ? Number(row.wakeThresholdOverride) : null,
    sttProviderId: row.sttProviderId ?? null,
    ttsProviderId: row.ttsProviderId ?? null,
    ttsVoice: row.ttsVoice ?? null,
    staticCommandSetIds: serializeJsonArray(row.staticCommandSetIdsJson),
    staticCommandSetProps,
    useDecisionClassifier: row.useDecisionClassifier,
    targetKind: row.targetKind as 'agent' | 'router',
    target,
    permissionScope: (row.permissionScope as VoicePermissionScope) || 'read_only_ask',
    sensitiveTools: serializeJsonArray(row.sensitiveToolsJson),
    instructionsAppend: row.instructionsAppend ?? null,
    sessionIdleTimeoutMs: row.sessionIdleTimeoutMs,
    approvalTimeoutMs: row.approvalTimeoutMs,
    vadSilenceMs: row.vadSilenceMs,
    maxCaptureMs: row.maxCaptureMs,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function serializeWakeWord(row: typeof wakeWordModels.$inferSelect) {
  const downloaded = existsSync(row.filePath);
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    sha256: row.sha256,
    sizeBytes: row.sizeBytes,
    defaultThreshold: Number(row.defaultThreshold || '0.5'),
    engine: row.engine,
    isDefault: DEFAULT_WAKE_WORD_BY_SLUG.has(row.slug),
    downloaded,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function serializeSatellite(
  row: typeof voiceSatellites.$inferSelect,
  isOnlineOverride?: (satelliteId: string) => boolean,
) {
  let enabledPipelineIds: string[] | null = null;
  if (row.enabledPipelineIdsJson) {
    try {
      const parsed = JSON.parse(row.enabledPipelineIdsJson);
      if (Array.isArray(parsed)) {
        enabledPipelineIds = parsed.filter((x): x is string => typeof x === 'string');
      }
    } catch {
      enabledPipelineIds = null;
    }
  }
  let capabilities: Record<string, unknown> = {};
  try {
    capabilities = JSON.parse(row.capabilitiesJson || '{}');
  } catch {
    capabilities = {};
  }
  const lastSeenMs = row.lastSeenAt ? Date.parse(row.lastSeenAt) : 0;
  const online =
    Boolean(isOnlineOverride?.(row.id)) ||
    (row.status === 'paired' && lastSeenMs > 0 && Date.now() - lastSeenMs < 120_000);
  return {
    id: row.id,
    name: row.name,
    status: row.status as 'pending' | 'paired' | 'revoked',
    online,
    enabledPipelineIds,
    capabilities,
    lastSeenAt: row.lastSeenAt ?? null,
    pairingExpiresAt: row.pairingExpiresAt ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function getBaseModelsStatus() {
  const dir = getWakeWordDir();
  const kinds = ['melspectrogram', 'embedding_model'] as const;
  return kinds.map((kind) => {
    const file = `${kind}.onnx`;
    const filePath = join(dir, file);
    if (!existsSync(filePath)) {
      return { kind, file, status: 'missing' as const, sha256: null, sizeBytes: 0 };
    }
    const buf = readFileSync(filePath);
    return {
      kind,
      file,
      status: 'ready' as const,
      sha256: sha256Hex(buf),
      sizeBytes: buf.byteLength,
    };
  });
}

function validateTargetToolPolicies(
  db: ErnesteDb,
  target: VoicePipelineTarget,
): string | null {
  if (target.kind === 'agent') {
    const policyId = target.override?.toolPolicyId;
    if (policyId) {
      const row = db.select().from(toolPolicies).where(eq(toolPolicies.id, policyId)).get();
      if (!row || row.agentProfileId !== target.agentProfileId) {
        return `Tool policy "${policyId}" does not belong to agent "${target.agentProfileId}"`;
      }
    }
    return null;
  }

  for (const [agentId, override] of Object.entries(target.agentOverrides ?? {})) {
    if (override?.toolPolicyId) {
      const row = db.select().from(toolPolicies).where(eq(toolPolicies.id, override.toolPolicyId)).get();
      if (!row || row.agentProfileId !== agentId) {
        return `Tool policy "${override.toolPolicyId}" does not belong to agent "${agentId}"`;
      }
    }
  }
  return null;
}

export function resolveVoicePipelineExecution(
  db: ErnesteDb,
  pipelineRow: typeof voicePipelines.$inferSelect,
  options?: {
    resolvedAgentId?: string;
    toolAccessMap?: ReadonlyMap<string, ToolAccessKind>;
  },
) {
  const pipeline = serializePipeline(pipelineRow);
  let resolvedAgentId: string;
  let override: VoiceAgentOverride | undefined;
  let presetPolicy: 'any' | 'local_only' = 'any';
  let presetModelOverride: string | null = null;

  if (pipeline.target.kind === 'agent') {
    resolvedAgentId = pipeline.target.agentProfileId;
    override = pipeline.target.override;
  } else {
    const routerRow = db.select().from(routers).where(eq(routers.id, pipeline.target.routerId)).get();
    if (!routerRow) {
      throw new Error(`Router "${pipeline.target.routerId}" not found`);
    }
    if (pipeline.target.presetId) {
      const preset = db
        .select()
        .from(routerPresets)
        .where(eq(routerPresets.id, pipeline.target.presetId))
        .get();
      if (preset) {
        presetPolicy = preset.policy === 'local_only' ? 'local_only' : 'any';
        if (options?.resolvedAgentId) {
          try {
            const map = JSON.parse(preset.agentModelOverridesJson || '{}') as Record<string, string>;
            presetModelOverride = map[options.resolvedAgentId] ?? null;
          } catch {
            presetModelOverride = null;
          }
        }
      }
    }
    const whitelist = serializeJsonArray(routerRow.whitelistAgentIdsJson);
    const blacklist = new Set(serializeJsonArray(routerRow.blacklistAgentIdsJson));
    const candidates = whitelist.filter((id) => !blacklist.has(id));
    resolvedAgentId =
      options?.resolvedAgentId ??
      routerRow.fallbackAgentId ??
      candidates[0] ??
      '';
    override = pipeline.target.agentOverrides?.[resolvedAgentId];
  }

  const agentRow = resolvedAgentId
    ? db.select().from(agentProfiles).where(eq(agentProfiles.id, resolvedAgentId)).get()
    : undefined;

  const effectiveModel =
    override?.model ||
    presetModelOverride ||
    agentRow?.defaultModel ||
    null;

  const effectiveHarness =
    override?.harness ||
    agentRow?.defaultHarness ||
    null;

  const effectiveScope: VoicePermissionScope =
    override?.permissionScope ?? pipeline.permissionScope;

  const effectiveContextTier =
    override?.contextTier ??
    (agentRow?.contextTier as 'compact' | 'standard' | 'full' | undefined) ??
    'standard';

  const instructionsParts = [
    pipeline.instructionsAppend?.trim(),
    override?.instructionsAppend?.trim(),
  ].filter(Boolean);

  // Resolve Tool Policy + apply Voice Permission Overlay
  const agentPolicyRows = resolvedAgentId
    ? db.select().from(toolPolicies).where(eq(toolPolicies.agentProfileId, resolvedAgentId)).all()
    : [];
  const policyInputs: ToolPolicyInput[] = agentPolicyRows.map((p) => {
    const rules = db.select().from(toolPolicyRules).where(eq(toolPolicyRules.policyId, p.id)).all();
    return {
      id: p.id,
      parentPolicyId: p.parentPolicyId,
      fallbackAction: (p.fallbackAction as 'allow' | 'ask' | 'deny') || 'allow',
      rules: rules.map((r) => ({
        toolPattern: r.toolPattern,
        actionOverride: (r.actionOverride as 'allow' | 'ask' | 'deny' | null) ?? null,
      })),
    };
  });

  const targetPolicyId =
    override?.toolPolicyId ??
    agentPolicyRows.find((p) => p.isDefault)?.id ??
    null;

  const basePolicy = targetPolicyId
    ? resolveToolPolicy(policyInputs, targetPolicyId, { toolAccessMap: options?.toolAccessMap })
    : { rules: [], defaultDecision: 'allow' as const };

  const effectivePolicy = applyVoicePermissionScope(basePolicy, {
    scope: effectiveScope,
    sensitiveTools: pipeline.sensitiveTools,
    toolAccessMap: options?.toolAccessMap,
  });

  return {
    resolvedAgentId,
    agentName: agentRow?.name ?? resolvedAgentId,
    effectiveHarness,
    effectiveModel,
    effectiveScope,
    effectiveContextTier,
    presetPolicy,
    targetPolicyId,
    instructionsAppend: instructionsParts.length > 0 ? instructionsParts.join('\n') : null,
    effectivePolicy,
  };
}

export function authenticateSatelliteBearer(db: ErnesteDb, req: Request) {
  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader.toLowerCase().startsWith('bearer ')) return null;
  const raw = authHeader.slice(7).trim();
  if (!raw) return null;
  const tokenHash = createHash('sha256').update(raw).digest('hex');
  const found = db.select().from(voiceSatellites).where(eq(voiceSatellites.tokenHash, tokenHash)).get();
  if (!found || found.status !== 'paired') return null;
  return found;
}

export function buildSatelliteManifest(
  db: ErnesteDb,
  satelliteRow: typeof voiceSatellites.$inferSelect,
) {
  let enabledIds: string[] | null = null;
  if (satelliteRow.enabledPipelineIdsJson) {
    try {
      const parsed = JSON.parse(satelliteRow.enabledPipelineIdsJson);
      if (Array.isArray(parsed)) {
        enabledIds = parsed.filter((x): x is string => typeof x === 'string');
      }
    } catch {
      enabledIds = null;
    }
  }
  const allPipelines = db
    .select()
    .from(voicePipelines)
    .all()
    .map(serializePipeline)
    .filter((p) => p.enabled && (!enabledIds || enabledIds.includes(p.id)));

  const allWakeWords = db
    .select()
    .from(wakeWordModels)
    .all()
    .map(serializeWakeWord);

  const referencedWakeWordIds = new Set<string>();
  for (const p of allPipelines) {
    for (const wwId of p.wakeWordIds) referencedWakeWordIds.add(wwId);
  }
  const wakeWords = (referencedWakeWordIds.size > 0
    ? allWakeWords.filter((w) => referencedWakeWordIds.has(w.id))
    : allWakeWords
  ).map((w) => ({
    id: w.id,
    name: w.name,
    slug: w.slug,
    url: `/api/voice/wake-words/${encodeURIComponent(w.id)}/download`,
    sha256: w.sha256,
    threshold: w.defaultThreshold,
    downloaded: w.downloaded,
  }));

  const baseModels = getBaseModelsStatus().map((b) => ({
    kind: b.kind,
    url: `/api/voice/wake-words/base/${b.kind}/download`,
    sha256: b.sha256,
    downloaded: b.status === 'ready',
  }));

  const pipelines = allPipelines.map((p) => ({
    id: p.id,
    name: p.name,
    wakeWordIds: p.wakeWordIds,
    vadSilenceMs: p.vadSilenceMs,
    maxCaptureMs: p.maxCaptureMs,
    ttsVoice: p.ttsVoice,
    permissionScope: p.permissionScope,
  }));

  const versionHash = createHash('sha256')
    .update(JSON.stringify({ baseModels, wakeWords, pipelines }))
    .digest('hex')
    .slice(0, 12);

  return {
    type: 'manifest_sync' as const,
    version: versionHash,
    baseModels,
    wakeWords,
    pipelines,
  };
}

export function voicePipelineRoutes(
  db: ErnesteDb,
  authenticate: VoiceAuthenticateFn,
  options?: {
    onCatalogChange?: () => void;
    isSatelliteOnline?: (satelliteId: string) => boolean;
  },
) {
  const notifyCatalogChange = () => {
    try {
      options?.onCatalogChange?.();
    } catch {
      // Never break REST responses if WS broadcast fails
    }
  };
  const serializeSat = (row: typeof voiceSatellites.$inferSelect) =>
    serializeSatellite(row, options?.isSatelliteOnline);
  seedDefaultWakeWords(db);
  let commandCache = loadStaticCommandSets();

  const app = new Hono();

  // --- Voice Pipelines CRUD ---
  app.get('/api/voice/pipelines', async (c) => {
    const authResult = await authenticate(c);
    if ('error' in authResult) return authResult.error;
    const rows = db.select().from(voicePipelines).all();
    const list = rows.map(serializePipeline);
    return c.json({
      pipelines: authResult.canConfigure ? list : list.filter((p) => p.enabled),
    });
  });

  app.post('/api/voice/pipelines', async (c) => {
    const authResult = await authenticate(c);
    if ('error' in authResult) return authResult.error;
    if (!authResult.canConfigure) return c.json({ error: 'Forbidden' }, 403);

    let parsed: z.infer<typeof pipelineCreateSchema>;
    try {
      parsed = pipelineCreateSchema.parse(await c.req.json());
    } catch (err) {
      return c.json({ error: err instanceof z.ZodError ? err.issues[0]?.message ?? 'Invalid pipeline' : 'Invalid JSON' }, 400);
    }

    const policyErr = validateTargetToolPolicies(db, parsed.target);
    if (policyErr) return c.json({ error: policyErr }, 400);

    const now = new Date().toISOString();
    const id = `pipe-${randomUUID().slice(0, 8)}`;

    if (parsed.isDefault) {
      db.update(voicePipelines).set({ isDefault: false, updatedAt: now }).run();
    }

    db.insert(voicePipelines)
      .values({
        id,
        name: parsed.name,
        enabled: parsed.enabled,
        isDefault: parsed.isDefault,
        wakeWordIdsJson: JSON.stringify(parsed.wakeWordIds),
        wakeThresholdOverride:
          parsed.wakeThresholdOverride !== undefined && parsed.wakeThresholdOverride !== null
            ? String(parsed.wakeThresholdOverride)
            : null,
        sttProviderId: parsed.sttProviderId ?? null,
        ttsProviderId: parsed.ttsProviderId ?? null,
        ttsVoice: parsed.ttsVoice ?? null,
        staticCommandSetIdsJson: JSON.stringify(parsed.staticCommandSetIds),
        useDecisionClassifier: parsed.useDecisionClassifier,
        targetKind: parsed.target.kind,
        targetJson: JSON.stringify(parsed.target),
        permissionScope: parsed.permissionScope,
        sensitiveToolsJson: JSON.stringify(parsed.sensitiveTools),
        instructionsAppend: parsed.instructionsAppend ?? null,
        sessionIdleTimeoutMs: parsed.sessionIdleTimeoutMs,
        approvalTimeoutMs: parsed.approvalTimeoutMs,
        vadSilenceMs: parsed.vadSilenceMs,
        maxCaptureMs: parsed.maxCaptureMs,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const created = db.select().from(voicePipelines).where(eq(voicePipelines.id, id)).get();
    notifyCatalogChange();
    return c.json({ pipeline: created ? serializePipeline(created) : null }, 201);
  });

  app.patch('/api/voice/pipelines/:id', async (c) => {
    const authResult = await authenticate(c);
    if ('error' in authResult) return authResult.error;
    if (!authResult.canConfigure) return c.json({ error: 'Forbidden' }, 403);

    const id = c.req.param('id');
    const existing = db.select().from(voicePipelines).where(eq(voicePipelines.id, id)).get();
    if (!existing) return c.json({ error: 'Pipeline not found' }, 404);

    let parsed: z.infer<typeof pipelinePatchSchema>;
    try {
      parsed = pipelinePatchSchema.parse(await c.req.json());
    } catch (err) {
      return c.json({ error: err instanceof z.ZodError ? err.issues[0]?.message ?? 'Invalid pipeline update' : 'Invalid JSON' }, 400);
    }

    if (parsed.target) {
      const policyErr = validateTargetToolPolicies(db, parsed.target);
      if (policyErr) return c.json({ error: policyErr }, 400);
    }

    const now = new Date().toISOString();
    if (parsed.isDefault === true) {
      db.update(voicePipelines).set({ isDefault: false, updatedAt: now }).run();
    }

    db.update(voicePipelines)
      .set({
        ...(parsed.name !== undefined ? { name: parsed.name } : {}),
        ...(parsed.enabled !== undefined ? { enabled: parsed.enabled } : {}),
        ...(parsed.isDefault !== undefined ? { isDefault: parsed.isDefault } : {}),
        ...(parsed.wakeWordIds !== undefined ? { wakeWordIdsJson: JSON.stringify(parsed.wakeWordIds) } : {}),
        ...(parsed.wakeThresholdOverride !== undefined
          ? {
              wakeThresholdOverride:
                parsed.wakeThresholdOverride === null ? null : String(parsed.wakeThresholdOverride),
            }
          : {}),
        ...(parsed.sttProviderId !== undefined ? { sttProviderId: parsed.sttProviderId } : {}),
        ...(parsed.ttsProviderId !== undefined ? { ttsProviderId: parsed.ttsProviderId } : {}),
        ...(parsed.ttsVoice !== undefined ? { ttsVoice: parsed.ttsVoice } : {}),
        ...(parsed.staticCommandSetIds !== undefined
          ? { staticCommandSetIdsJson: JSON.stringify(parsed.staticCommandSetIds) }
          : {}),
        ...(parsed.useDecisionClassifier !== undefined
          ? { useDecisionClassifier: parsed.useDecisionClassifier }
          : {}),
        ...(parsed.target !== undefined || parsed.staticCommandSetProps !== undefined
          ? (() => {
              const prev = serializePipeline(existing);
              const nextTarget = parsed.target ?? prev.target;
              const nextProps = parsed.staticCommandSetProps ?? prev.staticCommandSetProps;
              return {
                targetKind: nextTarget.kind,
                targetJson: JSON.stringify({ ...nextTarget, _staticCommandSetProps: nextProps }),
              };
            })()
          : {}),
        ...(parsed.permissionScope !== undefined ? { permissionScope: parsed.permissionScope } : {}),
        ...(parsed.sensitiveTools !== undefined
          ? { sensitiveToolsJson: JSON.stringify(parsed.sensitiveTools) }
          : {}),
        ...(parsed.instructionsAppend !== undefined ? { instructionsAppend: parsed.instructionsAppend } : {}),
        ...(parsed.sessionIdleTimeoutMs !== undefined
          ? { sessionIdleTimeoutMs: parsed.sessionIdleTimeoutMs }
          : {}),
        ...(parsed.approvalTimeoutMs !== undefined ? { approvalTimeoutMs: parsed.approvalTimeoutMs } : {}),
        ...(parsed.vadSilenceMs !== undefined ? { vadSilenceMs: parsed.vadSilenceMs } : {}),
        ...(parsed.maxCaptureMs !== undefined ? { maxCaptureMs: parsed.maxCaptureMs } : {}),
        updatedAt: now,
      })
      .where(eq(voicePipelines.id, id))
      .run();

    const updated = db.select().from(voicePipelines).where(eq(voicePipelines.id, id)).get();
    notifyCatalogChange();
    return c.json({ pipeline: updated ? serializePipeline(updated) : null });
  });

  app.delete('/api/voice/pipelines/:id', async (c) => {
    const authResult = await authenticate(c);
    if ('error' in authResult) return authResult.error;
    if (!authResult.canConfigure) return c.json({ error: 'Forbidden' }, 403);

    const id = c.req.param('id');
    const existing = db.select().from(voicePipelines).where(eq(voicePipelines.id, id)).get();
    if (!existing) return c.json({ error: 'Pipeline not found' }, 404);
    db.delete(voicePipelines).where(eq(voicePipelines.id, id)).run();
    notifyCatalogChange();
    return c.json({ deleted: true });
  });

  app.post('/api/voice/pipelines/:id/test', async (c) => {
    const authResult = await authenticate(c);
    if ('error' in authResult) return authResult.error;
    if (!authResult.canConfigure) return c.json({ error: 'Forbidden' }, 403);

    const id = c.req.param('id');
    const existing = db.select().from(voicePipelines).where(eq(voicePipelines.id, id)).get();
    if (!existing) return c.json({ error: 'Pipeline not found' }, 404);

    let transcript = '';
    try {
      const body = z
        .object({
          transcript: z.string().trim().max(2000).optional(),
          text: z.string().trim().max(2000).optional(),
        })
        .parse(await c.req.json());
      transcript = body.transcript ?? body.text ?? '';
      if (!transcript) {
        return c.json({ error: 'Provide { transcript: string }' }, 400);
      }
    } catch {
      return c.json({ error: 'Provide { transcript: string }' }, 400);
    }

    const pipeline = serializePipeline(existing);
    const matched = matchStaticCommand(
      transcript,
      commandCache.sets,
      pipeline.staticCommandSetIds,
      pipeline.staticCommandSetProps,
    );
    const resolution = resolveVoicePipelineExecution(db, existing);

    return c.json({
      pipelineId: pipeline.id,
      transcript,
      stage: matched ? 'static_command' : 'target',
      matchedCommand: matched,
      resolvedAgentId: resolution.resolvedAgentId,
      agentName: resolution.agentName,
      effectiveHarness: resolution.effectiveHarness,
      effectiveModel: resolution.effectiveModel,
      effectiveScope: resolution.effectiveScope,
      effectiveContextTier: resolution.effectiveContextTier,
      presetPolicy: resolution.presetPolicy,
      replyText: matched ? matched.renderedReply : null,
    });
  });

  // --- Wake Words ---
  app.get('/api/voice/wake-words', async (c) => {
    const authResult = await authenticate(c);
    if ('error' in authResult) return authResult.error;
    const rows = db.select().from(wakeWordModels).all();
    return c.json({
      models: rows.map(serializeWakeWord),
      baseModels: getBaseModelsStatus(),
    });
  });

  app.post('/api/voice/wake-words/defaults/download', async (c) => {
    const authResult = await authenticate(c);
    if ('error' in authResult) return authResult.error;
    if (!authResult.canConfigure) return c.json({ error: 'Forbidden' }, 403);

    const dir = getWakeWordDir();
    mkdirSync(dir, { recursive: true });
    let downloadedCount = 0;
    const errors: Array<{ id: string; error: string }> = [];

    for (const [kind, spec] of Object.entries(DEFAULT_BASE_MODELS) as Array<
      ['melspectrogram' | 'embedding_model', (typeof DEFAULT_BASE_MODELS)['melspectrogram' | 'embedding_model']]
    >) {
      const dest = join(dir, spec.file);
      if (existsSync(dest)) continue;
      try {
        await fetchCatalogOnnx(spec.url, dest);
        downloadedCount += 1;
      } catch (err) {
        errors.push({ id: kind, error: err instanceof Error ? err.message : 'Download failed' });
      }
    }

    const now = new Date().toISOString();
    for (const entry of DEFAULT_WAKE_WORD_CATALOG) {
      const dest = join(dir, `${entry.slug}.onnx`);
      if (existsSync(dest)) continue;
      try {
        const { bytes, sha256 } = await fetchCatalogOnnx(entry.url, dest);
        db.update(wakeWordModels)
          .set({ filePath: dest, sha256, sizeBytes: bytes.byteLength, updatedAt: now })
          .where(eq(wakeWordModels.slug, entry.slug))
          .run();
        downloadedCount += 1;
      } catch (err) {
        errors.push({ id: entry.slug, error: err instanceof Error ? err.message : 'Download failed' });
      }
    }

    const rows = db.select().from(wakeWordModels).all();
    notifyCatalogChange();
    return c.json({
      models: rows.map(serializeWakeWord),
      baseModels: getBaseModelsStatus(),
      downloadedCount,
      errors,
    });
  });

  app.post('/api/voice/wake-words', async (c) => {
    const authResult = await authenticate(c);
    if ('error' in authResult) return authResult.error;
    if (!authResult.canConfigure) return c.json({ error: 'Forbidden' }, 403);

    const form = await c.req.formData().catch(() => null);
    if (!form) return c.json({ error: 'Expected multipart form data' }, 400);
    const file = form.get('file');
    const rawName = String(form.get('name') ?? '').trim();
    const rawThreshold = String(form.get('defaultThreshold') ?? '0.5').trim();
    const threshold = Number(rawThreshold);

    if (!(file instanceof File)) return c.json({ error: 'Missing .onnx file field' }, 400);
    if (!file.name.toLowerCase().endsWith('.onnx')) {
      return c.json({ error: 'Only .onnx wake-word model files are allowed' }, 400);
    }
    if (file.size === 0 || file.size > MAX_ONNX_BYTES) {
      return c.json({ error: `Model file must be between 1 byte and ${MAX_ONNX_BYTES} bytes` }, 400);
    }
    if (!Number.isFinite(threshold) || threshold < 0.05 || threshold > 0.99) {
      return c.json({ error: 'defaultThreshold must be between 0.05 and 0.99' }, 400);
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const digest = sha256Hex(bytes);
    const name = rawName || file.name.replace(/\.onnx$/i, '').replace(/[_-]+/g, ' ');
    let slug = slugify(name);
    const existingSlug = db.select().from(wakeWordModels).where(eq(wakeWordModels.slug, slug)).get();
    if (existingSlug) slug = `${slug}_${randomUUID().slice(0, 4)}`;

    const dir = getWakeWordDir();
    mkdirSync(dir, { recursive: true });
    const filePath = join(dir, `${slug}.onnx`);
    writeFileSync(filePath, bytes);

    const now = new Date().toISOString();
    const id = `ww-${randomUUID().slice(0, 8)}`;
    db.insert(wakeWordModels)
      .values({
        id,
        name,
        slug,
        filePath,
        sha256: digest,
        sizeBytes: bytes.byteLength,
        defaultThreshold: threshold.toFixed(2),
        engine: 'openwakeword_onnx',
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const created = db.select().from(wakeWordModels).where(eq(wakeWordModels.id, id)).get();
    notifyCatalogChange();
    return c.json({ model: created ? serializeWakeWord(created) : null }, 201);
  });

  app.put('/api/voice/wake-words/base/:kind', async (c) => {
    const authResult = await authenticate(c);
    if ('error' in authResult) return authResult.error;
    if (!authResult.canConfigure) return c.json({ error: 'Forbidden' }, 403);

    const kind = c.req.param('kind');
    if (kind !== 'melspectrogram' && kind !== 'embedding_model') {
      return c.json({ error: 'Base model kind must be melspectrogram or embedding_model' }, 400);
    }
    const form = await c.req.formData().catch(() => null);
    const file = form?.get('file');
    if (!(file instanceof File) || !file.name.toLowerCase().endsWith('.onnx')) {
      return c.json({ error: 'Expected multipart .onnx file' }, 400);
    }
    if (file.size === 0 || file.size > MAX_ONNX_BYTES) {
      return c.json({ error: 'Invalid base model file size' }, 400);
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const dir = getWakeWordDir();
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${kind}.onnx`), bytes);
    notifyCatalogChange();
    return c.json({ baseModels: getBaseModelsStatus() });
  });

  app.patch('/api/voice/wake-words/:id', async (c) => {
    const authResult = await authenticate(c);
    if ('error' in authResult) return authResult.error;
    if (!authResult.canConfigure) return c.json({ error: 'Forbidden' }, 403);

    const id = c.req.param('id');
    const existing = db.select().from(wakeWordModels).where(eq(wakeWordModels.id, id)).get();
    if (!existing) return c.json({ error: 'Wake word model not found' }, 404);

    let body: { name?: string; defaultThreshold?: number };
    try {
      body = z
        .object({
          name: z.string().trim().min(1).max(128).optional(),
          defaultThreshold: z.number().min(0.05).max(0.99).optional(),
        })
        .parse(await c.req.json());
    } catch {
      return c.json({ error: 'Invalid wake word update' }, 400);
    }

    const now = new Date().toISOString();
    db.update(wakeWordModels)
      .set({
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.defaultThreshold !== undefined ? { defaultThreshold: body.defaultThreshold.toFixed(2) } : {}),
        updatedAt: now,
      })
      .where(eq(wakeWordModels.id, id))
      .run();

    const updated = db.select().from(wakeWordModels).where(eq(wakeWordModels.id, id)).get();
    notifyCatalogChange();
    return c.json({ model: updated ? serializeWakeWord(updated) : null });
  });

  app.delete('/api/voice/wake-words/:id', async (c) => {
    const authResult = await authenticate(c);
    if ('error' in authResult) return authResult.error;
    if (!authResult.canConfigure) return c.json({ error: 'Forbidden' }, 403);

    const id = c.req.param('id');
    const existing = db.select().from(wakeWordModels).where(eq(wakeWordModels.id, id)).get();
    if (!existing) return c.json({ error: 'Wake word model not found' }, 404);

    // Clear references safely from pipelines
    const allPipelines = db.select().from(voicePipelines).all();
    const now = new Date().toISOString();
    for (const p of allPipelines) {
      const ids = serializeJsonArray(p.wakeWordIdsJson);
      if (ids.includes(id)) {
        db.update(voicePipelines)
          .set({ wakeWordIdsJson: JSON.stringify(ids.filter((x) => x !== id)), updatedAt: now })
          .where(eq(voicePipelines.id, p.id))
          .run();
      }
    }

    try {
      if (existsSync(existing.filePath)) rmSync(existing.filePath, { force: true });
    } catch {
      // ignore missing file
    }
    db.delete(wakeWordModels).where(eq(wakeWordModels.id, id)).run();
    notifyCatalogChange();
    return c.json({ deleted: true });
  });

  app.get('/api/voice/wake-words/:id/download', async (c) => {
    const sat = authenticateSatelliteBearer(db, c.req.raw);
    if (!sat) {
      const authResult = await authenticate(c);
      if ('error' in authResult) return authResult.error;
    }
    const id = c.req.param('id');
    const existing = db.select().from(wakeWordModels).where(eq(wakeWordModels.id, id)).get();
    if (!existing) {
      return c.json({ error: 'Wake word model not found' }, 404);
    }
    let bytes: Uint8Array;
    let sha = existing.sha256;
    if (existsSync(existing.filePath)) {
      bytes = readFileSync(existing.filePath);
      if (!sha) {
        sha = sha256Hex(bytes);
        db.update(wakeWordModels)
          .set({ sha256: sha, sizeBytes: bytes.byteLength, updatedAt: new Date().toISOString() })
          .where(eq(wakeWordModels.id, id))
          .run();
      }
    } else {
      const catalog = DEFAULT_WAKE_WORD_BY_SLUG.get(existing.slug);
      if (!catalog) {
        return c.json({ error: 'Wake word model file not found' }, 404);
      }
      try {
        const dest = join(getWakeWordDir(), `${catalog.slug}.onnx`);
        const fetched = await fetchCatalogOnnx(catalog.url, dest);
        bytes = fetched.bytes;
        sha = fetched.sha256;
        db.update(wakeWordModels)
          .set({ filePath: dest, sha256: sha, sizeBytes: bytes.byteLength, updatedAt: new Date().toISOString() })
          .where(eq(wakeWordModels.id, id))
          .run();
      } catch (err) {
        return c.json({ error: err instanceof Error ? err.message : 'Failed to fetch default wake word model' }, 502);
      }
    }
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${existing.slug}.onnx"`,
        'X-Sha256': sha,
        'Cache-Control': 'no-store',
      },
    });
  });

  app.get('/api/voice/wake-words/base/:kind/download', async (c) => {
    const sat = authenticateSatelliteBearer(db, c.req.raw);
    if (!sat) {
      const authResult = await authenticate(c);
      if ('error' in authResult) return authResult.error;
    }
    const kind = c.req.param('kind');
    if (kind !== 'melspectrogram' && kind !== 'embedding_model') {
      return c.json({ error: 'Invalid base model kind' }, 400);
    }
    const filePath = join(getWakeWordDir(), `${kind}.onnx`);
    let bytes: Uint8Array;
    if (existsSync(filePath)) {
      bytes = readFileSync(filePath);
    } else {
      try {
        const fetched = await fetchCatalogOnnx(DEFAULT_BASE_MODELS[kind].url, filePath);
        bytes = fetched.bytes;
      } catch (err) {
        return c.json({ error: err instanceof Error ? err.message : 'Failed to fetch default base model' }, 502);
      }
    }
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${kind}.onnx"`,
        'X-Sha256': sha256Hex(bytes),
        'Cache-Control': 'no-store',
      },
    });
  });

  // --- Static Commands ---
  app.get('/api/voice/commands', async (c) => {
    const authResult = await authenticate(c);
    if ('error' in authResult) return authResult.error;
    return c.json(commandCache);
  });

  app.post('/api/voice/commands/reload', async (c) => {
    const authResult = await authenticate(c);
    if ('error' in authResult) return authResult.error;
    if (!authResult.canConfigure) return c.json({ error: 'Forbidden' }, 403);
    commandCache = loadStaticCommandSets();
    return c.json(commandCache);
  });

  app.post('/api/voice/commands/match', async (c) => {
    const authResult = await authenticate(c);
    if ('error' in authResult) return authResult.error;
    let body: { transcript: string; setIds?: string[] };
    try {
      body = z
        .object({
          transcript: z.string().max(2000),
          setIds: z.array(z.string()).optional(),
        })
        .parse(await c.req.json());
    } catch {
      return c.json({ error: 'Invalid match request' }, 400);
    }
    const result = matchStaticCommand(body.transcript, commandCache.sets, body.setIds);
    return c.json({ matched: Boolean(result), result });
  });

  // --- Satellites ---
  app.get('/api/voice/satellites', async (c) => {
    const authResult = await authenticate(c);
    if ('error' in authResult) return authResult.error;
    const rows = db.select().from(voiceSatellites).all();
    return c.json({ satellites: rows.map(serializeSat) });
  });

  app.post('/api/voice/satellites/pairing', async (c) => {
    const authResult = await authenticate(c);
    if ('error' in authResult) return authResult.error;
    if (!authResult.canConfigure) return c.json({ error: 'Forbidden' }, 403);

    let name = 'Voice Satellite';
    try {
      const body = z.object({ name: z.string().trim().min(1).max(128).optional() }).parse(await c.req.json());
      if (body.name) name = body.name;
    } catch {
      // allow empty body
    }

    const code = String(randomInt(100000, 999999));
    const codeHash = createHash('sha256').update(code).digest('hex');
    const now = new Date();
    const expiresAt = new Date(now.getTime() + PAIRING_TTL_MS).toISOString();
    const id = `sat-${randomUUID().slice(0, 8)}`;

    db.insert(voiceSatellites)
      .values({
        id,
        name,
        pairingCodeHash: codeHash,
        pairingExpiresAt: expiresAt,
        status: 'pending',
        capabilitiesJson: '{}',
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      })
      .run();

    const created = db.select().from(voiceSatellites).where(eq(voiceSatellites.id, id)).get();
    return c.json({
      satellite: created ? serializeSat(created) : null,
      pairingCode: code,
      expiresAt,
    }, 201);
  });

  app.post('/api/voice/satellites/pair', async (c) => {
    let body: { code: string; name?: string; capabilities?: Record<string, unknown> };
    try {
      body = z
        .object({
          code: z.string().trim().regex(/^\d{6}$/),
          name: z.string().trim().min(1).max(128).optional(),
          capabilities: z.record(z.string(), z.unknown()).optional(),
        })
        .parse(await c.req.json());
    } catch {
      return c.json({ error: 'Invalid 6-digit pairing code' }, 400);
    }

    const codeHash = createHash('sha256').update(body.code).digest('hex');
    const found = db
      .select()
      .from(voiceSatellites)
      .where(eq(voiceSatellites.pairingCodeHash, codeHash))
      .get();

    if (!found || found.status !== 'pending') {
      return c.json({ error: 'Pairing code not found or already used' }, 404);
    }
    if (!found.pairingExpiresAt || Date.parse(found.pairingExpiresAt) < Date.now()) {
      return c.json({ error: 'Pairing code expired' }, 410);
    }

    const token = `vsat_${randomBytes(24).toString('hex')}`;
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const now = new Date().toISOString();

    db.update(voiceSatellites)
      .set({
        name: body.name ?? found.name,
        tokenHash,
        pairingCodeHash: null,
        pairingExpiresAt: null,
        status: 'paired',
        capabilitiesJson: JSON.stringify(body.capabilities ?? {}),
        lastSeenAt: now,
        updatedAt: now,
      })
      .where(eq(voiceSatellites.id, found.id))
      .run();

    const updated = db.select().from(voiceSatellites).where(eq(voiceSatellites.id, found.id)).get();
    return c.json({
      satellite: updated ? serializeSat(updated) : null,
      token,
    });
  });

  app.patch('/api/voice/satellites/:id', async (c) => {
    const authResult = await authenticate(c);
    if ('error' in authResult) return authResult.error;
    if (!authResult.canConfigure) return c.json({ error: 'Forbidden' }, 403);

    const id = c.req.param('id');
    const existing = db.select().from(voiceSatellites).where(eq(voiceSatellites.id, id)).get();
    if (!existing) return c.json({ error: 'Satellite not found' }, 404);

    let body: { name?: string; enabledPipelineIds?: string[] | null };
    try {
      body = z
        .object({
          name: z.string().trim().min(1).max(128).optional(),
          enabledPipelineIds: z.array(z.string().trim().min(1).max(256)).nullable().optional(),
        })
        .parse(await c.req.json());
    } catch {
      return c.json({ error: 'Invalid satellite update' }, 400);
    }

    const now = new Date().toISOString();
    db.update(voiceSatellites)
      .set({
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.enabledPipelineIds !== undefined
          ? {
              enabledPipelineIdsJson:
                body.enabledPipelineIds === null ? null : JSON.stringify(body.enabledPipelineIds),
            }
          : {}),
        updatedAt: now,
      })
      .where(eq(voiceSatellites.id, id))
      .run();

    const updated = db.select().from(voiceSatellites).where(eq(voiceSatellites.id, id)).get();
    notifyCatalogChange();
    return c.json({ satellite: updated ? serializeSat(updated) : null });
  });

  app.post('/api/voice/satellites/:id/revoke', async (c) => {
    const authResult = await authenticate(c);
    if ('error' in authResult) return authResult.error;
    if (!authResult.canConfigure) return c.json({ error: 'Forbidden' }, 403);

    const id = c.req.param('id');
    const existing = db.select().from(voiceSatellites).where(eq(voiceSatellites.id, id)).get();
    if (!existing) return c.json({ error: 'Satellite not found' }, 404);
    const now = new Date().toISOString();
    db.update(voiceSatellites)
      .set({ status: 'revoked', tokenHash: null, updatedAt: now })
      .where(eq(voiceSatellites.id, id))
      .run();
    const updated = db.select().from(voiceSatellites).where(eq(voiceSatellites.id, id)).get();
    notifyCatalogChange();
    return c.json({ satellite: updated ? serializeSat(updated) : null });
  });

  app.delete('/api/voice/satellites/:id', async (c) => {
    const authResult = await authenticate(c);
    if ('error' in authResult) return authResult.error;
    if (!authResult.canConfigure) return c.json({ error: 'Forbidden' }, 403);

    const id = c.req.param('id');
    const existing = db.select().from(voiceSatellites).where(eq(voiceSatellites.id, id)).get();
    if (!existing) return c.json({ error: 'Satellite not found' }, 404);
    db.delete(voiceSatellites).where(eq(voiceSatellites.id, id)).run();
    notifyCatalogChange();
    return c.json({ deleted: true });
  });

  return app;
}
