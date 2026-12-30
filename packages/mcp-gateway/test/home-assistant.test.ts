import { describe, expect, test } from 'bun:test';
import {
  createHttpHomeAssistantAdapter,
  homeAssistantPlugin,
  rankHomeAssistantEntities,
  type HomeAssistantEntity,
} from '../src/starter-plugins/home-assistant';
import type { StaticPipelineContext } from '../src/plugins';

const SAMPLE_ENTITIES: HomeAssistantEntity[] = [
  { entity_id: 'light.kitchen_ceiling', domain: 'light', state: 'on', friendly_name: 'Kitchen Ceiling Lights' },
  { entity_id: 'switch.office_lamp', domain: 'switch', state: 'off', friendly_name: 'Office Lamp' },
  { entity_id: 'sensor.kitchen_temp', domain: 'sensor', state: '21.5', friendly_name: 'Kitchen Temperature' },
  { entity_id: 'fan.bedroom', domain: 'fan', state: 'on', friendly_name: 'Bedroom Fan' },
];

function makeContext(
  handler: (toolName: string, args: Record<string, unknown>) => Promise<unknown>,
): StaticPipelineContext {
  return {
    transcript: 'turn off kitchen lights',
    signal: new AbortController().signal,
    callTool: handler,
  };
}

describe('homeAssistantPlugin', () => {
  test('rankHomeAssistantEntities matches controllable devices and filters sensors when requested', () => {
    const ranked = rankHomeAssistantEntities(SAMPLE_ENTITIES, 'kitchen lights', {
      controllableOnly: true,
    });
    expect(ranked[0]?.entity.entity_id).toBe('light.kitchen_ceiling');

    const statusRanked = rankHomeAssistantEntities(SAMPLE_ENTITIES, 'kitchen temperature', {
      controllableOnly: false,
    });
    expect(statusRanked[0]?.entity.entity_id).toBe('sensor.kitchen_temp');
  });

  test('createHttpHomeAssistantAdapter calls /api/services/<domain>/<service>', async () => {
    const calls: Array<{ url: string; method: string; body?: string }> = [];
    const adapter = createHttpHomeAssistantAdapter(
      'http://ha.local:8123',
      'ha-token',
      async (input, init) => {
        calls.push({
          url: String(input),
          method: init?.method ?? 'GET',
          body: typeof init?.body === 'string' ? init.body : undefined,
        });
        if (String(input).endsWith('/api/states')) {
          return new Response(
            JSON.stringify([
              { entity_id: 'light.kitchen', state: 'on', attributes: { friendly_name: 'Kitchen' } },
            ]),
          );
        }
        return new Response(JSON.stringify([{ entity_id: 'light.kitchen', state: 'off' }]));
      },
    );

    const entities = await adapter.listEntities();
    expect(entities).toEqual([
      { entity_id: 'light.kitchen', domain: 'light', state: 'on', friendly_name: 'Kitchen' },
    ]);

    await adapter.callService('light', 'turn_off', { entity_id: 'light.kitchen' });
    expect(calls[1]).toEqual({
      url: 'http://ha.local:8123/api/services/light/turn_off',
      method: 'POST',
      body: JSON.stringify({ entity_id: 'light.kitchen' }),
    });
  });

  test('turn_off static pipeline resolves best entity and calls turn_off through ctx.callTool', async () => {
    const plugin = homeAssistantPlugin({
      listEntities: async () => SAMPLE_ENTITIES,
      getEntityState: async () => ({}),
      callService: async () => ({}),
    });

    const toolCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
    const ctx = makeContext(async (name, args) => {
      toolCalls.push({ name, args });
      return plugin.execute(name, args);
    });

    const res = await plugin.executeStaticPipeline!('turn_off', { query: 'kitchen lights' }, ctx);
    expect(res.reply).toBe('Turned off Kitchen Ceiling Lights.');
    expect(toolCalls).toEqual([
      { name: 'list_entities', args: {} },
      { name: 'turn_off', args: { entity_id: 'light.kitchen_ceiling' } },
    ]);
  });

  test('turn_off static pipeline returns not-found reply when no match exceeds threshold', async () => {
    const plugin = homeAssistantPlugin({
      listEntities: async () => SAMPLE_ENTITIES,
      getEntityState: async () => ({}),
      callService: async () => ({}),
    });

    const toolCalls: string[] = [];
    const ctx = makeContext(async (name, args) => {
      toolCalls.push(name);
      return plugin.execute(name, args);
    });

    const res = await plugin.executeStaticPipeline!('turn_off', { query: 'garage fountain' }, ctx);
    expect(res.reply).toBe("I couldn't find garage fountain in Home Assistant.");
    expect(toolCalls).toEqual(['list_entities']);
  });

  test('entity_status static pipeline reads sensor state without calling services', async () => {
    const plugin = homeAssistantPlugin({
      listEntities: async () => SAMPLE_ENTITIES,
      getEntityState: async () => ({}),
      callService: async () => {
        throw new Error('Should not call service');
      },
    });

    const ctx = makeContext(async (name, args) => plugin.execute(name, args));
    const res = await plugin.executeStaticPipeline!('entity_status', { query: 'kitchen temperature' }, ctx);
    expect(res.reply).toBe('Kitchen Temperature is 21.5.');
  });

  test('static pipeline propagates permission denials fail-closed', async () => {
    const plugin = homeAssistantPlugin({
      listEntities: async () => SAMPLE_ENTITIES,
      getEntityState: async () => ({}),
      callService: async () => ({}),
    });

    const ctx = makeContext(async (name) => {
      if (name === 'list_entities') return SAMPLE_ENTITIES;
      throw new Error('Permission denied');
    });

    await expect(
      plugin.executeStaticPipeline!('turn_off', { query: 'office lamp' }, ctx),
    ).rejects.toThrow('Permission denied');
  });

  test('strips leading filler words and handles brightness, climate, cover, media, and lock pipelines', async () => {
    const entities: HomeAssistantEntity[] = [
      ...SAMPLE_ENTITIES,
      { entity_id: 'climate.living_room', domain: 'climate', state: 'heat', friendly_name: 'Living Room Thermostat' },
      { entity_id: 'cover.office_blinds', domain: 'cover', state: 'open', friendly_name: 'Office Blinds' },
      { entity_id: 'media_player.living_room_tv', domain: 'media_player', state: 'playing', friendly_name: 'Living Room TV' },
      { entity_id: 'lock.front_door', domain: 'lock', state: 'locked', friendly_name: 'Front Door' },
    ];
    const plugin = homeAssistantPlugin({
      listEntities: async () => entities,
      getEntityState: async () => ({}),
      callService: async (domain, service, data) => ({ domain, service, data }),
    });

    const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
    const run = async (id: string, slots: Record<string, string>, transcript: string) => {
      calls.length = 0;
      const res = await plugin.executeStaticPipeline!(id, slots, {
        transcript,
        signal: new AbortController().signal,
        callTool: async (name, args) => {
          calls.push({ name, args });
          return plugin.execute(name, args);
        },
      });
      return res;
    };

    const fillerRes = await run('turn_off', { query: 'the kitchen lights' }, 'turn the kitchen lights off');
    expect(fillerRes.reply).toBe('Turned off Kitchen Ceiling Lights.');

    const dimRes = await run('set_level', { query: 'kitchen lights', level: '40' }, 'dim kitchen lights to 40 percent');
    expect(dimRes.reply).toBe('Set Kitchen Ceiling Lights to 40 percent.');
    expect(calls[1]).toEqual({
      name: 'call_service',
      args: { domain: 'light', service: 'turn_on', entity_id: 'light.kitchen_ceiling', data: { brightness_pct: 40 } },
    });

    const volRes = await run('set_level', { query: 'living room tv', level: '25' }, 'set volume of living room tv to 25');
    expect(volRes.reply).toBe('Set Living Room TV to 25 percent.');
    expect(calls[1]).toEqual({
      name: 'call_service',
      args: { domain: 'media_player', service: 'volume_set', entity_id: 'media_player.living_room_tv', data: { volume_level: 0.25 } },
    });

    const tempRes = await run('set_temperature', { query: 'living room', temp: '21' }, 'set living room to 21 degrees');
    expect(tempRes.reply).toBe('Set Living Room Thermostat to 21 degrees.');

    const coverRes = await run('close_cover', { query: 'office blinds' }, 'close office blinds');
    expect(coverRes.reply).toBe('Closed Office Blinds.');

    const muteRes = await run('media_mute', { query: 'living room tv' }, 'mute living room tv');
    expect(muteRes.reply).toBe('Muted Living Room TV.');

    const unlockRes = await run('unlock_entity', { query: 'front door' }, 'unlock front door');
    expect(unlockRes.reply).toBe('Unlocked Front Door.');
    const unlockSpec = plugin.manifest.staticPipelines?.find((p) => p.id === 'unlock_entity');
    expect(unlockSpec?.access).toBe('destructive');
  });
});
