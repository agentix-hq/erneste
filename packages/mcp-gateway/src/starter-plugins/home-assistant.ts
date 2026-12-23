import type { Plugin, StaticPipelineContext, StaticPipelineResult } from '../plugins';

export interface HomeAssistantEntity {
  entity_id: string;
  domain: string;
  state: string;
  friendly_name: string;
  area?: string;
  attributes?: Record<string, unknown>;
}

export interface HomeAssistantAdapter {
  listEntities(): Promise<HomeAssistantEntity[]>;
  getEntityState(entityId: string): Promise<unknown>;
  callService(domain: string, service: string, data: Record<string, unknown>): Promise<unknown>;
}

const CONTROLLABLE_DOMAINS = new Set([
  'light',
  'switch',
  'fan',
  'media_player',
  'cover',
  'climate',
  'script',
  'input_boolean',
  'scene',
  'lock',
]);

const LEADING_FILLER_RE = /^(?:the|my|a|an|please)\s+/;

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripLeadingFiller(value: string): string {
  let out = normalizeText(value);
  while (LEADING_FILLER_RE.test(out)) {
    out = out.replace(LEADING_FILLER_RE, '').trim();
  }
  return out;
}

function tokenize(value: string): string[] {
  const norm = normalizeText(value);
  return norm ? norm.split(' ') : [];
}

export function normalizeRawHaState(raw: Record<string, unknown>): HomeAssistantEntity {
  const entityId = String(raw.entity_id ?? '');
  const dot = entityId.indexOf('.');
  const domain = dot > 0 ? entityId.slice(0, dot) : 'unknown';
  const attrs = (raw.attributes && typeof raw.attributes === 'object'
    ? (raw.attributes as Record<string, unknown>)
    : {}) as Record<string, unknown>;
  const friendlyName =
    typeof attrs.friendly_name === 'string' && attrs.friendly_name.trim()
      ? attrs.friendly_name.trim()
      : entityId;
  const area = typeof attrs.area_id === 'string' ? attrs.area_id : undefined;
  return {
    entity_id: entityId,
    domain,
    state: String(raw.state ?? 'unknown'),
    friendly_name: friendlyName,
    ...(area ? { area } : {}),
  };
}

export function rankHomeAssistantEntities(
  entities: HomeAssistantEntity[],
  query: string,
  options?: { controllableOnly?: boolean; preferredDomains?: string[] },
): Array<{ entity: HomeAssistantEntity; score: number }> {
  const qNorm = stripLeadingFiller(query);
  if (!qNorm) return [];
  const qTokens = tokenize(qNorm);
  const preferred = options?.preferredDomains ? new Set(options.preferredDomains) : null;

  const ranked: Array<{ entity: HomeAssistantEntity; score: number }> = [];
  for (const entity of entities) {
    if (options?.controllableOnly && !CONTROLLABLE_DOMAINS.has(entity.domain)) continue;
    const nameNorm = normalizeText(entity.friendly_name);
    const idTail = entity.entity_id.includes('.')
      ? entity.entity_id.slice(entity.entity_id.indexOf('.') + 1)
      : entity.entity_id;
    const idNorm = normalizeText(idTail);
    const areaNorm = entity.area ? normalizeText(entity.area) : '';

    let score = 0;
    if (nameNorm === qNorm || idNorm === qNorm || normalizeText(entity.entity_id) === qNorm) {
      score = 100;
    } else if (nameNorm.includes(qNorm) || idNorm.includes(qNorm)) {
      score = 75;
    } else {
      const entityTokens = new Set([...tokenize(nameNorm), ...tokenize(idNorm), ...tokenize(areaNorm)]);
      let hits = 0;
      for (const t of qTokens) {
        if (entityTokens.has(t)) {
          hits += 1;
        } else if (t.endsWith('s') && entityTokens.has(t.slice(0, -1))) {
          hits += 0.9;
        } else if (entityTokens.has(`${t}s`)) {
          hits += 0.9;
        }
      }
      if (hits > 0 && qTokens.length > 0) {
        score = (hits / qTokens.length) * 65;
      }
    }

    if (score >= 40) {
      if (preferred?.has(entity.domain)) {
        score += 12;
      } else if (CONTROLLABLE_DOMAINS.has(entity.domain)) {
        score += 1;
      }
      ranked.push({ entity, score });
    }
  }

  ranked.sort((a, b) => b.score - a.score || a.entity.friendly_name.localeCompare(b.entity.friendly_name));
  return ranked;
}

