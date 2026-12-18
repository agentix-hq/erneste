import { test, expect } from 'bun:test';
import {
  ApprovalManager,
  evaluatePolicy,
  encryptSecret,
  decryptSecret,
  McpGateway,
  PluginHost,
  smartHomePlugin,
  trimSchema,
} from '../src';
test('policy and approval', async () => {
  expect(
    evaluatePolicy(
      { rules: [{ pattern: 'obsidian.*', decision: 'ask' }] },
      'obsidian.read',
    ),
  ).toBe('ask');
  let id = '';
  const manager = new ApprovalManager({
    emit: (event, data: any) => {
      if (event === 'approval:created') id = data.id;
    },
  });
  const pending = manager.authorize(
    { rules: [{ pattern: '*', decision: 'ask' }] },
    { profileId: 'p', sessionId: 's', tool: 'x' },
  );
  expect(manager.resolve(id, 'session')).toBe(true);
  expect(await pending).toBe(true);
  expect(
    await manager.authorize(
      { rules: [{ pattern: '*', decision: 'ask' }] },
      { profileId: 'p', sessionId: 's', tool: 'x' },
    ),
  ).toBe(true);
});
test('approval expires closed', async () => {
  expect(
    await new ApprovalManager({ timeoutMs: 1 }).authorize(
      { rules: [{ pattern: '*', decision: 'ask' }] },
      { profileId: 'p', sessionId: 's', tool: 'x' },
    ),
  ).toBe(false);
});
test('secrets and trimming', () => {
  const key = crypto.getRandomValues(new Uint8Array(32));
  expect(decryptSecret(encryptSecret('hello', key), key)).toBe('hello');
  expect(trimSchema({ description: 'x', type: 'string' }, 'compact')).toEqual({
    type: 'string',
  });
});
test('gateway dispatches plugin', async () => {
  const host = new PluginHost();
  host.register(
    smartHomePlugin({
      listDevices: async () => ['lamp'],
      setDeviceState: async () => true,
    }),
  );
  const gateway = new McpGateway([host], new ApprovalManager(), {
    search: async () => [],
  });
  const ctx = {
    profileId: 'p',
    sessionId: 's',
    tier: 'full' as const,
    policy: { rules: [{ pattern: '*', decision: 'allow' as const }] },
  };
  expect(await gateway.execute(ctx, 'smart-home.list_devices', {})).toEqual([
    'lamp',
  ]);
  expect((await gateway.search_tools(ctx)).length).toBe(2);
});
test('gateway get_skill returns assigned skill, rejects unknown, and honors deny policy', async () => {
  const gateway = new McpGateway(
    [],
    new ApprovalManager(),
    { search: async () => [] },
    undefined,
    undefined,
    {
      async getSkill(_ctx, slug) {
        if (slug === 'create_document') {
          return {
            slug: 'create_document',
            name: 'Create Document',
            content: '# Create Document\nUse workspace_file.',
          };
        }
        return null;
      },
    },
  );
  const ctx = {
    profileId: 'p',
    sessionId: 's',
    tier: 'compact' as const,
    policy: { rules: [] },
  };
  expect(await gateway.get_skill(ctx, 'create_document')).toEqual({
    slug: 'create_document',
    name: 'Create Document',
    content: '# Create Document\nUse workspace_file.',
  });
  await expect(gateway.get_skill(ctx, 'missing')).rejects.toThrow(
    'Skill not found or not available: missing',
  );
  await expect(
    gateway.get_skill(
      { ...ctx, policy: { rules: [{ pattern: 'get_skill', decision: 'deny' as const }] } },
      'create_document',
    ),
  ).rejects.toThrow('Permission denied');
});
