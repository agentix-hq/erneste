import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  ApprovalManager,
  decryptSecret,
  encryptSecret,
  evaluatePolicy,
  handleMcpHttpRequest,
  McpGateway,
  obsidianPlugin,
  PluginHost,
  homeAssistantPlugin,
  trimSchema,
} from '../src';

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0))
    await rm(root, { recursive: true, force: true });
});

test('rules match exactly, with globs, and default to deny', () => {
  const policy = {
    rules: [
      { pattern: 'a', decision: 'allow' as const },
      { pattern: 'obsidian.*', decision: 'ask' as const },
      { pattern: 'blocked', decision: 'deny' as const },
    ],
  };
  expect(evaluatePolicy(policy, 'a')).toBe('allow');
  expect(evaluatePolicy(policy, 'obsidian.read')).toBe('ask');
  expect(evaluatePolicy(policy, 'blocked')).toBe('deny');
  expect(evaluatePolicy(policy, 'unknown')).toBe('deny');
  expect(
    evaluatePolicy(
      { rules: [{ pattern: '*', decision: 'allow' }] },
      'anything',
    ),
  ).toBe('allow');
});

test('approval decisions, session cache, audit and timeout', async () => {
  const audit: unknown[] = [];
  const manager = new ApprovalManager({
    timeoutMs: 5,
    onAudit: (entry) => audit.push(entry),
  });
  const request = { profileId: 'p', sessionId: 's', tool: 'tool' };
  const policy = { rules: [{ pattern: '*', decision: 'ask' as const }] };
  let pending = manager.authorize(policy, request);
  expect(manager.decide(manager.listPending()[0]!.id, 'approved_once')).toBe(
    true,
  );
  expect(await pending).toBe(true);
  pending = manager.authorize(policy, request);
  manager.decide(manager.listPending()[0]!.id, 'denied');
  expect(await pending).toBe(false);
  expect(await manager.authorize(policy, request)).toBe(false);
  pending = manager.authorize(policy, request);
  manager.decide(manager.listPending()[0]!.id, 'approved_session');
  expect(await pending).toBe(true);
  expect(await manager.authorize(policy, request)).toBe(true);
  expect(manager.listPending()).toHaveLength(0);
  expect(audit).toHaveLength(5);
});

test('schema tiers retain progressively more information', () => {
  const schema = {
    type: 'string',
    description: 'description',
    examples: ['x'],
  };
  expect(trimSchema(schema, 'compact')).toEqual({ type: 'string' });
  expect(trimSchema(schema, 'standard')).toEqual({
    type: 'string',
    description: 'description',
  });
  expect(trimSchema(schema, 'full')).toEqual(schema);
});

test('vault operations and traversal protection', async () => {
  const root = await mkdtemp(
    join(process.cwd(), 'packages/mcp-gateway/test/vault-'),
  );
  roots.push(root);
  await mkdir(join(root, 'notes'));
  await writeFile(join(root, 'notes', 'one.md'), 'hello');
  const plugin = obsidianPlugin(root);
  expect(await plugin.execute('read_note', { path: 'notes/one.md' })).toBe(
    'hello',
  );
  await plugin.execute('append_note', {
    path: 'notes/one.md',
    content: ' world',
  });
  expect(await readFile(join(root, 'notes', 'one.md'), 'utf8')).toBe(
    'hello world',
  );
  expect(await plugin.execute('search_notes', { query: 'one' })).toContain(
    'notes/one.md',
  );
  await expect(
    plugin.execute('read_note', { path: '../gateway.test.ts' }),
  ).rejects.toThrow();
});

test('home assistant dispatch and authenticated HTTP MCP', async () => {
  const host = new PluginHost();
  host.register(
    homeAssistantPlugin({
      listEntities: async () => [
        { entity_id: 'light.lamp', domain: 'light', state: 'off', friendly_name: 'Lamp' },
      ],
      getEntityState: async (entityId) => ({ entity_id: entityId, state: 'off' }),
      callService: async (domain, service, data) => ({ domain, service, data }),
    }),
  );
  const gateway = new McpGateway([host], new ApprovalManager(), {
    search: async () => [],
  });
  const context = {
    profileId: 'p',
    sessionId: 's',
    tier: 'full' as const,
    policy: { rules: [{ pattern: '*', decision: 'allow' as const }] },
  };
  expect(
    await gateway.execute(context, 'home-assistant.turn_on', {
      entity_id: 'light.lamp',
    }),
  ).toEqual({ domain: 'light', service: 'turn_on', data: { entity_id: 'light.lamp' } });
  const call = (method: string, params = {}, token = 'ok') =>
    handleMcpHttpRequest(
      new Request('http://localhost', {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      }),
      gateway,
      async (value) => (value === 'ok' ? context : null),
    );
  expect((await call('initialize')).status).toBe(200);
  expect((await (await call('tools/list')).json()).result.tools).toHaveLength(
    5,
  );
  expect(
    (
      await (
        await call('tools/call', {
          name: 'execute',
          arguments: { name: 'home-assistant.list_entities' },
        })
      ).json()
    ).result.content[0].text,
  ).toBe('[{"entity_id":"light.lamp","domain":"light","state":"off","friendly_name":"Lamp"}]');
  expect((await call('initialize', {}, 'bad')).status).toBe(401);
});

test('encryption authenticates ciphertext and uses a random IV', () => {
  const key = crypto.getRandomValues(new Uint8Array(32));
  const first = encryptSecret('secret', key);
  expect(first).not.toBe(encryptSecret('secret', key));
  expect(decryptSecret(first, key)).toBe('secret');
  expect(() =>
    decryptSecret(first, crypto.getRandomValues(new Uint8Array(32))),
  ).toThrow();
});