function getDomainFromEntityId(entityId: string): string {
  const dot = entityId.indexOf('.');
  return dot > 0 ? entityId.slice(0, dot) : 'homeassistant';
}

export function createHttpHomeAssistantAdapter(
  endpointUrl: string,
  token: string,
  fetcher: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response> = fetch,
): HomeAssistantAdapter {
  const endpoint = new URL(endpointUrl);
  if (!['http:', 'https:'].includes(endpoint.protocol)) {
    throw new Error('Invalid Home Assistant endpoint URL');
  }
  const request = async (path: string, init?: RequestInit) => {
    const response = await fetcher(new URL(path, endpoint), {
      ...init,
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        ...(init?.headers ?? {}),
      },
    });
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw new Error(`Home Assistant HTTP ${response.status}${text ? `: ${text.slice(0, 200)}` : ''}`);
    }
    return response.json();
  };

  return {
    async listEntities() {
      const raw = await request('/api/states');
      if (!Array.isArray(raw)) return [];
      return raw
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map(normalizeRawHaState);
    },
    async getEntityState(entityId: string) {
      return request(`/api/states/${encodeURIComponent(entityId)}`);
    },
    async callService(domain: string, service: string, data: Record<string, unknown>) {
      return request(`/api/services/${encodeURIComponent(domain)}/${encodeURIComponent(service)}`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
    },
  };
}

