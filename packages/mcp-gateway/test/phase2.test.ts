import { describe, expect, test } from 'bun:test';
import {
  ApprovalManager,
  McpGateway,
  PluginHost,
  type GatewayContext,
} from '../src/index';

describe('Phase 2: Context-Tier Output Truncation & Code Mode', () => {
  const host = new PluginHost();
  host.register({
    manifest: {
      id: 'demo',
      name: 'Demo',
      tools: [
        { name: 'big', inputSchema: { type: 'object', properties: {} } },
        { name: 'add', inputSchema: { type: 'object', properties: {} } },
        { name: 'secret', inputSchema: { type: 'object', properties: {} } },
      ],
    },
    async execute(name, args) {
      if (name === 'big') return 'x'.repeat(6_000);
      if (name === 'add') return Number(args.a) + Number(args.b);
      return 'top-secret';
    },
  });

  const approvals = new ApprovalManager({ timeoutMs: 5_000 });
  const gw = new McpGateway([host], approvals, {
    async search() {
      return [];
    },
  });

  const ctx: GatewayContext = {
    profileId: 'agent-1',
    sessionId: 'sess-1',
    tier: 'compact',
    policy: {
      rules: [
        { pattern: 'demo.big', decision: 'allow' },
        { pattern: 'demo.add', decision: 'allow' },
        { pattern: 'demo.secret', decision: 'deny' },
      ],
    },
  };

  test('truncates oversized output in compact tier and paginates via read_output_chunk', async () => {
    const res = (await gw.execute(ctx, 'demo.big', {})) as any;
    expect(res.truncated).toBe(true);
    expect(res.totalChars).toBe(6_000);
    expect(res.preview.length).toBe(4_096);
    expect(res.nextOffset).toBe(4_096);

    const chunk = (await gw.execute(ctx, 'read_output_chunk', {
      outputHandle: res.outputHandle,
      offset: res.nextOffset,
      limit: 4_096,
    })) as any;
    expect(chunk.chunk.length).toBe(1_904);
    expect(chunk.nextOffset).toBeNull();
    await expect(gw.execute({ ...ctx, sessionId: 'other-session' }, 'read_output_chunk', {
      outputHandle: res.outputHandle,
    })).rejects.toThrow('Unknown or expired outputHandle');
    await expect(gw.execute({ ...ctx, profileId: 'other-profile' }, 'read_output_chunk', {
      outputHandle: res.outputHandle,
    })).rejects.toThrow('Unknown or expired outputHandle');

  });

  test('Code Mode chains allowed tools and enforces deny policy on nested calls', async () => {
    const sum = await gw.executeCode(
      ctx,
      `
      const first = await tools.demo.add({ a: 2, b: 3 });
      const second = await callTool('demo.add', { a: first, b: 10 });
      return { total: second };
      `,
    );
    expect(sum).toEqual({ total: 15 });

    await expect(
      gw.executeCode(ctx, `return await tools.demo.secret({});`),
    ).rejects.toThrow('Permission denied');
  });
});
