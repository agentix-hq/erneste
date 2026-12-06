import {
  ApprovalManager,
  evaluatePolicy,
  type ProfilePolicy,
} from './permissions';
import type { ConnectorToolTransport } from './remote-mcp';
import type { ToolDefinition } from './plugins';
import type { WebSearchProvider } from './web-search';
export type ContextTier = 'compact' | 'standard' | 'full';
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
  constructor(
    private sources: ConnectorToolTransport[],
    private approvals: ApprovalManager,
    private search: WebSearchProvider,
  ) {}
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
        return source.execute(name, args);
    throw new Error('Unknown tool');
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
    return this.search.search(query);
  }
}
