import {
  ApprovalManager,
  evaluatePolicy,
  type ProfilePolicy,
} from './permissions';
import type { ConnectorToolTransport } from './remote-mcp';
import type { ToolDefinition } from './plugins';
import type { WebSearchProvider } from './web-search';
import { runCodeMode } from './code-mode';
import {
  BOT_META_TOOL_DEFINITIONS,
  dispatchBotMetaTool,
  isBotMetaTool,
  type BotMetaToolProvider,
} from './bot-meta-tools';
import {
  BROWSER_TOOL_DEFINITIONS,
  isBrowserTool,
  type BrowserToolProvider,
} from './browser-tools';
import {
  isWorkspaceFileOperation,
  resolveWorkspaceToolAuth,
  type WorkspaceFileProvider,
} from './workspace-file-tools';
import {
  resolveSkillToolAuth,
  type SkillLookupProvider,
} from './skill-tools';
import {
  resolveViewToolAuth,
  type ViewToolProvider,
} from './view-tools';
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
    private botMetaProvider?: BotMetaToolProvider,
    private workspaceFileProvider?: WorkspaceFileProvider,
    private skillLookupProvider?: SkillLookupProvider,
    private browserProvider?: BrowserToolProvider,
    private viewToolProvider?: ViewToolProvider,
  ) {}
  setBotMetaProvider(provider: BotMetaToolProvider | undefined) {
    this.botMetaProvider = provider;
  }
  setWorkspaceFileProvider(provider: WorkspaceFileProvider | undefined) {
    this.workspaceFileProvider = provider;
  }
  setSkillLookupProvider(provider: SkillLookupProvider | undefined) {
    this.skillLookupProvider = provider;
  }
  setViewToolProvider(provider: ViewToolProvider | undefined) {
    this.viewToolProvider = provider;
  }
  setBrowserProvider(provider: BrowserToolProvider | undefined) {
    this.browserProvider = provider;
  }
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
    names?: string[],
  ): Promise<ToolDefinition[]> {
    const settled = await Promise.allSettled(
      this.sources.map((s) =>
        Promise.race([
          Promise.resolve(s.tools()),
          new Promise<ToolDefinition[]>((_, reject) =>
            setTimeout(() => reject(new Error('Tool source timed out')), 5_000),
          ),
        ]),
      ),
    );
    const tools = settled.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
    if (this.botMetaProvider) {
      const botId = await this.botMetaProvider.resolveBotForMainSession(ctx.sessionId);
      if (botId) {
        tools.push(...BOT_META_TOOL_DEFINITIONS);
      }
    }
    if (this.browserProvider) {
      tools.push(...BROWSER_TOOL_DEFINITIONS);
    }
    const allowed = tools.filter((t) => evaluatePolicy(ctx.policy, t.name) !== 'deny');
    const normalizedNames = (names ?? [])
      .map((n) => n.trim().toLowerCase())
      .filter(Boolean);
    const q = query.trim().toLowerCase();
    const tokens = q ? q.split(/\s+/).filter((tok) => tok.length >= 2) : [];

    const matchedByNames =
      normalizedNames.length > 0
        ? allowed.filter((t) => {
            const lower = t.name.toLowerCase();
            return normalizedNames.some(
              (n) => lower === n || lower.endsWith(`.${n}`),
            );
          })
        : [];

    const matchedByQuery =
      !q && normalizedNames.length > 0
        ? []
        : !q
          ? allowed
          : (() => {
              const exact = allowed.filter((t) =>
                `${t.name} ${t.description ?? ''}`.toLowerCase().includes(q),
              );
              if (exact.length > 0 || tokens.length <= 1) return exact;
              return allowed
                .map((t) => {
                  const hay = `${t.name} ${t.description ?? ''}`.toLowerCase();
                  const score = tokens.reduce((acc, tok) => acc + (hay.includes(tok) ? 1 : 0), 0);
                  return { t, score };
                })
                .filter((entry) => entry.score > 0)
                .sort((a, b) => b.score - a.score)
                .map((entry) => entry.t);
            })();

    const seen = new Set<string>();
    const matched: ToolDefinition[] = [];
    for (const t of [...matchedByNames, ...matchedByQuery]) {
      if (!seen.has(t.name)) {
        seen.add(t.name);
        matched.push(t);
      }
    }
    return matched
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
    if (isBotMetaTool(name)) {
      if (!this.botMetaProvider) {
        throw new Error('Bot meta-tools are not configured');
      }
      const botId = await this.botMetaProvider.resolveBotForMainSession(ctx.sessionId);
      if (!botId) {
        throw new Error('Bot meta-tools are only available to a Bot main session');
      }
      return this.capOutput(
        await dispatchBotMetaTool(this.botMetaProvider, botId, name, args),
        ctx.tier,
      );
    }
    if (isBrowserTool(name)) {
      if (!this.browserProvider) {
        throw new Error('Built-in browser provider is not configured');
      }
      return this.capOutput(
        await this.browserProvider.execute(
          { sessionId: ctx.sessionId, profileId: ctx.profileId },
          name,
          args,
        ),
        ctx.tier,
      );
    }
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
  async workspace_file(ctx: GatewayContext, args: Record<string, unknown>) {
    if (!this.workspaceFileProvider) {
      throw new Error('Workspace file provider is not configured');
    }
    const op = args.operationType;
    if (!isWorkspaceFileOperation(op)) {
      throw new Error(
        'Invalid operationType: must be one of read, edit, new, delete, searchFilename, searchFileContents',
      );
    }
    const auth = resolveWorkspaceToolAuth(ctx.policy, op);
    if (
      !(await this.approvals.authorize(auth.policy, {
        profileId: ctx.profileId,
        sessionId: ctx.sessionId,
        tool: auth.tool,
        metadata: { args },
      }))
    ) {
      throw new Error('Permission denied');
    }
    return this.capOutput(await this.workspaceFileProvider.execute(ctx.sessionId, args), ctx.tier);
  }
  async get_skill(ctx: GatewayContext, slug: string) {
    if (!this.skillLookupProvider) {
      throw new Error('Skill lookup provider is not configured');
    }
    const normalizedSlug = slug.trim().replace(/^\$/, '').toLowerCase();
    if (!normalizedSlug) {
      throw new Error('slug is required');
    }
    const auth = resolveSkillToolAuth(ctx.policy, normalizedSlug);
    if (
      !(await this.approvals.authorize(auth.policy, {
        profileId: ctx.profileId,
        sessionId: ctx.sessionId,
        tool: auth.tool,
        metadata: { slug: normalizedSlug },
      }))
    ) {
      throw new Error('Permission denied');
    }
    const skill = await this.skillLookupProvider.getSkill(
      { profileId: ctx.profileId, sessionId: ctx.sessionId, tier: ctx.tier },
      normalizedSlug,
    );
    if (!skill) {
      throw new Error(`Skill not found or not available: ${normalizedSlug}`);
    }
    return this.capOutput(skill, ctx.tier);
  }
  async view_quickdraft(ctx: GatewayContext, args: Record<string, unknown>) {
    if (!this.viewToolProvider) {
      throw new Error('View tool provider is not configured');
    }
    const auth = resolveViewToolAuth(ctx.policy);
    if (
      !(await this.approvals.authorize(auth.policy, {
        profileId: ctx.profileId,
        sessionId: ctx.sessionId,
        tool: auth.tool,
        metadata: { title: args.title, viewId: args.viewId },
      }))
    ) {
      throw new Error('Permission denied');
    }
    return this.capOutput(
      await this.viewToolProvider.quickdraft(
        { profileId: ctx.profileId, sessionId: ctx.sessionId, tier: ctx.tier },
        args,
      ),
      ctx.tier,
    );
  }
}
