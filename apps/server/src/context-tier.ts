import type { ContextTier } from '@erneste/sandbox';

export type ContextTierSource =
  | 'model_preference'
  | 'harness_default'
  | 'tool_policy_default'
  | 'default';

export const CONTEXT_TIER_RANK: Record<ContextTier, number> = {
  compact: 0,
  standard: 1,
  full: 2,
};

export function isValidContextTier(value: unknown): value is ContextTier {
  return value === 'compact' || value === 'standard' || value === 'full';
}

export function resolveEffectiveContextTier(params: {
  modelPreference?: ContextTier | null;
  harnessDefault?: ContextTier | null;
  toolPolicyDefault?: ContextTier | null;
}): { tier: ContextTier; source: ContextTierSource } {
  if (isValidContextTier(params.modelPreference)) {
    return { tier: params.modelPreference, source: 'model_preference' };
  }
  if (isValidContextTier(params.harnessDefault)) {
    return { tier: params.harnessDefault, source: 'harness_default' };
  }
  if (isValidContextTier(params.toolPolicyDefault)) {
    return { tier: params.toolPolicyDefault, source: 'tool_policy_default' };
  }
  return { tier: 'standard', source: 'default' };
}

export function isContextTierDrop(from: ContextTier, to: ContextTier): boolean {
  return CONTEXT_TIER_RANK[to] < CONTEXT_TIER_RANK[from];
}

export interface AdvertisedToolDef {
  name: string;
  description?: string;
  inputSchema?: unknown;
  /**
   * 'default' = built-in/host tools (schemas included on standard/full tiers).
   * 'mcp' (or omitted) = external/MCP tools (names only by default; inspect via search_tools).
   */
  source?: 'default' | 'mcp';
}

export function buildAvailableToolsBlock(params: {
  tier: ContextTier;
  byProvider: Record<string, AdvertisedToolDef[]>;
}): string {
  const providers = Object.keys(params.byProvider);
  if (providers.length === 0) return '';

  if (params.tier === 'compact') {
    const namesOnly: Record<string, string[]> = {};
    for (const provider of providers) {
      namesOnly[provider] = params.byProvider[provider].map((t) => t.name);
    }
    return `Available tools (via Erneste MCP — use \`search_tools\` with \`names: [...]\` to inspect multiple tool schemas in one call, then \`execute\` to run them):\n\`\`\`json\n${JSON.stringify(namesOnly)}\n\`\`\``;
  }

  const advertised: Record<string, Array<string | Omit<AdvertisedToolDef, 'source'>>> = {};
  for (const provider of providers) {
    advertised[provider] = params.byProvider[provider].map((t) => {
      if (t.source === 'default') {
        return {
          name: t.name,
          ...(t.description ? { description: t.description } : {}),
          ...(t.inputSchema !== undefined ? { inputSchema: t.inputSchema } : {}),
        };
      }
      return t.name;
    });
  }
  return `Available tools (via Erneste MCP — default tools include schemas; for MCP tools listed by name, use \`search_tools\` with \`names: [...]\` to inspect multiple tool schemas in one call, then \`execute\` to run them):\n\`\`\`json\n${JSON.stringify(advertised, null, 2)}\n\`\`\``;
}

export function buildAvailableSkillsBlock(params: { slugs: string[] }): string {
  const unique = Array.from(new Set(params.slugs.map((s) => s.trim()).filter(Boolean)));
  if (unique.length === 0) return '';
  return `Available skills (call \`get_skill\` with a \`slug\` to load instructions when needed):\n${unique.join(', ')}`;
}