export function homeAssistantPlugin(adapter: HomeAssistantAdapter): Plugin {
  const resolveEntity = async (
    query: string,
    ctx: StaticPipelineContext,
    controllableOnly: boolean,
    preferredDomains?: string[],
  ): Promise<HomeAssistantEntity | null> => {
    const raw = await ctx.callTool('list_entities', {});
    const entities = Array.isArray(raw) ? (raw as HomeAssistantEntity[]) : [];
    const ranked = rankHomeAssistantEntities(entities, query, {
      controllableOnly,
      preferredDomains,
    });
    return ranked[0]?.entity ?? null;
  };

  return {
    manifest: {
      id: 'home-assistant',
      name: 'Home Assistant',
      description: 'List, query, and control Home Assistant entities via REST services and static voice pipelines.',
      version: '1.0.0',
      requestedAccess: ['network:http'],
      config: ['endpoint'],
      secrets: ['token'],
      configFields: [
        { name: 'endpoint', required: true, description: 'Base URL of the Home Assistant instance (e.g. http://homeassistant.local:8123)' },
      ],
      secretFields: [
        { name: 'token', required: true, description: 'Home Assistant Long-Lived Access Token' },
      ],
      tools: [
        {
          name: 'list_entities',
          description: 'List Home Assistant entities with optional domain or query filter.',
          inputSchema: {
            type: 'object',
            properties: {
              domain: { type: 'string', description: 'Optional entity domain filter (e.g. light, switch)' },
              query: { type: 'string', description: 'Optional case-insensitive substring filter' },
            },
          },
          annotations: { readOnlyHint: true },
        },
        {
          name: 'get_entity_state',
          description: 'Get the full state object for a single Home Assistant entity.',
          inputSchema: {
            type: 'object',
            properties: {
              entity_id: { type: 'string', description: 'Home Assistant entity ID (e.g. light.kitchen)' },
            },
            required: ['entity_id'],
          },
          annotations: { readOnlyHint: true },
        },
        {
          name: 'call_service',
          description: 'Call a Home Assistant service (POST /api/services/:domain/:service).',
          inputSchema: {
            type: 'object',
            properties: {
              domain: { type: 'string', description: 'Service domain (e.g. light, switch, homeassistant)' },
              service: { type: 'string', description: 'Service name (e.g. turn_on, turn_off, toggle)' },
              entity_id: { type: 'string', description: 'Target entity ID' },
              data: { type: 'object', description: 'Optional additional service payload fields' },
            },
            required: ['domain', 'service'],
          },
          annotations: { readOnlyHint: false, destructiveHint: false },
        },
        {
          name: 'turn_on',
          description: 'Turn on a Home Assistant entity.',
          inputSchema: {
            type: 'object',
            properties: {
              entity_id: { type: 'string', description: 'Target entity ID' },
            },
            required: ['entity_id'],
          },
          annotations: { readOnlyHint: false, destructiveHint: false },
        },
        {
          name: 'turn_off',
          description: 'Turn off a Home Assistant entity.',
          inputSchema: {
            type: 'object',
            properties: {
              entity_id: { type: 'string', description: 'Target entity ID' },
            },
            required: ['entity_id'],
          },
          annotations: { readOnlyHint: false, destructiveHint: false },
        },
        {
          name: 'toggle',
          description: 'Toggle a Home Assistant entity.',
          inputSchema: {
            type: 'object',
            properties: {
              entity_id: { type: 'string', description: 'Target entity ID' },
            },
            required: ['entity_id'],
          },
          annotations: { readOnlyHint: false, destructiveHint: false },
        },
      ],
      staticPipelines: [
        {
          id: 'turn_off',
          description: 'Find the best-matching Home Assistant device and turn it off.',
          patterns: [
            'turn off $QUERY',
            'turn $QUERY off',
            'switch off $QUERY',
            'switch $QUERY off',
            'shut off $QUERY',
            'shut $QUERY off',
            'power off $QUERY',
            'power $QUERY off',
            'disable $QUERY',
            'kill $QUERY',
          ],
          access: 'write',
          tools: ['list_entities', 'turn_off'],
        },
        {
          id: 'turn_on',
          description: 'Find the best-matching Home Assistant device and turn it on.',
          patterns: [
            'turn on $QUERY',
            'turn $QUERY on',
            'switch on $QUERY',
            'switch $QUERY on',
            'power on $QUERY',
            'power $QUERY on',
            'enable $QUERY',
            'start $QUERY',
          ],
          access: 'write',
          tools: ['list_entities', 'turn_on'],
        },
        {
          id: 'toggle',
          description: 'Find the best-matching Home Assistant device and toggle it.',
          patterns: ['toggle $QUERY', 'flip $QUERY'],
          access: 'write',
          tools: ['list_entities', 'toggle'],
        },
        {
          id: 'set_level',
          description: 'Set brightness, volume, fan speed, or cover position percentage.',
          patterns: [
            'set $QUERY to $LEVEL percent',
            'set the brightness of $QUERY to $LEVEL percent',
            'set the brightness of $QUERY to $LEVEL',
            'dim $QUERY to $LEVEL percent',
            'dim $QUERY to $LEVEL',
            'set volume of $QUERY to $LEVEL percent',
            'set volume of $QUERY to $LEVEL',
            'set $QUERY volume to $LEVEL percent',
            'set $QUERY volume to $LEVEL',
          ],
          access: 'write',
          tools: ['list_entities', 'call_service'],
        },
        {
          id: 'set_temperature',
          description: 'Set target temperature on a Home Assistant climate entity.',
          patterns: [
            'set $QUERY to $TEMP degrees',
            'set the temperature in $QUERY to $TEMP degrees',
            'set the temperature in $QUERY to $TEMP',
            'set $QUERY temperature to $TEMP degrees',
            'set $QUERY temperature to $TEMP',
          ],
          access: 'write',
          tools: ['list_entities', 'call_service'],
        },
        {
          id: 'open_cover',
          description: 'Open a Home Assistant cover, blind, shutter, or garage door.',
          patterns: ['open $QUERY', 'raise $QUERY'],
          access: 'write',
          tools: ['list_entities', 'call_service'],
        },
        {
          id: 'close_cover',
          description: 'Close a Home Assistant cover, blind, shutter, or garage door.',
          patterns: ['close $QUERY', 'lower $QUERY', 'shut $QUERY'],
          access: 'write',
          tools: ['list_entities', 'call_service'],
        },
        {
          id: 'media_pause',
          description: 'Pause or stop a Home Assistant media player.',
          patterns: ['pause $QUERY', 'stop $QUERY'],
          access: 'write',
          tools: ['list_entities', 'call_service'],
        },
        {
          id: 'media_play',
          description: 'Play or resume a Home Assistant media player.',
          patterns: ['resume $QUERY', 'unpause $QUERY', 'play $QUERY'],
          access: 'write',
          tools: ['list_entities', 'call_service'],
        },
        {
          id: 'media_mute',
          description: 'Mute a Home Assistant media player.',
          patterns: ['mute $QUERY'],
          access: 'write',
          tools: ['list_entities', 'call_service'],
        },
        {
          id: 'media_unmute',
          description: 'Unmute a Home Assistant media player.',
          patterns: ['unmute $QUERY'],
          access: 'write',
          tools: ['list_entities', 'call_service'],
        },
        {
          id: 'activate_scene',
          description: 'Activate a Home Assistant scene or run a script.',
          patterns: ['activate $QUERY', 'run $QUERY', 'trigger $QUERY'],
          access: 'write',
          tools: ['list_entities', 'call_service'],
        },
        {
          id: 'lock_entity',
          description: 'Lock a Home Assistant lock entity.',
          patterns: ['lock $QUERY'],
          access: 'write',
          tools: ['list_entities', 'call_service'],
        },
        {
          id: 'unlock_entity',
          description: 'Unlock a Home Assistant lock entity (always destructive access).',
          patterns: ['unlock $QUERY'],
          access: 'destructive',
          tools: ['list_entities', 'call_service'],
        },
        {
          id: 'entity_status',
          description: 'Look up the current state or reading of a Home Assistant entity.',
          patterns: [
            'status of $QUERY',
            'is $QUERY on',
            'is $QUERY off',
            'is $QUERY open',
            'is $QUERY closed',
            'is $QUERY locked',
            'is $QUERY unlocked',
            'what is the state of $QUERY',
            'what is the temperature in $QUERY',
            "what's the temperature in $QUERY",
            'how warm is $QUERY',
            'how cold is $QUERY',
            'check $QUERY',
          ],
          access: 'read',
          tools: ['list_entities'],
        },
      ],
    },
    async execute(name, args) {
      if (name === 'list_entities') {
        let entities = await adapter.listEntities();
        const domain = typeof args.domain === 'string' && args.domain.trim() ? args.domain.trim().toLowerCase() : null;
        const query = typeof args.query === 'string' && args.query.trim() ? args.query.trim().toLowerCase() : null;
        if (domain) entities = entities.filter((e) => e.domain === domain);
        if (query) {
          entities = entities.filter(
            (e) =>
              e.entity_id.toLowerCase().includes(query) ||
              e.friendly_name.toLowerCase().includes(query),
          );
        }
        return entities;
      }
      if (name === 'get_entity_state') {
        return adapter.getEntityState(String(args.entity_id ?? ''));
      }
      if (name === 'call_service') {
        const domain = String(args.domain ?? '');
        const service = String(args.service ?? '');
        const extra = args.data && typeof args.data === 'object' ? (args.data as Record<string, unknown>) : {};
        const payload: Record<string, unknown> = {
          ...extra,
          ...(args.entity_id !== undefined ? { entity_id: args.entity_id } : {}),
        };
        return adapter.callService(domain, service, payload);
      }
      if (name === 'turn_on' || name === 'turn_off' || name === 'toggle') {
        const entityId = String(args.entity_id ?? '');
        const domain = getDomainFromEntityId(entityId);
        return adapter.callService(domain, name, { entity_id: entityId });
      }
      throw new Error(`Unknown Home Assistant tool: ${name}`);
    },
    async executeStaticPipeline(id, slots, ctx): Promise<StaticPipelineResult> {
      const query = (slots.query ?? '').trim();
      if (!query) {
        return { reply: 'Please specify a device or entity name.' };
      }

      if (id === 'entity_status') {
        const isTemp = /temp|warm|cold/i.test(ctx.transcript);
        const entity = await resolveEntity(
          query,
          ctx,
          false,
          isTemp ? ['sensor', 'climate'] : undefined,
        );
        if (!entity) {
          return { reply: `I couldn't find ${query} in Home Assistant.` };
        }
        return {
          reply: `${entity.friendly_name} is ${entity.state}.`,
          data: entity,
        };
      }

      if (id === 'turn_off' || id === 'turn_on' || id === 'toggle') {
        const entity = await resolveEntity(query, ctx, true);
        if (!entity) {
          return { reply: `I couldn't find ${query} in Home Assistant.` };
        }
        await ctx.callTool(id, { entity_id: entity.entity_id });
        const verb = id === 'turn_off' ? 'Turned off' : id === 'turn_on' ? 'Turned on' : 'Toggled';
        return {
          reply: `${verb} ${entity.friendly_name}.`,
          data: { action: id, entity },
        };
      }

      if (id === 'set_level') {
        const level = Number(slots.level);
        if (!Number.isFinite(level) || level < 0 || level > 100) {
          return { reply: 'Please give a percentage between 0 and 100.' };
        }
        const prefersVolume = /volume/i.test(ctx.transcript);
        const entity = await resolveEntity(
          query,
          ctx,
          true,
          prefersVolume ? ['media_player'] : ['light', 'cover', 'fan', 'media_player'],
        );
        if (!entity) {
          return { reply: `I couldn't find ${query} in Home Assistant.` };
        }
        if (entity.domain === 'media_player') {
          await ctx.callTool('call_service', {
            domain: 'media_player',
            service: 'volume_set',
            entity_id: entity.entity_id,
            data: { volume_level: Math.round(level) / 100 },
          });
        } else if (entity.domain === 'cover') {
          await ctx.callTool('call_service', {
            domain: 'cover',
            service: 'set_cover_position',
            entity_id: entity.entity_id,
            data: { position: Math.round(level) },
          });
        } else if (entity.domain === 'fan') {
          await ctx.callTool('call_service', {
            domain: 'fan',
            service: 'set_percentage',
            entity_id: entity.entity_id,
            data: { percentage: Math.round(level) },
          });
        } else {
          await ctx.callTool('call_service', {
            domain: 'light',
            service: 'turn_on',
            entity_id: entity.entity_id,
            data: { brightness_pct: Math.round(level) },
          });
        }
        return {
          reply: `Set ${entity.friendly_name} to ${Math.round(level)} percent.`,
          data: { action: id, level: Math.round(level), entity },
        };
      }

      if (id === 'set_temperature') {
        const temp = Number(slots.temp);
        if (!Number.isFinite(temp)) {
          return { reply: 'Please specify a valid temperature.' };
        }
        const entity = await resolveEntity(query, ctx, true, ['climate']);
        if (!entity) {
          return { reply: `I couldn't find a thermostat matching ${query}.` };
        }
        await ctx.callTool('call_service', {
          domain: 'climate',
          service: 'set_temperature',
          entity_id: entity.entity_id,
          data: { temperature: temp },
        });
        return {
          reply: `Set ${entity.friendly_name} to ${temp} degrees.`,
          data: { action: id, temperature: temp, entity },
        };
      }

      if (id === 'open_cover' || id === 'close_cover') {
        const service = id;
        const entity = await resolveEntity(query, ctx, true, ['cover']);
        if (!entity) {
          return { reply: `I couldn't find ${query} in Home Assistant.` };
        }
        await ctx.callTool('call_service', {
          domain: entity.domain,
          service,
          entity_id: entity.entity_id,
        });
        return {
          reply: `${id === 'open_cover' ? 'Opened' : 'Closed'} ${entity.friendly_name}.`,
          data: { action: id, entity },
        };
      }

      if (id === 'media_pause' || id === 'media_play') {
        const service = id === 'media_pause' ? 'media_pause' : 'media_play';
        const entity = await resolveEntity(query, ctx, true, ['media_player']);
        if (!entity) {
          return { reply: `I couldn't find a media player matching ${query}.` };
        }
        await ctx.callTool('call_service', {
          domain: 'media_player',
          service,
          entity_id: entity.entity_id,
        });
        return {
          reply: `${id === 'media_pause' ? 'Paused' : 'Resumed'} ${entity.friendly_name}.`,
          data: { action: id, entity },
        };
      }

      if (id === 'media_mute' || id === 'media_unmute') {
        const muted = id === 'media_mute';
        const entity = await resolveEntity(query, ctx, true, ['media_player']);
        if (!entity) {
          return { reply: `I couldn't find a media player matching ${query}.` };
        }
        await ctx.callTool('call_service', {
          domain: 'media_player',
          service: 'volume_mute',
          entity_id: entity.entity_id,
          data: { is_volume_muted: muted },
        });
        return {
          reply: `${muted ? 'Muted' : 'Unmuted'} ${entity.friendly_name}.`,
          data: { action: id, entity },
        };
      }

      if (id === 'activate_scene') {
        const entity = await resolveEntity(query, ctx, true, ['scene', 'script']);
        if (!entity) {
          return { reply: `I couldn't find a scene or script matching ${query}.` };
        }
        const service = entity.domain === 'script' ? 'turn_on' : 'turn_on';
        await ctx.callTool('call_service', {
          domain: entity.domain,
          service,
          entity_id: entity.entity_id,
        });
        return {
          reply: `Activated ${entity.friendly_name}.`,
          data: { action: id, entity },
        };
      }

      if (id === 'lock_entity' || id === 'unlock_entity') {
        const service = id === 'lock_entity' ? 'lock' : 'unlock';
        const entity = await resolveEntity(query, ctx, true, ['lock']);
        if (!entity) {
          return { reply: `I couldn't find a lock matching ${query}.` };
        }
        await ctx.callTool('call_service', {
          domain: 'lock',
          service,
          entity_id: entity.entity_id,
        });
        return {
          reply: `${service === 'lock' ? 'Locked' : 'Unlocked'} ${entity.friendly_name}.`,
          data: { action: id, entity },
        };
      }

      throw new Error(`Unknown Home Assistant static pipeline: ${id}`);
    },
  };
}
