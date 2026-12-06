import {
  ApprovalManager,
  evaluatePolicy,
  type ProfilePolicy,
} from './permissions';
import type { ConnectorToolTransport } from './remote-mcp';
import type { ToolDefinition } from './plugins';
import type { WebSearchProvider } from './web-search';
import { runCodeMode } from './code-mode';
export type ContextTier = 'compact' | 'standard' | 'full';
export const OUTPUT_TIER_LIMITS: Record<ContextTier, number> = {
  compact: 4_096,
  standard: 16_384,
  full: 65_536,
};
export interface GatewayContext {
  profileId: string;
  sessionId: string;
  policy: ProfilePolicy;
  tier: ContextTier;
}
export function trimSchema(value: unknown, tier: ContextTier): unknown {
  if (Array.isArray(value)) return value.map((v) => trimSchema(v, tier));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(
        ([key]) =>
          tier === 'full' ||
          (key !== 'examples' &&
            (tier !== 'compact' ||
              !['description', 'title', 'default'].includes(key))),
      )
      .map(([key, v]) => [key, trimSchema(v, tier)]),
  );
}
export class McpGateway {
  private outputHandles = new Map<string, string>();
  constructor(
    private sources: ConnectorToolTransport[],
    private approvals: ApprovalManager,
    private search: WebSearchProvider,
  ) {}
  private capOutput(value: unknown, tier: ContextTier): unknown {
    const limit = OUTPUT_TIER_LIMITS[tier];
    const serialized =
      typeof value === 'string' ? value : JSON.stringify(value);
    if (!serialized || serialized.length <= limit) return value;
    const outputHandle = `out-${crypto.randomUUID().slice(0, 8)}`;
    this.outputHandles.set(outputHandle, serialized);
    if (this.outputHandles.size > 100) {
      const oldest = this.outputHandles.keys().next().value;
      if (oldest) this.outputHandles.delete(oldest);
    }
    return {
      truncated: true,
      outputHandle,
      totalChars: serialized.length,
      preview: serialized.slice(0, limit),
      nextOffset: limit,
    };
  }
  read_output_chunk(outputHandle: string, offset = 0, limit = 4_096) {
    const full = this.outputHandles.get(outputHandle);
    if (full === undefined) throw new Error('Unknown or expired outputHandle');
    const safeOffset = Math.max(0, Math.min(offset, full.length));
    const safeLimit = Math.max(1, Math.min(limit, 65_536));
    const chunk = full.slice(safeOffset, safeOffset + safeLimit);
    const nextOffset =
      safeOffset + chunk.length < full.length
        ? safeOffset + chunk.length
        : null;
    return {
      outputHandle,
      offset: safeOffset,
      totalChars: full.length,
      chunk,
      nextOffset,
    };
  }
  async search_tools(
    ctx: GatewayContext,
    query = '',
  ): Promise<ToolDefinition[]> {
    const tools = (
      await Promise.all(this.sources.map((s) => s.tools()))
    ).flat();
    return tools
      .filter(
        (t) =>
          evaluatePolicy(ctx.policy, t.name) !== 'deny' &&
          `${t.name} ${t.description ?? ''}`
            .toLowerCase()
            .includes(query.toLowerCase()),
      )
      .map((t) => ({
        ...t,
        ...(ctx.tier === 'compact' ? { description: undefined } : {}),
        inputSchema: trimSchema(t.inputSchema, ctx.tier) as Record<
          string,
          unknown
        >,
      }));
  }
  async execute(
    ctx: GatewayContext,
    name: string,
    args: Record<string, unknown>,
  ) {
    if (name === 'read_output_chunk') {
      return this.read_output_chunk(
        String(args.outputHandle ?? ''),
        Number(args.offset ?? 0),
        Number(args.limit ?? OUTPUT_TIER_LIMITS[ctx.tier]),
      );
    }
    if (
      !(await this.approvals.authorize(ctx.policy, {
        profileId: ctx.profileId,
        sessionId: ctx.sessionId,
        tool: name,
        metadata: { args },
      }))
    )
      throw new Error('Permission denied');
    for (const source of this.sources)
      if ((await source.tools()).some((t) => t.name === name))
        return this.capOutput(await source.execute(name, args), ctx.tier);
    throw new Error('Unknown tool');
  }
  async executeCode(
    ctx: GatewayContext,
    code: string,
    timeoutMs = 10_000,
  ): Promise<unknown> {
    const result = await runCodeMode(
      code,
      (toolName, args) => this.execute(ctx, toolName, args),
      timeoutMs,
    );
    return this.capOutput(result, ctx.tier);
  }
  async web_search(ctx: GatewayContext, query: string) {
    if (
      !(await this.approvals.authorize(ctx.policy, {
        profileId: ctx.profileId,
        sessionId: ctx.sessionId,
        tool: 'web_search',
      }))
    )
      throw new Error('Permission denied');
    return this.capOutput(await this.search.search(query), ctx.tier);
  }
}
